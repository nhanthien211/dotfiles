# Agents

The `tmux-agents` sidebar pane: the agent list for the active layout, drawn as a
telescope pane with an `Agents` title badge on the top border, a sort control at
the top-right and a scrollable list of agent rows. Parents show their live pane
title and, when folded, hide their sub-agents; pinned agents stay at the top.
Rows carry a provider/program icon, a title of up to two wrapped lines, an
optional space subtitle, a fold chevron, a hover pin button and a status mark.
The sort menu switches between priority sections and groups by space.

## What you see

The pane fills the sidebar block, `size_full()`, `pt(8)`, 13 px text. Its
optional `bg` prop selects the surface theme colour (default `chrome`;
`ADE` passes `background`); the background is painted on the inner pane
so the 8 px top padding above the border stays transparent (canvas gap instead
of a colour strip). Optional `radius` (ADE passes `8`) rounds the pane:
the square frame is replaced by a rounded border in an absolute layer behind
the content, top-border segments are suppressed, and the sort control gets a
surface background to mask the continuous top border behind it. Border behind
content avoids the rounded border crossing the Agents badge in other themes. Vertically centered 10 px insets keep the top line in from the pane
edges:

- **Frame and title.** A 1 px `t.border` frame on the left, right and bottom.
  The top border is a 1 px line split around a 16 px badge (`Agents`, or `A`
  when the sidebar is narrow) that straddles it with `mt(-8)`, `px(6)`,
  `bg(t.accent)`, 11 px semibold `t.accent_foreground`. On the right of the
  top border, when expanded, a 16 px sort control holds the current sort's
  13 px icon (`clock` for Priority, `layers` for Grouped by space) in `t.dim`,
  turns `t.foreground` on hover, has the tooltip `Sort agents: <label>`, and
  opens the sort menu. An 8 px spacer sits below the top line before the list.
  Expanded, the top border has a 25 px extra lead-in on the left.
- **Sort menu.** A 220 × 200 popup, `bg(t.popover)`, `p(5)`, 12.8 px text:
  a `Sort agents` caption (`px(8)`, `pt(4)`, `pb(6)`, 11 px `t.dim`), then two
  31 px rows (`px(8)`, `gap(9)`, icon 14 px `t.muted`, label `t.foreground`,
  `t.hover` background, and the 14 px check mark on the active row). Clicking
  a row sets `agents.sort` and closes the popup.
- **List.** `id("ag-list")`, `flex_1()`, `min_w(0)`, horizontal padding 8 px
  when expanded, `overflow_y_scrollbar()` with `mode("always")`. Empty, it
  reads `No agent status yet. Agents show up here when they report their
  status.` in 12 px `t.dim`.
- **Group headers.** `h(30)`, `px(8)`, `pt(8)`, `gap(6)`, 11 px,
  pointer cursor. The bold label is colored by the group's most urgent status
  (`t.status` or `t.dim`), takes `flex_1()` (`min_w(0)`, truncated) to fill the
  remaining width, and pushes the count to the far right in the same color.
  Priority sections show their count; grouped space headers show the count only
  when folded. A folded header also shows a status mark (grouped only, when not
  idle) and a right chevron, before the count. Clicking a header toggles its
  fold.
- **Agent row.** `px(8)`, `py(4)`, `min_h(30)`, `gap(9)`, `items_center()`,
  pointer cursor, `t.hover` background. The focused row gets a 3 px vertical
  `t.accent` bar at the left gutter. Left to right:
  - a 15 px provider/program icon from `a.program.icon` (`svg()` tinted with
    `t.foreground` when `tint`, otherwise an `image()`); with sub-agents the
    icon also toggles the parent's fold;
  - the text block: a title in 12 px (`t.muted` when idle and unfocused, else
    `t.foreground`), wrapped and capped at **two lines** (`whitespace_normal`,
    `line_height("15px")`, `max_h(30)`, `overflow_hidden`; GPUI's truncate
    would force one line); and, in priority/pinned mode only, an 11 px
    `t.dim` subtitle holding the space name;
  - when the agent has sub-agents, a fold chevron in an 18 px box (`chevron-down`
    open, `chevron-right` folded) colored `t.dim` open or by the most urgent
    sub-agent when folded; folded also shows the sub-agent count;
  - on hover, the pin button (`pin`/`pin-off`, 13 px, tooltip `Pin to the top` /
    `Unpin`, `t.selected` hover background);
  - the status mark in a compact form in priority mode and the full form in
    grouped mode: a spinning 12 px `working` ring, a 14 px `!` chip or a
    `blocked` pill on `t.blocked` at 26% opacity, a 7 px `idle` ring in
    `t.idle`, or a 7 px `done` dot. Unknown states draw nothing.
- **Sub-agent rows.** Indented with tree connectors (9 × 17 px boxes,
  `border_l`/`border_b` in `t.input`, rounded bottom-left on `├`/`└`),
  `pl(39)`, `pr(8)`, `h(26)`, 12.5 px, `t.hover` background. They show a 14 px
  program icon, a truncated name (`k.name`, `k.template`, program name or
  address), and the status mark. Clicking one focuses its terminal if it has
  a listed pane, otherwise peeks it.
- **Narrow rail.** When the sidebar node is under 160 px wide, the badge
  becomes `A`, the sort control and group headers disappear, and rows become
  26 px numbered rails (`h(26)`, `px(8)`, right-aligned index, 14 px status
  box, `t.selected`-style focus accent bar). A 28 px `»` button below the list
  widens the sidebar back.

## How it behaves

- **Sorting.** `shared("agents.sort")` is `"priority"` (default) or
  `"grouped"`. Priority sections are `Needs you` (blocked), `Done`, `Working`,
  `Idle`, keyed by ranks 4–1. A parent's urgency takes the most urgent status
  among its own and its sub-agents (sub-agent `done` counts as idle here for
  urgency only). Priority rows sort by urgency, then most recent state change,
  then newest `seq`. Pinned agents are pulled out first into a `Pinned` group
  in both modes; the rest sort normally.
- **Grouping.** Grouped mode groups consecutive agents of the same space under
  their space name. Pinned agents show at the top with the live title as the
  first line and the space name as the subtitle.
- **Title and labels.** An agent's label is its tab title when the tab has a
  real name or the agent reports a useful live title, else the program name.
  `clean()` strips leading status glyphs/spinners/separators and Codex's
  `[ ! ]` / `[ . ]` marks while preserving leading brackets/quotes and emoji
  titles. `untag()` splits on `|` and drops known program tags
  (`OC`, `opencode`, `Claude`, `codex`, `Gemini`, …) and the space/cwd folder
  context segments. A live title is only used when it differs from the
  terminal address and program name, is not a path or `user@host`, and is not
  just the program key. With several agents in one tab, the tab is treated as
  unnamed and the agent's own pane supplies the label. Numeric labels are
  hidden as details unless two rows in one space would otherwise look the
  same.
- **Rows and headings.** In grouped mode the heading is the detail, falling
  back to the program name for a numeric label or the space/label itself; no
  subtitle. In priority/pinned mode the heading is the detail (or space name),
  with the space name in the subtitle when the heading came from a detail.
- **Sub-agents.** `terminals()` entries with `parent` and `state === "live"`
  become children of their parent, depth-first with `├`/`└` and continuation
  `│` tree lines. A sub-agent that has its own listed pane is hidden from the
  top level unless pinned. Unlisted sub-agents map `error` to `blocked` and
  `done` to `idle`; kept ones keep their own status. Folding a parent hides
  its entire tree.
- **Pins.** Pinning calls `terminal.pin` and the hovered row moves to the top
  immediately. Legacy pins stored in `localStorage["pins"]` are migrated to
  `terminal.pin` once a live terminal exists, and stay pending until the core
  echoes `labels["herdr.pinned"]`.
- **State tracking.** `localStorage["changed"]` keeps each agent's last
  status and timestamp (`done` and `idle` coalesced into `idle`) for the
  priority tie-breaker and is pruned after 30 days for vanished agents.
- **Timer.** While the window is live, `cx.timer.every(30000)` notifies the
  view so agent data refreshes. `checking()` returns before starting it.
- **Sidebar collapse.** `toggleSidebar()` saves the current width to
  `shared("sidebar.width")` before collapsing, writes `sidebar.collapsed`
  for older mods, and calls `layout.resize {id: "sidebar"}` — collapsed to 76
  px on macOS (traffic-light room) or 44 px elsewhere, restored to the saved
  width or 268 px.
- **Agent order.** Every render calls `setAgentOrder` with the current row
  addresses so next/previous-agent bindings follow the list.

## Built from

- `mods/tmux-agents/mod.json`: `place: "none"`, `title: "Agents"`, cloned
  from the shipped `agents` mod 0.1.18. It is placed as
  the `agents` block between the spaces and usage sidebar blocks; its height
  comes from the layout.
- `mods/tmux-agents/main.js`:
  - `gpui-kit`: `View`, `div`, `image`, `svg`; `gpui-base`: `v_flex`,
    `h_flex`; `herdr`: `agents`, `checking`, `terminals`, `panes`, `focused`,
    `spaces`, `run`, `theme`, `shared`, `setShared`, `setAgentOrder`,
    `openOverlay`, `closeOverlay`, `props`, `window`, `layout`.
  - Helpers: `find` (layout node by id), `narrow()` (sidebar width < 160),
    `toggleSidebar`, `clean`, `leadPanes`, `baseName`, `isProgramTag`,
    `untag`, `title`, `kidStatus`, `sortOf`, `icon`, `SORTS`, `SECTION`,
    `SECTION_STATUS`, `RANK`.
  - View: `init` (restore tracked state and pending pins, start 30 s timer),
    `track`, `migratePins`, `since`, `rank`, `sortMenu`, `peek`, `tree`,
    `treeLines`, `subRow`, `status`, `render`.
  - Commands: `pane.focus {pane}` (row click), `pane.focus {terminal}` /
    `terminal.peek {terminal}` (sub-agent click), `terminal.pin {terminal,
    pinned}`, `layout.resize {id: "sidebar", px}`, `openOverlay` with
    `{mod: "tmux-agents", kind: "popup", width: 220, height: 200, props:
    {sortMenu: true}}`, `closeOverlay`.
  - Shared keys: `agents.sort`, `sidebar.width`, `sidebar.collapsed`.
  - Local storage: `changed` (agent state timestamps), `pins` (legacy pin
    migration queue).
  - Icons: program icons from the app's program table (`tint` SVG or image);
    `mods/workspace-chrome/` for `spinner.svg`, `chevron-down.svg`,
    `chevron-right.svg`, `check.svg`, `pin.svg`, `pin-off.svg`, and the sort
    icons (`clock`, `layers`).
  - No platform-specific paths or programs: data comes from Herdr, so the mod
    runs on macOS and Windows (and Linux); `window()?.platform` only picks the
    collapsed sidebar width.

## Watch out

- **Two-line titles have no ellipsis.** `gpui-kit` exposes `.truncate()` but no
  multi-line clamp, and `.text_ellipsis()` collapses the title back to one
  line. The title wraps with `whitespace_normal`, fixed 15 px line height and
  `max_h(30)` + `overflow_hidden`, so a third line is clipped, not ellipsized.
  Changing the 12 px title size or its line height means changing both the
  line height and the `max_h` together.
- **Icons stay vertically centered.** The row uses `items_center()` on purpose;
  do not switch it to `items_start()` or wrap the status mark in a fixed-height
  top-aligned box.
- **Sub-agents with their own pane are nested, not repeated.** Keep the
  `nested` filter, and keep pinned rows exempt; otherwise a kept sub-agent
  would show twice (once under its parent and once at the top level).
- **The narrow rail depends on the sidebar node id.** `narrow()` measures the
  layout node named `sidebar`, and `toggleSidebar()` resizes that same id.
  Renaming it in the layout breaks both the collapse threshold and the `»`
  button.
- **Fold state is per view instance.** `this.folded` is a `Set` of agent
  addresses and group ids (`sec-*`, `sp-*`, `pinned`); it is not persisted,
  so reopening the window resets it. The key namespace is shared between agent
  folds and group folds — keep addresses and section/space ids distinct.
- **Pins survive through core labels, not local deletion.** Do not clear a
  pending pin before `terminal.labels["herdr.pinned"]` is present, or a failed
  write loses the pin.
- **Priority urgency treats sub-agent done as idle.** `kidRank()` demotes
  `done` before ranking so a helper's finished state does not pull a working
  parent out of Working; the row status still shows `done` where appropriate.
- **The sort menu is a separate overlay view.** `init` returns early when
  `props()?.sortMenu`; it must not start the 30 s timer or touch pin migration.
- **`localStorage` is a display cache, not the source of truth.** Agent and
  pane data are always read fresh from Herdr; `changed` only orders ties and
  `pins` only bridges the legacy migration.
- **No hardcoded colors or platform tools.** Use `theme()` tokens and
  `shared` state; the only literal is the status color suffix `"26"` for the
  26%-opacity blocked background. No `preview.png` is committed for this mod
  yet.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/tmux-agents` passes, and
  `herdr-app status` reports `"errors": []` with the pane open.
- Long agent titles wrap to two lines and are capped there; the optional space
  subtitle stays on one truncated line.
- Provider/program icons and status marks remain vertically centered in each
  row, including rows whose title wraps to two lines.
- Priority mode shows `Needs you`, `Done`, `Working`, `Idle` sections with
  bold titles and same-color counts flush right, and rows sorted by urgency,
  recency and sequence; Grouped by space shows `Pinned` first and space-named
  headers.
- The sort icon opens the popup menu; choosing Priority or Grouped by space
  updates the list and the tooltip immediately.
- Hovering a row shows its pin button and clicking it pins/unpins the agent;
  pinned rows stay at the top after the next render.
- Agents with sub-agents show a fold chevron; clicking it (or the icon) hides
  and reveals the tree; folded chevrons show the sub-agent count and urgency
  color; clicking a kept sub-agent focuses it and an unkept one peeks it.
- Narrowing the sidebar under 160 px shows the numbered rail with the `A`
  badge; `»` restores the saved width.
- With no agents, the empty-state message appears; no errors are reported.
