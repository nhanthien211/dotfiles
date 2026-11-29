# Provider usage

Claude, Codex and OpenCode usage in the top-right of the tmux bar. One segment
per provider running in the active space (any tab or pane, counted once),
showing the provider's own logo, a `5h` label, a 30×4 usage bar with a pace
tick, and `42% · 2h 10m`. Click or right-click a segment for a card with all
three windows, plans, sources and a Refresh action.

![Provider usage](preview.png)

## What you see

The mod is a 44 px block at the right end of the existing tmux top bar. It is
right-aligned inside a block up to 580 px wide; the tmux tab bar shrinks that
block when the tabs need room. The bar's background is `t.background` and the
text is 11.8 px `t.muted`. A provider with several tabs or panes in the space
still appears once.

Each provider segment, left to right:

- **Icon** — 13 px, full brand color: `icons/claude.svg` (`#D97757`),
  `icons/codex.svg` (blue gradient knot), `icons/opencode-white.svg` on dark
  or `icons/opencode-black.svg` on light. Chosen from `settings().dark`.
- **Label** — `5h` in 10.5 px `t.dim`; `wk` for a weekly fallback, `mo` for a
  monthly fallback.
- **Bar** — 30 px wide, 4 px high, rounded 2, track `t.border`. The fill is
  `colorFor(percent)` and its width is `Math.round(30 × percent / 100)` px, so
  a 1% reading can round to 0 px. A 1 px `t.foreground` tick at 75% opacity,
  running from -2 to +6 px, marks how much of the window's time has passed.
  It is drawn for 5h and weekly; monthly has no fixed length.
- **Text** — `42% · 2h 10m` in the level color, `whitespace_nowrap`. The time
  only appears when `resetsAt` exists. Time format: `<1m`, `12m`, `2h 10m`,
  `3d 4h`.
- **Gap** — 6 px between every element: icon, label, bar, percentage, dot and time. Providers are 10 px apart around the 1 px divider.

Providers are separated by a 1 px × 14 px `t.border` divider; the root has
12 px side padding, 10 px gaps and `overflow_hidden`. Color thresholds:
`<70` `t.ansi2`, `70–89` `t.ansi3`, `≥90` `t.ansi1`.

The click card is 340 px wide and as tall as its content (capped at 560):

- Caption `PROVIDER USAGE` 10 px semibold `t.dim`, with `Ns ago` at the right.
- Per provider: name 12 px `t.foreground`, plan 10.5 px `t.dim`, an `!` if
  there is an error, then up to three rows. A row: 34 px label, a flex bar
  4 px high on `t.raised`, a 36 px right-aligned percent, a 64 px reset
  (`↻ 2h 10m`, `limit hit`, or `—`). Rows are 19 px high.
- Below the rows: the error in `t.ansi1`, a note/info in `t.dim`, and
  `source · 1m ago` in 9.5 px `t.dim`.
- Footer: `Click outside or Esc to close` and an accent `Refresh`.

## How it behaves

- The provider set is the active space's panes, across every tab. Two OpenCode
  panes are one OpenCode segment. Switching space recomputes immediately.
- Refresh every 30 s while `window()?.visible`, and immediately when the set
  changes. The bar pauses while the window is hidden.
- A limit whose `resetsAt` is in the past reads 0% and loses its countdown.
- Click or right-click a segment: `openOverlay({kind:"popup"})` at the pointer
  with `{popup:true, active, snapshot, at}`. The clicked provider is first.
  Esc or a click outside closes it. **Refresh** re-reads all active providers
  and updates the same overlay.
- The palette entry **Provider usage** runs `mod.open {name:"provider-usage"}`;
  that copy sees `props().overlay` with no snapshot and opens the same card.
- A provider with no data shows the reason: a red `key expired` / `no key` on
  the bar, or a dim `—`. No provider in the space shows a dim `—` with a
  tooltip.
- Claude: the card says `No Claude data. Set up helpers/claude-statusline.sh.`
  until Claude Code has run with that status line.
- OpenCode: live data comes from the Go usage endpoint; failures fall back to
  the local server route and then `opencode stats` (card only).

## Built from

The layout in `layouts/tmux.json`:

```json
{
  "id": "topbar", "type": "row", "size": { "px": 44 },
  "resizable": false, "window_drag": true, "background": "background",
  "children": [
    { "id": "tabs", "type": "block", "size": { "weight": 1 },
      "content": { "mod": "tmux-bar", "props": { "reserveLeft": 580 } } },
    { "id": "usage", "type": "block", "size": { "px": 580 },
      "min": 0, "max": 580,
      "content": { "mod": "provider-usage" } }
  ]
}
```

The root column also sets `"resizable": false`. That stops a drag on the bar's
bottom edge from changing its height and a drag between tabs and usage from
changing their widths. Empty bar space still moves the window.

The bar reports its measured width with `on_size_change` and
`setShared("tmux.usageWidth", width)`. `mods/tmux-bar` reserves that live width
so the tabs stay centred while this block shrinks; the layout's `px` is only the
opening size. Keep the report, or the tab bar reserves 580 px and squeezes the
tabs.

`mod.json`:

```json
{
  "place": "none", "size": 30,
  "overlay": { "width": 360, "height": 300 },
  "palette": [{ "title": "Provider usage", "command": "mod.open",
    "args": { "name": "provider-usage" }, "words": "claude codex opencode limits" }]
}
```

Files:

```
main.js                 View: init, load/refresh, openDetail, render
lib/mod.js              MOD = "provider-usage"
lib/format.js           ms, pct, colorFor, left, ago, count, windowLabel,
                        planName, live, sourceLine, errorText, elapsedPart
lib/active.js           ORDER, providerOf, detectActive
lib/data.js             readClaude, readCodex, readOpenCode, readAll, key lookup
ui/bar.js               bar(), segment(), usageBar(), iconFor()
ui/card.js              card(), popupHeight()
helpers/claude-statusline.sh
icons/claude.svg, codex.svg, opencode-white.svg, opencode-black.svg
```

Herdr and GPUI imports: `View, div, image`, `h_flex, v_flex`;
`checking, exec, home, openOverlay, panes, props, readTextFile, settings,
spaces, theme, window`.

Data sources:

- **Claude** — `~/.cache/herdr-provider-usage/claude.json`, written by
  `helpers/claude-statusline.sh` from Claude Code's status-line stdin
  (`rate_limits.five_hour`, `seven_day`, optional `seven_day_opus`,
  `seven_day_sonnet`, `spend_limit`). Also reads
  `~/.cache/over9k/usage/claude.json`.
- **Codex** — newest `${CODEX_HOME:-$HOME/.codex}/sessions/*/*/*/*.jsonl`,
  last `rate_limits`; classify by `window_minutes` (300 = 5h, 10080 = 7d,
  43200 = 30d). The shell prints the file mtime and the line; JS parses it.
- **OpenCode** — `GET https://opencode.ai/inference/go/v1/usage` with the
  `Authorization: Bearer` key. Read the v2 key from
  `~/.local/share/opencode/opencode.db`:

  ```sh
  sqlite3 -json ~/.local/share/opencode/opencode.db \
    "select integration_id, active, value from credential;"
  ```

  Prefer `integration_id = "opencode"` (the Console key the Go endpoint
  accepts), then `opencode-go`. Fallbacks: `opencode api credential.list`,
  v1 `auth.json`, `OPENCODE_API_KEY`, `opencode api
  experimental.usage.limits`, `opencode stats --json --days 7`. The key is
  cached 5 minutes; a 401 clears it.

Every external step is capped: `race(exec(...), cx, ms, label)` uses
`cx.sleep`, not a host timeout alone. The first OpenCode load also caches
`~/.opencode/bin/opencode` if present.

Art: the three SVGs are full color; Claude and Codex are LobeHub marks (MIT),
OpenCode is its mark via Simple Icons (CC0). See `LICENSES.md` and
`LICENSE-LobeHub.txt`.

## Watch out

- The block is up to 580 px for three providers at 11.8 px. The tmux tab bar
  shrinks it (down to 0) before the tabs shrink; `justify_end` and
  `overflow_hidden` keep the rightmost content visible and clip from the left.
  The reported `tmux.usageWidth` must stay live — the layout's `px` is only the
  opening size and `reserveLeft` is the cap.
- `resizable: false` on the root and `topbar` is what prevents accidental
  height/width drags. The `body` row remains resizable for the sidebar.
- The bar fill rounds to whole pixels; at 1% the fill may be 0 px. The tick
  still shows the window's elapsed time.
- The card height must be passed to `openOverlay`. The formula in
  `popupHeight` accounts for the root gaps, caption, footer, provider rows,
  notes and slack; a wrong value clips the footer or leaves a gap.
- Popups are separate mod copies. `init` must branch on `props().popup` /
  `props().overlay` and skip the 30 s timer and load, or each popup starts its
  own polling. The popup still does one refresh for the card.
- Claude and Codex are not installed on every machine; their segments only
  appear when a pane in the active space runs them and their local data exists.
- Claude needs the status line bridge. Do not overwrite `~/.claude/settings.json`
  in code; the README shows the one-line setup. The helper prints a compact
  fallback and chains an existing command saved in
  `~/.cache/herdr-provider-usage/statusline-prev`.
- OpenCode v2 credentials are in SQLite, not `auth.json`. The `auth.json` key
  may be expired while the Console credential still works. The database may be
  in WAL mode; a read-only query is enough.
- Icons keep their own colors, so a light theme needs the black OpenCode mark.
  The white/black choice is `settings().dark === false`.
- The popup overlay in `mod.json` is 360×300; `mod.open` uses that fixed size
  and scrolls, while a click popup uses `popupHeight`.
- `usageBar` uses `absolute()` inside a `relative()` parent; keep the height at
  4 px and the tick's `top(-2).h(8)` or it will clip.
- The mod reads files outside its folder and runs `sqlite3`, `sh`, `ls`,
  `stat`, `grep`, `opencode`, and one `fetch` to `opencode.ai`. It never
  writes files and never renders the key.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/provider-usage` and
  `herdr-app check ~/.config/herdr-app/mods/tmux-bar` pass.
- The tmux top bar is 44 px, `resizable: false` on the root and topbar, and
  the tab group is centred on the whole window.
- With an OpenCode pane in the active space, the segment shows the white
  OpenCode mark, `5h`, a 30×4 bar, a tick, and `N% · Nh Nm`; the percentage is
  green below 70, yellow from 70, red from 90.
- Two OpenCode panes in one space still show one OpenCode segment; switching
  space changes the set.
- Clicking/right-clicking a segment opens the 340 px card with all three
  windows for that provider, the plan, source age, and Refresh; the footer is
  not clipped. Esc/outside closes it.
- The palette's **Provider usage** entry opens the same card as an overlay.
- OpenCode live data shows the Go API numbers; a missing/expired key shows the
  reason and the card offers local 7-day tokens/cost after Refresh.
- With Claude's status line configured, Claude shows 5h and 7d after a turn;
  without it, Claude shows the setup note.
- With Codex, its newest session's 5h/7d limits show; no session shows the
  Codex note.
- No provider in the space leaves a dim `—`; no errors in `herdr-app status`.

## Windows / cross-platform follow-up

The mod is written for macOS/Linux today. If it is used on Windows, read
`window()?.platform` and branch the data layer; the bar and card UI are
platform-neutral. Keep the `checking()` guard and the 30 s visible-window poll.

### Paths

- `lib/data.js:23-24` reads Claude from `home()/.cache/...`. Windows normally
  has no `~/.cache`; prefer `%LOCALAPPDATA%\herdr-provider-usage\claude.json`
  (and optionally `%USERPROFILE%\.cache\...` for Git Bash users). Update
  `helpers/claude-statusline.sh` — or add a PowerShell equivalent — so the
  writer and reader agree on the same location.
- `lib/data.js:187` reads `home()/.local/share/opencode/auth.json`; on Windows
  the OpenCode data is usually under `%LOCALAPPDATA%\opencode` or
  `%APPDATA%\opencode`. Add both candidates.
- `lib/data.js:209` looks for `home()/.opencode/bin/opencode`; on Windows the
  binary is `opencode.exe` on `PATH` (or under `%LOCALAPPDATA%\Programs`). Use
  `where`/`Get-Command` plus the Windows install folders.
- `lib/data.js:148` calls `sqlite3` with the `.local/share` database. Use
  `sqlite3.exe` (or the bundled SQLite) and the Windows database path; fall
  back to the `opencode` CLI when the database or tool is absent.
- `home()` and `CODEX_HOME` can contain `\`. Use a join helper or
  `path.join`-style behavior instead of string concatenation with `/`.

### Shell probes

- `lib/data.js:82-89` reads Codex with `ls -t`, `stat -f/-c` and `grep` inside
  `sh -c`. Windows has no `sh`. Replace it with JS:
  - find the newest session with `fs.readdir`/`fs.stat` under
    `%CODEX_HOME%` (default `%USERPROFILE%\.codex\sessions`);
  - read the file with `readTextFile`;
  - take the last line containing `"rate_limits"` in JS.
  This also removes the `stat`/`grep` platform difference on macOS/Linux.
- `lib/data.js:195` reads `$OPENCODE_API_KEY` through `sh -c`. Use
  `powershell -NoProfile -Command "$env:OPENCODE_API_KEY"` on Windows, or a
  platform helper; never log the key or put it in a toast.
- If Codex uses a non-default `CODEX_HOME`, read it with the same platform
  helper rather than relying on the shell's expansion.

### Other follow-ups from the audit

- `mod.json` declares `360 × 300`, but `main.js:108-109` opens the click card
  at `340 × popupHeight()`. Opening from the palette and from the bar therefore
  gives different cards. Use one sizing function; if the palette should show
  the same card, give `mod.json` a matching default or route both through
  `openOverlay`.
- `ui/card.js:93-106` keeps a caption and a
  `Click outside or Esc to close` + `Refresh` footer. The new AGENTS treats
  that as a legacy exception. If no-header/footer becomes strict, move
  `Refresh` inline with the content and drop the footer/caption.
- The port still needs the platform's file readers and `sqlite3`/`opencode`
  tools; keep the “No Claude data” and “no key” notes accurate on Windows.
