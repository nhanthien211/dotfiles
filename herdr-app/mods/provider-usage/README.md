# Provider usage

Claude, Codex and OpenCode usage in the top-right of the tmux bar: one segment
per provider running in the **active space** (any tab or pane, counted once).
The bar shows the provider's logo and its 5h window with the reset countdown;
the card shows all three windows, plans, sources and freshness.

```
… 2 OpenCode    [Claude] 5h ▰▰▰▱ 42% · 2h 10m │ [Codex] 5h ▰▱▱▱ 12% · 3h 20m │ [OpenCode] 5h ▰▱▱▱ 20% · 58m
```

Each provider segment is icon → `5h` label → 30px usage bar → percentage →
`·` → time, matching the usage-limits bar style. Every element in the segment
is 6px apart; providers are 10px apart around the 1px divider.

- bar: 30×4, `border` track, rounded fill, a 1px tick at the window's elapsed time;
- text: `42% · 2h 10m`, with a space either side of the dot;
- levels: green below 70%, yellow from 70%, red from 90%.

The icon keeps its own colors (Claude orange, Codex's gradient knot, OpenCode
white on dark or black on light).

## Where it sits

The mod is `place: "none"` and the layout puts it at the right end of the
44px top bar. In `layouts/tmux.json` the old `tabs` block becomes:

```json
{
  "id": "topbar",
  "type": "row",
  "size": { "px": 44 },
  "window_drag": true,
  "background": "background",
  "children": [
    {
      "id": "tabs",
      "type": "block",
      "size": { "weight": 1 },
      "content": { "mod": "tmux-bar", "props": { "reserveLeft": 580 } }
    },
    {
      "id": "usage",
      "type": "block",
      "size": { "px": 580 },
      "content": { "mod": "provider-usage" }
    }
  ]
}
```

`tmux-bar`'s `reserveLeft` keeps the tab group centred on the whole window:
it adds a matching spacer on the left, clamped so a narrow window still has
room for tabs. Both blocks use `t.background`, so the bar reads as one strip.

The root column and the `topbar` row both set `"resizable": false`. That stops
a drag on the bar's bottom edge from changing its height, and a drag between
the tabs and the usage block from changing their widths. Dragging empty bar
space still moves the window (`window_drag: true`). The `body` row stays
resizable, so the sidebar boundary can still be dragged; add
`"resizable": false` there too to stop that.

## Data

| Provider | Source | Notes |
|---|---|---|
| Claude | `~/.cache/herdr-provider-usage/claude.json`, written by `helpers/claude-statusline.sh` | Claude Code reports `rate_limits.five_hour` and `seven_day` to its status line. The helper saves them; it also reads `~/.cache/over9k/usage/claude.json` if that exists. |
| Codex | newest `~/.codex/sessions/**/*.jsonl`, last `rate_limits` line | Windows are classified by `window_minutes` (300 = 5h, 10080 = 7d), not by `primary`/`secondary`. |
| OpenCode | `GET https://opencode.ai/inference/go/v1/usage` | OpenCode v2 keeps credentials in `~/.local/share/opencode/opencode.db`: the mod reads its `credential` table and uses the **Console** credential (`integration_id: "opencode"`), which the Go usage endpoint accepts; then the Go-specific key. Falls back to `opencode api credential.list`, v1 `auth.json`, `OPENCODE_API_KEY`, the local usage route, then `opencode stats --json`. |

Read-only: the view reads those files and the v2 credential table, runs
`sh`/`ls`/`stat`/`grep` for the Codex log, and `opencode` for its fallbacks.
The only network call is the OpenCode usage endpoint. The key is kept in
memory and never rendered.

## Claude setup

Claude Code only exposes its plan limits to a status line. With Claude
installed, add this to `~/.claude/settings.json`:

```json
"statusLine": {
  "type": "command",
  "command": "~/.config/herdr-app/mods/provider-usage/helpers/claude-statusline.sh"
}
```

The helper writes the cache and prints a compact `model 5h NN%  7d NN%` line.
To keep an existing status line, save its command in
`~/.cache/herdr-provider-usage/statusline-prev`; the helper runs it and prints
its output instead.

Until Claude runs once with the helper, the Claude segment shows a dim `—`.

## OpenCode key

OpenCode **v2** no longer treats `~/.local/share/opencode/auth.json` as the
live source. The credentials are in its SQLite database
(`~/.local/share/opencode/opencode.db`), so the mod reads:

```sh
sqlite3 -json ~/.local/share/opencode/opencode.db \
  "select integration_id, active, value from credential;"
```

The entry with `integration_id = "opencode"` (label **OpenCode Console**) is
the workspace key the Go usage endpoint accepts; `opencode-go` is the older
Go-specific key and can be expired while the Console key still works. If the
database is elsewhere, the mod falls back to `opencode api credential.list`.
On this machine the `auth.json` key is expired but the v2 Console credential
returns live numbers.

The fallback order is: v2 Console credential, v2 Go credential, v1
`auth.json`, `OPENCODE_API_KEY`, the local server's usage route, then
`opencode stats --json` for local tokens/cost. If no source works, the bar
shows the reason and the card shows the fallback stats.

## Behaviour

- Providers are scoped to the active space; two Codex tabs count as one
  Codex segment. Switching space recomputes the set immediately.
- The bar shows one line per provider: its logo, a `5h` label, a 30px usage
  bar, the percent and the time to reset (`42% · 2h 10m`). A provider with no
  5h window shows its shortest window instead with `wk`/`mo` labels. The card
  always shows all three.
- The bar refreshes every 30s while the window is visible and immediately when
  a provider appears or leaves the space.
- A limit whose reset time has passed reads 0%.
- Color: green below 70%, yellow from 70%, red from 90% (`ansi2`, `ansi3`,
  `ansi1`), so it follows the theme.
- Click or right-click a segment: a 340px popup at the pointer with every
  limit as a bar, plan, source, freshness, errors and a Refresh action.
  Esc or a click outside closes it. The palette's **Provider usage** entry
  opens the same card as an overlay (`mod.open`).
- A provider with no usable source shows the reason in the bar (`key expired`,
  `no key`) or a dim `—` for a provider that has not run yet.
- No provider in the space: a dim `—` in the reserved area.

## Check

```sh
herdr-app check ~/.config/herdr-app/mods/provider-usage
herdr-app check ~/.config/herdr-app/mods/tmux-bar
```

## Files

```
mods/provider-usage/
  main.js                     the view; init, refresh and popup opening
  mod.json                    place, palette entry, overlay size
  lib/
    mod.js                    MOD folder name
    format.js                 time, percent, colors, labels, errors
    active.js                 providers running in the active space
    data.js                   Claude, Codex and OpenCode adapters
  ui/
    bar.js                    the top-bar strip
    card.js                   the click card
  helpers/
    claude-statusline.sh      optional Claude Code status-line bridge
  icons/
    claude.svg
    codex.svg
    opencode-white.svg
    opencode-black.svg
  RECIPE.md                   build-from-scratch brief
  preview.png
  README.md
  LICENSES.md
  LICENSE-LobeHub.txt
```
