# ade-bar

The tab strip for `ADE`'s separate top-bar tabs card. It is the tmux-bar
clone (job labels, program icons, agent titles, drag-to-reorder, tab menu)
adapted for the current ADE header:

- The tabs live in their own compact rounded card (`h(30)`, `rounded(8)`,
  `bg(t.surface)`) whose width fits the tab strip; it is not a full-width bar.
- No `+` button and no `│` dividers; tabs sit in a `4px` gap.
- Active tab (Option 1 / Huntaway selection card): a sliding `raised` chip,
  `rounded(6)`, 1px `accent + "59"` border, `t.accent` text/icon, medium
  weight. Inactive tabs are transparent with `t.muted` text and `t.dim` icons;
  hover fades a `t.hover` rounded-6 overlay in 110ms.
- The selection chip is positioned from measured tab widths (`on_size_change`
  widths divided by `settings().zoom`; 8px/char estimate until measured) and
  slides/resizes with `transition("left" / "width", 200ms ease-out)`.
- On macOS, when the sidebar is hidden or collapsed, it resizes the
  `lights-gap` spacer before the top-bar groups so the tabs card stays clear
  of the traffic lights (Huntaway's `lightsPadding` idea).
- It also keeps the separate right `actions` card sized around the visible
  run-command and chat-switch blocks.

![Tmux new](preview.png)

## Layout contract (`layouts/ade.json`)

Root: `row`, `padding: 10`, `gap: 10`, `background: "canvas"`,
`titlebar: "none"`, `traffic_lights: [24, 18]`.

- **`sidebar`** column, `size.px: 247`, `gap: 10`, transparent:
  - `brand` block: `size.px: 30`, `window_drag: true`,
    `background: "background"`, 1px `border`, `radius: 8`,
    `mod: "ade-brand"`.
  - `sidebar-body` column, `size.weight: 1`, `gap: 10`, transparent:
    `spaces` (`tmux-spaces`, props `{ bg: "background", insetTop: 10,
    radius: 8 }`), `agents` (`tmux-agents`, props `{ bg: "background",
    radius: 8 }`), `provider-usage` (`provider-usage`, props
    `{ bg: "background", radius: 8 }`). Transparent gaps show canvas; badges
    overhang outside borders.
- **`work`** column, `size.weight: 1`, `gap: 20`, transparent:
  - `work-top` row, `size.px: 30`, `gap: 0`, `window_drag: true`:
    - `lights-gap` row, `size.px: 0` (resized by this mod).
    - `tabs` block, `size.weight: 1`, `window_drag: true`,
      `mod: "ade-bar"`. The tabs block fills spare header width but the
      mod draws only the compact tabs card inside it.
    - `actions` row, `window_drag: true`, `background: "surface"`,
      `radius: 8`, no border/padding/gap; width resized by this mod:
      - `commands` block: `tmux-commands`, props `{ noInset: true }`.
      - `chat-switch` block: `chat-switch`, props `{ block: "chat-switch",
        noInset: true }`.
  - `view` stack:
    - `main`: active tab terminal pane (`pane` with `radius: 8`, 1px
      `border`, focus `accent`, `background: "background"`).
    - `timeline`: `agent-chat` with props `{ follow: "threads.chat",
      stack: "view", child: "timeline", back: "main" }`, `background:
      "background"`, `radius: 8`, 1px `accent` border.
    - `Ctrl+Shift+K` (`keys.json` `layout:ade`) toggles through
      `chat-switch.chat`.

Top-border alignment: brand `30` + sidebar gap `10` + Spaces `insetTop: 10`
= `50`; work-top `30` + work gap `20` = `50`; plus root padding `10` puts
both Spaces and main borders at `y = 60`.

## Spacers and sizing

`fitLights(zoom, cx)` runs on root `on_size_change`:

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

`fitActions(cx)` runs on root `on_size_change` and every 200ms (because
command/switch widths can change without changing the tabs block width):

```js
const cpx = Number(find(layout(), "commands")?.size?.px ?? 0) || 0;
const spx = Number(find(layout(), "chat-switch")?.size?.px ?? 0) || 0;
const gap = cpx > 0 && spx > 0 ? Number(actions.gap ?? 0) || 0 : 0; // layout has no gap
const px = cpx + spx > 0 ? Math.ceil(cpx + spx + gap) : 0;
if (px !== this.actionsFitted) run("layout.resize", { id: "actions", px });
```

The actions row has no layout gap; `chat-switch` adds an 8px left inset only
when the run command block is visible, so the switch stays unclipped when
alone and spaced correctly when both are shown.

## Tab behavior

- Click: `tab.select { id }`. Double-click: `tab.rename { id }`. Right-click:
  shipped `menu` overlay with `{ tab: "tab", target: { id, space } }`.
- Drag: 4px threshold; drop geometry uses measured widths and `4 * zoom`
  divider gap; release calls `tab.move { id, index }` (1-based).
- `flex_shrink(1).min_w(0)` lets the strip shrink and labels truncate when
  space is tight; right controls keep their natural size.
- Hover state (`this.hoverId`) fades an absolute `t.hover` overlay via
  `transition("opacity", 110ms ease-out)`; selection is painted behind tabs.
- Colours come from `theme()` only (`background`, `surface`, `raised`,
  `hover`, `border`, `accent`, `accent_foreground`, `foreground`, `muted`,
  `dim`, `working`, `blocked`, `done`). No hardcoded hex values.

## Checks

- `herdr-app check mods/ade-bar`, `check mods/chat-switch`,
  `check mods/ade-brand`, `check mods/tmux-commands` pass.
- `herdr-app do layout.switch --name ade`; `herdr-app status` reports
  `"errors": []`.
- Tabs card is sized to its tabs and separated from the actions card; active
  chip slides; no plus button; collapsed/hidden sidebar keeps tabs clear of
  traffic lights; switch is not clipped alone or with the run command.
