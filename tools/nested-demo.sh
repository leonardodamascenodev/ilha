#!/bin/bash
# Grava o GIF de demonstração (docs/demo.gif) numa GNOME Shell aninhada
# ISOLADA (ver nested-lib.sh), só com dados de teste:
#   desce no hover → música com a ondinha → Claude Code trabalhando →
#   cartão de permissão → clique em Permitir → notificação chegando.
# Sem cursor: o "hover" é simulado pelo ajudante de teste (Expand/Collapse).
# Captura quadro a quadro pela API de Screenshot (ver framegrab.py).
# Uso: make demo   (precisa de ffmpeg; gifsicle opcional, deixa menor)
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/demo.gif}
case $OUT in /*) ;; *) OUT=$PWD/$OUT ;; esac
source "$HERE/nested-lib.sh"

# Área: topo central de uma tela 1280x800 (Ilha expandida = 400 px + sombra).
W=560 H=400 X=$(((1280 - W) / 2)) Y=0
FRAMES=$T/frames
PROJ=/home/demo/code # caminho fictício: na Ilha só aparece o nome da pasta

expand() { helper Expand >/dev/null; }
collapse() { helper Collapse >/dev/null; }
claude() { "$HERE/fake-claude.sh" "$@" >/dev/null; }

# Limites do plano (fictícios).
mkdir -p "$XDG_CACHE_HOME/ilha/claude"
now=$(date +%s)
printf '{"five_hour":{"used":42,"resets_at":%d},"seven_day":{"used":67,"resets_at":%d}}\n' \
    $((now + 8000)) $((now + 280000)) >"$XDG_CACHE_HOME/ilha/claude/limits.json"

python3 -I "$HERE/framegrab.py" "$FRAMES" $X $Y $W $H 20 &
REC=$!
sleep 1.0

# 1. Recolhida → desce no "hover" (só o relógio) → volta.
expand;   sleep 1.8
collapse; sleep 1.0

# 2. Música: pílula compacta com a ondinha → cartão do player.
python3 -I "$HERE/fake-player.py" >/dev/null &
PLAYER=$!
sleep 2.2
expand;   sleep 2.6
collapse; sleep 0.8
kill $PLAYER; sleep 0.8

# 3. Claude Code trabalhando.
claude UserPromptSubmit demo "$PROJ/web-app" --prompt "migra os testes do jest pro vitest"
claude PreToolUse demo "$PROJ/web-app" --tool Edit --input '{"file_path":"/x/src/app.test.ts"}'
sleep 2.0
claude PostToolUse demo "$PROJ/web-app" --tool Edit --input '{"file_path":"/x/src/app.test.ts"}'
claude PreToolUse demo "$PROJ/web-app" --tool Bash --input '{"command":"npx vitest run"}'
sleep 1.2

# 4. Pedido de permissão → abre → Permitir.
"$HERE/fake-claude.sh" PermissionRequest demo "$PROJ/web-app" --tool Bash \
    --input '{"command":"npm install -D vitest @vitest/coverage-v8"}' \
    --suggest '[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm install:*"}],"behavior":"allow","destination":"localSettings"}]' \
    >"$T/decision.json" &
REQ=$!
sleep 1.8
expand;   sleep 2.0 # a trava anti-clique (600 ms) já passou
clicked=0
for _ in $(seq 10); do
    [[ $(helper Click s allow) == true ]] && { clicked=1; break; }
    expand; sleep 0.8
done
[[ $clicked == 1 ]] || { echo "aviso: o clique em Permitir não pegou"; kill $REQ; }
wait $REQ
claude PreToolUse demo "$PROJ/web-app" --tool Bash --input '{"command":"npm install -D vitest @vitest/coverage-v8"}'
sleep 1.8
claude Stop demo "$PROJ/web-app"
sleep 1.4
collapse; sleep 2.0

# 5. Notificação chegando (pelo daemon da própria aninhada).
notify-send -a Mensagens -i mail-message-new -A reply=Responder \
    "Bia" "O deploy de sexta ficou pronto 🎉" >/dev/null &
NOTIFY=$!
sleep 3.0
expand;   sleep 2.4
collapse; sleep 1.2

kill -TERM $REC; wait $REC
kill $NOTIFY 2>/dev/null
claude SessionEnd demo "$PROJ/web-app"

echo "decisão devolvida ao hook: $(jq -c '.hookSpecificOutput.decision.behavior' "$T/decision.json" 2>/dev/null)"

# Quadros (com a duração real de cada um) → GIF de 20 fps com paleta própria.
ffmpeg -loglevel error -y -f concat -safe 0 -i "$FRAMES/frames.txt" -ss 0.6 -vf \
    "fps=20,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
    -loop 0 "$OUT"
if command -v gifsicle >/dev/null; then
    gifsicle -O3 --lossy=30 -b "$OUT"
fi
echo "GIF: $OUT ($(du -h "$OUT" | cut -f1))"

finish
