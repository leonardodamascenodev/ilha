#!/bin/bash
# Simula um evento do Claude Code passando pelo hook de verdade.
# Uso: tools/fake-claude.sh <Evento> [sessão] [cwd] [notification_type] [mensagem]
#   tools/fake-claude.sh UserPromptSubmit demo ~/projetos/api
#   tools/fake-claude.sh Notification demo ~/projetos/api permission_prompt "Claude needs your permission to use Bash"
#   tools/fake-claude.sh Stop demo
#   tools/fake-claude.sh SessionEnd demo
# Dica: use XDG_CACHE_HOME=... para não mexer no ~/.cache real.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
jq -n --arg e "${1:?evento}" --arg s "${2:-demo}" --arg c "${3:-$PWD}" \
      --arg t "${4:-}" --arg m "${5:-}" \
      '{hook_event_name: $e, session_id: $s, cwd: $c, notification_type: $t, message: $m}' |
    "$HERE/../hooks/ilha-hook.sh"
