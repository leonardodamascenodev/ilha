#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# ilha-hook.sh — ponte entre os hooks do Claude Code e a Ilha.
#
# O Claude Code chama este script em cada evento com um JSON no stdin
# (session_id, cwd, hook_event_name, ...). Ele grava o estado da sessão em
#   ~/.cache/ilha/claude/<session_id>.json
# de forma atômica (arquivo temporário + mv), e a extensão observa a pasta
# com Gio.FileMonitor.
#
#   SessionStart                         → idle
#   UserPromptSubmit                     → working (guarda o prompt e o início do turno)
#   PreToolUse                           → working + atividade ("editando app.js")
#   PostToolUse / PostToolUseFailure     → working ("pensando…")
#   PermissionRequest                    → attention, e pergunta à Ilha (ver abaixo)
#   Notification                         → attention (idle_prompt não rebaixa "done")
#   Stop / StopFailure                   → done
#   SessionEnd                           → apaga o arquivo
#
# PermissionRequest: o hook chama o método D-Bus RequestPermission da Ilha
# (exportado pela gnome-shell) e fica bloqueado até você clicar Permitir /
# Sempre / Negar na Ilha. Aí imprime a decisão no stdout. Resposta vazia
# (Ilha desligada, opção desativada, respondido no terminal, timeout) = não
# imprime nada e o diálogo normal do Claude Code decide.
#
# Fora essa decisão, NUNCA escreve no stdout, e sempre sai com 0.
# Se a Ilha não estiver ativa, Notification/Stop caem no notify-send.

set -u
# fd 3 = stdout original, usado só para a decisão de permissão.
exec 3>&1 >/dev/null 2>&1
umask 077 # o arquivo da sessão guarda o seu último prompt

UUID=ilha@leonardodamascenodev
DIR="${XDG_CACHE_HOME:-$HOME/.cache}/ilha/claude"
DBUS_PATH=/io/github/leonardodamascenodev/Ilha
DBUS_IFACE=io.github.leonardodamascenodev.Ilha.Claude
DBUS_TIMEOUT=595 # s; a Ilha solta antes (580 s) e o hook tem 600 s no settings.json

command -v jq >/dev/null || exit 0
input=$(cat)

# Atividade = ferramenta + o "alvo" dela (comando, arquivo, padrão, URL…),
# curto. A mesma função gera a chave que casa PostToolUse com um pedido.
JQ_DEFS='
def clip(n): if length > n then .[0:n-1] + "…" else . end;
def fname: split("/") | map(select(. != "")) | last // "";
def host: sub("^[A-Za-z][A-Za-z0-9+.-]*://"; "") | split("/")[0];
def activity:
  (.tool_name // "") as $t | (.tool_input // {}) as $i |
  if $t == "" then null else
  {tool: $t, arg: (
     if $t == "Bash" then ($i.command // "" | tostring | split("\n")[0])
     elif ($t | IN("Read", "Edit", "MultiEdit", "Write")) then ($i.file_path // "" | tostring | fname)
     elif $t == "NotebookEdit" then ($i.notebook_path // "" | tostring | fname)
     elif ($t | IN("Grep", "Glob")) then ($i.pattern // "")
     elif $t == "WebSearch" then ($i.query // "")
     elif $t == "WebFetch" then ($i.url // "" | tostring | host)
     elif ($t | IN("Task", "Agent")) then ($i.description // "")
     elif $t == "Skill" then ($i.skill // "")
     else "" end
     | tostring | gsub("^\\s+|\\s+$"; "") | clip(80))}
  end;
'

# Separador \x1f: com tab (espaço em branco p/ o IFS) campos vazios colapsariam.
IFS=$'\x1f' read -r event sid ntype tool < <(
    jq -r '[.hook_event_name, .session_id, .notification_type, .tool_name]
           | map(. // "" | tostring | gsub("[\n\r\u001f]"; " ")) | join("\u001f")' <<<"$input"
)

# session_id vira nome de arquivo: só aceita caracteres seguros.
[[ $sid =~ ^[A-Za-z0-9_-]+$ ]] || exit 0
file="$DIR/$sid.json"

ilha_active() {
    gdbus call --session --timeout 1 \
        --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Extensions.GetExtensionInfo "$UUID" 2>/dev/null |
        grep -q "'state': <1.0>"
}

notify_fallback() {
    ilha_active && return
    command -v notify-send >/dev/null || return
    notify-send --app-name='Claude Code' 'Claude Code' "$1"
}

# PIDs ancestrais (claude → shell → terminal…), para a Ilha achar a janela.
ancestors() {
    local pid=$PPID ppid key value out=()
    for _ in {1..15}; do
        ((pid > 1)) || break
        out+=("$pid")
        ppid=
        while read -r key value; do
            [[ $key == PPid: ]] && { ppid=$value; break; }
        done <"/proc/$pid/status" || break
        [[ -n $ppid ]] || break
        pid=$ppid
    done
    (IFS=,; echo "[${out[*]}]")
}

# Grava o estado da sessão, mesclando com o arquivo anterior (para não
# perder o prompt e o início do turno entre um evento e outro).
write_state() { # $1 = state
    local prev tmp
    mkdir -p "$DIR" || return
    prev=$(jq -c 'objects' "$file" 2>/dev/null)
    tmp="$DIR/.$sid.json.$$"
    jq -n "$JQ_DEFS"'
        ($in | activity) as $act |
        ($prev | if type == "object" then . else {} end) as $p |
        {session_id: $sid, state: $state, event: $event, cwd: $in.cwd,
         project: ($in.cwd // "" | fname),
         message: ($in.message // ""),
         ts: ($now / 1000 | floor), ts_ms: $now, pids: $pids,
         prompt: ($p.prompt // ""), turn_start: ($p.turn_start // null),
         turn_end: ($p.turn_end // null),
         activity: ($p.activity // null), last_tool: ($p.last_tool // null)}
        | if $event == "UserPromptSubmit" then
              .prompt = ($in.prompt // "" | tostring | split("\n") | map(select(test("\\S"))) | first // ""
                         | gsub("^\\s+|\\s+$"; "") | clip(200))
              | .turn_start = $now | .turn_end = null | .activity = null
          elif $event == "SessionStart" then
              .prompt = "" | .turn_start = null | .turn_end = null | .activity = null
          elif $event == "PreToolUse" or $event == "PermissionRequest" then .activity = $act
          elif $event == "PostToolUse" or $event == "PostToolUseFailure" then
              .activity = null | .last_tool = $act
          elif $event == "Stop" or $event == "StopFailure" then
              .activity = null | .turn_end = $now
          else . end' \
        --argjson in "$input" \
        --argjson prev "${prev:-null}" \
        --arg sid "$sid" --arg state "$1" --arg event "$event" \
        --argjson now "$(date +%s%3N)" \
        --argjson pids "$(ancestors)" >"$tmp" &&
        mv -f "$tmp" "$file"
    rm -f "$tmp"
}

# Pergunta à Ilha e imprime a decisão (se houver). Só a gnome-shell responde:
# o método é chamado no dono atual de org.gnome.Shell, não num nome que
# outro processo poderia registrar.
ask_island() {
    local owner payload reply
    command -v busctl >/dev/null || return
    owner=$(busctl --user --json=short call org.freedesktop.DBus /org/freedesktop/DBus \
        org.freedesktop.DBus GetNameOwner s org.gnome.Shell | jq -r '.data[0] // empty')
    [[ $owner == :* ]] || return
    # Strings enormes (ex.: o conteúdo de um Write) não cabem num argumento
    # de linha de comando e não servem para casar o pedido: ficam de fora.
    payload=$(jq -c "$JQ_DEFS"'
        {session_id, cwd, transcript_path, tool_name, permission_suggestions,
         tool_input: ((.tool_input // {}) | if type == "object"
             then with_entries(select((.value | tostring | length) <= 4096)) else {} end),
         ilha_key: (activity.arg // "")}' <<<"$input") || return
    reply=$(busctl --user --json=short --timeout="$DBUS_TIMEOUT" call "$owner" \
        "$DBUS_PATH" "$DBUS_IFACE" RequestPermission s "$payload" |
        jq -c '.data[0] | select(. != "") | fromjson
               | select(.hookSpecificOutput.hookEventName == "PermissionRequest")
               | select(.hookSpecificOutput.decision.behavior | IN("allow", "deny"))')
    [[ -n $reply ]] || return
    printf '%s\n' "$reply" >&3
    # Respondido na Ilha: o Claude volta a trabalhar.
    write_state working
}

case "$event" in
SessionStart)
    write_state idle ;;
UserPromptSubmit | PreToolUse | PostToolUse | PostToolUseFailure)
    write_state working ;;
PermissionRequest)
    # Perguntas e planos não são "sim/não": ficam no terminal.
    [[ $tool == AskUserQuestion || $tool == ExitPlanMode ]] && exit 0
    write_state attention
    ask_island ;;
Notification)
    current=$(jq -r '.state // empty' "$file" 2>/dev/null)
    if [[ $ntype == idle_prompt && ($current == done || $current == idle) ]]; then
        # "Esperando sua resposta" depois de terminar: não é urgente.
        notify_fallback 'Precisa da sua atenção 👀'
        exit 0
    fi
    write_state attention
    notify_fallback 'Precisa da sua atenção 👀' ;;
Stop | StopFailure)
    write_state done
    notify_fallback 'Terminei a tarefa ✅' ;;
SessionEnd)
    rm -f "$file" ;;
esac
exit 0
