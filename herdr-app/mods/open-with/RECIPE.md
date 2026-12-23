# Open with

A telescope-style dialog that opens the current space's folder in a tool you pick. The folder is the focused terminal's live folder first — so a worktree checkout opens as itself — then the space's folder. A search bar sits above a list of the editors, terminal editors and apps from a fixed catalog that are installed on this computer. It works on macOS and Windows (and uses PATH tools on Linux). Opened from the tmux prefix with **Ctrl+Space**, then `o`.

![Open with](preview.png)

## What you see

A centered dialog 560 px wide and 55% of the window's height, on the theme's `popover` background with 10 px around everything. Its two telescope panes fill the height, with 12 px between them.

- **Title badges**: each pane has a 1 px `border` line with a gap in the middle; a 16 px badge straddles the gap — 6 px horizontal padding, square corners, filled `accent`, 11 px semibold `accent_foreground` text, `mt(-8)` so half sits above the line.
- **Open with** pane, fixed 48 px:
  - A 32 px search row: a 14 px `search.svg` in `dim`, then an empty input.
- **Tools** pane, the rest of the dialog:
  - A 26 px folder line: a 13 px folder icon and the folder path in 10.8 px `dim` (shortened to `~/…` under home; `<machine>: <path>` on another computer). There is no branch or other text at the right.
  - Group headings in 10.5 px semibold `dim`: `Editors`, `Terminal`, `Apps`.
  - One 34 px row per tool, inset 2 px, `px(9)`, `rounded(7)`: a 20 px icon and the tool name in 12.5 px. There is no subtitle or hint column. The selected row is `selected`; a row under the pointer is `hover`. Tools that cannot open a remote folder are `dim` and cannot be picked.
  - There is no footer.
  - Empty states: `Looking for tools…`, `No matching tool`, `No tool found on this computer`, or the detection error in `blocked`.

## How it behaves

- **Ctrl+Space**, then `o` opens it (the tmux prefix's `o` binding runs `mod.open:open-with`). Opening it again closes it. The search field takes the keyboard at once.
- The folder is the focused terminal's `cwd`; if that is absent, the focused pane's `cwd`, then the shown space's `folder`, then your home. The machine is the shown space's machine. A worktree space therefore shows and opens its checkout, not the main repo.
- Type to filter by tool name or id. **↑ / ↓** move through tools that can open this folder and wrap; **Enter** opens the selected tool and closes the dialog; **Esc** closes without opening. Clicking a row opens it; hovering a row selects it.
- Opening remembers the tool in `shared("open-with.recent")`; the last used appears first inside its group next time.
- On macOS, GUI editors and apps open with `open -a <app> <folder>`; Finder uses `open <folder>`; WezTerm uses `open -n -a <app> --args start --cwd <folder>`. On Windows, GUI apps start with PowerShell `Start-Process` using the exe behind their Start Menu shortcut; Explorer uses `explorer.exe <folder>`, Windows Terminal uses `wt -d <folder>`, and `.cmd`/`.bat` CLI launchers go through `cmd.exe /c`. On Linux, PATH tools start detached.
- Neovim and Helix open in a new Herdr terminal to the right, in the folder, running `<editor> .` (on every platform).
- On a space on another machine, VS Code (and the other VS Code-family editors) and Zed open over SSH; terminal editors run by name there. Tools that cannot open a remote folder are dimmed and cannot be picked.
- Tools are found by checking the fixed catalog against the machine: one shell pass over `/Applications`, `~/Applications`, `/Applications/Setapp`, `~/Applications/JetBrains Toolbox`, `/System/Applications/Utilities` and `command -v` on macOS/Linux; PowerShell `Get-Command` plus Start Menu `.lnk` targets on Windows. Finder and Explorer are always offered on their platform. The result is cached in `shared("open-with.found")`, so the list shows at once next time while it checks again.
- macOS app icons are extracted once from each app's `Info.plist`/`.icns` into `data/open-with/icons/<id>.png` with `plutil` and `sips`; Neovim and Helix use Herdr's shipped `icons/*.svg`. Windows and anything else with no picture gets a colored letter tile.
- A failed launch posts an error notification with the tool's output. No agent statuses or animations; the only timer is a one-shot nudge that puts the cursor back in the search field.

## Built from

- `mods/open-with/mod.json`: `{ "place": "none", "title": "Open with", "overlay": { "kind": "dialog", "width": 560, "height": 0.55 } }`. A dialog is centered and dims the window; `0.55` is 55% of its height.
- `mods/open-with/main.js`:
  - `herdr`: `appHome`, `checking`, `closeOverlay`, `exec`, `focused`, `home`, `notify`, `panes`, `props`, `run`, `setShared`, `shared`, `spaces`, `theme`, `window`; `gpui-kit`: `View`, `div`, `image`, `svg`; `gpui-base`: `v_flex`, `h_flex`, `InputState`, `Input`, `ScrollHandle`.
  - `TOOLS` is the predefined catalog: id, name, group (`editor`, `terminal`, `app`), `macApp` bundle names, `winApp` Start Menu shortcut patterns, CLI names, `platforms` when it exists on only one OS, `family` for SSH (`vscode` or `zed`), `bin` for the CLI inside a macOS VS Code-family bundle, `tui` for editors that open in a split, and `system` for Finder/Explorer. The visible list is this catalog filtered by detection.
  - `resolveTarget` reads `props().folder`/`props().machine` if another mod opens it, else the focused terminal, pane and space. `shorten` turns the home prefix into `~`.
  - `findTools` picks the platform path: `findUnix` runs `sh -c DETECT` with app/CLI arguments; `findWindows` runs `windowsDetect` through PowerShell, which uses `Get-Command` for CLIs and Start Menu `.lnk` targets for GUI apps. `loadIcons` runs `plutil` + `sips` once per macOS app and then lists the PNGs that exist. Detection and icon writes are skipped while `checking()` is true.
  - `tools` sorts last-used first inside each group; `filtered` applies the search; `canOpen` marks remote tools that cannot run an SSH open. `entries` inserts group headings and keeps the scroll index in step.
  - `open` closes the overlay, records the pick, and either runs `terminal.open { argv: [cli, "."], folder, place: "right" }` or calls `launch`. `launch` chooses `open -a`, `Start-Process` (with `cmd.exe /c` for `.cmd` launchers), a detached CLI (`setsid -f`/`nohup`), WezTerm's `start --cwd`, or `--remote ssh-remote+<machine>` / `ssh://<machine>/<folder>`.
  - The root is `size_full()`, `p(10)`, `bg(popover)`; `pane(title, body, height)` draws the telescope frame. The search pane is fixed at 48 px; the Tools pane is `flex_1()`. The list is `flex_1().min_h(0)` with `overflow_y_scrollbar` and a `ScrollHandle`.
- The key is added to `mods/tmux-prefix/main.js`'s `BINDINGS`: `["o", "Open with", "mod.open", { name: "open-with" }]`. There is no separate `keys.json` entry; the existing `ctrl-space` prefix opens `tmux-prefix`, whose `o` runs the mod.

## Watch out

- It runs programs: `sh` to detect tools and launch detached CLIs, `open` on macOS, PowerShell (`Get-Command`, `Start-Process`) and `cmd.exe` on Windows, `plutil`/`sips` for macOS icons. It writes only under `data/open-with/`. It never reaches the network.
- Paths are passed as separate arguments, never pasted into a shell string, so spaces and quotes in folder names survive. On Windows, `psQuote` doubles single quotes in PowerShell strings and `winArg` quotes command-line arguments with spaces before `Start-Process` joins them.
- The list is filtered by the search field, so there are no 1–9 jump keys (they would type into the search). Enter or a click picks.
- Remote support is by family: VS Code-family and Zed open another machine's folder; Finder, Explorer, iTerm, WezTerm, Terminal, Windows Terminal, Xcode, Android Studio and the JetBrains IDEs are local-only there and render dimmed.
- `open -a` and `Start-Process` ask the app to open the folder. Some apps that do not understand folders still exit 0 and open their own window; that is the app's choice, not an error in the mod.
- The icon cache is keyed by tool id; replacing an app with a different icon keeps the old PNG until `data/open-with/icons/<id>.png` is removed.
- `herdr-app check` skips detection and icon writes, so its initial list can be empty; that is expected.
- This is a personal mod in the dotfiles repo, linked into `~/.config/herdr-app/mods/open-with` by `link.sh`.

## Done when

- `herdr-app check mods/open-with` and `herdr-app check mods/tmux-prefix` pass.
- Ctrl+Space, then `o` (or `herdr-app do mod.open --name open-with`) shows the dialog with the focused space's folder and the tools installed here.
- Typing `web` leaves WebStorm (or `No matching tool` when it is not installed); ↑/↓ and Enter open the selected tool; Esc closes without opening.
- Choosing VS Code opens the folder in VS Code; choosing Neovim opens `nvim .` in a split to the right, in that folder; choosing Finder opens the folder in Finder (Explorer on Windows).
- The chosen tool appears first in its group the next time, with no subtitle.
- On a worktree space, the folder line shows the worktree path, not the main checkout.
- `herdr-app status` reports `errors: []` while the dialog is open.
