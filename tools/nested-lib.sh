#!/bin/bash
# Base dos testes de ponta a ponta (use com `source`, depois de definir HERE).
#
# Sobe uma GNOME Shell aninhada TOTALMENTE ISOLADA: XDG_DATA_HOME,
# XDG_CONFIG_HOME (dconf) e XDG_CACHE_HOME temporários + barramento próprio,
# com a Ilha e o ajudante tools/test-helper/ilha-test@local. Nada da sessão
# real é tocado.
#
#   HERE=$(cd "$(dirname "$0")" && pwd)
#   source "$HERE/nested-lib.sh"
#   check "descrição" eq "$(state .x)" valor
#   finish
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
PASS=0 FAIL=0

# GNOME "limpo": sem as extensões que a distro liga por padrão (ex.: a
# zorin-taskbar tira o relógio do centro). Só a Ilha e o ajudante.
gsettings set org.gnome.shell enabled-extensions "[]"
# Fundo neutro (degradê) para as capturas: nada de papel de parede da distro.
for k in "picture-options 'none'" "color-shading-type 'vertical'" \
         "primary-color '#4a5578'" "secondary-color '#16181f'"; do
    eval gsettings set org.gnome.desktop.background "$k"
done
gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'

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
eq() { [[ $1 == "$2" ]]; }
contains() { [[ $1 == *"$2"* ]]; }
ilha_gsettings() { gsettings --schemadir "$SCHEMAS" set org.gnome.shell.extensions.ilha "$@"; }

# Desliga a aninhada, mostra erros da Ilha (sem o DING do Zorin, que reclama
# do ~/Desktop inexistente no XDG isolado) e sai com o resultado.
finish() {
    kill $SHELL_PID; wait $SHELL_PID 2>/dev/null
    echo "--- erros da Ilha:"
    grep -v '^DING:' "$LOG" | grep -E -A6 'JS ERROR|St-CRITICAL|ilha@|\[Ilha\]' || echo "nenhum"
    echo "=== $PASS ok, $FAIL falhas"
    [ "$FAIL" -eq 0 ]
    exit $?
}
