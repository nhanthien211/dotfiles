# Spaces picker

A telescope-style spaces picker in a centered dialog: the left `Spaces` pane lists every space with a one-letter jump chip; the right `Tabs` pane previews the tabs of the selected or hovered space. Opened from the tmux prefix with **Ctrl+Space**, then `s`. It has the same dialog, panes, badges and full-height layout as the layout picker, but **no search bar** — the jump letters are kept. There is no title bar, no Esc chip and no footer.

![Spaces picker](preview.png)

## What you see

A centered dialog 820 px wide and 70% of the window's height. Its frame is Herdr's dialog frame (the window behind is dimmed); the mod draws the panes inside with 8 px between the columns and 10 px around everything. The panes fill the dialog's height.

- **Title badges**: each pane's top border is a 1 px `t.border` line with a gap in the middle. A 16 px badge straddles that gap: 6 px of horizontal padding, square corners, a filled `t.accent` background, 11 px semibold `t.accent_foreground` text. The badge sits `mt(-8)` so half of it is above the line.
- **Spaces** pane, 300 px, full height:
  - A 34 px row per space, inset 2 px, `px(9)`, `rounded(7)`. Rows show, left to right: a 20 px jump-letter chip (outlined in `t.accent`, `rounded(5)`), an 18 px rounded Adobe-style monogram tile (`t.canvas` with a 1 px `t.border` outline, the space's colour for two uppercase letters; a branch icon instead for a worktree), the space name in 12.5 px (semibold when active), and the machine in `t.dim` for another computer.
  - Worktree spaces are nested under their main checkout with a 39 px indent and a branch icon.
  - The selected row is `t.selected`; another row under the pointer is `t.hover`; the row under the pointer also gets `t.hover` on direct hover. Clicking a space switches to it.
  - With no spaces, the pane says `No spaces`.
- **Tabs** pane, the rest of the width and full height:
  - A 30 px row per tab of the focused space: a status glyph (spinner while working, `●` blocked/done, `○` idle, `·` no agent), the 12 px tab name (semibold when active), `settled` when set, and the agents in the tab (`· who`) in `t.dim`.
  - The active tab of the active space is `t.raised`; rows use `t.hover` under the pointer. Clicking a tab switches to that tab.
  - With no tabs, the pane says `No tabs`.
- **No footer**.

## How it behaves

- **A space's letter** jumps to that space at once: lower-case letters are handed out first, then upper-case once `a`–`z` are used up. Letters last for the app session; a closed space gives its letter back. Type the letter while the dialog is open (no modifier).
- **↑ / ↓** move the selection and wrap; the Tabs pane previews the selected space.
- **Enter** switches to the selected space with `space.select {id}` and closes the dialog.
- **Hover** previews a space's tabs without moving the selection; moving away returns to the selected space's tabs.
- **Click** a space switches to it; clicking a tab closes the dialog and selects that tab (`tab.select {id}`).
- **Esc** closes without switching. The selection starts on the active space.
- The dialog waits for the worktree facts before drawing (`opacity` 0), so the list never reflows from flat to nested after it appears.

## Built from

- `mods/spaces-picker/mod.json`: `{ "place": "none", "title": "Spaces picker", "overlay": { "kind": "dialog", "width": 820, "height": 0.7 } }`. A dialog is centered by the app; `0.7` is 70% of the window height.
- `mods/spaces-picker/main.js`:
  - `herdr`: `agents`, `checking`, `closeOverlay`, `exec`, `panes`, `props`, `run`, `setShared`, `shared`, `spaces`, `theme`; `gpui-kit`: `View`, `div`, `svg`; `gpui-base`: `v_flex`, `h_flex`, `ScrollHandle`.
  - Space colors are stored as theme color names in shared `"space.colors"` (`ansi6`, `ansi3`, …) and read with `t[name]`; the monogram text uses the same colour, so the palette follows the theme. A stored hex value still works. `spaceAbbr(name)` takes the first two letters (uppercase), matching `tmux-spaces`.
  - `pane(title, body, width)` draws the telescope frame: `border_l/r/b(1)` in `t.border`, a 1 px top line split into two `flex_1` segments, and the badge between them as a 16 px `div` with `mt(-8)`, `bg(t.accent)` and `text_color(t.accent_foreground)`. An 8 px spacer clears the badge. A numeric `width` fixes the pane (Spaces, 300 px); otherwise it is `flex_1()`.
  - Root is `size_full()`, `p(10)`, on `t.popover`; the body row is `flex_1()`. The Spaces pane is `h_full()`; the Tabs pane is `flex_1().h_full()`. The lists are `flex_1().min_h(0)` with `overflow_y_scrollbar`; the spaces list has a `ScrollHandle`.
  - `HINTS` maps space ids to letters; `assign(list)` hands out `a`–`z` then `A`–`Z`, keeps used letters for the session, and gives a closed space's letter back. `typed(e)` returns a printable character only for plain presses, so letters jump but chords do not.
  - `rows()` nests worktree spaces under their repo; `spaceRow` and `tabRow` draw them. `open(space)` closes and runs `space.select {id}`; a tab click closes and runs `tab.select {id}`.
  - `init` focuses its own handle (and again after 100 ms, so the dialog takes the keyboard). The root `on_key_down` handles Escape, ↑/↓, Enter and the jump letters. During `herdr-app check` it stops after setting state: no focus timer and no git calls.
- Opened by `Ctrl+Space s` in `mods/tmux-prefix` (`["s", "Spaces picker", "mod.open", { name: "spaces-picker" }]`), or `herdr-app do mod.open --name spaces-picker`.

## Watch out

- **No search bar by design.** Plain letters are the jump keys, not a filter; adding a text field would take them away.
- **Dialogs center and dim; popups do not center.** The centered 70%-tall look uses `kind: "dialog"`.
- Jump letters come from a module-level `HINTS` map, so they survive closing/reopening and only reshuffle on a mod reload. Do not rely on a particular letter across reloads.
- The root must be `size_full()` and the panes `flex_1()` for the dialog height to be filled; the Spaces pane is a fixed 300 px wide.
- Worktree nesting depends on the git facts loaded in `loadGit`; the dialog stays invisible until they are known.
- The jump letters are shown as outlined accent chips, while the pane titles are filled accent badges; both use `theme()`.

## Done when

- `herdr-app check mods/spaces-picker` passes.
- `Ctrl+Space s` (or `herdr-app do mod.open --name spaces-picker`) opens a centered dialog about 70% as tall as the window, with `Spaces` and `Tabs` panes filling its height and no search bar or footer.
- Pressing a space's letter switches to it and closes the dialog; ↑/↓ then Enter also switches.
- Hovering a space shows that space's tabs on the right without moving the selection; clicking a tab switches to it.
- Worktree spaces sit under their main checkout with a branch icon; the active space is bold and selected.
- `herdr-app status` reports `errors: []` while the dialog is open.
