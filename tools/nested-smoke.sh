#!/bin/bash
# Teste de fumaça numa GNOME Shell aninhada ISOLADA (ver nested-lib.sh):
# liga/desliga/religa a Ilha várias vezes, liga e desliga cada seção pelas
# preferências (remontagem) e confere que nada vaza nem dá erro.
# Uso: make smoke
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/nested-lib.sh"

info_state() { gnome-extensions info $UUID | grep -oE 'ACTIVE|INACTIVE|ERROR|OUT OF DATE' | head -1; }
banners_ok() { [[ $(helper Notif | jq -r '.injected') == "$1" ]]; }
island_count() { helper Islands; }

echo "liga/desliga"
check "ativa após o enable" eq "$(info_state)" ACTIVE
for i in 1 2 3; do
    gnome-extensions disable $UUID; sleep 1
    check "desligada (ciclo $i)" eq "$(info_state)" INACTIVE
    check "override dos banners removido (ciclo $i)" banners_ok false
    check "nenhuma Ilha no stage (ciclo $i)" eq "$(island_count)" 0
    gnome-extensions enable $UUID; sleep 1.5
    check "religada (ciclo $i)" eq "$(info_state)" ACTIVE
    check "uma Ilha só (ciclo $i)" eq "$(island_count)" 1
done

echo "seções pelas preferências"
for key in show-media show-claude show-notifications show-battery move-clock; do
    ilha_gsettings $key false; sleep 1
    check "$key=false: continua ativa" eq "$(info_state)" ACTIVE
    check "$key=false: uma Ilha só" eq "$(island_count)" 1
    ilha_gsettings $key true; sleep 1
    check "$key=true: uma Ilha só" eq "$(island_count)" 1
done
ilha_gsettings show-notifications false; sleep 1
check "notificações desligadas → banners do GNOME de volta" banners_ok false
ilha_gsettings show-notifications true; sleep 1
check "notificações religadas → banners na Ilha" banners_ok true

ilha_gsettings move-clock false; sleep 1
check "move-clock=false → relógio no centro" eq "$(helper Clock)" center
ilha_gsettings move-clock true; sleep 1
check "move-clock=true → relógio à direita" eq "$(helper Clock)" right
gnome-extensions disable $UUID; sleep 1
check "disable → relógio volta ao centro" eq "$(helper Clock)" center
gnome-extensions enable $UUID; sleep 1.5

ilha_gsettings show-claude false; sleep 1
check "Claude desligado → sem objeto no D-Bus" \
    eq "$(busctl --user introspect "$OWNER" /io/github/leonardodamascenodev/Ilha 2>/dev/null | grep -c RequestPermission)" 0
ilha_gsettings show-claude true; sleep 1
check "Claude religado → RequestPermission no D-Bus" \
    eq "$(busctl --user introspect "$OWNER" /io/github/leonardodamascenodev/Ilha 2>/dev/null | grep -c RequestPermission)" 1

finish
