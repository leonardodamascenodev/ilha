#!/bin/bash
# Teste de ponta a ponta das notificações (e da bateria) na Ilha.
#
# Na aninhada isolada de tools/nested-lib.sh, manda notificações de verdade
# com notify-send (pelo daemon de notificações da própria shell) e confere:
# aviso na pílula no lugar do banner, críticas com banner do GNOME, clique,
# ações, ×, transitórias, atualização, Não Perturbe, opção e disable().
#
# Uso: make notification-test
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/nested-lib.sh"

notif() { helper Notif | jq -r "$1"; }
nclick() { [[ $(helper NotifClick sii "$1" "${2:-0}" "${3:-0}") == true ]]; }
# Espera o banner do GNOME sumir. Obs.: sem mouse na aninhada o GNOME acha que
# o usuário está ausente e não fecha banners sozinho; feche pelo × da Ilha.
no_banner() {
    for _ in $(seq 100); do
        [[ $(notif .banner) == null ]] && return 0
        sleep 0.1
    done
    return 1
}
# Índice da notificação com esse título na lista da Ilha.
index_of() { notif "[.list[].title] | index(\"$1\")"; }
in_list() { [[ $(index_of "$1") != null ]]; }
not_in_list() { ! in_list "$1"; }
# notify-send em segundo plano (para --wait/--action); saída em $T/ns.$1
bg_notify() {
    local name=$1; shift
    notify-send "$@" >"$T/ns.$name" &
    eval "NS_$name=$!"
}
exited() { # nome, segundos
    local pid; eval "pid=\$NS_$1"
    for _ in $(seq $(($2 * 10))); do
        kill -0 "$pid" 2>/dev/null || return 0
        sleep 0.1
    done
    return 1
}

echo "Banner substituído pela Ilha:"
check "override instalado" eq "$(notif .injected)" true
notify-send -a Chat "Ana" "Bora almoçar?"
sleep 0.5
check "aparece na lista" eq "$(notif '.list[0].title')" "Ana"
check "aviso na pílula" eq "$(notif .compactToast)" "Ana"
check "sem banner do GNOME" eq "$(notif .banner)" null
sleep 5.2
check "aviso some depois de ~5 s" eq "$(notif .toast)" null
check "continua na lista" in_list "Ana"

echo "Crítica: banner do GNOME também:"
notify-send -u critical "Bateria fraca" "5% restante"
sleep 0.5
check "banner do GNOME aparece" eq "$(notif .banner)" "Bateria fraca"
check "aviso na pílula também" eq "$(notif .toast)" "Bateria fraca"
helper Expand >/dev/null
sleep 0.6
nclick close "$(index_of "Bateria fraca")"
sleep 0.3
check "× dispensa (some da lista)" not_in_list "Bateria fraca"
check "e o banner crítico some junto" no_banner

echo "Ações e clique (como no banner):"
bg_notify act -A reply=Responder -A read="Marcar como lida" "Bia" "Oi, tudo bem?"
sleep 0.8
i=$(index_of "Bia")
check "botões de ação na Ilha" eq "$(notif ".rows[$i].actions | join(\",\")")" "Responder,Marcar como lida"
check "clique em Responder" nclick action "$i" 0
check "o app recebe a ação (notify-send sai)" exited act 3
check "  ação = reply" eq "$(cat "$T/ns.act")" reply

bg_notify def -A default=Abrir "Caio" "Clique em mim"
sleep 0.8
i=$(index_of "Caio")
check "ação default não vira botão" eq "$(notif ".rows[$i].actions | length")" 0
check "clique na notificação" nclick row "$i"
check "o app recebe a ação padrão" exited def 3
check "  ação = default" eq "$(cat "$T/ns.def")" default
check "  e ela sai da lista" not_in_list "Caio"

bg_notify dis -w "Duda" "Dispensa"
sleep 0.8
check "× na notificação" nclick close "$(index_of "Duda")"
check "o app sabe que fechou (notify-send sai)" exited dis 3
check "  some da lista" not_in_list "Duda"

echo "Conteúdo:"
notify-send "Eva" "<b>negrito</b> &amp; tal"
sleep 0.5
check "markup vira texto" eq "$(notif ".rows[$(index_of "Eva")].body")" "negrito & tal"
id=$(notify-send -p "Fil" "versão 1")
sleep 0.5
no_banner
notify-send -r "$id" "Fil" "versão 2"
sleep 0.5
check "atualização: sem banner do GNOME" eq "$(notif .banner)" null
check "atualização: avisa de novo na pílula" eq "$(notif .toast)" "Fil"
check "atualização: uma só na lista" eq "$(notif '[.list[] | select(.title == "Fil")] | length')" 1
check "atualização: corpo novo" eq "$(notif ".rows[$(index_of "Fil")].body")" "versão 2"
notify-send "Gabi" "mais uma"
sleep 0.5
check "mostra 3 e conta o resto" eq "$(notif '.rows | length')" 3
check "  \"+N no calendário\"" contains "$(notif .more)" "no calendário"

notify-send -e "Temp" "transitória"
sleep 0.5
check "transitória aparece" in_list "Temp"
sleep 5.2
check "transitória some depois do aviso" not_in_list "Temp"

echo "Não Perturbe:"
gsettings set org.gnome.desktop.notifications show-banners false
notify-send "Gil" "silêncio"
sleep 0.5
check "sem aviso na pílula" eq "$(notif .toast)" null
check "sem banner do GNOME" eq "$(notif .banner)" null
check "mas está na lista" in_list "Gil"
gsettings set org.gnome.desktop.notifications show-banners true

echo "Opção desligada:"
ilha_gsettings notifications-replace-banners false
sleep 0.3
check "override removido" eq "$(notif .injected)" false
notify-send "Hugo" "banner normal"
sleep 0.5
check "banner do GNOME volta" eq "$(notif .banner)" "Hugo"
check "sem aviso na pílula" eq "$(notif .toast)" null
ilha_gsettings notifications-replace-banners true
sleep 0.3
check "religar instala de novo" eq "$(notif .injected)" true
# Sem mouse na aninhada o GNOME não conta o tempo do banner: fecha pelo ×.
nclick close "$(index_of "Hugo")"
check "fechar na Ilha tira o banner do GNOME" no_banner

echo "disable():"
gnome-extensions disable $UUID
sleep 1
check "MessageTray restaurado" eq "$(notif .injected)" false
notify-send "Ivo" "sem Ilha"
sleep 0.5
check "banner do GNOME normal" eq "$(notif .banner)" "Ivo"
gnome-extensions enable $UUID
sleep 1
check "re-enable intercepta de novo" eq "$(notif .injected)" true

echo "Bateria:"
if upower -i "$(upower -e | grep -m1 BAT)" >/dev/null 2>&1; then
    check "porcentagem no cabeçalho" test -n "$(notif '.battery // empty' | grep -E '^([0-9]+%|Carregada)$')"
else
    check "sem bateria: nada no cabeçalho" eq "$(notif .battery)" null
fi

finish
