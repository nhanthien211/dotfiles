# Provider usage

Claude, Codex, Antigravity and OpenCode usage in the tmux sidebar (`Usage`
pane): one row per provider running in the active space (any tab or pane,
counted once), showing the provider's own logo, its name, plan tag, the top
limit's percent and time to reset, and a chevron. Clicking a row expands its
detail inline (every limit as a labeled bar row, plus error/notes) and clicking
again collapses it — no popup.

![Provider usage](preview.png)

## What you see

The mod is the last block of the tmux sidebar (replacing `tmux-commands` there,
not removing that mod), with a centered `Usage` telescope badge. When the
sidebar is narrow (`width < 160`), the badge collapses to `U` and the side
insets drop to 0. The pane is a vertical list of 28 px provider rows, each one
line when collapsed. A provider with several tabs or panes in the space still
appears once.

### Collapsed row

Left to right:

- **Identity** — a fixed 106 px group: 13 px full-color brand icon (`claude`,
  `codex`, `antigravity`, and OpenCode's white mark on dark / black on light
  via `settings().dark`), provider name at 13.5 px `t.foreground` (truncated),
  and the plan tag (`Go`, `Plus`, `Pro`, `Free`, …) at 9.5 px `t.accent` on a
  rounded `t.raised` pill.
- **Spacer** — `flex_1()` fills the remaining space between the identity/plan
  tag and the right-side group.
- **Percent** — the top limit's percentage (5h when present, otherwise the
  first limit) in `colorFor(percent)`. With no limit it shows the provider's
  short error (e.g. `key expired`, `no key`) in `t.ansi1`, or a dim `—`.
- **Reset** — a fixed 46 px right-aligned slot at 11 px `t.dim`; `2h 10m`,
  `limit hit`, or `—`. Time format: `<1m`, `12m`, `2h 10m`, `3d 4h`. Empty
  when there is no limit.
- **Chevron** — 8 px box, 9 px `chevron-right.svg` (dim), slides to
  `chevron-down.svg` when expanded.

There is **no usage bar** in the collapsed row. Colors: `<70` `t.ansi2`,
`70–89` `t.ansi3`, `≥90` `t.ansi1`.

### Expanded row

Clicking the row toggles it open. The header keeps the identity (icon, name,
plan tag) and spacer, swaps the right group for the down chevron, and adds one
24 px row per limit underneath:

```
[label 78] [flex bar 4px + pace tick] [percent 34, right] [reset 46, right]
```

- Label in 12 px `t.muted`: `5-hour`, `Weekly`, `Monthly`, `Weekly · Opus`,
  `Weekly · Sonnet`, `Spend limit`, or an Antigravity variant such as
  `others 5h`.
- Bar is 4 px high, rounded 2, track `t.border`, fill in `colorFor(percent)`
  at the limit's percentage width. A 1 px `t.foreground` tick at 75% opacity,
  running from -2 to +6 px, marks the elapsed share of the window for 5h and
  weekly windows (monthly has no fixed length so no tick).
- Percent 12 px in its level color; reset 11 px `t.dim`, right-aligned, showing
  `limit hit` when rate-limited with no reset time.
- Below the rows, any error (`t.ansi1`), note, or info line at 10 px `t.dim`
  (e.g. `Local 7d: 12.3M in · …` from OpenCode stats).

Rows are separated by a 1 px `t.border` top border on every row after the
first. The root is `pt(8)`, with the standard telescope border
(left/right/bottom) and an inline refresh button (`refresh.svg`, 18×16) on the
top border at the right when not collapsed. The optional `bg` prop picks the
surface colour (default `chrome`; `ADE` passes `background`), painted on
the inner pane so the 8 px top padding above the border stays transparent.
Optional `radius` (ADE passes `8`) rounds the pane: the square frame is
replaced by a rounded border in an absolute layer behind the content and the
inline top-border segments are suppressed; the refresh button already carries
a surface background so it masks the continuous border behind it.

## How it behaves

- The provider set is the active space's panes, across every tab. Two OpenCode
  panes are one OpenCode segment. Switching space recomputes immediately.
- Refresh every 30 s while `window()?.visible`; pause while hidden. The top
  border button refreshes all active providers immediately with a 30 s
  cooldown and spins while loading.
- A limit whose `resetsAt` is in the past reads 0% and loses its countdown.
- Clicking a row toggles its inline detail underneath; clicking again collapses
  it. No popup is opened.
- Claude and Codex are not installed on every machine; their rows only appear
  when a pane in the active space runs them.
- A provider with no data shows the reason at the right: a red short error
  (`key expired`, `no key`) or a dim `—`, and the full error/note in the
  expanded detail.
- OpenCode: live data comes from the Go usage endpoint; on failure the local
  OpenCode server route is tried, then on a deep refresh `opencode stats
  --json --days 7` supplies local 7-day tokens/cost in the detail line.

## Built from

`mod.json`:

```json
{
  "place": "none",
  "size": 30,
  "overlay": { "width": 360, "height": 300 },
  "palette": [
    {
      "title": "Provider usage",
      "command": "mod.open",
      "args": { "name": "provider-usage" },
      "words": "claude codex opencode limits"
    }
  ]
}
```

Files:

```
main.js                 View: init, load/refresh, toggle expanded rows, render
lib/mod.js              MOD = "provider-usage"
lib/format.js           NAMES, left, ago, count, colorFor, windowLabel,
                        planName, live, sourceLine, errorText, elapsedPart, ms, pct
lib/active.js           ORDER, providerOf, detectActive
lib/data.js             readClaude, readCodex, readAntigravity, readOpenCode,
                        readAll, key lookup
ui/bar.js               pane(), providerItem(), providerRow(), limitRow(),
                        limitBar(), iconFor(), planTag(), chevron(), refreshButton()
ui/card.js              detail() — error/note/info lines under an expanded row
helpers/claude-usage.sh      Claude CLI usage probe
helpers/claude-statusline.sh status-line cache writer/fallback
helpers/codex-limits.sh      Codex app-server probe
helpers/agy-limits.sh        Antigravity (agy /usage + tier) probe
helpers/opencode*.sh         OpenCode credential/usage probes
icons/claude.svg, codex.svg, opencode-white.svg, opencode-black.svg,
      refresh.svg (plus antigravity.svg from workspace-chrome/icons)
```

Herdr and GPUI imports: `View, div, image, svg`; `h_flex, v_flex`;
`checking, layout, theme, window` in `main.js`; `appHome, exec, home,
readTextFile` in `data.js`; `panes, spaces` in `active.js`; `settings` in
`bar.js`.

Data sources (all read-only):

- **Claude** — `helpers/claude-usage.sh` (Claude CLI control-protocol
  `get_usage`) first; falls back to `~/.cache/herdr-provider-usage/claude.json`
  or `~/.cache/over9k/usage/claude.json`, written by
  `helpers/claude-statusline.sh` from Claude Code's status-line stdin
  (`five_hour`, `seven_day`, optional `seven_day_opus`, `seven_day_sonnet`,
  `spend_limit`).
- **Codex** — `helpers/codex-limits.sh` (app-server rate limits) first; falls
  back to the newest `${CODEX_HOME:-$HOME/.codex}/sessions/*/*/*/*.jsonl`,
  last `rate_limits` line, classified by `window_minutes` (300 = 5h,
  10080 = 7d).
- **Antigravity** — `helpers/agy-limits.sh tier` (`agy` /usage plus plan tier);
  maps `remaining_fraction` to used percent and sorts `gemini-5h`,
  `gemini-weekly`, `3p-5h`, `3p-weekly`.
- **OpenCode** — `GET https://opencode.ai/zen/go/v1/usage` (fallback
  `https://opencode.ai/inference/go/v1/usage`) with `Authorization: Bearer`
  from the v2 credential table in `~/.local/share/opencode/opencode.db`.

  ```sh
  sqlite3 -json ~/.local/share/opencode/opencode.db \
    "select integration_id, active, value from credential;"
  ```

  Prefer `integration_id = "opencode"` (Console key), then `opencode-go`;
  fall back to `opencode api credential.list`, v1 `auth.json`,
  `OPENCODE_API_KEY`, the OpenCode server `api experimental.usage.limits`
  route, then `opencode stats --json --days 7` on a deep refresh.

Every external step is capped: `race(promise, cx, ms, label)` uses `cx.sleep`.
`data.js` never writes files and never renders the key.

Art: Claude, Codex and OpenCode are full-color brand marks; see `LICENSES.md`
and `LICENSE-LobeHub.txt`.

## Watch out

- Collapsed rows have no bar: the identity block is fixed (`ID_W = 106`), then
  `flex_1()`, then percent, right-aligned reset (`TIME_W = 46`) and the chevron.
  Do not put a bar back in the collapsed row.
- Expanded rows and collapsed headers share the same `providerRow`; the open
  branch only appends a spacer and a down chevron.
- `limitBar` uses `absolute()` inside a `relative()` parent; keep the height at
  4 px and the tick's `top(-2).h(8)` or it will clip.
- `main.js` guards side effects with `checking()`, polls only while the window
  is visible, and uses `cx.timer.every`, never `setTimeout`.
- The narrow-sidebar collapse threshold is `sidebar.size.px < 160`; it switches
  the badge from `Usage` to `U` and zeroes the border insets.
- Claude needs the status-line bridge or CLI helper. Do not overwrite
  `~/.claude/settings.json` in code; the README shows the setup.
- OpenCode v2 credentials live in SQLite, in WAL mode; a read-only query is
  enough. A 401 clears nothing in code — candidates are re-read each load.
- Icons keep their own colors, so a light theme needs the black OpenCode mark.
  The white/black choice is `settings().dark === false`.
- The mod reads files outside its folder and runs `sqlite3`, `sh`, `ls`,
  `stat`, `grep`, `opencode`, and `fetch` to `opencode.ai`. It never writes
  files and never renders the key.
- Cross-platform follow-up is still open: `helpers/*.sh` assume POSIX shells
  and paths (`~/.cache`, `~/.local/share`, `~/.codex`); a Windows port should
  branch on `window()?.platform`. Keep the `checking()` guards and the 30 s
  visible-window poll.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/provider-usage` passes.
- With an OpenCode pane in the active space, the collapsed row shows the
  OpenCode mark, `OpenCode`, the `Go` tag, a spacer, `N%`, reset time, and a
  right chevron — no bar. Percentage is green below 70, yellow from 70, red
  from 90.
- Clicking the row expands aligned limit rows (label, bar + tick, percent,
  reset); clicking again collapses it.
- Two OpenCode panes in one space still show one row; switching space changes
  the set.
- The refresh button on the top border reloads with a cooldown and spinner.
- No provider in the space leaves the dim "No agent is running in space"
  message, and no errors in `herdr-app status`.
