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
#   SessionStart                       → idle
#   UserPromptSubmit / Pre/PostToolUse → working
#   Notification                       → attention (idle_prompt não rebaixa "done")
#   Stop                               → done
#   SessionEnd                         → apaga o arquivo
#
# Se a Ilha não estiver ativa, cai no notify-send (reserva).
# Nunca imprime nada no stdout e sempre sai com 0: não pode interferir no Claude.

set -u
exec >/dev/null 2>&1

UUID=ilha@leonardodamascenodev
DIR="${XDG_CACHE_HOME:-$HOME/.cache}/ilha/claude"

command -v jq >/dev/null || exit 0
input=$(cat)

IFS=$'\t' read -r event sid cwd ntype message < <(
    jq -r '[.hook_event_name // "", .session_id // "", .cwd // "",
            .notification_type // "", .message // ""] | @tsv' <<<"$input"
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

case "$event" in
SessionStart)
    state=idle ;;
UserPromptSubmit | PreToolUse | PostToolUse)
    state=working ;;
Notification)
    current=$(jq -r '.state // empty' "$file" 2>/dev/null)
    if [[ $ntype == idle_prompt && ($current == done || $current == idle) ]]; then
        # "Esperando sua resposta" depois de terminar: não é urgente.
        notify_fallback 'Precisa da sua atenção 👀'
        exit 0
    fi
    state=attention
    notify_fallback 'Precisa da sua atenção 👀' ;;
Stop)
    state=done
    notify_fallback 'Terminei a tarefa ✅' ;;
SessionEnd)
    rm -f "$file"
    exit 0 ;;
*)
    exit 0 ;;
esac

# PIDs ancestrais (claude → shell → terminal…), para a Ilha achar a janela.
pids=()
pid=$PPID
for _ in {1..15}; do
    ((pid > 1)) || break
    pids+=("$pid")
    ppid=
    while read -r key value; do
        [[ $key == PPid: ]] && { ppid=$value; break; }
    done <"/proc/$pid/status" || break
    [[ -n $ppid ]] || break
    pid=$ppid
done

mkdir -p "$DIR" || exit 0
tmp="$DIR/.$sid.json.$$"
jq -n \
    --arg session_id "$sid" \
    --arg state "$state" \
    --arg event "$event" \
    --arg cwd "$cwd" \
    --arg message "$message" \
    --argjson ts "$(date +%s)" \
    --argjson pids "[$(IFS=,; echo "${pids[*]}")]" \
    '{session_id: $session_id, state: $state, event: $event, cwd: $cwd,
      project: ($cwd | split("/") | map(select(. != "")) | last // ""),
      message: $message, ts: $ts, pids: $pids}' >"$tmp" &&
    mv -f "$tmp" "$file"
rm -f "$tmp"
exit 0
