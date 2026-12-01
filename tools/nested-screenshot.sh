#!/bin/bash
# Fotografa a Ilha numa shell aninhada: recolhida, compacta (com música),
# expandida, com o Claude Code (pedido de permissão + sessões + limites) e
# com notificações.
# Usa tools/fake-player.py como player MPRIS e tools/fake-claude.sh com um
# XDG_CACHE_HOME temporário (não mexe nas sessões reais).
# Uso: make screenshots   (salva em docs/screenshots/)
set -u
UUID=ilha@leonardodamascenodev
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/screenshots}
RES=${RESOLUTION:-1280x800}
EXPAND_AT=6000 # ms após o enable

if [ -z "${ILHA_IN_DBUS:-}" ]; then
    mkdir -p "$OUT"
    CACHE=$(mktemp -d)
    XDG_CACHE_HOME=$CACHE ILHA_IN_DBUS=1 dbus-run-session -- "$0" "$OUT"
    rm -rf "$CACHE"
    exit
fi

shot() { python3 -I "$HERE/screenshot.py" "$OUT/$1.png" >/dev/null && echo "  📸 $1.png"; }

MUTTER_DEBUG_DUMMY_MODE_SPECS=$RES ILHA_DEBUG_EXPAND=$EXPAND_AT \
    gnome-shell --nested --wayland >/dev/null 2>&1 &
SHELL_PID=$!
for _ in $(seq 120); do gnome-extensions info $UUID 2>/dev/null | grep -q ACTIVE && break; sleep 0.5; done
sleep 2

# Religa para o relógio do ILHA_DEBUG_EXPAND começar agora.
gnome-extensions disable $UUID; sleep 0.5; gnome-extensions enable $UUID
sleep 1;   shot collapsed
python3 -I "$HERE/fake-player.py" >/dev/null &
PLAYER_PID=$!
sleep 3;   shot compact
sleep 3;   shot expanded
kill $PLAYER_PID

# Claude Code: duas sessões, limites do plano e um pedido de permissão.
API=$HOME/projetos/api WEB=$HOME/projetos/web
SESS=$XDG_CACHE_HOME/ilha/claude
mkdir -p "$SESS"
now=$(date +%s)
printf '{"five_hour":{"used":37,"resets_at":%d},"seven_day":{"used":82,"resets_at":%d}}\n' \
    $((now + 7200)) $((now + 300000)) >"$SESS/limits.json"
"$HERE/fake-claude.sh" UserPromptSubmit web "$WEB" --prompt "migra os testes do jest pro vitest"
"$HERE/fake-claude.sh" PreToolUse web "$WEB" --tool Edit --input '{"file_path":"/x/src/app.test.ts"}'
"$HERE/fake-claude.sh" UserPromptSubmit api "$API" --prompt "roda os testes e corrige o que quebrar"
"$HERE/fake-claude.sh" PermissionRequest api "$API" --tool Bash \
    --input '{"command":"npm test -- --watch=false --coverage"}' \
    --suggest '[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm test:*"}],"behavior":"allow","destination":"localSettings"}]' \
    >/dev/null &
REQ_PID=$!
sleep 3;   shot claude
kill $REQ_PID
"$HERE/fake-claude.sh" SessionEnd api
"$HERE/fake-claude.sh" SessionEnd web

# Notificações (pelo daemon da própria shell aninhada).
notify-send -a Calendário -i x-office-calendar "Reunião de design em 10 min" "Sala 3 · com a equipe de produto"
notify-send -a Mensagens -i mail-message-new "Ana" "Bora almoçar? Tem aquele lugar novo aqui perto 🍜"
notify-send -a Mensagens -i mail-message-new -A reply=Responder -A read="Marcar como lida" \
    "Bia" "O PR da Ilha passou no CI 🎉" >/dev/null &
NOTIFY_PID=$!
sleep 2;   shot notifications

kill $NOTIFY_PID $SHELL_PID; wait 2>/dev/null
echo "capturas em $OUT"
