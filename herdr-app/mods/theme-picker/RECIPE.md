# Themes

A telescope-style theme picker in a centered dialog, the same shape as the layout picker: the left column stacks a `Themes` search box over a `Results` list, and the right `Preview` pane paints the selected theme in its own colors. Opened from the tmux prefix with **Ctrl+Space**, then `t`. There is no title bar, no Esc chip, no footer, and no jump letters.

![Themes](preview.png)

## What you see

A centered dialog 820 px wide and 70% of the window's height. Its frame is Herdr's dialog frame (the window behind is dimmed); the mod draws the panes inside with 8 px between the columns and 10 px around everything. The panes fill the dialog's height.

- **Title badges**: each pane's top border is a 1 px `t.border` line with a gap in the middle. A 16 px badge straddles that gap: 6 px of horizontal padding, square corners, a filled `t.accent` background, 11 px semibold `t.accent_foreground` text. The badge sits `mt(-8)` so half of it is above the line.
- **Left column**, 280 px, two boxes with 12 px between them:
  - **Themes** pane, 48 px fixed: the badge `Themes`, then a 32 px search row — a 14 px search icon in `t.dim` and an empty text field (no placeholder), inset 8 px.
  - **Results** pane, the rest of the height: the badge `Results`, then a scrolling list of the themes from `themes()` (presets first, then `themes/*.json`). A 34 px row is inset 2 px, `px(9)`, `rounded(7)`; it shows a swatch (the theme's `background` square with its `accent` bar inside, framed by its `border`), the name, and a check on the shown theme. The selected row is `t.selected`; the pointer `t.hover`. Clicking a row applies it. With no matches, the pane says `No matching theme`.
  - **Preview** pane, the rest of the width and the full height: the selected theme painted as a miniature Herdr window — chrome bar with an accent dot, a pane with `foreground`/`muted`/`dim` text, accent and status bars, an agents rail with working/blocked/done/idle dots, and the 16 ANSI colors as a strip along the bottom. With no selection it says `No theme`.
- **No footer**.

## How it behaves

- **Typing** filters by case-insensitive substring of the theme name (`cat` keeps the catppuccin themes). The selection jumps to the first match and `No matching theme` fills the results when nothing matches.
- **↑ / ↓** move the selection and wrap at both ends; the preview repaints in that theme's colors and the list scrolls to keep the row visible.
- **Enter** applies the selected theme with `app.theme {name}` and closes the dialog. It works both after arrowing and after filtering, including a one-result list.
- **Click** a row applies at once; **hover** moves the selection so keyboard and pointer share one highlight.
- **Esc** closes without applying. The selection starts on the shown theme, found by matching `theme()` against each entry's `colors` on `background`, `foreground`, `accent`, `chrome`, `canvas`, `border` and `selection`.
- **Light and dark**: `app.theme` sets the half of the name's lightness — a dark name updates the dark appearance, a light name the light one. A light theme picked while the app is dark sets the light half and leaves the window as it is.

## Built from

- `mods/theme-picker/mod.json`: `{ "place": "none", "title": "Themes", "overlay": { "kind": "dialog", "width": 820, "height": 0.7 } }`. A dialog is centered by the app; `0.7` is 70% of the window height.
- `mods/theme-picker/main.js`:
  - `herdr`: `checking`, `closeOverlay`, `props`, `run`, `theme`, `themes`; `gpui-kit`: `View`, `div`, `svg`; `gpui-base`: `v_flex`, `h_flex`, `InputState`, `Input`, `ScrollHandle`.
  - `pane(title, body, height)` draws the telescope frame: `border_l/r/b(1)` in `t.border`, a 1 px top line split into two `flex_1` segments, and the badge between them as a 16 px `div` with `mt(-8)`, `bg(t.accent)` and `text_color(t.accent_foreground)`. An 8 px spacer clears the badge. A numeric `height` fixes the pane (the search box, 48 px); omitted, it is `flex_1()`.
  - Root is `size_full()`, `p(10)`, on `t.popover`; the body row is `flex_1()`. The left column is `w(280).h_full()` with a 12 px gap; Results and Preview are `flex_1()` (Preview also `h_full()`). The results list is `flex_1().min_h(0)` with a `ScrollHandle` to keep the selection visible.
  - `themes()` returns `{ name, light, colors }[]` with the full derived palette. The row swatches and the preview read those colors directly, so they show a theme before it is applied. `theme()` names the shown colors; `ID` is the seven keys compared for the current check.
  - `run("app.theme", { name })` applies a theme. `app.theme` takes the `name` argument; there is no command to set light or dark appearance.
  - `init` creates `InputState.new({})` (no placeholder), focuses it (and again after 100 ms, so the dialog takes the keyboard), and subscribes to `change` (updates `this.query`, resets the selection). `filtered()` returns **entry objects**, so Enter passes `list[this.at]?.name`. The root `on_key_down` handles ↑/↓, Enter and Escape. During `herdr-app check` it returns before the focus timer.
- Opened by `Ctrl+Space t` in `mods/tmux-prefix` (`["t", "Themes", "mod.open", { name: "theme-picker" }]`), or `herdr-app do mod.open --name theme-picker`.

## Watch out

- **Dialogs center and dim; popups do not center.** `at: "center"` is not valid; the centered 70%-tall look uses `kind: "dialog"`.
- **`app.theme` applies one appearance half.** A light theme picked while the app is dark does nothing visible; the preview still shows how it will look in the light appearance.
- The current-theme check compares seven colors. With settings `colors` overrides, or two themes sharing those seven values, no row (or more than one) may match; the picker then marks none and starts at the first entry.
- The root must be `size_full()` and the panes `flex_1()` for the dialog height to be filled; the only fixed height is the 48 px search box.
- **`filtered()` returns theme entries**, unlike the layout picker's name strings; Enter uses `list[this.at]?.name`.
- The preview is drawn, not an image: there is no theme `preview` field to read.
- The search field has no placeholder by design; the `Themes` badge is its title. The list has its own `Results` badge.
- No jump letters, unlike `mods/spaces-picker`.

## Done when

- `herdr-app check mods/theme-picker` passes.
- `Ctrl+Space t` (or `herdr-app do mod.open --name theme-picker`) opens a centered dialog about 70% as tall as the window, with `Themes`, `Results` and `Preview` panes filling its height.
- Each title is a filled `t.accent` badge centred in a gap in its pane's top border; the search box and results box are two separate boxes.
- Typing `ink` leaves one result; Enter applies `ink` and closes. Arrowing to `herdr-tui` and pressing Enter also applies it. Esc closes; clicking a row applies.
- The shown theme has the check and semibold name; ↑/↓ changes the preview and scrolls the list; the preview follows the theme (light `paper` vs dark `catppuccin-mocha`) and its ANSI strip matches.
- `herdr-app status` reports `errors: []` while the dialog is open.
