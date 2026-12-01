#!/bin/bash
# Teste de fumaça: sobe uma GNOME Shell aninhada, liga/desliga/religa a Ilha
# e mostra qualquer erro ligado a ela. Uso: make smoke
set -u
UUID=ilha@leonardodamascenodev
LOG=${1:-/tmp/ilha-smoke.log}

if [ -z "${ILHA_IN_DBUS:-}" ]; then
    ILHA_IN_DBUS=1 exec dbus-run-session -- "$0" "$LOG"
fi

MUTTER_DEBUG_DUMMY_MODE_SPECS=1280x800 gnome-shell --nested --wayland >"$LOG" 2>&1 &
PID=$!
for _ in $(seq 120); do gnome-extensions info $UUID >/dev/null 2>&1 && break; sleep 0.5; done

state() { gnome-extensions info $UUID | grep -oE 'ACTIVE|INACTIVE|ERROR|OUT OF DATE' | head -1; }
gnome-extensions enable $UUID;  sleep 3; echo "enable    → $(state)"
gnome-extensions disable $UUID; sleep 2; echo "disable   → $(state)"
gnome-extensions enable $UUID;  sleep 2; echo "re-enable → $(state)"

kill $PID; wait $PID 2>/dev/null
echo "--- erros da Ilha ($LOG):"
grep -E -A6 'JS ERROR|St-CRITICAL|ilha@' "$LOG" || echo "nenhum 🎉"
