# tmux-new-bar

The top-left tab strip for the `tmux-new` layout's right-hand work column. It
is the tmux-bar clone (job labels, program icons, agent titles,
drag-to-reorder, tab menu) adapted for tmux-new:

- The tab group sits compact at the **left edge of the work column**, instead
  of being centred over the whole window. The right side of the 35 px work
  top bar holds `tmux-commands` (the run command) and `chat-switch`.
- The active tab's accent fill is a separate selection layer behind the tabs.
  It is positioned from the measured tab widths and uses
  `transition("left", …)` / `transition("width", …)` so it slides and resizes
  to the newly selected tab, keeping tmux's accent fill, bold type and
  `accent_foreground` ink.
- The bar does **not** draw the Spaces title badge: tmux-new's sidebar starts
  below the blank window header and lets `tmux-spaces` draw its full own title
  (via `insetTop`).

![Tmux new](preview.png)

## Layout contract (`layouts/tmux-new.json`)

The layout root is a column: a blank 35 px `header` row (window drag, traffic
light line), then a `body` row with the tmux sidebar and the `work` column.
Only `work` has a tab bar; the main pane below it is 35 px shorter than the
sidebar.

- `tabs` block: `size: { weight: 1 }`, `mod: "tmux-new-bar"`.
- `commands` block: `mod: "tmux-commands"`; it resizes itself with
  `layout.resize { id: "commands", px }` (0 when the folder has no commands).
- `chat-switch` block: `mod: "chat-switch"`,
  `props: { block: "chat-switch" }`. It sizes itself with
  `layout.resize { id: "chat-switch", px }` (0 when the shown tab has no
  supported agent, otherwise the switch width plus 8 px right inset).
- `view` stack: `main` = the active tab's terminal pane, `timeline` =
  `agent-chat` with `{ follow: "threads.chat", stack: "view", child: "timeline",
  back: "main" }` and a 1 px `accent` border on its block so Timeline has the
  same frame as the focused terminal pane. `Ctrl+Shift+K` (`keys.json`
  `layout:tmux-new`) toggles the switch through `chat-switch.chat`.

## How it behaves

- Click: `tab.select { id }`. Double-click: `tab.rename { id }`. Right-click:
  the shipped `menu` overlay with `{ tab: "tab", target: { id, space } }`.
  Drag: after 4 px the held tab dims, an accent drop marker follows the
  pointer, and release calls `tab.move { id, index }` with the 1-based index.
- The tab group has `flex_shrink(1).min_w(0)`, so when the window narrows or
  there are many tabs the group shrinks and labels truncate; the right-side
  blocks keep their natural width.
- Selection geometry uses `on_size_change` widths (window px, divided by
  `settings().zoom` for layout coordinates). A rough 8 px/char estimate is
  used only until the first measurement. Children are selection first, then
  tabs, so the selection paints behind the tab text/icons; the active tab's
  own content has no background fill.
- All colours come from `theme()` (`background`, `accent`,
  `accent_foreground`, `foreground`, `hover`, `dim` and the working/blocked/done
  status colours). No hardcoded hex values.

## Checks

- `herdr-app check mods/tmux-new-bar` and `herdr-app check mods/chat-switch`
  pass.
- `herdr-app do layout.switch --name tmux-new`; `herdr-app status` reports
  `"errors": []`.
- The blank 35 px header stays above the traffic lights; the sidebar and its
  full Spaces badge start below it; tabs start at the work column's left edge
  and slide; the run command and chat-switch sit at the right.
