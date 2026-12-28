# Tmux prefix

Press **Ctrl+Space** and a which-key panel opens at the bottom of the window, listing the keys that can follow; press one and it runs that Herdr command. It is a prefix, not a mode: no toggle, nothing changes until you press the next key, and Escape (or an unbound key) closes it. Repeatable actions keep the panel open for 500 ms so `Ctrl+Space → →` moves twice.

![Tmux prefix](preview.png)

## What you see

A single telescope pane half the window wide, centered horizontally, its bottom edge 100 px above the window's bottom. It is drawn by the mod (`frame: "none"`): the root has only `pt(10)` so the badge has room above the line; the pane is capped at 1040 px and centered, and draws the `t.popover` background, side/bottom borders in `t.border`, rounded bottom corners, and a 12 px body. Text is 11.5 px.

- **Title**: the `Actions` badge straddles the pane's top border, exactly like the pickers (16 px high, `mt(-8)`, `px(6)`, square corners, `bg(t.accent)`, 11 px semibold `t.accent_foreground`). There is no separate title row, status line, or key-usage note.
- **Four relation columns**, left to right: `Spaces`, `Tabs`, `Panes`, `Tools`. Each heading is centered, 10.5 px semibold `t.dim`, with no icon. Rows are sorted by key alphabetically within each column.
- Each row is 20 px with a 6 px gap: the key in 18 px bold `t.accent` (`←` `↓` `↑` `→` for the arrow keys, everything else literal), a 10 px chevron-right icon, the label in 12.5 px `t.foreground`, and a right-aligned `↻` (8 px, 9.5 px `t.dim`) on repeatable rows.
- Columns share the pane width. On a narrow window the layer drops to three, two or one columns only when each readable column would be under 180 px; whole groups stack instead of splitting.
- Short list (17 rows): `Spaces` (J K s w), `Tabs` (n p r), `Panes` (% : x z), `Tools` (c e l o t T). `?` switches to the full list (31 rows), adding the arrow focus keys to `Panes` and `0`–`9` to `Tabs`. Focus moves with the arrow rows only; the vim `h j k l` keys are deliberately not bound. There is no window action.
- `c` is `Commands` (`mod.open {name: "command-picker"}`): the command picker dialog for the focused repository. New tab has no prefix key.
- `l` is `Layouts` (`mod.open {name: "layout-picker"}`): a two-column popup listing the layouts with their previews.
- `t` is `Themes` (`mod.open {name: "theme-picker"}`): the same two-column popup for themes, with a color preview.
- `T` (Shift+T) is `Theme editor` (`mod.open {name: "theme-editor"}`): the create/edit theme form.
- `e` is `Toggle sidebar` (`layout.toggle {id: "sidebar"}`): in the `tmux` layout it shows or hides the agents sidebar.

## How it behaves

- **Ctrl+Space** is bound in `keys.json` (`global` and `terminal` → `mod.open:tmux-prefix`; `mod:tmux-prefix` → `tmux-prefix.send-prefix`). The mod focuses its own root on init, so the next key goes to the panel.
- **A bound key** runs its command (`run(name, args)`) and, unless it is repeatable, closes the panel first. Repeatable rows start a `cx.timer.after(500)` guarded by a generation counter; pressing another repeatable key restarts it, and any other key or Escape closes.
- **Repeat forwarding**: while the repeat window is open, an unbound *plain* key is sent to the now-focused terminal with `hc(["keys", terminal, key])` (`` ` `` → `backslash`, `A` → `shift+a`, arrows/enter/tab/backspace/space by name) and closes. Outside the repeat window an unbound plain key only closes.
- **Ctrl+Space again** (inside the panel) sends a literal `ctrl+space` to the focused terminal through `hc`, so Ctrl+Space twice reaches the program.
- **?** toggles the full list, cancels the repeat window, and waits indefinitely. **Escape** closes. Clicking the panel keeps it; there are no click targets.
- **Placement** is two-phase because a popup is only as tall as its content and `at: "bottom"` is not a Herdr anchor: the first copy renders at the top with `opacity(0)` (when a viewport is known), calls `on_size_change`, and then **closes itself before** `openOverlay` reopens the same mod as a `frame: "none"` popup with `width: 0.5` and `at` = `{ x: (viewport.width - width) / 2, y: viewport.height - height - 100 }`. The props `{ placed: true, all }` stop the second copy from re-placing and carry the `?` state.

## Built from

- `mods/tmux-prefix/mod.json`: `{ "place": "none", "title": "Tmux prefix", "overlay": { "kind": "popup", "at": "top", "frame": "none", "width": 0.5 } }`. The first frame's position is thrown away; see Placement.
- `mods/tmux-prefix/main.js`:
  - `REPEAT_MS = 500`, `MAX_COLUMNS = 4`, `MIN_COLUMN = 180`, `COLUMN_WIDTH = 260`, `BOTTOM_INSET = 100`, `DIGITS`, `BINDINGS` (each `[key, label, command, args?, repeatable?]`), `GROUPS` (label and keys), `GLYPH` for arrows, `grouped(rows)` (groups + sort by key, unmatched rows under `More`), `groupColumns(groups, count)` (pack into the shortest column), `columnCount(width)`, `panelWidth()`, `forwardKey(e, key)`.
  - `herdr`: `checking`, `closeOverlay`, `focused`, `hc`, `nextCommand`, `openOverlay`, `props`, `run`, `theme`; `gpui-kit`: `View`, `div`, `svg`; `gpui-base`: `v_flex`, `h_flex`.
  - `pane(t, title, body)` draws the telescope frame: `t.popover` background, `border_l/r/b(1)` in `t.border`, rounded bottom corners, a 1 px top line split into two `flex_1` segments, and the badge between them. An 8 px spacer clears the badge. The pane is `max_w(1040)` and the body is `p(12)`, `gap(6)`: the grouped columns.
  - The root is `pt(10)` only; a centered `h_flex` holds the capped pane. The measured copy reopens at `{ x: (viewport.width - width) / 2, y: viewport.height - height - 100 }` with `width: 0.5`, so it is half the window and has a bottom inset.
  - A `cx.spawn` loop awaits `nextCommand()` forever: the `mod:tmux-prefix` Ctrl+Space binding arrives there and calls `send("ctrl+space")`. During `herdr-app check` it returns before focusing or starting that loop.
  - Commands: `tab.next`, `tab.prev`, `tab.select {index}`, `pane.split {direction}`, `pane.close`, `pane.go {direction}`, `pane.zoom`, `space.next`, `space.prev`, `layout.toggle {id}`, `mod.open {name}`.
  - Sends literal keys with `hc(["keys", <terminal>, <key>])`.
- `keys.json` (this repo): `global.ctrl-space` and `terminal.ctrl-space` → `mod.open:tmux-prefix`; `mod:tmux-prefix.ctrl-space` → `tmux-prefix.send-prefix`. No `keys.json` ships in the mod folder.

## Watch out

- **Popups ignore `height`** (even a fraction) and `at: "bottom"` falls back to the pointer. That is why placement measures then reopens; keep the close-before-open order — opening first and closing second hands the keyboard back to the terminal and leaves an info-only panel.
- **Physical vs logical px**: `window.viewport_size()` is physical; element sizes are window px. Placement uses `y = viewport.height - height - 100`, so the panel keeps its bottom inset; `width: 0.5` centers a half-window box. The pane inside is capped at 1040 px, so a wide screen keeps extra side padding.
- **Ctrl+Space is taken from terminal programs**, including a real tmux. Ctrl+Space Ctrl+Space forwards a literal prefix; on macOS Ctrl+Space may be the input-source shortcut (System Settings → Keyboard → Shortcuts → Input Sources).
- **Repeat forwarding is ASCII-only** for letters, digits, space, unshifted punctuation, Enter/Tab/Backspace/arrows; shifted symbols, Unicode and modified chords are not replayed.
- `opacity(0)` hides the measuring copy; `closed` stops a dismissed copy from placing itself over whatever opened next.
- Adding an action means editing only `BINDINGS`; the panel, the `?` list and the repeat flag follow it.

## Done when

- `herdr-app check mods/tmux-prefix` passes.
- `Ctrl+Space` opens the panel half the window wide, centered, 100 px above the bottom, and pressing `c` opens the Commands popup immediately; a long pause leaves the panel open.
- `Ctrl+Space e` shows/hides the agents sidebar in the `tmux` layout (and Herdr's sidebar in `main`, same node id), then the panel closes.
- `Ctrl+Space c` opens the `command-picker` dialog; the prefix panel closes.
- `Ctrl+Space → → ←` moves focus two panes forward then one back, and the panel closes ~500 ms after the last key. `Ctrl+Space h` does nothing (the vim keys are unbound).
- `Ctrl+Space l` opens the layout picker; ↑/↓ move, Enter switches layout, Esc closes it.
- `Ctrl+Space t` opens the theme picker; ↑/↓ move, Enter applies, Esc closes it.
- `Ctrl+Space T` (Shift+T) opens the theme editor form; `herdr-app check mods/tmux-prefix` passes.
- `?` shows all 30 rows, adding arrows to `Panes` and `0`–`9` to `Tabs`; it stops the repeat timeout, and Escape closes without typing.
- `Spaces`, `Tabs`, `Panes` and `Tools` have centered, icon-free headings; rows are sorted by key with a chevron between key and label, and groups stay together when the window is narrow. `d` does nothing; the window action is unbound.
- `Ctrl+Space Ctrl+Space` types a literal prefix in the focused terminal.
- The screenshot `preview.png` matches the panel described above.
