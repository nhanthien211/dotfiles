# tmux-new-brand

The traffic-light/brand card at the top of `tmux-new`'s sidebar (35 px tall).
It mirrors Huntaway's brand row without Huntaway's glass styling:

- Reserves room for macOS native traffic lights: `pl(76)` when expanded on
  macOS (not fullscreen), `pl(6)` when collapsed; `pl(12)` otherwise.
- Expanded: Herdr logo image (`frame/welcome/herdr.png`, 20 px, rounded 5) +
  semibold `Herdr` name in `t.foreground`, with the sidebar-toggle button on
  the right.
- Only the sidebar-toggle button is kept (no search button). It is 26 px,
  rounded 6, `t.muted` icon `icons/sidebar.svg` (copied from Huntaway's
  `sidebar.svg`), `t.hover` + `t.foreground` on hover, and stops mouse-down
  propagation so the `window_drag` block still drags the window elsewhere.
- Collapsed: hides the logo/name; on macOS it also hides the toggle (the
  traffic lights fill the rail, same as Huntaway); the `tmux-agents` rail's
  expand control restores the sidebar.

## Toggle behavior

`toggleSidebar()` reads the live `sidebar` node (width < 160 = narrow):
- Saves the current width in shared `sidebar.width` before collapsing, and
  writes `sidebar.collapsed` for older mods.
- Calls `layout.resize { id: "sidebar", px }`: collapsed to 76 px on macOS or
  44 px elsewhere; expands to the saved width (default 247 px).

## Checks

- `herdr-app check mods/tmux-new-brand` passes.
- Expanded card shows Logo + Herdr + toggle with traffic lights clear of the
  content; clicking the toggle collapses/expands the sidebar; collapsed rail
  keeps the traffic lights clear of the top-bar card.
