#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# ilha-statusline.sh — statusline do Claude Code que também alimenta a Ilha.
#
# O Claude Code roda este comando a cada atualização da statusline, com um
# JSON no stdin (modelo, contexto, rate_limits…). Ele:
#   1. grava os limites do plano (janela de 5 h e semanal) em
#      ~/.cache/ilha/claude/limits.json — só quando mudam, e de forma atômica;
#   2. imprime uma statusline simples:  Opus 4.5 · ctx 23% · 5h 12% · 7d 40%
#
# rate_limits só existe nos planos Pro/Max, e só depois da primeira resposta
# da API na sessão. Nada de token OAuth ou endpoint de uso: só o que o
# próprio Claude Code passa aqui.

set -u
umask 077
DIR="${XDG_CACHE_HOME:-$HOME/.cache}/ilha/claude"
FILE="$DIR/limits.json"

input=$(cat)
command -v jq >/dev/null || { echo 'Claude'; exit 0; }

limits=$(jq -c '
    def win: objects | select(.used_percentage | type == "number")
             | {used: .used_percentage, resets_at: (.resets_at // null)};
    (.rate_limits // {}) as $r
    | {five_hour: ($r.five_hour | win // null), seven_day: ($r.seven_day | win // null)}
    | select(.five_hour != null or .seven_day != null)' <<<"$input" 2>/dev/null)

if [[ -n $limits ]] && [[ $(cat "$FILE" 2>/dev/null) != "$limits" ]]; then
    mkdir -p "$DIR" 2>/dev/null &&
        printf '%s\n' "$limits" >"$FILE.$$.tmp" 2>/dev/null &&
        mv -f "$FILE.$$.tmp" "$FILE" 2>/dev/null
    rm -f "$FILE.$$.tmp" 2>/dev/null
fi

jq -r '
    def pct: if type == "number" then "\(. | round)%" else empty end;
    [(.model.display_name // "Claude"),
     (.context_window.used_percentage | pct | "ctx \(.)"),
     (.rate_limits.five_hour.used_percentage | pct | "5h \(.)"),
     (.rate_limits.seven_day.used_percentage | pct | "7d \(.)")]
    | join(" · ")' <<<"$input" 2>/dev/null || echo 'Claude'
exit 0
