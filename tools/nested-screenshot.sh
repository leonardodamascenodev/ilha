#!/bin/bash
# Fotografa a Ilha recolhida e expandida numa shell aninhada.
# Uso: make screenshots   (salva em docs/screenshots/)
set -u
UUID=ilha@leonardodamascenodev
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../docs/screenshots}
RES=${RESOLUTION:-1280x800}

if [ -z "${ILHA_IN_DBUS:-}" ]; then
    mkdir -p "$OUT"
    ILHA_IN_DBUS=1 exec dbus-run-session -- "$0" "$OUT"
fi

MUTTER_DEBUG_DUMMY_MODE_SPECS=$RES ILHA_DEBUG_EXPAND=1 \
    gnome-shell --nested --wayland >/dev/null 2>&1 &
PID=$!
for _ in $(seq 120); do gnome-extensions info $UUID 2>/dev/null | grep -q ACTIVE && break; sleep 0.5; done
sleep 2
# religa para o timer de ILHA_DEBUG_EXPAND começar agora
gnome-extensions disable $UUID; sleep 0.5; gnome-extensions enable $UUID
sleep 1;   python3 -I "$HERE/screenshot.py" "$OUT/collapsed.png" >/dev/null
sleep 2.5; python3 -I "$HERE/screenshot.py" "$OUT/expanded.png"  >/dev/null
kill $PID; wait $PID 2>/dev/null
echo "capturas em $OUT"
