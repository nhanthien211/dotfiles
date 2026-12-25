# Spaces

The `tmux-spaces` sidebar pane: every space as a colored monogram row with
worktrees nested under their main checkout and running agents nested under the
space or worktree they belong to. Drawn as a telescope pane with a `Spaces`
badge on the top border, bracket rails for the nesting, one-line agent rows
with provider icon + title + status mark, and the same click, right-click,
drag and narrow-rail behavior as Herdr's spaces sidebar.

## What you see

The pane fills the sidebar block, `size_full()`, `bg(t.chrome)`, 13 px text:

- **Frame and title.** A 1 px `t.border` frame on the left, right and bottom.
  The top border is a 1 px line split around a 16 px badge (`Spaces`, or `S`
  when the sidebar is narrow) that straddles it with `mt(-8)`, `px(6)`,
  `bg(t.accent)`, 11 px semibold `t.accent_foreground`. A 16 px spacer sits
  below the top line before the list. Expanded, the top border keeps 10 px
  insets at each side.
- **List.** `id("sp-list")`, `flex_1()`, `min_h(0)`, horizontal padding 8 px
  when expanded, `overflow_y_scrollbar()` with `mode("always")`. Empty, it
  reads `No spaces` in 12 px `t.dim`.
- **Space row.** 28 px high, 6 px radius, pointer cursor, `t.hover`
  background. A space row has `px(8)`, `gap(8)`, an 18 px rounded-4 canvas
  avatar with a 1 px border and two uppercase monogram letters in the space's
  color, the space name in 12.5 px (semibold while active), and a 10.5 px
  `t.dim` machine name when the space is remote. Active spaces get a 3 px
  vertical `t.accent` bar at the left edge. Dragging dims the source row,
  shows a 2 px accent insert line on the side it will land on, and moves via
  `space.move`.
- **Worktree row.** A worktree space is nested under the first space of its
  repo: same 28 px row, right padding 8 px, no avatar; the 13 px
  `mods/workspace-chrome/branch.svg` stands in for the avatar, with 6 px gap
  to the name.
- **Bracket rails.** Every nested row starts with one or more 24 px rail
  columns before its content. A vertical 1.5 px `t.input` line runs down the
  column; `├` turns into the row with a 14.75 px tall rounded-bottom corner
  (7 px wide, `border_l` + `border_b`, `rounded_bl(6)`), `└` ends the line,
  `│` carries it past a child, and `""` leaves the column blank. The rail
  under a space starts beneath its avatar; worktrees hang from the main
  space's rail and their agents add a second rail column.
- **Agent row.** 28 px high, `items_center()` throughout, gap 4 px between the
  rails and the inner row. Clicking focuses the pane (`pane.focus {pane}`).
  The inner row is the highlight surface: `flex_1()`, `min_w(0)`, `h(28)`,
  `pl(6)` / `pr(6)`, `gap(6)`, `rounded(6)`; `t.selected` when the agent is
  focused, `t.hover` on hover. Its left edge sits 4 px clear of the bracket
  arm and extends equally past the provider icon and the status mark.
  Left to right:
  - a fixed 14 px provider icon box, drawing `program.icon` with `svg()` tinted
    `t.foreground` when `program.tint`, otherwise `image()` at 14 px;
  - the title in 12.5 px with `line_height("14px")`, one truncated line
    (`t.foreground` when focused, `t.muted` otherwise), so its 14 px line box
    centers on the same middle as the 14 px icon box;
  - a fixed 14 px status slot (`size(14)`, flex centered) so every status mark
    occupies the same box and right edge:
    - `blocked`: the compact `!` chip from `tmux-agents` — 14 × 14 rounded-4
      box, `t.blocked` at 26% background, bold 10.5 px `!` in `t.blocked`
      with 2 px `pl`/`pt` optical centering inside the chip;
    - `idle`: 7 px hollow ring (`border(1.5)`, `t.idle` or `t.dim`);
    - `working` / `done`: 7 px filled dot in `t[status]` (fallback `t.dim`).
- **Narrow rail.** When the sidebar node is under 160 px wide, the badge
  becomes `S`, horizontal padding collapses to 0, agents are not drawn, and
  rows become 26 px (`px(8)`, `gap(4)`, avatar or 16 px-placed 12 px branch
  icon, 2 px accent bar at `left(8)`).

## How it behaves

- **Worktree detection.** For each space, `git rev-parse --path-format=absolute
  --show-toplevel` and `--git-common-dir` run in the space's live folder
  (`spaceFolder`, first matching pane `cwd` else `space.folder`), on the space's
  machine via `exec(..., { on: space.machine })` when remote, with a 5 s
  timeout. Facts are cached for the app session in `GIT` keyed by
  `machine|folder`; `gitKey` changes when a terminal `cd`s. A failed or
  non-repo lookup stores `null`.
- **Ordering.** `rows()` keeps Herdr's space order, removes linked worktrees
  from the top level, and inserts each worktree directly after the first space
  of its repo when that main checkout is open. A linked worktree whose main is
  not open stays at the top level.
- **Agents under rows.** `agents()` is grouped by `a.space`. Under a main space
  its agents come first, then its worktrees; under a worktree, its agents come
  immediately after its row. Bracket kind is chosen from position: `└` on the
  last child, `├` otherwise, plus `│` in the outer rail when a worktree's
  agents follow a non-last worktree. The rail's height is fixed to 28 px rows
  so its horizontal arm sits at the row middle.
- **Agent titles.** `agentTitle()` prefers `a.pane_name`, then a named tab
  (`tab.name === program name` is treated as unnamed), else a useful live
  terminal title (`clean()` strips leading status glyphs, separators, and
  Codex `[ ! ]`/`[ . ]` marks; `untag()` drops `|`-separated program tags such
  as `OC`, `opencode`, `Claude`, `codex`, `Gemini` and the space/cwd name),
  else the program name, else the terminal address. Paths and `user@host`
  titles are not treated as telling.
- **Refresh.** `init` starts a 2 s `sync` timer for `GIT`; `load()` fetches only
  missing keys and notifies when done. `checking()` returns before any git call
  or timer.
- **Colors.** `space.colors` in shared state assigns the six project colors
  (`ansi6, ansi3, ansi4, ansi5, ansi2, ansi1`) by least-used, pruned to live
  space ids; `~` is drawn in `t.dim`. Satisfies the shipped spaces/picker rule
  so a space keeps one color everywhere.
- **Mouse.** Left press/drag/release reorders spaces (`space.move {id,index}`)
  or selects one on click (`space.select {id}`); macOS Control+left and right
  press open the shipped `menu` overlay (`kind: "popup"`, width 200, height
  260, props `{ tab: "space", target: { id } }`). Releasing outside a row clears
  the drag.
- **Root.** Narrowed rows are still space rows, just without avatars' expanded
  padding; the title badge straddles the top border and there is no footer or
  hint row.

## Built from

- `mods/tmux-spaces/mod.json`: `place: "none"`, title `Spaces`. It is placed in
  `layouts/tmux.json` as the `spaces` sidebar block; its height comes from the
  layout. `tmux-agents` is a separate mod/blocks in the layout.
- `mods/tmux-spaces/main.js`:
  - `gpui-kit`: `View`, `div`, `svg`, `image`; `gpui-base`: `v_flex`, `h_flex`;
    `herdr`: `spaces`, `checking`, `exec`, `panes`, `agents`, `run`, `theme`,
    `shared`, `setShared`, `layout`, `openOverlay`, `window`.
  - Helpers: `find` (layout node by id), `narrow` (sidebar width < 160),
    `spaceColors` / `spaceColor`, `spaceAbbr`, `spaceFolder`, `clean`, `TAGS`,
    `isTag`, `agentTitle`, `programIcon`, `statusMark`, `rail`, `GIT`,
    `gitKey`.
  - View: `init`, `sync`, `load`, `rows`, `menu`, `render` (with `avatar`,
    `agentRow`, `row`, `bodyChildren`, `body`).
  - Commands: `pane.focus {pane}` (agent click), `space.select {id}`,
    `space.move {id, index}`, `openOverlay` for `menu`.
  - Shared keys: `space.colors`.
  - Icons: `mods/workspace-chrome/branch.svg` for worktrees; program icons from
    `program.icon` (`svg()` when tinted, `image()` otherwise).
  - No platform-specific paths or programs in JS beyond `window()?.platform`
    for macOS Control+click; `git` runs through `exec` with array args on both
    macOS and Windows.

## Watch out

- **Bracket rail geometry is tuned to 28 px rows.** The arm uses `h(14.75)` so
  its 1.5 px bottom border centers on the 28 px row; the rail line is at
  `left(17.5)`, under the 18 px avatar center (`8 + 9`). Changing row height,
  avatar size, or rail width means updating all three together.
- **Agent text uses a font/line-box match, not a positional nudge.** The title
  is 12.5 px with `line_height("14px")`, matching the 14 px provider icon box
  and 14 px status slot; all three are `items_center()` in a 28 px row. Do not
  add visual offsets to fix perceived alignment — the previous `top(1)` nudge
  was removed after confirming the middle alignment.
- **Highlight padding is symmetric.** Inner agent rows use `pl(6)`/`pr(6)`
  and the outer row has `gap(4)` after the rail, keeping the background 4 px
  clear of the bracket arm and 6 px beyond the icon/status content on both
  sides. Changing one side breaks the equal-space rule.
- **Status slot width is fixed at 14 px.** The blocked `!` chip is 14 × 14
  with `pl(2).pt(2)` optical centering; idle ring and working/done dots are
  7 px centered inside the same slot so all states align at the right edge.
- **Worktree results come from 2 s polling plus cache.** `GIT` is module-level
  session state, keyed by `machine|folder`; stale entries are pruned when the
  live keys change. `load()` is single-flight via `this.loading`.
- **The drag index is Herdr's own space index.** `space.move` uses
  `spaces().findIndex(...)` of the target, not the nested row index, because
  worktrees hang visually while keeping their own Herdr position.
- **No hardcoded colors.** Everything uses `theme()` tokens plus the
  `blocked + "26"` alpha suffix; avatar colors come from shared `space.colors`.
- **No `preview.png` is committed for this mod yet.**

## Done when

- `herdr-app check ~/.config/herdr-app/mods/tmux-spaces` passes and
  `herdr-app status` reports `"errors": []` with the pane open.
- Each space shows its avatar, name and machine; linked worktrees sit under
  their main checkout with a bracket rail; agents sit under their space or
  worktree with rail arms centered on 28 px rows.
- Agent rows show provider icon, one-line title and status mark in the same
  14 px boxes, with the `!` chip, idle ring, and working/done dot right-aligned
  in equal 14 px slots; the highlighted row extends equally past icon and
  status and clear of the bracket arm.
- Clicking an agent focuses its pane; clicking a space selects it; drag
  reorders spaces; right-click (and macOS Control+left) opens the space menu.
- Narrowing the sidebar below 160 px shows the compact space-only rail with
  the `S` badge.
