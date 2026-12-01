#!/bin/bash
# Teste de ponta a ponta das permissões do Claude Code na Ilha.
#
# Sobe uma GNOME Shell aninhada TOTALMENTE ISOLADA (XDG_DATA_HOME,
# XDG_CONFIG_HOME/dconf e XDG_CACHE_HOME temporários + barramento próprio),
# com a Ilha e o ajudante de teste tools/test-helper/ilha-test@local, e passa
# pedidos pelo hook real (tools/fake-claude.sh → hooks/ilha-hook.sh → D-Bus).
#
# Uso: make permission-test
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
UUID=ilha@leonardodamascenodev
SCHEMAS=$ROOT/$UUID/schemas

if [ -z "${ILHA_IN_DBUS:-}" ]; then
    T=$(mktemp -d)
    export XDG_DATA_HOME=$T/data XDG_CONFIG_HOME=$T/config XDG_CACHE_HOME=$T/cache
    mkdir -p "$XDG_DATA_HOME/gnome-shell/extensions" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
    ln -s "$ROOT/$UUID" "$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
    ln -s "$HERE/test-helper/ilha-test@local" "$XDG_DATA_HOME/gnome-shell/extensions/"
    ILHA_TMP=$T ILHA_IN_DBUS=1 dbus-run-session -- "$0" "$@"
    status=$?
    rm -rf "$T"
    exit $status
fi

T=$ILHA_TMP
LOG=$T/shell.log
SESS=$XDG_CACHE_HOME/ilha/claude
PASS=0 FAIL=0

MUTTER_DEBUG_DUMMY_MODE_SPECS=1280x800 gnome-shell --nested --wayland >"$LOG" 2>&1 &
SHELL_PID=$!
for _ in $(seq 120); do gnome-extensions info $UUID >/dev/null 2>&1 && break; sleep 0.5; done
gnome-extensions enable $UUID
gnome-extensions enable ilha-test@local
sleep 3

OWNER=$(busctl --user --json=short call org.freedesktop.DBus /org/freedesktop/DBus \
    org.freedesktop.DBus GetNameOwner s org.gnome.Shell | jq -r '.data[0]')

ok() { echo "  ✓ $1"; PASS=$((PASS + 1)); }
bad() { echo "  ✗ $1"; FAIL=$((FAIL + 1)); }
check() { # descrição, comando…
    local d=$1; shift
    if "$@"; then ok "$d"; else bad "$d"; fi
}
helper() { busctl --user --json=short call "$OWNER" /local/IlhaTest local.IlhaTest "$@" | jq -r '.data[0] // empty'; }
state() { helper State | jq -r "$1"; }
click() { [[ $(helper Click s "$1") == true ]]; }
not_click() { ! click "$1"; }
fake() { "$HERE/fake-claude.sh" "$@" >/dev/null; }
eq() { [[ $1 == "$2" ]]; }
contains() { [[ $1 == *"$2"* ]]; }

BASH_IN='{"command":"npm test -- --watch=false","description":"Run tests"}'
SUGGEST='[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm test:*"}],"behavior":"allow","destination":"localSettings"},{"type":"setMode","mode":"bypassPermissions","destination":"session"}]'

# Pedido em segundo plano; a saída (decisão) vai para $T/out.$1
request() { # nome, args do fake-claude…
    local name=$1; shift
    "$HERE/fake-claude.sh" PermissionRequest "$@" >"$T/out.$name" &
    eval "PID_$name=$!"
}
# Espera o pedido terminar em até $2 s. Falha se ainda estiver esperando.
finished() {
    local pid; eval "pid=\$PID_$1"
    for _ in $(seq $(($2 * 10))); do
        kill -0 "$pid" 2>/dev/null || return 0
        sleep 0.1
    done
    return 1
}
out() { cat "$T/out.$1"; }
behavior() { out "$1" | jq -r '.hookSpecificOutput.decision.behavior // empty'; }

echo "D-Bus:"
check "o objeto exporta só RequestPermission" \
    eq "$(busctl --user introspect "$OWNER" /io/github/leonardodamascenodev/Ilha \
          io.github.leonardodamascenodev.Ilha.Claude | grep -c '^\.')" 1
check "o nome io.github.leonardodamascenodev.Ilha é da gnome-shell" \
    eq "$(busctl --user --json=short call org.freedesktop.DBus /org/freedesktop/DBus \
          org.freedesktop.DBus GetNameOwner s io.github.leonardodamascenodev.Ilha | jq -r '.data[0]')" "$OWNER"

echo "Permitir (com trava anti-clique):"
fake UserPromptSubmit s1 "$HOME/projetos/api" --prompt "roda os testes"
fake PreToolUse s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
request allow s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN" --suggest "$SUGGEST"
sleep 1
check "pedido pendente" eq "$(state .pending)" 1
check "sessão em attention" eq "$(jq -r .state "$SESS/s1.json")" attention
check "compacta: Permissão: Bash" eq "$(state .compact)" "Permissão: Bash"
check "título: api · quer rodar" eq "$(state .title)" "api · quer rodar"
check "detalhe: o comando" eq "$(state .detail)" "npm test -- --watch=false"
check "Sempre mostra a regra (sem bypassPermissions)" \
    eq "$(state .always)" "Sempre: Bash(npm test:*) neste projeto (só você)"
helper Expand >/dev/null
sleep 0.15
check "clique logo após abrir é ignorado (trava)" not_click allow
check "botões esmaecidos durante a trava" test "$(state ".buttonsFading // 255")" -lt 200
sleep 0.8
check "botões opacos depois da trava" eq "$(state .buttonsOpacity)" 255
check "clique depois de 600 ms vale" click allow
check "hook terminou" finished allow 3
check "decisão: allow" eq "$(behavior allow)" allow
check "allow sem updatedPermissions" eq "$(out allow | jq -c '.hookSpecificOutput.decision | keys')" '["behavior"]'
check "sessão volta a working" eq "$(jq -r .state "$SESS/s1.json")" working
check "nada pendente" eq "$(state .pending)" 0

echo "Sempre:"
request always s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN" --suggest "$SUGGEST"
sleep 0.3
check "outro pedido trava de novo" not_click always
sleep 0.9
check "clique em Sempre" click always
check "hook terminou" finished always 3
check "updatedPermissions = só a regra de allow" \
    eq "$(out always | jq -c '.hookSpecificOutput.decision.updatedPermissions')" \
    "$(jq -c '[.[0]]' <<<"$SUGGEST")"

echo "Negar e fila:"
request d1 s1 "$HOME/projetos/api" --tool Write --input '{"file_path":"'"$HOME"'/projetos/api/x.txt","content":"oi"}'
sleep 0.3
request d2 s2 "$HOME/projetos/web" --tool WebFetch --input '{"url":"https://example.com/docs"}'
sleep 1
check "contador 1 de 2" eq "$(state .counter)" "1 de 2"
check "mais antigo primeiro (arquivo com ~)" eq "$(state .detail)" "~/projetos/api/x.txt"
check "sem sugestão, sem Sempre" eq "$(state .always)" null
check "clique em Negar" click deny
check "hook terminou" finished d1 3
check "decisão: deny + message" eq "$(out d1 | jq -r '.hookSpecificOutput.decision | "\(.behavior)|\(.message != null)"')" "deny|true"
sleep 0.9
check "próximo pedido: web · quer abrir" eq "$(state .title)" "web · quer abrir"
check "clique em Permitir" click allow
check "hook terminou" finished d2 3

echo "Respondido no terminal → a Ilha solta (saída vazia):"
request post s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
sleep 0.5
fake PostToolUse s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
check "PostToolUse do mesmo comando solta" finished post 3
check "  saída vazia" eq "$(out post)" ""

request other s1 "$HOME/projetos/api" --tool Bash --input '{"command":"make build"}'
sleep 0.5
fake PostToolUse s1 "$HOME/projetos/api" --tool Bash --input '{"command":"ls"}'
sleep 1
check "PostToolUse de OUTRO comando não solta" eq "$(state .pending)" 1
fake Stop s1 "$HOME/projetos/api"
check "Stop solta" finished other 3

request ups s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
sleep 0.5
fake UserPromptSubmit s1 "$HOME/projetos/api" --prompt "deixa pra lá"
check "UserPromptSubmit solta" finished ups 3

request end s3 "$HOME/projetos/cli" --tool Bash --input "$BASH_IN"
sleep 0.5
fake SessionEnd s3
check "SessionEnd solta" finished end 3

echo "Transcript (negado no terminal não gera evento):"
TR=$T/transcript.jsonl
tool_use() { printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"%s","name":"Bash","input":{"command":"rm -rf build"}}]}}\n' "$1"; }
tool_result() { printf '{"type":"user","message":{"content":[{"tool_use_id":"%s","type":"tool_result","content":"The user doesn'"'"'t want to proceed","is_error":true}]}}\n' "$1"; }
{ tool_use toolu_OLD; tool_result toolu_OLD; } >"$TR"
request tr s1 "$HOME/projetos/api" --tool Bash --input '{"command":"rm -rf build","description":"Clean","timeout":120000}' --transcript "$TR"
sleep 0.8
echo '{"type":"progress"}' >>"$TR"
sleep 1
check "resultado ANTIGO do mesmo comando não solta" eq "$(state .pending)" 1
tool_use toolu_NEW >>"$TR"
sleep 0.5
check "tool_use novo ainda sem resultado: segue pendente" eq "$(state .pending)" 1
tool_result toolu_NEW >>"$TR"
check "tool_result novo solta" finished tr 3
check "  saída vazia" eq "$(out tr)" ""

echo "Hook morto (o Claude Code desistiu dele):"
request kill s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
sleep 0.8
pkill -f 'busctl.*RequestPermission'
sleep 1
check "pedido some quando o busctl sai do barramento" eq "$(state .pending)" 0

echo "Não segurados:"
request ask s1 "$HOME/projetos/api" --tool AskUserQuestion --input '{"questions":[]}'
check "AskUserQuestion volta na hora" finished ask 2
check "  sem pedido na Ilha" eq "$(state .pending)" 0
request plan s1 "$HOME/projetos/api" --tool ExitPlanMode --input '{"plan":"x"}'
check "ExitPlanMode volta na hora" finished plan 2

echo "Preferência desligada:"
request pref s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
sleep 0.5
gsettings --schemadir "$SCHEMAS" set org.gnome.shell.extensions.ilha claude-approve-in-island false
check "desligar solta o que estava pendente" finished pref 3
request pref2 s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
check "desligada: volta na hora" finished pref2 2
check "  saída vazia" eq "$(out pref2)" ""
gsettings --schemadir "$SCHEMAS" set org.gnome.shell.extensions.ilha claude-approve-in-island true

echo "disable() com pedido pendente:"
request dis s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
sleep 0.5
gnome-extensions disable $UUID
check "disable solta o pedido" finished dis 3
check "nome D-Bus liberado" eq "$(busctl --user list | grep -c io.github.leonardodamascenodev.Ilha)" 0
request off s1 "$HOME/projetos/api" --tool Bash --input "$BASH_IN"
check "Ilha desligada: hook volta na hora" finished off 2
check "  saída vazia" eq "$(out off)" ""
gnome-extensions enable $UUID
sleep 1
check "re-enable exporta de novo" eq "$(busctl --user list | grep -c io.github.leonardodamascenodev.Ilha)" 1

kill $SHELL_PID; wait $SHELL_PID 2>/dev/null
echo "--- erros da Ilha:"
grep -v '^DING:' "$LOG" | grep -E -A6 'JS ERROR|St-CRITICAL|ilha@|\[Ilha\]' || echo "nenhum"
echo "=== $PASS ok, $FAIL falhas"
[ "$FAIL" -eq 0 ]
