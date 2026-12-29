# ade-brand

The traffic-light/brand card at the top of `ADE`'s sidebar. The layout
block is 30px tall, `background: "background"`, 1px `border`, `radius: 8`,
`window_drag: true`; the mod draws the content (no own background/border):

- Reserves macOS native traffic-light room (`traffic_lights: [24, 18]`):
  `pl(76)` when expanded on macOS (not fullscreen), `pl(6)` when collapsed;
  `pl(12)` elsewhere.
- Expanded: Herdr logo (`frame/welcome/herdr.png`, 20px, rounded 5) + semibold
  `Herdr` name in `t.foreground`, plus the sidebar-toggle button on the right.
- Only the sidebar-toggle button is kept (no search button): 26px, rounded 6,
  `icons/sidebar.svg` (copied from Huntaway), `t.muted` icon; hover is a
  `t.hover` overlay fading opacity in 110ms with `t.foreground` icon, and it
  stops mouse-down propagation so the `window_drag` block still drags the
  window elsewhere.
- Collapsed: hides logo/name; on macOS also hides the toggle (traffic lights
  fill the rail, like Huntaway); the `tmux-agents` rail's expand control
  restores the sidebar.

## Toggle behavior

`toggleSidebar()` reads the live `sidebar` node (width < 160 = narrow):
- Saves current width in shared `sidebar.width` before collapsing and writes
  `sidebar.collapsed` for older mods.
- Calls `layout.resize { id: "sidebar", px }`: collapsed to 76px on macOS or
  44px elsewhere; expands to saved width (default 247px).

## Checks

- `herdr-app check mods/ade-brand` passes.
- Expanded card shows logo + Herdr + toggle with traffic lights clear;
  clicking toggle collapses/expands; collapsed rail keeps traffic lights clear
  of the top-bar tabs/actions cards.
