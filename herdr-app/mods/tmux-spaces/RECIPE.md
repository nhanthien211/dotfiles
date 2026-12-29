# Spaces

The `tmux-spaces` sidebar pane: each space as a group row with a collapse
chevron, over its current checkout branch (always first) and its worktrees,
with running agents nested under the Branch or Worktree they belong to.
Styled as a telescope pane with a `Spaces` badge on the top border, square
bracket rails, one-line agent rows (provider icon + title + status mark), and
the same click, right-click, drag and narrow-rail behavior as Herdr's spaces
sidebar.

## What you see

The pane fills the sidebar block (13 px text). Its optional `bg` prop picks a
theme colour for the pane surface (default `chrome`; `ADE` passes
`background`) and the background is painted on the inner pane, not the outer
root, so top padding used for the title badge stays transparent. In
the layout's `spaces` block is 480 px tall (`min 120`, `max 600`),
twice the old height, leaving the other sidebar blocks room below it; in
`ADE` it also passes `radius: 8` and `insetTop: 10`.

- **Frame and title.** A 1 px `t.border` frame on the left, right and bottom.
  The top border is a 1 px line split around a 16 px badge (`Spaces`, or `S`
  when the sidebar is narrow) that straddles it with `mt(-8)`, `px(6)`,
  `bg(t.accent)`, 11 px semibold `t.accent_foreground`. A 16 px spacer sits
  below the top line before the list. Expanded, the top border keeps 10 px
  insets at each side.
- **List.** `id("sp-list")`, `flex_1()`, `min_h(0)`, horizontal padding 4 px
  when expanded, `overflow_y_scrollbar()` with `mode("always")`. Empty, it
  reads `No spaces` in 12 px `t.dim`.
- **Group row (space item).** 28 px high, 6 px radius, `px(6)`, `gap(6)`,
  pointer cursor, `t.hover` background. It shows the 18 px rounded-4 canvas
  avatar with a 1 px border and the space's two uppercase monogram letters in
  its color, the space name in 12.5 px (semibold while the space or one of its
  worktrees is active), the 10.5 px `t.dim` machine name when remote, and a
  12 px chevron at the right. The chevron crossfades between
  `mods/workspace-chrome/chevron-down.svg` (expanded) and `chevron-right.svg`
  (collapsed) with a 150 ms `opacity` transition. Left-clicking the row folds
  or expands everything beneath it; dragging still reorders spaces; right-click
  (and macOS Control+left) opens the space menu.
- **Current checkout row (Branch).** Always the first child of its group.
  28 px high, `pr(6)`, `gap(6)`, 6 px radius, `t.hover` background, click
  selects the space (`space.select {id}`), right-click opens the space menu,
  tooltip is the checkout folder. It has the `mods/tmux-spaces/branch.svg`
  13 px branch icon, then the live branch name in 12.5 px: `t.foreground`
  semibold while active, `t.muted` otherwise. Its label falls back to the
  space name when no branch is known.
- **Worktree row.** Another space linked to the same repo, nested after the
  checkout row. Same 28 px row, `pr(6)`, `gap(6)`; it uses the distinct
  `mods/tmux-spaces/worktree.svg` 13 px fork icon, then its space name in
  12.5 px (`t.foreground` semibold while active, `t.muted` otherwise), and the
  machine name for remote spaces. Click selects the worktree space, drag
  reorders, right-click opens its menu.
- **Bracket rails.** Every nested row starts with one or more 20 px rail
  columns. Lines are drawn as `t.input` bars, 1.5 px thick, with square
  90-degree corners (no radius): `│` runs the full row, `├` adds an arm to the
  right, `└` stops the vertical at the arm, and `""` leaves the column blank.
  The first-level rail line sits at `left(15)` (global x = 4 list padding +
  15 = 19, under the group avatar's center); the arm is 7 px wide at row
  center `mid(14)`. Child rows start their Branch/Worktree icon at
  `4 + 20 + 6 = 30` (13 px icon, center 36.5). Agent rows add a second 20 px
  rail column whose line sits at `left(12.5)` (global x = 4 + 20 + 12.5 =
  36.5) so its vertical line starts from the middle of the parent Branch /
  Worktree icon; its arm is 9 px wide at the 24 px row's middle `mid(12)`.
- **Selected path highlight.** There is no separate left vertical indicator.
  When a space is active, the first-level bracket path is drawn on top of the
  normal rail in `t.accent` at 2.5 px: every rail segment from the top of the
  group's children down to the selected child's arm is highlighted, including
  the outer rail segments of intervening agent rows, and the selected child
  row's own vertical + arm (`vToArm`) stop at the arm so the continuation to
  the next sibling stays normal 1.5 px `t.input`. Rows after the selected child
  stay normal.
- **Agent row.** 24 px high, `gap(3)` between the rails and the inner row,
  `items_center()` throughout; clicking focuses the pane
  (`pane.focus {pane}`). The inner row is the highlight surface: `flex_1()`,
  `min_w(0)`, `h(24)`, equal `pl(5)` / `pr(5)`, `gap(6)`, `rounded(6)`;
  `t.selected` when focused, `t.hover` on hover. Left to right:
  - a 14 px provider icon box (`programIcon`: tinted `svg()` in `t.foreground`
    or `image()`, 14 px);
  - the title in 12.5 px, `line_height("14px")`, one truncated line
    (`t.foreground` focused, `t.muted` otherwise). Its 14 px line box, the
    14 px icon box and the 14 px status slot all center in the 24 px row via
    `items_center`; there is no positional nudge;
  - a fixed 14 px status slot, right-aligned so all state marks share the same
    box:
    - `blocked`: the compact `!` chip from `tmux-agents` — 14 × 14 rounded-4
      box, `t.blocked` at 26% background, bold 10.5 px `!` in `t.blocked`,
      `line_height("14px")`, with `pl(2).pt(2)` centering the glyph inside the
      chip;
    - `idle`: 7 px hollow ring (`border(1.5)`, `t.idle` or `t.dim`);
    - `working` / `done`: 7 px filled dot in `t[status]` (fallback `t.dim`).
- **Narrow rail.** When the sidebar node is under 160 px wide, the badge
  becomes `S`, list padding collapses to 0, groups/checkout children/agents
  are not drawn, and space rows become 26 px (`px(6)`, `gap(4)`, 2 px accent
  bar at `left(6)`, worktree rows `pl(14)` with the 12 px worktree icon). A
  group fold state has no effect there; clicking a rail row selects its space.

## How it behaves

- **Worktree detection.** For each space, git runs in its current checkout
  folder (`baseFolder` = `spaceFolder`: first matching pane `cwd`, else the
  space's `folder`), on the space's machine via `exec(..., { on })` when
  remote, with a 5 s timeout: `git rev-parse --path-format=absolute
  --show-toplevel`, `--git-common-dir` and `--abbrev-ref HEAD`. A linked
  worktree is one where the common dir is not `<toplevel>/.git`. Facts are
  cached for the app session in `GIT` keyed by `machine|folder`; failures and
  non-repos store `null`.
- **Checkout branch.** `spaceBranch()` reads live branches from matching
  `panes()` (the pane in the same folder first, then any pane in the space),
  then `SpaceInfo.branch`, then the cached git branch; `(detached)` is shown
  as `detached`.
- **Ordering.** `rows()` keeps Herdr's space order, removes linked worktrees
  from the top level, and inserts each worktree directly after the first space
  of its repo when that main checkout is open. A linked worktree whose main is
  not open stays as a top-level group. `space.move` still uses Herdr's own
  index (`spaces().findIndex`), not the nested row index.
- **Group collapse.** `this.folded` is a per-view `Set` of group space ids
  (reset per app session). A folded group draws only its group row with the
  `chevron-right` state; its checkout row, worktrees and agents are skipped.
  `rows()`/`worktrees` are still computed so group boldness reflects active
  descendants.
- **Agents under rows.** `agents()` is grouped by `a.space`. Under a group,
  its checkout row is first and owns the main space's agents; worktree rows
  follow and own their worktree space's agents. Bracket kinds are chosen from
  position: checkout is `├` when worktrees follow else `└`; each worktree is
  `├` or `└` by index. Agent rows get an outer continuation (`│` when the
  parent is `├`, blank when `└`) plus their inner `├`/`└` bracket.
- **Agent titles.** `agentTitle()` prefers `a.pane_name`, then a named tab
  (`tab.name === program name` is treated as unnamed), else a useful live
  terminal title (`clean()` strips leading status glyphs, separators and
  Codex `[ ! ]`/`[ . ]` marks; `untag()` drops `|`-separated program tags such
  as `OC`, `opencode`, `Claude`, `codex`, `Gemini` and the space name), else
  the program name, else the terminal address. Paths and `user@host` titles
  are not telling.
- **Refresh.** `init` starts a 2 s `sync` timer for `GIT`; `load()` is
  single-flight via `this.loading`, fetches only missing keys, and notifies
  when done. `checking()` returns before any git call or timer.
- **Colors.** `space.colors` in shared state assigns the six project colors
  (`ansi6, ansi3, ansi4, ansi5, ansi2, ansi1`) by least-used, pruned to live
  space ids; `~` is drawn in `t.dim`. This matches the shipped spaces/picker
  rule so a space keeps one color everywhere.
- **Mouse.** Left press/drag/release on space rows reorders spaces or, when
  released on the same row, toggles a group's fold (group rows) or selects the
  space (`space.select {id}`, worktree rows). Checkout rows select the main
  space on click. macOS Control+left and right press open the shipped `menu`
  overlay (`kind: "popup"`, width 200, height 260, props `{ tab: "space",
  target: { id } }`). Releasing outside a row clears the drag.

## Built from

- `mods/tmux-spaces/mod.json`: `place: "none"`, title `Spaces`. Placed in
  a layout's `spaces` sidebar block at height `480`.
  `tmux-agents` remains a separate block/mod.
- `mods/tmux-spaces/main.js`:
  - `gpui-kit`: `View`, `div`, `svg`, `image`; `gpui-base`: `v_flex`,
    `h_flex`; `herdr`: `spaces`, `checking`, `exec`, `panes`, `agents`, `run`,
    `theme`, `shared`, `setShared`, `layout`, `openOverlay`, `window`.
  - Helpers: `find`, `narrow`, `spaceColors` / `spaceColor`, `spaceAbbr`,
    `spaceFolder`, `clean`, `TAGS`, `isTag`, `agentTitle`, `programIcon`,
    `statusMark`, `rail`, `baseFolder`, `GIT`, `gitKey`, `spaceBranch`.
  - View: `init`, `sync`, `load`, `rows`, `menu`, `render` (with `avatar`,
    `agentRow`, `checkoutRow`, `row`, `bodyChildren`, `body`).
  - Commands: `pane.focus {pane}`, `space.select {id}`, `space.move {id,
    index}`, `openOverlay` for `menu`.
  - Shared keys: `space.colors`.
  - Icons: `mods/tmux-spaces/branch.svg` (current checkout), 
    `mods/tmux-spaces/worktree.svg` (worktree), `mods/workspace-chrome/
    chevron-down.svg` / `chevron-right.svg` (group fold chevrons); program
    icons from `program.icon`.
  - No platform-specific paths/programs in JS beyond `window()?.platform`
    for macOS Control+click; `git` runs through `exec` with array args on
    macOS and Windows.

## Watch out

- **Bracket geometry is tuned to the tight layout.** Rails are 20 px cells;
  first-level lines at `left(15)` align under the group avatar center (list
  padding 4 + row padding 6 + avatar 9 = 19); second-level lines at
  `left(12.5)` align with the Branch/Worktree icon center (`4 + 20 + 6 + 6.5
  = 36.5`). Row centers are `mid(14)` for 28 px rows and `mid(12)` for 24 px
  agent rows; first-level arms are 7 px wide, nested agent arms 9 px.
- **Selected path highlight stops at the arm.** `vToArm` keeps a selected
  row's `|_` part accent (2.5 px) while the lower vertical continuation stays
  normal (1.5 px `t.input`); rows above the selected child and their agent
  rows get vertical-only accent so the path has no gaps. Do not revert to a
  left-edge indicator bar; the bracket path is the selection indicator.
- **Corners are square.** Rails use `w`/`h` background bars, not borders or
  `rounded_bl`; keep 90-degree joins.
- **Highlight padding is symmetric.** Agent inner rows use `pl(5)`/`pr(5)`
  and the outer row `gap(3)` after the rails; the background stays clear of
  the bracket arm and equal on both content sides. Branch/Worktree rows use
  `pr(6)`; group rows `px(6)`.
- **Status slot width is fixed at 14 px.** Blocked `!` chip is 14 × 14 with
  `pl(2).pt(2)` glyph centering; idle ring and working/done dots are 7 px
  centered inside the same slot, right-aligned with the row's `pr(5)`.
- **Agent text is line-box matched, not nudged.** 12.5 px with
  `line_height("14px")` matches the 14 px provider icon box and 14 px status
  slot inside the 24 px `items_center()` row. Do not add `top(1)` or similar.
- **Group row click folds; checkout click selects.** `opts.group` branches
  the mouse-up handler: a same-row release toggles `this.folded` on group
  rows, otherwise emits `space.select`. Drag to another row still calls
  `space.move`.
- **Fold state is per view and not persisted.** `this.folded` resets when the
  app restarts or the mod reloads.
- **Worktree facts come from 2 s polling plus session cache.** `GIT` is
  module-level, keyed by `machine|folder`, pruned when live keys change;
  non-repos store `null`.
- **No hardcoded colors.** Everything uses `theme()` tokens plus the
  `blocked + "26"` alpha suffix; avatar colors come from shared
  `space.colors`.
- **Optional `insetTop` prop** shifts the pane down inside its own block
  (`pt(insetTop)`) so the full title badge is visible without the old tmux-bar
  upper-half hack. `ADE` passes `{ "insetTop": 10, "bg": "background",
  "radius": 8 }`; `tmux` passes none and keeps the split-badge behavior and
  `chrome` surface. The root is transparent above the pane border (background
  lives on the inner `v_flex`), so an inset shows surrounding canvas/gap
  instead of a strip of pane colour above the border.
- **Optional `radius` prop** rounds the pane like the layout cards. When > 0
  the square `border_l/r/b` frame is replaced by a rounded border drawn in a
  separate absolute layer **behind** the content, and the inline top-border
  segments are suppressed. Painting the border behind content matters: a
  `border_1` on the same element draws over child content and crosses the
  title badge in some themes. No hardcoded theme-dependent colours.
- **No `preview.png` is committed for this mod yet.**

## Done when

- `herdr-app check ~/.config/herdr-app/mods/tmux-spaces` passes and
  `herdr-app status` reports `"errors": []` with the pane open.
- The spaces block is 480 px tall and shows each space as a group row with
  avatar, name, machine (when remote) and a fold chevron; left-clicking a
  group row collapses/expands its checkout, worktrees and agents, and the
  chevron crossfades between down/right.
- Every expanded group always has its current Branch checkout row first
  (`branch.svg`, live branch name, dimmed when inactive), followed by
  Worktree rows (`worktree.svg`, space name, dimmed when inactive); clicking
  Branch selects the space, clicking/dragging Worktree selects/reorders that
  space, right-click opens the space menu.
- Bracket rails are square 90-degree, 1.5 px `t.input` normally; the selected
  Branch/Worktree path is accent 2.5 px from the top of the group's children
  through intervening rows to the selected row's arm, with no highlight below
  that arm and no gaps in between.
- Agent rows are 24 px with two 14 px-matched centered lines: provider icon,
  one-line 12.5 px title, 14 px status slot (`!` chip / ring / dot); selected
  agent background is symmetric `pl(5)`/`pr(5)` with a 3 px rail gap.
- Narrowing the sidebar below 160 px shows the compact space-only rail with
  the `S` badge.
