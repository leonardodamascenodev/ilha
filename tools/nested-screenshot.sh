#!/bin/bash
# Fotografa os estados da Ilha numa GNOME Shell aninhada ISOLADA (ver
# nested-lib.sh), só com dados de teste: player falso (fake-player.py),
# sessões falsas do Claude Code (fake-claude.sh) e notificações do notify-send
# no daemon da própria aninhada. Cada foto é recortada na região da Ilha.
# Uso: make screenshots   (salva em docs/screenshots/)
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/screenshots}
case $OUT in /*) ;; *) OUT=$PWD/$OUT ;; esac
mkdir -p "$OUT"
source "$HERE/nested-lib.sh"

PROJ=/home/demo/code # fictício: na Ilha só aparece o nome da pasta
W=560 X=$(((1280 - 560) / 2))

# shot NOME ALTURA: foto da tela inteira → recorte do topo central.
shot() {
    python3 -I "$HERE/screenshot.py" "$T/full.png" >/dev/null &&
        ffmpeg -loglevel error -y -i "$T/full.png" -vf "crop=$W:$2:$X:0" "$OUT/$1.png" &&
        echo "  📸 $1.png"
}
expand() { helper Expand >/dev/null; sleep 1.2; }
collapse() { helper Collapse >/dev/null; sleep 1.0; }
claude() { "$HERE/fake-claude.sh" "$@" >/dev/null; }

sleep 1
shot collapsed 64

python3 -I "$HERE/fake-player.py" >/dev/null &
PLAYER=$!
sleep 2.5
shot compact 64
expand
shot expanded 200
collapse
kill $PLAYER; sleep 1

# Claude Code: duas sessões, limites do plano e um pedido de permissão.
now=$(date +%s)
printf '{"five_hour":{"used":37,"resets_at":%d},"seven_day":{"used":82,"resets_at":%d}}\n' \
    $((now + 7200)) $((now + 300000)) >"$XDG_CACHE_HOME/ilha/claude/limits.json"
claude UserPromptSubmit web "$PROJ/web-app" --prompt "migra os testes do jest pro vitest"
claude PreToolUse web "$PROJ/web-app" --tool Edit --input '{"file_path":"/x/src/app.test.ts"}'
sleep 1.5
shot compact-claude 64
claude UserPromptSubmit api "$PROJ/api" --prompt "roda os testes e corrige o que quebrar"
"$HERE/fake-claude.sh" PermissionRequest api "$PROJ/api" --tool Bash \
    --input '{"command":"npm test -- --watch=false --coverage"}' \
    --suggest '[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm test:*"}],"behavior":"allow","destination":"localSettings"}]' \
    >/dev/null &
REQ=$!
sleep 2
expand; sleep 0.8 # deixa a trava anti-clique terminar (botões acesos)
shot claude 400
collapse
kill $REQ
claude SessionEnd api "$PROJ/api"
claude SessionEnd web "$PROJ/web-app"
sleep 1

# Notificações (pelo daemon da própria shell aninhada).
notify-send -a Calendário -i x-office-calendar "Reunião de design em 10 min" "Sala 3 · com a equipe de produto"
notify-send -a Mensagens -i mail-message-new "Ana" "Bora almoçar? Tem aquele lugar novo aqui perto 🍜"
notify-send -a Mensagens -i mail-message-new -A reply=Responder -A read="Marcar como lida" \
    "Bia" "O deploy de sexta ficou pronto 🎉" >/dev/null &
NOTIFY=$!
sleep 1.5
shot compact-notification 64
expand
shot notifications 330
kill $NOTIFY

echo "capturas em $OUT"
finish
