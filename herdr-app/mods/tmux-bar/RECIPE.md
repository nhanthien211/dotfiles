# Tmux

A Herdr layout that looks like the tmux setup in `tmux/tmux.conf`: a single 44 px bar at the top with only the window list, centred in the whole bar (`status-justify absolute-centre`), small rounded panes separated by thin gaps, no pane headers and no buttons, and a left sidebar holding only the shipped **Agents** pane, hidden until you press `Ctrl+Space`, `e`. Each tab follows its program the way Herdr's own tab bar does: the program's icon and name, and an agent's live title while it runs; a name the person set with `tab.rename` stays. The active tab is filled with the theme's accent colour, with a working agent's spinner before the name and a blocked/done dot after it. Every colour comes from `theme()`, so picking another theme (or writing `themes/<name>.json` later) restyles the bar and terminals together.

The tab strip has priority: as the window narrows, the usage block on the right shrinks first; the tabs keep their natural width and only their labels truncate once the usage block is gone and there is no room left.

![Tmux](preview.png)

## What you see

The window, top to bottom:

- **Tab bar**, 44 px, background `t.background` — the same colour as the terminals. Below it the pane area sits on the theme's `canvas`, so the bar reads as one strip and the panes as cards on a darker surface, like the default layout.
  - Items are centred: a spacer as wide as the usage block, a `flex_1` spacer, the tab group, another `flex_1` spacer. With one tab, or many, the group sits in the middle of the whole window, not after a left cluster. The group takes its natural width; it shrinks only when the usage block has already gone to zero.
  - Each tab item is full bar height as the click target; its content is a square block with `mx(4)`, `px(6)`, `py(2)`, `gap(6)`, 13 px text: the program's 13 px icon, then its name. The name is the program's display name (`Claude Code`, `Neovim`, `zsh`, `Terminal`); an agent's own live title replaces it while that title says something useful, and a tab the person renamed (`tab.rename`, `tab.new {name}`) keeps that name. That leaves 11 px above and below the 22 px block, 4 px between the block and the divider, and 6 px inside the block before the text.
  - The icon comes from the app's program table (`PaneInfo.program.icon`: `icons/opencode.svg`, `icons/nvim.svg`, `icons/shell.svg`, …). A one-colour glyph (`tint: true`) is drawn with `svg()` and tinted with the tab's own ink — `t.accent_foreground` on the active accent fill, `t.foreground` otherwise — so it follows the theme; a picture icon (`tint: false`) keeps its colours and drops to 75% opacity on inactive tabs. A program with no icon shows only text.
  - Active tab: `t.accent` block, `t.accent_foreground`, bold — the tmux current-window fill, inset from the bar edges and divider.
  - Inactive tab: `t.foreground`; `t.hover` on the block.
  - Between items, a 1 px × 14 px `t.dim` divider, centred with 15 px above and below in the 44 px bar (the tab text is 13 px).
  - Status marks: an 11 px spinner (`mods/workspace-chrome/spinner.svg`) in `t.working` before the name while an agent works; a 6 px round dot in `t.blocked` or `t.done` after the name otherwise. Idle and agentless tabs show nothing.
- **Panes** below the bar are small rounded cards: 1 px frame in `t.border`, the focused pane's frame in `t.dim`, `radius: 6`, and a 4 px gap between them in both directions, so the theme's `canvas` shows through as a thin line of space. The gap applies between panes, not around the outside of the window; a tab with one pane is still a card (`lone: true`). No pane header: no path, process, split/zoom/close buttons.
- **Sidebar**, hidden at first and placed *below* the tab bar (so the bar keeps the full window width and the macOS window buttons never sit over the list): 268 px wide, `min: 44`, `max: 480`, `t.chrome` background, a 1 px `t.border` divider from the panes. It holds one block, the shipped `agents` mod, which draws its own `Agents` heading, sort button, status groups and scrollable rows exactly as in Herdr's default layout — just without the spaces list or the footer. Narrow it under 160 px and the shipped mod switches to its numeric rail.
- Terminal text is inset 4 px vertically and 6 px horizontally (`terminal_padding`).
- On macOS the system window buttons are drawn over the bar at `traffic_lights: [16, 16]`. The tab group is centred and keeps priority over the usage block, so at extreme widths it can reach the buttons; the system title bar is hidden (`titlebar: "none"`) because the bar is the title bar.

Nothing else: no spaces list, no status bar, no Files/Changes panel, no `+` menu, no palette button, no window buttons. The sidebar is off by default; nothing appears on the left until you toggle it.

## How it behaves

- **Click** a tab: `tab.select {id}`. Presses stop propagation, because the bar block is `window_drag: true` (drag empty bar space to move the window, double-click it to maximize).
- **Right-click** a tab: opens the shipped `menu` overlay with `{tab: "tab", target: {id, space}}` — Rename, Close, Move and the rest. With pane headers gone this is the only mouse route to close a tab.
- **New tab / split / zoom / close pane**: the existing keys in `keys.json` (`cmd-t`, `cmd-d`, `cmd-shift-d`, `cmd-shift-enter`, `cmd-shift-w`) and the tmux-prefix panel (`Ctrl+Space`, then `c`, `%`, `:`, `x`, `z`). The bar deliberately has no `+`.
- **Spaces**: not in the bar. `ctrl-1`…`ctrl-9`, `cmd-alt-[` / `cmd-alt-]`, and the spaces picker (`Ctrl+Space`, `s`) still work.
- **Sidebar**: `Ctrl+Space`, then `e` runs `layout.toggle {id: "sidebar"}` (a binding in `mods/tmux-prefix/main.js`). It starts hidden (`hidden: true` in the layout); showing it splits 268 px off the left of the pane area below the bar, and every pane in the tab reflows wider/narrower like any resized window. The shipped `agents` mod fills it, including click-to-focus, pinning, sub-agent folding and the sort menu. The state survives restarts as a layout click; hide it again to get the no-sidebar look back.
- **Narrowing the window**: the tab group keeps its natural width and the usage block on the right shrinks, down to 0, so the tabs stay whole. Only after the usage block is gone do the tabs shrink (`flex_shrink(1)`, `min_w(0)`) and their names truncate. The group stays centred on the whole window by reserving the usage block's live width on the left.
- **Theming**: switching theme (or adding a custom theme) changes the bar with no code edit: accent, foreground, dim, border, background and the three status colours all come from `theme()`. The pane frames use `border` and `dim`; the active tab fill is `accent`.
- **Titles and icons follow the program**: run `nvim`, `lazygit` or an agent in a tab and its icon and name change with it, with no rename. When the program is an agent, its own reported title (minus a status glyph) is used while it is telling — not the terminal address, not just the program name, not a bare path, not `user@host`. Quitting the program returns the tab to the shell's name. Double-clicking a tab (or the tab menu's Rename) sets a name the person owns; it stays through program changes until cleared with `tab.rename` to `""`.

## Built from

- `layouts/tmux.json` (Herdr's config home; this repo links it): root `column`, `titlebar: "none"`, `traffic_lights: [16, 16]`, `background: "canvas"`, `gap: 0`, `resizable: false`, `terminal_padding: [4, 6]`, `preview: "mods/tmux-bar/preview.png"`.
  - child `topbar`: `row`, `size: {px: 44}`, `resizable: false`, `window_drag: true`, `background: "background"`.
    - child `tabs`: `block`, `size: {weight: 1}`, `content: {mod: "tmux-bar", props: {reserveLeft: 580}}`. `reserveLeft` is now the cap, not a fixed reservation.
    - child `usage`: `block`, `size: {px: 580}`, `min: 0`, `max: 580`, `content: {mod: "provider-usage"}`. The tab bar resizes this block as the window narrows.
  - child `body`: `row`, `gap: 0`, `divider: {width: 1, color: "border"}`.
    - child `sidebar`: `column`, `size: {px: 268}`, `min: 44`, `max: 480`, `hidden: true`, `background: "chrome"`, `resizable: false`, holding one `block` `agents` with `content: {mod: "agents"}` (the shipped agents pane).
    - child `main`: `block`, `content: {tab: "active", pane: {gap: 4, radius: 6, lone: true, background: "background", border: {width: 1, color: "border"}, focus: {width: 1, color: "dim"}}}`.
- `mods/tmux-bar/mod.json`: `{ "place": "none", "title": "Tmux tabs" }`.
- `mods/tmux-bar/main.js`:
  - `gpui-kit`: `View`, `div`, `svg`, `image`; `gpui-base`: `h_flex`; `herdr`: `spaces`, `panes`, `run`, `theme`, `window`, `openOverlay`, `props`, `settings`, `layout`, `shared`.
  - `usageWidth()` reads `shared("tmux.usageWidth")` (reported by `provider-usage`'s `on_size_change`), with the layout node and `reserveLeft` as fallbacks. `fit()` runs on every size change: it estimates the tab strip's natural width (8 px a character at 13 px, capped at 170 px / 21 characters per name, the item's 20 px of margins and padding, its 13 px icon, its status mark, 1 px dividers, plus an 8 px safety), computes `target = min(580, (windowWidth - tabsNeeded) / 2)`, and calls `layout.resize {id: "usage", px: target}` when it changes.
  - `spaces().find(s => s.active).tabs` (`TabInfo`: `id`, `name`, `named`, `active`, `status`); `panes()` (`PaneInfo`: `tab`, `title`, `program` → `name`, `icon`, `tint`, `agent`); `window()` for `platform`, `titlebar`, `fullscreen`.
  - `leadFor(tab)` picks the tab's agent pane first, else its first pane — the same choice as Herdr's `sheet-tabs`/`tabs`. `label(tab, lead)` copies their `clean()` + `label()`: a `named` tab keeps `name`; otherwise the base is `program.name` (or "Terminal"), and an agent whose cleaned `title` is telling replaces it. No stored state: the visible name and icon are derived on every render, so they follow the live data and revert when the program exits.
  - Commands: `tab.select {id}`; overlay `menu` with `{tab: "tab", target: {id, space}}`.
  - Shipped art: `mods/workspace-chrome/spinner.svg` 11 px, spinning at 900 ms. Program icons come from the app (`icons/` in the app home) through `PaneInfo.program`; the bar draws none itself.
  - The bar is: a fixed spacer as wide as the live usage block, a `flex_1()` spacer, the tab group `h_flex().flex_shrink(1).min_w(0)`, a `flex_1()` spacer. That reservation plus the two flex spacers centre the group on the whole window. Tab items are `own(h_flex())` with the block content inside, where `own` stops left and right mouse-down propagation so the drag region doesn't swallow clicks.
  - `provider-usage` reports its measured width as `setShared("tmux.usageWidth", width)`; the tab bar reserves that live value, because `layout()` carries the file's `px` rather than a resize.
- No `keys.json` and no `settings.json` change; the layout is selected with `layout.switch {name: "tmux"}` or by cycling (`cmd-shift-l`).

## Watch out

- **Separate files**: the layout is `layouts/tmux.json`, not inside the mod folder. Sharing this needs both the layout file and `mods/tmux-bar/`; the mod alone shows nothing.
- **Two themes, one bar**: the bar reads `theme()`, so it always follows the shown theme. Do not hardcode hex values into `main.js` if a custom theme should keep working; add a `themes/<name>.json` and pick it instead.
- **The gap is the canvas colour**: panes are `background`, the 4 px gaps show the root's `canvas`. A custom theme that makes those two colours equal hides the gap and leaves only the 1 px frames separating panes.
- **Gaps are between panes only**: `gap: 4` does not add air around the outside of the window, so the outer pane corners meet the window edge. Adding `padding` to `main` would inset them, but the bar would then no longer touch the pane row.
- **Frame widths are stable**: focus changes only the frame colour (`border` → `dim`), never its width, so focusing a pane does not reflow its terminal. A 1 px inset outline would shift text by 1 px.
- **One pane is a card too**: `lone: true` draws the frame and radius even without a split, unlike the earlier tmux edge-to-edge single pane. Set `lone: false` to drop the frame when a tab has only one pane.
- **The sidebar sits below the bar on purpose**: at full window height (like `main`) the macOS window buttons would land on the agents heading. Keeping it inside the `body` row leaves the tab bar full width and the lights over the bar.
- **The shipped `agents` mod reads the `sidebar` id**: it measures its rail at widths under 160 px and its collapsed `»` button resizes the node with that id. Renaming the sidebar node breaks the rail and the toggle binding.
- **`Ctrl+Space`, `e` is shared with any layout**: it runs `layout.toggle {id: "sidebar"}`, so while `main` is shown it toggles Herdr's own sidebar too.
- **Hidden is a persisted click**: the first `hidden: true` sets the opening look; after you toggle, `layouts/.state/` remembers your choice. `layout.hide {id: "sidebar"}` puts it back.
- **Windows/Linux have no window buttons**: the system title bar is hidden and the bar draws none (macOS supplies traffic lights). Drag the bar or use `cmd-m` / `cmd-q`; there is no on-screen minimize/maximize/close.
- **Tabs follow the program, not the tab document**: `tab.rename` writes a name; the bar only *derives* what to show. An unnamed tab therefore shows `zsh`, `nvim` or the agent's title, not its number, and switching programs changes it without touching the tab. Keep `tab.named`/`tab.name` for the rename, and reset a name with `tab.rename` to `""` to go back to following.
- **The title filter is deliberate**: an agent's `title` is used only when it differs from the terminal address and the program name, contains no `user@host`, is not a path (`~/…`, `C:\…`) and is not just the program key. Removing a condition brings back the noise real shells and editors set (paths, `user@host`, glyphs).
- **Icon tint follows the tab's ink**: tinted SVGs use `t.accent_foreground` on the active fill and `t.foreground` otherwise, so a theme that changes either keeps them readable. Full-colour pictures can't be tinted; they get 75% opacity when inactive instead. A program with no icon leaves the name only (agent lists still fall back to their letter tile).
- **The screenshot is live content**: `preview.png` was captured from a real one-pane shell tab in this setup, after the restore that follows the 0.1.21 restart, so it shows this machine's prompt and repository folder, not artwork.
- **Tab priority is measured, not a flex ratio.** The mod estimates the strip's natural width (8 px a character, capped at 21 characters, item padding, the 13 px icon, status marks, dividers, 8 px safety) and shrinks the usage block to `(window - tabs) / 2`. The division by two is what keeps the group centred: it needs the usage width on both sides of the window's centre. A font change, a different name cap or extra per-item art means updating the estimate.
- The usage block can shrink to 0 (`min: 0, max: 580`); `provider-usage` clips from the left and keeps its rightmost content (`justify_end` + `overflow_hidden`). Only below the strip's natural width do the tab labels truncate.
- The tab count is not limited on purpose: once there is no usage block left and the window is still narrower than the strip, the names truncate rather than scrolling. There is no `+` and no wheel-to-switch here; both were left out to keep the bar to the tab part only.

## Done when

- `herdr-app check mods/tmux-bar` passes.
- `herdr-app do layout.switch --name tmux` shows the bar with no sidebar and no pane headers; `herdr-app status` reports `"errors": []`.
- With 1 tab and with 4 tabs, the group stays centred in the window. Shrinking the window first shrinks the usage block on the right (at 800 and 600 px the tabs stay whole, the usage becomes compact; at 300 px the tabs are still whole and the usage is nearly gone). Only below the strip's natural width do the tab labels truncate.
- `provider-usage` writes `tmux.usageWidth` as it resizes; the tabs stay centred at every width because the left reserve tracks it.
- Splitting a pane (`cmd-d`) leaves a 4 px canvas gap in both directions and rounds every pane's corners; the focused pane's frame turns `dim`; a one-pane tab is a single rounded card.
- `Ctrl+Space`, `e` shows the agents sidebar (heading, groups, rows, sort button) and hides it again; the pane area reflows and the tab list stays centred. A fresh look at the layout starts with it hidden.
- Clicking a tab selects it; right-clicking one opens the tab menu and closing it works.
- A tab running an agent shows that program's icon and its live title; a plain shell tab shows the shell icon and name; `tab.rename` sticks through both; running `tab.rename` with `""` goes back to following. The active tab's icon switches to `accent_foreground` with its text, and back.
- Switching to another theme, or adding a custom theme and picking it, changes the bar's colours without editing `main.js`.
- `cmd-shift-l` cycles away to `main` and back to `tmux`.
