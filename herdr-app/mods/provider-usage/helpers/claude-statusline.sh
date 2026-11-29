#!/bin/sh
# provider-usage: save Claude Code's rate limits for the Herdr mod, then print
# a status line. Claude Code runs a statusLine command after every turn and
# pipes it the session JSON on stdin; this is the only local place its 5h and
# 7d windows are reported.
#
# Install (once, with Claude Code installed): point ~/.claude/settings.json at
# this file, for example
#
#   "statusLine": { "type": "command", "command": "/path/to/claude-statusline.sh" }
#
# To keep an existing status line, save its command in
# ~/.cache/herdr-provider-usage/statusline-prev first; this script runs it and
# prints its output instead of the compact fallback.
#
# It never calls the network and reads nothing but stdin.

set -eu

dir="$HOME/.cache/herdr-provider-usage"
mkdir -p "$dir"
input=$(cat)

printf '%s' "$input" | jq -c '{
  at: (now * 1000 | floor),
  five_hour: .rate_limits.five_hour,
  seven_day: .rate_limits.seven_day,
  seven_day_opus: .rate_limits.seven_day_opus,
  seven_day_sonnet: .rate_limits.seven_day_sonnet,
  spend_limit: .rate_limits.spend_limit
}' > "$dir/claude.json.tmp" 2>/dev/null && mv "$dir/claude.json.tmp" "$dir/claude.json"

# Keep the person's own status line when they saved one.
prev="$dir/statusline-prev"
if [ -s "$prev" ]; then
  printf '%s' "$input" | sh -c "$(cat "$prev")"
  exit 0
fi

# A compact fallback so replacing the status line is not a loss.
five=$(printf '%s' "$input" | jq -r '.rate_limits.five_hour.used_percentage // empty')
seven=$(printf '%s' "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty')
model=$(printf '%s' "$input" | jq -r '.model.display_name // empty')
[ -n "$five$seven$model" ] || exit 0
[ -n "$model" ] && printf '%s  ' "$model"
[ -n "$five" ] && printf '5h %s%%' "$five"
[ -n "$seven" ] && printf '  7d %s%%' "$seven"
printf '\n'
