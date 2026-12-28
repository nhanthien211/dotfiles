# Theme editor

Make a theme that feels like yours. A centred form dialog edits surfaces, text, accent, status and terminal ANSI colors, each with a swatch and a hex field, alongside a name, a list of base themes and a live preview. **Create theme** writes `themes/<name>.json` and switches to it. Cancel or `Esc` changes nothing; edits show only in the preview until you save. **Import from JSON** takes a pasted theme. Opened from the tmux prefix with **Ctrl+Space**, then **Shift+T** (`T`), or `herdr-app do mod.open --name theme-editor`.

![Theme editor](preview.png)

## What you see

A centred **720 × 560** dialog drawn as a tmux TUI pane, matching `worktree-flow`: `kind: "dialog"` with `frame: "none"`, so the mod draws its own chrome. An outer 1 px `t.border` frame sits at the dialog edge, then a 16 px gutter, then the inner 1 px frame. The inner top line carries a centred `Theme editor` badge; the inner bottom line carries the centred action buttons. Text uses the terminal font (`settings().font_family`, fallback `MesloLGS NF`), 12.5 px at the root.

- **Title**: an 11 px semibold `Theme editor` badge (`h(16)`, `mt(-8)`, `px(8)`, `t.accent` background, `t.accent_foreground` text) straddles the inner top border. There is no header row, `Esc` chip, status hint line or footer note.
- **Left column**, scrollable, holds all 42 color fields in two sub-columns per group, with 12 px between sub-columns and groups. Each group heading is uppercase 10 px semibold `t.dim`:
  - `SURFACES`: Canvas, Chrome, Terminal, Surface, Popover, Raised, Hover, Selected, Border, Input border (10).
  - `TEXT`: Text, Muted text, Dim text, Terminal FG, Cursor, Selection (6).
  - `ACCENT`: Accent, On accent, Button, On button, Focus ring (5).
  - `STATUS`: Working, Blocked, Done, Idle, Unknown (5).
  - `TERMINAL ANSI`: the 16 ANSI colors, with bright names abbreviated `B.` (16).
- **A color row** is 24 px: a 14 px square swatch in the color (or `t.background` when invalid), a 10.5 px label in `t.muted` (or `t.blocked` with `· invalid`), and an 80 px hex field (`h(22)`, `px(5)`, 1 px `t.input`, `t.background`, 11 px text, placeholder `#rrggbb`).
- **Right column**, 260 px with a 1 px `t.border` left divider and 12 px left padding, is scrollable and holds:
  - `NAME`: a 26 px input prefilled from the base theme, then a 10 px `t.dim` line `Editing themes/<slug>.json` or `New file themes/<slug>.json` (or `Name the theme` when empty).
  - `START FROM`: every theme from `themes()` as a 22 px wrapping chip, showing three 7 px swatches (`background`, `accent`, `foreground`), the theme name in 10.5 px, `t.border` border, and `t.selected` + `t.accent` border when it is the active base. Clicking a chip reloads every field from that theme.
  - `PREVIEW`: a fixed 160 px, square-cornered miniature window painted in the edited colors, not an image: a `chrome` sidebar with four agent rows and a `solid` button, a `canvas` surface with tabs, a terminal pane showing `background`, `selection`, `cursor`, `terminal_foreground`, ANSI bars, a status row and the working dot, plus an accent dot.
  - **Import**: an `Import from JSON…` link; clicking it swaps the link for an 84 px `TextareaState` JSON box and inline `Close` / `Apply JSON` buttons. Applying fills every field the JSON names and closes the box.
- **Error line**: when a field is invalid, a name is missing or saving/importing fails, a single `!` line appears above the inner bottom border in 11 px `t.blocked` (`N invalid colors` or the error).
- **Actions**: `Cancel` and `Create theme` / `Save changes` / `Saving…` are 20 px square button blocks centred on the inner bottom border (`mt(-10)`, 11 px medium); the primary button is an accent block. There are no rounded controls and no footer hint.
- **Theme colors only**: every chrome color is a `theme()` name. The preview and swatches show the edited values, which are data, not hardcoded UI colors.

## How it behaves

- Opening starts from the theme currently shown. `currentName()` compares all 42 `theme()` colors with each `themes()` entry (case-insensitive), so the fields match what is on screen. If no entry matches (for example because of `colors` overrides in settings), it starts from the first theme.
- `load(name)` copies the base theme's resolved colors into every field, sets Name to the base name, and asynchronously reads `themes/<name>.json`. If a file exists it becomes the editable snapshot and the name stays `<name>`; if no file exists it is a built-in/preset and the name becomes `<name>-custom`. A stale async read is ignored if another base was picked meanwhile.
- Picking another base in **Start from** reloads all fields and Name from that theme; edits made since the last load are discarded. The preview follows every keystroke immediately.
- Editing a hex field marks it invalid until it is `#rgb`, `#rrggbb` or `#rrggbbaa`; invalid fields turn `t.blocked`, the error line counts them, and saving is refused. `#rgb` is expanded to `#rrggbb` and hex is lowercased on save.
- **Create theme / Save changes**:
  - Slugifies the name (`My Aurora!` → `my-aurora`); an empty slug refuses with `Name the theme first.`
  - A new name refuses if the file already exists or if it matches a built-in theme; pick an existing file under **Start from** to edit it instead.
  - Writes JSON with top-level `background`, `foreground` (from Terminal FG), `selection`, `cursor`, the 16-color `ansi` array, and `colors` for every other field. Writing uses the loaded file text as the expected snapshot, so a file changed on disk since opening makes the save fail rather than overwrite it; a new file is written with expected `null`.
  - Then runs `app.theme {name}` and closes the dialog. A failed read/write/validation leaves the dialog open with the error in the error line.
- **Import from JSON** accepts a theme file shape or a flat `{color: hex}` dump: top-level `background`, `foreground` (terminal), `selection`, `cursor`, `ansi` array, and `colors`; flat `foreground` is treated as panel text when `terminal_foreground` is also present. It only changes fields named in the JSON, leaving the rest of the current edits alone. Bad JSON or an object with no known colors shows `Import failed: …`.
- **Cancel**, **Esc** and a modal click-outside close the dialog without writing anything. `Esc` is handled on the root focus handle (and the app also closes the top dialog on Esc). While `saving` is true the primary button is disabled and reads `Saving…`.
- Only the text fields, name field and JSON textarea take the keyboard. `InputState`/`TextareaState` are created once in `init`; no `setTimeout`/`setInterval` is used. The editor never runs a program and makes no network request.

## Built from

```
mods/theme-editor/
  main.js           dialog view, fields, preview, import and save
  mod.json          { place: "none", title: "Theme editor", overlay: { kind: "dialog", modal: true, width: 720, height: 560, frame: "none" } }
  theme-file.js     GROUPS, KEYS, hex validation/normalisation, slugify, themeJson, fromThemeJson
  check-theme.cjs   node --test checks for theme-file.js
  RECIPE.md         this file
  preview.png       720 × 560 crop of a real herdr-app shot
  jsconfig.json     written by Herdr; committed
```

- `main.js` imports `View`, `div` from `gpui-kit`; `v_flex`, `h_flex`, `InputState`, `Input`, `TextareaState`, `Textarea` from `gpui-base`; and `appHome`, `checking`, `closeOverlay`, `props`, `readTextFile`, `run`, `settings`, `theme`, `themes`, `window`, `writeTextFile` from `herdr`.
- **Functions**: `mono()` reads `settings().font_family` with a fallback; `appPath(...parts)` joins under `appHome()` with `\` on Windows and `/` elsewhere (detecting both `window()?.platform` and the separator/drive in `appHome()`); `themePath(name)` returns `themes/<name>.json` under the app home; `swatch(value, fallback)` normalises a valid hex or returns a `theme()` fallback.
- **Class**: `init` creates the 42 `InputState` fields (each subscribed to `change` to update `vals`, clear the error and `cx.notify()`), the `name` input and the `paste` `TextareaState`, focus handle, and calls `load(currentName() ?? themes()[0]?.name)`. During `herdr-app check` it returns before focusing, the 100 ms focus nudge and the async file read.
- **Root**: `size_full()`, `track_focus(handle)`, `on_key_down` closes on `escape`, `on_mouse_down("left")` focuses the root, `bg(t.background)`, 1 px `t.border` frame, `p(16)`, terminal font. The inner frame draws side borders only; the top and bottom lines are separate `h_flex` rows with `flex_1` `t.border` segments carrying the badge and buttons.
- **State**: one `vals` map of 42 strings, one `InputState` per key, `name`, `paste`, `base`, `file` (`{slug, text}` snapshot or null), `importing`, `saving`, `error`.
- **Async model**: `load` reads the base file with `cx.spawn(async (cx) => …)` and ignores results after `this.base` changed; `save` is spawned from the Save click and only uses that handler's `cx`; `close()` calls `closeOverlay(props().overlay)`.
- **Files written**: only `<appHome>/themes/<slug>.json` after validation via `writeTextFile`, with `JSON.stringify(themeJson(vals), null, 2) + "\n"`. No assets, data files, icons, programs or network calls.
- **Opened from**: `mods/tmux-prefix/main.js` `BINDINGS` has `["T", "Theme editor", "mod.open", { name: "theme-editor" }]`, and the `Tools` group lists `T`. There is no separate `keys.json` entry; the existing `ctrl-space` prefix opens `tmux-prefix`.
- **Tests**: `node --test mods/theme-editor/check-theme.cjs` loads `theme-file.js` in a `node:vm` context and checks hex validation/normalisation, slugification, invalid-key reporting, the saved JSON shape and import round-tripping.
- **Restore on a new machine**: commit the folder to the dotfiles repo; `herdr-app/link.sh` links every mod folder with a `mod.json`/`main.js` into `~/.config/herdr-app/mods/`. Run `link.sh` once on the new machine, then `herdr-app check ~/.config/herdr-app/mods/theme-editor`.

## Watch out

- **The dialog is modal and `frame: "none"`.** It draws its own outer/inner borders like `worktree-flow`; keep the 16 px outer padding so the title badge, error line and border-mounted buttons never touch the outer frame. The picker-shell conventions (telescope pane badges, 10 px root padding) do not apply to this form.
- **Do not use `880 × 640` from the upstream ADAM recipe.** This repo's form surface convention is `720 × 560`; all house forms use that fixed size and the two-column field grid fits by shortening a few labels (`Chrome`, `Terminal FG`, `B. Magenta`).
- **The shown theme is found by color, not `settings().theme`.** In this repo settings can hold `{light, dark}` or a layout can override `theme`/`colors`; matching all 42 colors against `themes()` gives the name of the theme actually painted. With settings `colors` overrides no entry may match; the editor then starts from the first theme instead of crashing on an object.
- **No hardcoded UI hex.** The only literal hex in `main.js` is inside validation/data handling; all fallbacks use `theme()` names. The preview paints the user-entered hex values as data, so it shows the edit before saving.
- **Filesystem is cross-platform but verified on macOS only.** Paths are joined with `appPath()` (Windows `\`, elsewhere `/`) and never use shell commands. `HERDR_APP_HOME` is respected through `appHome()`. Windows behavior is written but not executed on this machine; re-check a save on Windows if you touch path code.
- **`readTextFile`/`writeTextFile` only.** Saving never calls `exec`; there is no shell quoting or process launch. The JSON textarea accepts pasted text only (no file picker/network).
- **A theme file that is a symlink from this dotfiles repo is still a normal path to `writeTextFile`.** Herdr replaces an existing file atomically, so saving over a linked repo theme can turn the symlink into a regular file and leave the repo copy unchanged. To change a repo theme on purpose, edit `herdr-app/themes/<name>.json` and re-run `link.sh` instead of saving over the link.
- **Existing files are protected.** A new name refuses if `themes/<slug>.json` exists (even an empty or unrelated file) or if `themes()` already contains a built-in theme with that name; editing requires opening the existing theme from **Start from** so its snapshot is loaded. Saving an opened theme expects its exact original text, so concurrent edits fail stale.
- **`app.theme` applies one appearance half.** Like the theme picker, a dark theme saved while the app is in light appearance sets the dark half and may not visibly change the window; the preview still shows the saved palette. Saving does not change `appearance`.
- **Left and right columns scroll independently.** The 42 fields exceed the 560 px form height; the `TERMINAL ANSI` fields live below the fold, so recipe screenshots show the heading at the bottom edge. Right-column chips and import controls also scroll if a future Herdr adds many themes.
- **`herdr-app check` skips side effects.** The async base-file read, focus and focus timer are skipped during a check, so `this.file` stays null in check; the live window resolves the `<base>-custom` fallback after the file read finishes. Check still renders and validates the view.
- **Import replaces fields, not the base snapshot.** Importing JSON into an opened theme keeps that theme's `{slug, text}` snapshot, so Save still replaces the file it opened. Importing a new theme from JSON still requires a new unused name.
- **Theme JSON covers all 42 palette keys**, including `cursor`, `ring` and `terminal_foreground` that `theme()` exposes in this Herdr version. Older app builds whose `themes()` lacks a key leave that field blank/invalid until edited; this mod targets the installed app's palette.

## Done when

- `node --test mods/theme-editor/check-theme.cjs` passes.
- `herdr-app check mods/theme-editor` passes, and `herdr-app check mods/tmux-prefix` still passes after adding `T`.
- `Ctrl+Space` then `T` (or `herdr-app do mod.open --name theme-editor`) opens the 720 × 560 centred form with outer/inner borders, the `Theme editor` badge on the top border and `Cancel` / action buttons on the bottom border.
- The left column shows all five groups with swatches and hex fields; the right column shows Name, Start from chips, Preview and Import from JSON; no field label is truncated and the selected base chip is `t.selected`.
- Editing a hex field updates the preview; an invalid value shows `· invalid`, the error count and blocks saving; `Esc` or Cancel closes without changing the shown theme.
- Picking another base reloads Name and all fields; built-in bases suggest `<name>-custom`, existing theme files suggest `<name>` and display `Editing themes/<slug>.json`.
- A valid new name creates `<appHome>/themes/<slug>.json`, switches the app target to it and closes; saving an opened theme uses its snapshot and refuses if the file changed.
- Import from JSON fills the fields it names; bad JSON shows `Import failed: …` inline.
- `herdr-app status` reports `errors: []` while the dialog is open, and `preview.png` is a 720 × 560 crop of a real `herdr-app shot`.
