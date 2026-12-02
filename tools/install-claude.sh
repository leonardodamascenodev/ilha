#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# Liga (ou desliga) a integração da Ilha com o Claude Code.
#
#   tools/install-claude.sh install          copia os hooks para ~/.local/share/ilha/hooks
#   tools/install-claude.sh install --dev    aponta para os hooks do repositório (desenvolvimento)
#   tools/install-claude.sh uninstall        tira só o que é da Ilha
#
# No ~/.claude/settings.json (ou $CLAUDE_CONFIG_DIR/settings.json):
#   - sempre faz um backup com data antes de mudar (settings.json.ilha-backup-AAAAMMDD-HHMMSS);
#   - mexe SÓ nas entradas que chamam ilha-hook.sh / ilha-statusline.sh, onde quer
#     que estejam; seus outros hooks e configurações ficam como estão;
#   - rodar de novo dá o mesmo resultado;
#   - se você já tem outra statusLine, ela é mantida (os limites do plano não
#     aparecem na Ilha). FORCE_STATUSLINE=1 troca pela da Ilha.
#   - uninstall com RESTORE_BACKUP=1 volta o backup mais recente (o atual também
#     ganha backup antes).
set -euo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
CLAUDE_DIR=${CLAUDE_CONFIG_DIR:-$HOME/.claude}
SETTINGS=$CLAUDE_DIR/settings.json
DATA_DIR=${XDG_DATA_HOME:-$HOME/.local/share}/ilha
CACHE_DIR=${XDG_CACHE_HOME:-$HOME/.cache}/ilha

# evento → timeout (s). PermissionRequest espera o seu clique na Ilha.
EVENTS='{"SessionStart":5,"UserPromptSubmit":5,"PreToolUse":5,"PostToolUse":5,
         "PostToolUseFailure":5,"PermissionRequest":600,"Notification":5,
         "Stop":5,"StopFailure":5,"SessionEnd":5}'

say() { printf '%s\n' "$*"; }
die() { printf 'erro: %s\n' "$*" >&2; exit 1; }

command -v jq >/dev/null || die "precisa do jq (sudo apt install jq)"

# Filtro jq: tira toda entrada da Ilha (hooks e statusLine).
JQ_STRIP='
def ilha_hook: (.command? // "" | tostring) | test("ilha-hook\\.sh");
def ilha_status: (.command? // "" | tostring) | test("ilha-statusline\\.sh");
(if (.hooks | type) == "object" then
    .hooks |= (with_entries(
        .value |= ((. // []) | map(
            if (.hooks | type) == "array" then .hooks |= map(select(ilha_hook | not)) else . end)
          | map(select((.hooks | type) != "array" or (.hooks | length) > 0))))
      | with_entries(select(.value | length > 0)))
    | if .hooks == {} then del(.hooks) else . end
 else . end)
| if (.statusLine | type) == "object" and (.statusLine | ilha_status) then del(.statusLine) else . end'

backup() {
    [[ -f $SETTINGS ]] || return 0
    local b
    b="$SETTINGS.ilha-backup-$(date +%Y%m%d-%H%M%S-%3N)"
    cp -p "$SETTINGS" "$b"
    say "backup: $b"
}

# Grava atomicamente, mantendo as permissões do arquivo original.
write_settings() { # conteúdo vem no stdin
    local tmp
    tmp=$(mktemp "$SETTINGS.XXXXXX")
    cat >"$tmp"
    # Só grava um objeto JSON (arquivo vazio passaria no `jq empty`).
    jq -e 'type == "object"' "$tmp" >/dev/null 2>&1 ||
        { rm -f "$tmp"; die "JSON gerado inválido; nada foi alterado"; }
    if [[ -f $SETTINGS ]]; then chmod --reference="$SETTINGS" "$tmp"; else chmod 600 "$tmp"; fi
    mv -f "$tmp" "$SETTINGS"
}

read_settings() {
    if [[ -f $SETTINGS ]]; then
        jq -e 'type == "object"' "$SETTINGS" >/dev/null 2>&1 ||
            die "$SETTINGS não é um JSON válido; corrija antes (nada foi alterado)"
        cat "$SETTINGS"
    else
        echo '{}'
    fi
}

quote() { # caminho → comando (com aspas só se precisar)
    if [[ $1 =~ [[:space:]] ]]; then printf '"%s"' "$1"; else printf '%s' "$1"; fi
}

do_install() {
    local dev=$1 hooks
    for t in busctl gdbus; do
        command -v $t >/dev/null || say "aviso: '$t' não encontrado; os pedidos de permissão não vão chegar na Ilha"
    done

    if [[ $dev == 1 ]]; then
        hooks=$REPO/hooks
        say "modo dev: os hooks apontam para $hooks (mudanças valem na hora)"
    else
        hooks=$DATA_DIR/hooks
        mkdir -p "$hooks"
        install -m 755 "$REPO/hooks/ilha-hook.sh" "$REPO/hooks/ilha-statusline.sh" "$hooks/"
        say "hooks copiados para $hooks"
    fi

    local current
    current=$(read_settings)
    mkdir -p "$CLAUDE_DIR"
    backup

    local other_status
    other_status=$(jq -r 'if (.statusLine | type) == "object"
        and ((.statusLine.command // "") | test("ilha-statusline\\.sh") | not)
        then .statusLine.command // "?" else "" end' <<<"$current")
    local set_status=1
    if [[ -n $other_status && ${FORCE_STATUSLINE:-0} != 1 ]]; then
        set_status=0
    fi

    local new
    new=$(jq --argjson events "$EVENTS" \
       --arg hook "$(quote "$hooks/ilha-hook.sh")" \
       --arg status "$(quote "$hooks/ilha-statusline.sh")" \
       --argjson set_status "$set_status" \
       "$JQ_STRIP"'
        | reduce ($events | to_entries[]) as $e (.;
            .hooks[$e.key] = ((.hooks[$e.key] // []) +
              [{hooks: [{type: "command", command: $hook, timeout: $e.value}]}]))
        | if $set_status == 1 then .statusLine = {type: "command", command: $status} else . end' \
       <<<"$current")
    printf '%s\n' "$new" | write_settings

    say "hooks da Ilha ligados em $SETTINGS (10 eventos)"
    if [[ $set_status == 1 ]]; then
        say "statusline: $hooks/ilha-statusline.sh (limites do plano na Ilha)"
    else
        say "statusline: mantive a sua ($other_status)."
        say "  Os limites do plano não vão aparecer na Ilha. Para trocar: FORCE_STATUSLINE=1"
    fi
    say "Pronto. Sessões novas do Claude Code já aparecem na Ilha."
}

do_uninstall() {
    if [[ -f $SETTINGS ]]; then
        local current
        current=$(read_settings)
        backup
        if [[ ${RESTORE_BACKUP:-0} == 1 ]]; then
            local backups latest
            # O mais recente ANTES do que acabamos de criar.
            mapfile -t backups < <(find "$CLAUDE_DIR" -maxdepth 1 -name 'settings.json.ilha-backup-*' \
                -printf '%f\n' | sort)
            (( ${#backups[@]} >= 2 )) || die "nenhum backup anterior encontrado"
            latest=${backups[-2]}
            cp -p "$CLAUDE_DIR/$latest" "$SETTINGS"
            say "restaurado: $latest"
        else
            local new
            new=$(jq "$JQ_STRIP" <<<"$current")
            printf '%s\n' "$new" | write_settings
            say "entradas da Ilha removidas de $SETTINGS (o resto ficou como estava)"
        fi
    fi
    rm -rf "$DATA_DIR/hooks"
    rmdir "$DATA_DIR" 2>/dev/null || true
    rm -rf "$CACHE_DIR/claude"
    rmdir "$CACHE_DIR" 2>/dev/null || true
    say "hooks e cache da Ilha removidos. Backups ficam em $CLAUDE_DIR/settings.json.ilha-backup-*"
}

case ${1:-} in
install) do_install "$([[ ${2:-} == --dev ]] && echo 1 || echo 0)" ;;
uninstall) do_uninstall ;;
*) die "uso: $0 install [--dev] | uninstall" ;;
esac
