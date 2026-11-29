# Tmux prefix

Press **Ctrl+Space** and a which-key panel opens at the bottom of the window, listing the keys that can follow; press one and it runs that Herdr command. It is a prefix, not a mode: no toggle, nothing changes until you press the next key, and Escape (or an unbound key) closes it. Repeatable actions keep the panel open for 500 ms so `Ctrl+Space → →` moves twice.

![Tmux prefix](preview.png)

## What you see

A single rounded panel, half the window wide (the overlay is `width: 0.5`), centred horizontally, its bottom edge 100 px above the window's bottom — about 34 px above the status bar. It is drawn by the mod (`frame: "none"` on the overlay, `p(12)`, `gap(6)`, `rounded(10)`, 1 px `border` in `t.border`, `t.popover` background, 11.5 px text).

- **Title row**, 18 px content height: `Ctrl+Space` in 12 px bold `t.accent`; then an 11 px state word — `waiting for a key` in `t.muted`, or `Repeat · 500 ms` in `t.foreground` while the repeat window is open; then a spacer; then 10.5 px `t.dim` on the right: `Esc cancel · ^Space literal · ↻ repeats`.
- **Four columns** (`COLUMNS = 4`), filled top to bottom, each row 17 px with a 6 px gap: the key in 18 px bold `t.accent` (`←` `↓` `↑` `→` for the arrow keys, everything else literal), the label in `t.foreground`, and a right-aligned `↻` (8 px, 9.5 px `t.dim`) on repeatable rows.
- **Footer**, 10 px `t.dim`: `0–9 tabs (0 = 10) · arrows focus · ? all bindings`; after `?` it reads `? fewer bindings`.
- Short list (15 rows): `c % : x n p J K s w l t e z d`. `?` switches to the full list (29 rows) which adds the four arrow rows and `0`–`9`. Focus moves with the arrow rows only; the vim `h j k l` keys are deliberately not bound.
- `l` is `Layouts` (`mod.open {name: "layout-picker"}`): a two-column popup listing the layouts with their previews.
- `t` is `Themes` (`mod.open {name: "theme-picker"}`): the same two-column popup for themes, with a color preview.
- `e` is `Toggle sidebar` (`layout.toggle {id: "sidebar"}`): in the `tmux` layout it shows or hides the agents sidebar.

## How it behaves

- **Ctrl+Space** is bound in `keys.json` (`global` and `terminal` → `mod.open:tmux-prefix`; `mod:tmux-prefix` → `tmux-prefix.send-prefix`). The mod focuses its own root on init, so the next key goes to the panel.
- **A bound key** runs its command (`run(name, args)`) and, unless it is repeatable, closes the panel first. Repeatable rows start a `cx.timer.after(500)` guarded by a generation counter; pressing another repeatable key restarts it, and any other key or Escape closes.
- **Repeat forwarding**: while the repeat window is open, an unbound *plain* key is sent to the now-focused terminal with `hc(["keys", terminal, key])` (`` ` `` → `backslash`, `A` → `shift+a`, arrows/enter/tab/backspace/space by name) and closes. Outside the repeat window an unbound plain key only closes.
- **Ctrl+Space again** (inside the panel) sends a literal `ctrl+space` to the focused terminal through `hc`, so Ctrl+Space twice reaches the program.
- **?** toggles the full list, cancels the repeat window, and waits indefinitely. **Escape** closes. Clicking the panel keeps it; there are no click targets.
- **Placement** is two-phase because a popup is only as tall as its content and `at: "bottom"` is not a Herdr anchor: the first copy renders at the top with `opacity(0)` (when a viewport is known), calls `on_size_change`, and then **closes itself before** `openOverlay` reopens the same mod as a `frame: "none"` popup with `width: 0.5` and `at` = `(viewport.width - width) / 2`, `viewport.height - height - 100`. The props `{ placed: true, all }` stop the second copy from re-placing and carry the `?` state; toggling `?` re-opens once more so the bottom edge stays put.

## Built from

- `mods/tmux-prefix/mod.json`: `{ "place": "none", "title": "Tmux prefix", "overlay": { "kind": "popup", "at": "top", "frame": "none", "width": 0.5 } }`. The first frame's position is thrown away; see Placement.
- `mods/tmux-prefix/main.js`:
  - `REPEAT_MS = 500`, `COLUMNS = 4`, `BINDINGS` (each `[key, label, command, args?, repeatable?]`), `GLYPH` for arrows, `columns(items)` (top-to-bottom columns), `forwardKey(e, key)`.
  - `herdr`: `closeOverlay`, `focused`, `hc`, `nextCommand`, `openOverlay`, `props`, `run`, `theme`; `gpui-kit`: `View`, `div`; `gpui-base`: `v_flex`, `h_flex`.
  - A `cx.spawn` loop awaits `nextCommand()` forever: the `mod:tmux-prefix` Ctrl+Space binding arrives there and calls `send("ctrl+space")`.
  - Commands: `tab.new`, `tab.next`, `tab.prev`, `tab.select {index}`, `pane.split {direction}`, `pane.close`, `pane.go {direction}`, `pane.zoom`, `space.next`, `space.prev`, `layout.toggle {id}`, `window.minimize`, `mod.open {name}`.
  - Sends literal keys with `hc(["keys", <terminal>, <key>])`.
- `keys.json` (this repo): `global.ctrl-space` and `terminal.ctrl-space` → `mod.open:tmux-prefix`; `mod:tmux-prefix.ctrl-space` → `tmux-prefix.send-prefix`. No `keys.json` ships in the mod folder.

## Watch out

- **Popups ignore `height`** (even a fraction) and `at: "bottom"` falls back to the pointer. That is why placement measures then reopens; keep the close-before-open order — opening first and closing second hands the keyboard back to the terminal and leaves an info-only panel.
- **Physical vs logical px**: `window.viewport_size()` is physical; element sizes are window px. The numbers `-100` and `width: 0.5` are tuned on a 2560×1410 window; on another scale the gap changes but the panel stays at the bottom.
- **Ctrl+Space is taken from terminal programs**, including a real tmux. Ctrl+Space Ctrl+Space forwards a literal prefix; on macOS Ctrl+Space may be the input-source shortcut (System Settings → Keyboard → Shortcuts → Input Sources).
- **Repeat forwarding is ASCII-only** for letters, digits, space, unshifted punctuation, Enter/Tab/Backspace/arrows; shifted symbols, Unicode and modified chords are not replayed.
- `opacity(0)` hides the measuring copy; `closed` stops a dismissed copy from placing itself over whatever opened next.
- Adding an action means editing only `BINDINGS`; the panel, the `?` list and the repeat flag follow it.

## Done when

- `herdr-app check mods/tmux-prefix` passes.
- `Ctrl+Space` opens the panel at the bottom, half the window wide, and pressing `c` creates a tab immediately; a long pause leaves the panel open.
- `Ctrl+Space e` shows/hides the agents sidebar in the `tmux` layout (and Herdr's sidebar in `main`, same node id), then the panel closes.
- `Ctrl+Space → → ←` moves focus two panes forward then one back, and the panel closes ~500 ms after the last key. `Ctrl+Space h` does nothing (the vim keys are unbound).
- `Ctrl+Space l` opens the layout picker; ↑/↓ move, Enter switches layout, Esc closes it.
- `Ctrl+Space t` opens the theme picker; ↑/↓ move, Enter applies, Esc closes it.
- `?` shows all 29 rows including arrows and `0`–`9`, and stops the repeat timeout; Escape closes without typing.
- `Ctrl+Space Ctrl+Space` types a literal prefix in the focused terminal.
- The screenshot `preview.png` matches the panel described above.
