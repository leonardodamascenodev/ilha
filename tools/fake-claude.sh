#!/bin/bash
# Simula um evento do Claude Code passando pelo hook de verdade.
#
# Uso: tools/fake-claude.sh <Evento> [sessão] [cwd] [notification_type] [mensagem] [opções]
#   opções: --tool NOME  --input JSON  --prompt TEXTO  --suggest JSON  --transcript ARQ
#
#   tools/fake-claude.sh UserPromptSubmit demo ~/projetos/api --prompt "arruma o login"
#   tools/fake-claude.sh PreToolUse demo ~/projetos/api --tool Edit --input '{"file_path":"/x/app.js"}'
#   tools/fake-claude.sh PostToolUse demo ~/projetos/api --tool Bash --input '{"command":"npm test"}'
#   tools/fake-claude.sh Notification demo ~/projetos/api permission_prompt "Claude needs your permission"
#   tools/fake-claude.sh Stop demo
#   tools/fake-claude.sh SessionEnd demo
#
# PermissionRequest fica esperando a resposta da Ilha (como o hook real) e
# imprime a decisão — ou nada, se o diálogo do terminal for decidir:
#   tools/fake-claude.sh PermissionRequest demo ~/projetos/api --tool Bash \
#       --input '{"command":"npm test"}' \
#       --suggest '[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm test"}],"behavior":"allow","destination":"localSettings"}]'
#
# Dica: use XDG_CACHE_HOME=... para não mexer no ~/.cache real. Para falar
# com a Ilha da shell aninhada, rode dentro do dbus-run-session dela.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)

event=${1:?evento}; shift
sid=demo; cwd=$PWD; ntype=; message=
tool=; input='{}'; prompt=; suggest=null; transcript=
[[ $# -gt 0 && $1 != --* ]] && { sid=$1; shift; }
[[ $# -gt 0 && $1 != --* ]] && { cwd=$1; shift; }
[[ $# -gt 0 && $1 != --* ]] && { ntype=$1; shift; }
[[ $# -gt 0 && $1 != --* ]] && { message=$1; shift; }
while [[ $# -gt 0 ]]; do
    case $1 in
    --tool) tool=$2 ;;
    --input) input=$2 ;;
    --prompt) prompt=$2 ;;
    --suggest) suggest=$2 ;;
    --transcript) transcript=$2 ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
    esac
    shift 2
done

jq -n --arg e "$event" --arg s "$sid" --arg c "$cwd" --arg t "$ntype" --arg m "$message" \
      --arg tool "$tool" --argjson input "$input" --arg prompt "$prompt" \
      --argjson suggest "$suggest" --arg transcript "$transcript" \
      '{hook_event_name: $e, session_id: $s, cwd: $c, notification_type: $t, message: $m,
        prompt: $prompt, transcript_path: $transcript}
       + (if $tool != "" then {tool_name: $tool, tool_input: $input} else {} end)
       + (if $suggest != null then {permission_suggestions: $suggest} else {} end)' |
    "$HERE/../hooks/ilha-hook.sh"
