# Layouts

A telescope-style layout picker in a centered dialog: three bordered panes, each named by a filled badge centred on its top border. The left column stacks a `Layouts` search box over a `Results` box; the `Preview` pane fills the height on the right. The dialog is 70% of the window's height. Opened from the tmux prefix with **Ctrl+Space**, then `l`. There is no title bar, no Esc chip, no footer, and no jump letters.

![Layouts](preview.png)

## What you see

A centered dialog 820 px wide and 70% of the window's height. Its frame is Herdr's dialog frame (the window behind is dimmed); the mod draws the panes inside with 8 px between the columns and 10 px around everything. The panes fill the dialog's height.

- **Title badges**: each pane's top border is a 1 px `t.border` line with a gap in the middle. A 16 px badge straddles that gap: 6 px of horizontal padding, square corners, a filled `t.accent` background, 11 px semibold `t.accent_foreground` text. The badge sits `mt(-8)` so half of it is above the line.
- **Left column**, 280 px, two boxes with 12 px between them:
  - **Layouts** pane, 48 px fixed: the badge `Layouts` on its top border, then a 32 px search row — a 14 px search icon in `t.dim` and an empty text field (no placeholder), inset 8 px.
  - **Results** pane, the rest of the height: the badge `Results` on its top border, then a scrolling list of matching layouts from `layouts()`. A 34 px row is inset 2 px, `px(9)`, `rounded(7)`. The title is the name Herdr shows: `main` is `Herdr`, `terminals` is `Terminals`, `win98` is `Herdr 98`; a personal layout shows its file name. When the title differs, the file name follows in 10 px `t.dim`. The shown layout carries a small `t.accent` `●`; its title is semibold. The selected row is filled with `t.selected`; the pointer uses `t.hover`. Clicking a row switches to it. With no matches, the pane says `No matching layout`.
- **Right column**, the rest of the width: the **Preview** pane, full height. Its badge is at the same height as `Layouts`, and its body is one well: the selected layout's `preview` image centred and fitted inside it. Before the files are read it says `Loading…`; a layout with no `preview` says `No preview`; with no selection it says `No layout`.
- **No footer**.

## How it behaves

- **Typing** in the search field filters by case-insensitive substring of the layout's file name or Herdr title (`term` keeps Terminals, `win` keeps Herdr 98, `main` keeps Herdr). The selection jumps to the first match and `No matching layout` fills the results when nothing matches.
- **↑ / ↓** move the selection and wrap at both ends; the preview changes with it.
- **Enter** switches to the selected layout with `layout.switch {name}` and closes the dialog. It works both after arrowing (`list[this.at]`) and after filtering, including a one-result list.
- **Click** a row switches at once; **hover** moves the selection to that row, so keyboard and pointer share one highlight.
- **Esc** closes without switching. The selection starts on the layout that is currently shown; the search field takes the keyboard when the dialog opens.
- **Previews** are read once when the dialog opens: for each name, `layouts/<name>.json` is read from the app home and its `preview` field is used as the image path. The path is relative to `~/.config/herdr-app`, so `layouts/<name>.svg` and `mods/<mod>/preview.png` both work.
- **Preview folder**: shipped layouts such as `main` and `terminals` are rewritten by Herdr and have no `preview` field, so the picker also looks for `layouts/previews/<name>.png`. Put `layouts/previews/main.png` and `layouts/previews/terminals.png`, or write `"preview": "layouts/previews/<name>.png"` in a personal layout's JSON.
- **Dotfiles backup**: keep the PNGs in `dotfiles/herdr-app/layouts/previews/` and run `herdr-app/link.sh`; it links `layouts/previews/*.png` into `~/.config/herdr-app/layouts/previews/`, and the picker reads through the symlink.

## Built from

- `mods/layout-picker/mod.json`: `{ "place": "none", "title": "Layouts", "overlay": { "kind": "dialog", "width": 820, "height": 0.7 } }`. A dialog is centered by the app; `height: 0.7` is 70% of the window. There is no `at` (a popup's `at` is only the pointer or an x/y pair, so a popup cannot be centered this way).
- `mods/layout-picker/main.js`:
  - `herdr`: `appHome`, `checking`, `closeOverlay`, `layouts`, `props`, `readTextFile`, `run`, `shared`, `theme`; `gpui-kit`: `View`, `div`, `image`, `svg`; `gpui-base`: `v_flex`, `h_flex`, `InputState`, `Input`.
  - `pane(title, body, height)` draws the telescope frame: `border_l/r/b(1)` in `t.border`, a 1 px top line split into two `flex_1` segments, and the badge between them as a 16 px `div` with `mt(-8)`, `bg(t.accent)` and `text_color(t.accent_foreground)`. An 8 px spacer below the line keeps content clear of the badge. A numeric `height` fixes the pane (the search box, 48 px); omitted, it takes `flex_1()` and shares the dialog's height.
  - Root is `size_full()`, `p(10)`, on `t.popover`; its body row is `flex_1()` and `min_h(0)`. The left column is `w(280).h_full()` with a 12 px gap; the Results pane and the Preview pane are `flex_1()`, and the Preview pane is also `h_full()` so its badge stays at the top. The Results list and the preview well are `flex_1().min_h(0)`.
  - `layouts()` gives the file names; `shared("layout")` is the shown one. `run("layout.switch", { name })` switches with the file name. `TITLES` maps the shipped layouts to Herdr's display names (`main` → `Herdr`, `terminals` → `Terminals`, `win98` → `Herdr 98`); personal layouts keep their file name. `filtered()` matches either the file name or the title and returns **strings**, so Enter passes `list[this.at]` directly, never `.name`.
  - `init` creates `InputState.new({})` (no placeholder), focuses it (and again after a 100 ms timer, so the dialog takes the keyboard), and subscribes to `change` (updates `this.query`, resets the selection). The root `on_key_down` handles ↑/↓, Enter (`this.open(list[this.at])`) and Escape; there is no separate `submit` handler, so Enter is not handled twice.
  - During `herdr-app check` it returns after setting state, so there is no focus timer and no preview I/O. In the live window `init` spawns one async pass that reads every layout JSON with `readTextFile(`${appHome()}/layouts/<name>.json`)`, parses it and keeps `preview` in `this.previews`. It reads `layouts/previews/` with `fs.readdir` from `fs/promises`; when a JSON has no `preview`, it falls back to `layouts/previews/<name>.png` if that file exists. `cx.notify()` redraws when they are loaded. The app home is trimmed of both `/` and `\` before joining.
  - `track_focus(this.handle)` with `cx.focus_handle()`; the input holds typing.
- Opened by `Ctrl+Space l` in `mods/tmux-prefix` (`["l", "Layouts", "mod.open", { name: "layout-picker" }]`), or `herdr-app do mod.open --name layout-picker`.

## Watch out

- **Dialogs center and dim; popups do not center.** `at: "center"` is not valid — a popup's `at` is `"pointer"` or an x/y pair — so the centered, 70%-tall look uses `kind: "dialog"`. The window behind is dimmed; a popup would keep the background bright but needs hand-computed coordinates.
- The telescope top border is drawn by hand. The badges sit `mt(-8)` over a 1 px line, so any pane needs at least 8 px above it (the root has 10; the Results pane has 12 px of gap) or the badge clips.
- The badge is a filled accent chip: `bg(t.accent)` with `t.accent_foreground` text. Both come from `theme()`.
- The root must be `size_full()` and the panes `flex_1()` for the dialog's 70% height to be filled; the only fixed height is the 48 px search box. A chain without a definite parent height lays out at zero.
- **`filtered()` returns layout-name strings**, not objects. Enter must pass `list[this.at]`; `.name` is `undefined` and silently does nothing.
- The search field has no placeholder by design; the `Layouts` badge is its title. The list below has its own `Results` badge, so the two boxes read separately.
- A `preview` path must be relative to the app home. A missing file draws nothing, while a layout without the field and without a sidecar shows `No preview`.
- Shipped layout JSONs (`main`, `terminals`) are rewritten on every start, so do not add `preview` to them; use `layouts/previews/<name>.png`. Personal layouts can use either. `link.sh` links `layouts/previews/*.png` (not `*.svg`), so previews backed up in the repo must be PNG.
- Layout files and the preview folder are read when the dialog opens, so adding `layouts/previews/main.png` or `terminals.png` shows after closing and reopening.
- `layouts()` order is the app's; the search bar filters it but the popup never sorts it.
- Plain letters belong to the filter; there are no jump letters, unlike `mods/spaces-picker`.

## Done when

- `herdr-app check mods/layout-picker` passes.
- `Ctrl+Space l` (or `herdr-app do mod.open --name layout-picker`) opens a centered dialog about 70% as tall as the window, with `Layouts`, `Results` and `Preview` panes filling its height.
- Each title is a filled `t.accent` badge centred in a gap in its pane's top border; the search box and results box read as two separate boxes on the left.
- Typing `term` leaves `Terminals`; pressing Enter switches there and closes the dialog. Arrowing to another layout and pressing Enter also switches there. Esc closes; clicking a row switches.
- The list shows Herdr's titles (`Herdr`, `Terminals`, `Herdr 98`) with the file names (`main`, `terminals`, `win98`) in dim; searching either works.
- The shown layout has the accent dot and semibold title; ↑/↓ wraps and changes the preview.
- `tmux` shows the screenshot `mods/tmux-bar/preview.png`, `win98` shows its SVG, and `main`/`terminals` show `layouts/previews/main.png` / `layouts/previews/terminals.png` (or `No preview` before those files exist). Personal layouts with a `preview` field show that image.
- `herdr-app status` reports `errors: []` while the dialog is open.
