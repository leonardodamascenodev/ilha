#!/bin/bash
# Fotografa a Ilha numa shell aninhada: recolhida, compacta (com música) e
# expandida. Usa tools/fake-player.py como player MPRIS.
# Uso: make screenshots   (salva em docs/screenshots/)
set -u
UUID=ilha@leonardodamascenodev
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/screenshots}
RES=${RESOLUTION:-1280x800}
EXPAND_AT=6000 # ms após o enable

if [ -z "${ILHA_IN_DBUS:-}" ]; then
    mkdir -p "$OUT"
    ILHA_IN_DBUS=1 exec dbus-run-session -- "$0" "$OUT"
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

kill $PLAYER_PID $SHELL_PID; wait 2>/dev/null
echo "capturas em $OUT"
