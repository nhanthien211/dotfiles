# tmux-new-bar

The tab strip for `tmux-new`'s top-bar card. It is the tmux-bar clone (job
labels, program icons, agent titles, drag-to-reorder, tab menu) adapted for the
tmux-new arrangement:

- The tab group sits compact at the **left edge of the top-bar card**, not
  centred over the window. The same card holds `tmux-commands` and
  `chat-switch` on the right.
- The active tab's accent fill is a separate selection layer behind the tabs.
  It is positioned from the measured tab widths and uses
  `transition("left", …)` / `transition("width", …)` so it slides and resizes
  to the newly selected tab, keeping tmux's accent fill, bold type and
  `accent_foreground` ink. Selection geometry is in layout px
  (`on_size_change` widths divided by `settings().zoom`); a rough 8 px/char
  estimate is used until the first measurement.
- On macOS, when the sidebar is hidden or collapsed to its rail, the bar
  resizes the `lights-gap` spacer in front of the top-bar card so the card and
  tabs stay right of the traffic lights (the same idea as Huntaway's
  `lightsPadding`).
- The bar does **not** draw the Spaces title badge: `tmux-spaces` draws its
  own full title via `insetTop`.

![Tmux new](preview.png)

## Layout contract (`layouts/tmux-new.json`)

The root is a `row`, `padding: 10`, `gap: 10`, `background: "canvas"`,
`titlebar: "none"`, `traffic_lights: [24, 20]`, with two columns:

- **`sidebar`**: `background` transparent, `gap: 10`, `size.px: 247`.
  - `brand` card: 35 px, `background: "background"`, 1 px `border` border,
    `radius: 8`, `window_drag: true`, `mod: "tmux-new-brand"`.
  - `sidebar-body` column, `size.weight: 1`, `gap: 10`, transparent; holds
    `spaces` (`tmux-spaces`, props `{ insetTop: 10, bg: "background" }`),
    `agents` (`tmux-agents`, props `{ bg: "background" }`) and
    `provider-usage` (props `{ bg: "background" }`). The transparent gaps show
    the root canvas; each pane paints its own background on its inner bordered
    area, so the top padding above borders shows canvas rather than a color
    strip.
- **`work`** column, `size.weight: 1`, `gap: 20`, transparent:
  - `work-top` row, 35 px, `window_drag: true`: leading `lights-gap` row
    (`size.px: 0`, resized by this mod) + `topbar` card
    (`size.weight: 1`, `window_drag: true`, `background: "background"`,
    1 px `border`, `radius: 8`, `padding: [0, 8]`).
    - `tabs` block: `size.weight: 1`, `mod: "tmux-new-bar"`.
    - `commands` block: `mod: "tmux-commands"`; self-resizes its width with
      `layout.resize { id: "commands", px }` (0 when nothing is runnable).
    - `chat-switch` block: `mod: "chat-switch"`, props `{ block: "chat-switch" }`;
      self-resizes to content + 8 px inset, or 0 with no supported agent.
  - `view` stack: `main` = the active tab's terminal pane (`radius: 8`) and
    `timeline` = `agent-chat` with props
    `{ follow: "threads.chat", stack: "view", child: "timeline", back: "main" }`,
    a 1 px `accent` node border and `radius: 8`. Both top borders start at the
    same y: sidebar brand + gap + `insetTop` = work topbar + 20 px gap.
    `Ctrl+Shift+K` (`keys.json` `layout:tmux-new`) toggles the switch through
    `chat-switch.chat`.

## Traffic-light spacer

`fitLights(zoom, cx)` runs from the root's `on_size_change` (so it reacts when
the sidebar is hidden, the window resizes, or the layout mounts):

```js
const sidebar = find(layout(), "sidebar");
const sb = sidebar && sidebar.hidden !== true ? Number(sidebar.size?.px ?? 0) : 0;
const reserve = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen &&
  root?.traffic_lights
  ? Math.max(0, (Number(root.traffic_lights[0]) + 64) / zoom - sb)
  : 0;
const px = Math.ceil(reserve);
if (px !== this.lightsFitted) run("layout.resize", { id: "lights-gap", px });
```

Expanded sidebar: `px = 0`. Collapsed rail (76 px on macOS): reserves the
remaining light width. Hidden sidebar: reserves the full light width.

## How it behaves

- Click: `tab.select { id }`. Double-click: `tab.rename { id }`. Right-click:
  the shipped `menu` overlay with `{ tab: "tab", target: { id, space } }`.
  Drag: after 4 px the held tab dims, an accent drop marker follows the
  pointer, and release calls `tab.move { id, index }` with the 1-based index.
- The tab group has `flex_shrink(1).min_w(0)`, so when space narrows or there
  are many tabs the group shrinks and labels truncate; the right-side blocks
  keep their natural width.
- Selection geometry is recalculated from measured tab widths; children are
  selection first, then tabs, so the selection paints behind the tab
  text/icons. The active tab's own content has no background fill.
- All colours come from `theme()` (`background`, `accent`, `accent_foreground`,
  `foreground`, `hover`, `dim` and working/blocked/done status colours). No
  hardcoded hex values.

## Checks

- `herdr-app check mods/tmux-new-bar` and `herdr-app check mods/chat-switch`
  pass.
- `herdr-app do layout.switch --name tmux-new`; `herdr-app status` reports
  `"errors": []`.
- Expanded: sidebar and top-bar cards sit on the same 35 px top row; Spaces and
  main top borders align. Collapsed rail or hidden sidebar: `lights-gap` grows
  and the top-bar card/tabs clear the traffic lights. Switching tabs slides the
  accent selection.
