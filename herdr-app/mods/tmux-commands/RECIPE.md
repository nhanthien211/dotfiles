# tmux-commands

A **run button** at the right end of the top bar and the **menu** it opens:
what can be run in the repository that contains the focused terminal. Every
`package.json` script of a web or mobile project is listed, and C# is listed
by solution, not by project. Choosing a command opens a tab at the end of the
tab strip; while that tab is open the command shows as running and can be
stopped. Module headings fold their commands away.

![tmux-commands](preview.png)

## Design references

Two Herdr mods were used as the visual reference, and the repository they
were judged against is the MH space (`MediaHub.MobileApp` inside the
`~/FIFA/Application` monorepo).

| Reference | What this mod takes from it | What it leaves |
|---|---|---|
| `JinJieBeWater/herdr-t3-actions` | The outlined split control in the bar: a run half, a rule, a chevron half. The menu as a rounded card hung under the chevron, with 28 px rows, an icon before each name and a rule before its last group. | Commands typed in by hand; `sh -c` strings; the Add and Edit rows. |
| `zayser99/herdr-mods` `launch` | A colored play icon per command; a stop icon while the command's tab is open; a row that is highlighted when it shows the open tab; small `dim` group headings. | `.vscode` files as the source; a docked pane; hardcoded VS Code colors. |

- **The source of commands is the repository.** MH keeps almost nothing in
  VS Code files: the root has only `.vscode/settings.json`, and the MobileApp
  `tasks.json` is ignored by Git and holds one task twice. The repository
  itself has about fifty runnable commands in six `package.json` files and
  two solutions.
- **Colors come from the theme.** `launch` uses VS Code's debug green and red
  as literals. Here the same two roles are `done` for play and `blocked` for
  stop, so light and dark themes both work.

## MH as the test case

What the scan lists in `~/FIFA/Application`, in folder order:

| Module | Commands |
|---|---|
| `MediaHub.BackOffice/Frontend/Presentation` | start, build, test, eject |
| `MediaHub.Contentful` | test, generate-diagram |
| `MediaHub.Contentful/Apps/clone-accreditation-app` | start, build, test, eject, create-app-definition, upload, upload-ci |
| `MediaHub.Frontend/Presentation` | start, start:prod, start:pwa, build, test, lint, lint:fix, format, format:check, type-check, eject, login |
| `MediaHub.MobileApp` | start, android, ios, clean, web, lint, lint:fix, format, format:fix, compile, test, mock-server, format:svg |
| `MediaHub.PlaywrightTest` | test, test:ci, test:env, test:project, test:project:ci, install:browsers, allure:serve |
| `MediaHub.Api/Logic/MediaHubApi` | dotnet build MediaHubApi, dotnet test MediaHubApi, dotnet run MediaHubApi, dotnet run MediaHubBackOfficeApi, dotnet run IndexingServiceHookMediaHub |
| `MediaHub.Tools/EventImporter/EventImporter` | dotnet build EventImporter, dotnet test EventImporter, dotnet run EventImporter |

- `MediaHubApi.sln` references twelve projects and `EventImporter.sln` one,
  so no `.csproj` gets a module of its own. The executable projects get
  `dotnet run` only (no `dotnet watch`).
- `MediaHub.MobileApp` uses yarn. The other web projects use npm, except
  BackOffice, which has both lockfiles and is run with yarn by the lockfile
  rule. The manager picks the command; every JS script row shows the Node
  mark regardless.
- Three rows a naive scan would list are left out: `//` in
  `MediaHub.Contentful` is a comment, and `postinstall` is run by yarn itself.

## What you see

### Bar button

An outlined split control, 24 px high, rounded 6, with a 1 px `input`
border. It sits after the tabs, centred in the bar's height, with 8 px of
right inset inside its block unless `props().noInset` is true (`ADE`'s
`actions` card passes `noInset: true`).

- **Run half**: a filled play triangle, 14 px, in `done`; then the name of
  the command run last in this repository, 12 px medium `foreground`, cut at
  96 px. With nothing run yet, the half is a 24 px square holding the
  triangle alone.
- **Rule**: 1 px `input`, the height of the halves.
- **Chevron half**: 23 px wide, a 16 px chevron in `dim`.
- **Hover** fades a `hover` overlay on that half in 110ms (opacity
  transition, driven by `view.hot`), and the chevron turns `foreground`.
  While the menu is open the chevron half keeps the `selected` fill.
- **Running**: when the last command's tab is open, a 6 px `working` dot
  sits 5 px before the triangle.
- **Tooltips**: `Run yarn run lint` on the run half (or `Show lint` while it
  runs); `Commands in Application` on the chevron.
- **No commands**: when the focused folder is not in a Git repository, or the
  repository has nothing to run, the control is not drawn and its block is
  sized to 0, so the bar holds only the tabs.

### Menu

A popup 380 px wide with the app's own frame: rounded corners, border and
shadow. It hangs 4 px under the control, right edges together. Its height is
its content, capped at 520 px (the app's popup hugs shorter content, so a
filtered or folded list shrinks the card). Inside, on `popover` with 4 px
padding:

- **Search row**, 32 px, 8 px side padding: a 14 px `dim` search icon and an
  input in 12.5 px `foreground`, with no placeholder. It has the keyboard
  when the menu opens.
- **Recent**: up to four rows under a `Recent` heading. A 1 px `border` rule
  follows. The `Recent` heading is plain: no count, no chevron, not
  clickable.
- **Modules**, each a heading and its rows. The module that contains the
  focused folder comes first; every module starts collapsed in the dropdown
  (chevron pointing right) until opened.
- **Heading**: 26 px, 9 px side padding, rounded 6, 10.5 px semibold `dim`
  (`muted` for the focused module). It shows the module's relative path, cut
  at the start, with the command count and a fold chevron at the right (right
  when folded, down when open). A module heading hovers with `hover`, its
  tooltip is `Hide commands` / `Show commands`, and clicking it folds that
  module's rows away; clicking again brings them back. A repository with no
  stored fold state starts with every module folded; after the first click the
  fold list is kept per repository in shared state. While a search query is
  active, headings show no chevron and folds are ignored.
- **Row**: 28 px, 8 px side padding, 8 px gap, rounded 6, with the command
  line as its tooltip. Left to right:
  - the tool mark, 16 px `muted`: the Node mark for a script, the .NET mark
    for a solution command;
  - the command name, 12.5 px `foreground`, cut with an ellipsis;
  - at the right, a 12 px icon in a 3 px padded, 4 px rounded button: a
    filled play triangle in `done`, or a filled stop square in `blocked`
    while the command's tab is open.
- **States**: the selected row has the `selected` background, and so does a
  row whose tab is the one shown. The pointer uses `hover`.
- **Empty**, inside the card in 12 px: `Scanning…`, `No runnable commands
  found.`, `No matching command.` in `dim`; a scan error in `blocked`.

There is no title row, repository line, footer or key hint. The card's frame
is the app's, so the mod draws no telescope badge on it.

## How it behaves

- **Scope.** On start, and whenever the focused terminal's folder changes,
  the mod runs `git rev-parse --show-toplevel` and scans that root. In a
  worktree that is the worktree's own folder. With no focused terminal, the
  active space's folder is used.
- **Scan.** `git ls-files` supplies tracked and untracked files, respecting
  `.gitignore`; generated trees are skipped. `package.json` scripts become
  `<pm> run <script>`: the manager comes from `packageManager`, then the
  lockfile (bun, pnpm, yarn, npm in that order), then npm. C# is by
  solution: a `.sln` or `.slnx` owns the projects it references and gets one
  module in its own folder with `dotnet build`, `dotnet test` and `dotnet
  run` for each executable member. A project that no solution references
  keeps its own module.
- **Not listed.** A script named `//` or starting with it, and the install
  hooks `preinstall`, `install` and `postinstall`.
- **Open.** The chevron opens the menu for the current scope (the tmux
  prefix's `c` opens the separate `command-picker` dialog instead). If that
  scope has no scan result, or
  the result is over 60 s old, the menu rescans in the background and shows
  `Scanning…` in its place. Opened from the bar, the menu's maximum height
  is the content height capped at 520 px; the chevron passes the position
  under the control. Opened from `mod.open`, it appears at the pointer with
  the `mod.json` size.
- **Run.** The run half, `Enter`, a click on an idle row, or its play icon
  calls `tab.new` with the command's argv, the module's folder and the
  command's name as the tab name, then moves the new tab to the end of the
  tab strip with `tab.move` (new tabs go last, not next to the selected tab).
  The new tab is shown and the menu closes. The command moves to the front of
  Recent and becomes the run half's label.
- **Running.** A command is running while a tab in the current space holds a
  live terminal started with its argv. `tab.new` runs argv through a login
  shell, so the terminal's `argv` ends with the command's; `lib/run.js`
  matches that suffix and maps the terminal to its tab through `panes()` (or
  the terminal's `herdr.tab` label).
- **Show.** A click on a running row, or the run half while the last command
  runs, shows that tab with `space.select` and `tab.select`.
- **Stop.** The stop icon closes the tab with `tab.close {id, confirmed: true}`.
  Closing the tab by hand ends the running state the same way.
- **Fold.** Clicking a module heading toggles that module in
  `tmux-commands.folded` for the repository: a folded module keeps its
  heading and count and hides its rows. A repository with no stored fold list
  starts with every module folded; the first click stores the complete folded
  list. Folds survive closing and reopening the menu. A typed search query
  lists every match regardless of folds.
- **Recent.** Four are shown and forty kept. A repository is identified by
  its common Git directory, so the list follows from the main checkout into
  every worktree. An entry whose module or command is gone from the scan is
  hidden.
- **Search.** Typing filters on the command name and the module path
  (including the module's displayed label).
- **Keys.** `Esc` closes, `Up` and `Down` move by rows and skip headings,
  `Enter` activates the selected row. There are no `1`–`9` jump keys.
- **Refresh.** A 2 s timer compares only the focused folder key and does no
  Git or file work unless it changed. `watchFolder` on the repository root
  triggers a rescan when a `package.json`, solution, project or lockfile
  changes (200 ms debounce, generated folders ignored). The timer pauses
  while the window is hidden.
- **One scan.** The bar copy and the menu copy are copies of the same mod and
  share the scan cache and in-flight scans through `globalThis` in
  `lib/scan.js`. A scan from the menu updates the bar on its next render.

## Built from

- `mods/tmux-commands/main.js` — picks the copy: the bar control, or the menu
  when `props().overlay` is set; `close()` tells the copy to release its
  watch or stamp the menu closed.
- `mods/tmux-commands/ui/bar.js` — the split control and the bar copy's state:
  scope scan, folder watch, `layout.resize` fitting, hover state and the
  open-menu position. It stops its own watch and scope on a folder change.
- `mods/tmux-commands/ui/menu.js` — the menu model and view: search, Recent,
  headings with fold toggles, rows, empty states, keys and the background
  rescan when the shared scan is missing or stale.
- `mods/tmux-commands/lib/scan.js` — `where()`, `findRepo()` (root, common
  Git directory, repository name), `gitFiles()`, module building,
  package-manager detection, solution and project association,
  `commandLine()`, `projectFileChange()` and the shared scan cache.
- `mods/tmux-commands/lib/run.js` — `runningTerminals()`, `matchTab()`,
  `isShownTab()`, `recentFor()`, `lastFor()`, `runCommand()` (including the
  deferred `tab.move` to the end), `showTab()`, `stopTab()` and the
  Recent/Last shared state.
- `mods/tmux-commands/mod.json` —
  `{ "place": "none", "title": "Commands", "overlay": { "kind": "popup",
  "width": 380, "height": 440 } }`. `kind: "popup"` is what makes
  `mod.open:tmux-commands` open the menu at the pointer instead of a centred
  dialog; the size is what that command uses.
- Icons under `icons/`:
  - `play-fill.svg` and `stop-fill.svg`: 24×24, `fill="currentColor"`, no
    stroke, so they take a theme color. The triangle has rounded corners.
  - `chevron-down.svg` (chevron half and open headings) and `chevron-right.svg`
    (folded headings).
  - The search icon is `mods/workspace-chrome/search.svg` from the app.
  - Tool marks are the app's own `icons/node.svg` for scripts and
    `icons/dotnet.svg` for C#. Each is a one-color glyph, drawn with `svg()`
    and `t.muted`.
- Herdr calls: `focused`, `spaces`, `panes`, `terminals`, `layout`, `theme`,
  `settings`, `shared`, `setShared`, `exec`, `readTextFile`, `watchFolder`,
  `run`, `openOverlay`, `closeOverlay`, `props`, `window`, `checking`.
- Commands: `tab.new`, `tab.move`, `tab.close`, `tab.select`, `space.select`,
  `layout.resize`; `git rev-parse`, `git ls-files`.
- Shared keys:
  - `tmux-commands.recent`: array of `{ common, rel, name, at }`, newest
    first, at most 40; old `scope`-keyed entries are ignored.
  - `tmux-commands.last`: `{ [common]: { rel, name } }`, the last command per
    repository.
  - `tmux-commands.folded`: `{ [common]: [rel...] }`, folded module headings
    per repository; a missing entry means every module starts folded.
  - `tmux-commands.opened` and `tmux-commands.closed`: ms timestamps; the
    menu is open while `opened > closed` (keeps the chevron half filled and
    guards the click that dismissed the menu).
- Layout, in the legacy tmux layout, as the last child of the `topbar` row:
  `{ "id": "commands", "type": "block", "size": { "px": 84 },
  "window_drag": true, "content": { "mod": "tmux-commands" } }`.
- Key binding: `keys.json` is unchanged. The tmux prefix's `c` (in its Tools
  group in `mods/tmux-prefix/main.js`) now opens the separate
  `command-picker` mod's dialog; `tmux-prefix`'s `RECIPE.md` carries that
  change. This dropdown is opened by the bar's chevron, or with
  `mod.open {name: "tmux-commands"}` (a pointer popup with the `mod.json`
  size).

The root keeps only what Herdr requires; logic is in `lib/` and `ui/`, and
SVGs are in `icons/`.

### Tool catalog

| Tool | How it is found | Command | Mark |
|---|---|---|---|
| npm | `package.json` scripts; default | `npm run <script>` | `icons/node.svg` |
| pnpm | `packageManager: "pnpm@..."` or `pnpm-lock.yaml` | `pnpm run <script>` | `icons/node.svg` |
| yarn | `packageManager: "yarn@..."` or `yarn.lock` | `yarn run <script>` | `icons/node.svg` |
| bun | `packageManager: "bun@..."` or `bun.lock`/`bun.lockb` | `bun run <script>` | `icons/node.svg` |
| dotnet | `*.sln`, `*.slnx`; members resolved from `Project` entries | `dotnet build`, `dotnet test`, `dotnet run --project` | `icons/dotnet.svg` |

Platforms: macOS and Windows are required; Linux works where Git is
installed. Arguments are passed as arrays, and paths use `/` for matching
and native separators only for a local Windows read or run.

## Watch out

- **`tab.new` wraps argv in a login shell.** On macOS the terminal record is
  `argv: ["/bin/zsh", "-lic", "\"$@\"; exec \"$0\" -li", "/bin/zsh", ...command]`
  and the tab stays open at a shell after the command exits. `lib/run.js`
  matches a running command by the argv suffix; do not compare argv for
  equality. A command's tab is "running" for as long as the tab exists.
- **`tab.new` inserts next to the selected tab and returns nothing.** The new
  tab only appears in `spaces()` on the next tick. `lib/run.js` captures the
  tab ids before the call, then retries a few frames (30 ms apart, up to 10)
  until the new id appears and calls `tab.move { id, index: tabs.length }` to
  put it at the end. Do not look for the new tab synchronously.
- **Mapping terminal → tab.** `panes()` gives the pane's terminal and tab;
  remote tab ids may carry a machine prefix, so `sameId()` compares suffixes.
  The terminal's `labels["herdr.tab"]` is the fallback.
- **The menu's position comes from the press.** `e.bounds` on the chevron
  half is in zoomed pixels: the menu is placed at
  `{ x: b.x + b.width + (1 - 380) * zoom, y: b.y + b.height + 5 * zoom }` —
  right edges together with the control's outline and 4 px under it. Opened
  with `mod.open`, pass no `at` and the app places the popup at the pointer
  with the `mod.json` size.
- **The click that dismisses must not reopen.** The chevron's mousedown stores
  `pressAt`; its click ignores the press when `tmux-commands.closed >=
  pressAt - 50`. The menu's `close()` writes that timestamp. Do not check a
  fixed 300 ms window: a slow press would wrongly reopen, and a quick Esc
  would wrongly block the next open.
- **Both halves stop their own mouse-down** with `cx.stop_propagation()`, or
  a press on them drags the window (`window_drag: true`).
- **The bar block sizes itself.** `on_size_change` reports zoomed pixels and
  the layout uses logical ones: `px = ceil(width / zoom - 0.5)`, skip the
  call when unchanged, and call `layout.resize { id: props().block ??
  "commands", px }`. With nothing to run it is set to 0 and the control is
  not drawn; when commands appear the measuring element reports its natural
  width and the block grows again. `props().noInset` removes the control's
  trailing 8px inset so a surrounding card can hug it; `props().alignBottom`
  aligns the block to the bottom of its row if a layout needs it.
- **SVGs take no hover style.** Track which half is hovered on the view
  (`view.hot`) to switch the chevron between `dim` and `foreground`; half
  backgrounds and row/heading hovers can use `.hover`.
- **Dropdown folds default to collapsed.** `foldedFor(common, modules)` in
  `ui/menu.js` returns every module folded when the repository has no stored
  entry, and `toggleFold` then writes the complete folded list. Search
  headings pass no module, so they show no chevron and can't be folded. The
  separate `command-picker` dialog keeps its own folds, expanded by default.
- **The menu copy is a separate view.** It starts no timer or folder watch;
  its data comes from the shared scan cache and `shared()` state. When the
  scan cache is older than 60 s it shows `Scanning…` and rescans, storing
  the result for the bar's next render (the bar syncs a newer cache entry
  during render). `setShared` (fold changes, menu close) makes both copies
  re-render.
- **Long-running commands.** `expo start`, `expo run:ios` and `jest --watchAll`
  keep their tab open; the stop icon is how they end. `dotnet test` on
  `MediaHubApi.sln` runs every test project in it, integration tests
  included.
- **Scan caps** are unchanged: 120 candidate folders, 80 modules, 3000 files,
  20 C# projects, 8 solutions. MH uses 8 modules and 13 projects.
- **A sparse checkout** may list files that are not on disk; unreadable files
  are skipped.
- **The commands are the repository's own.** The mod runs them as written, so
  it should point only at repositories that are trusted.
- **`herdr-app check` runs `init`.** Guard the scan, the timer, the watch and
  focus calls with `checking()`.
- **The `win98` light theme** pairs `foreground` black with a
  black `background`; the button then reads the same as `tmux-bar`'s inactive
  tabs. Other light themes (catppuccin-latte) render the button correctly;
  that is a layout/theme pairing issue, not a mod color literal.
- **Hot reload did not pick up edits through the symlinked mod folder** in
  this setup; a `layout.switch` away and back (or reopening the window)
  loaded the saved files. Remember that when testing edits.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/tmux-commands` passes, and
  `herdr-app status` reports `errors: []` with the button and the menu open.
- With the MH space shown, after a run of `lint` in `MediaHub.MobileApp`,
  the bar shows `[• ▶ lint ▾]`: a yellow `working` dot, a `done`-colored
  triangle and the label; the tab named `lint` is focused and is the last tab
  in the strip. (Button colors checked in atom-one-dark and catppuccin-latte.)
- With `editor` selected (a middle tab), ▶ on `lint` opens the `lint` tab
  after `opencode`, at the end, focused.
- The chevron opens the menu under the control; in the tmux prefix panel the
  Tools column shows `c > Commands` (and its Tabs column has no New tab row)
  and pressing `c` opens the separate `command-picker` dialog instead.
- The menu lists the eight modules in the table above; JS rows (Frontend,
  MobileApp, Contentful, BackOffice, Playwright) show the Node mark and C#
  rows (`MediaHub.Api/Logic/MediaHubApi` 5 rows, `EventImporter` 3 rows) show
  the .NET mark. `//` and `postinstall` are not listed.
- With no stored fold state the menu lists every module collapsed (right
  chevrons) under the open Recent rows. Clicking `MediaHub.MobileApp`
  expands its 13 rows; reopening the menu keeps them open (stored in
  `tmux-commands.folded`); typing `lint` lists its matches regardless of
  folds; clicking the heading again folds it.
- While `lint` runs, its Recent row and its module row show the red stop
  square, the shown-tab row has the `selected` fill, and ▶ shows that tab
  instead of starting another tab.
- Clicking the stop square closes the tab, the dot goes out, the row is back
  to the play triangle and the menu stays open.
- Typing `ios` leaves one row; `Esc` closes; pressing the chevron again
  while the menu is open closes it without reopening.
- Editing `package.json` to add a script shows the new row the next time the
  menu opens (observed on a scratch repository), and edits after 60 s of
  opened-menu idle trigger a background rescan.
- A folder outside any Git repository (dotfiles) and a repository with
  nothing to run hide the control (block sized 0); returning to MH brings it
  back.
- `preview.png` is the new crop of a real `herdr-app shot` showing the
  running `lint` button and the open menu with the Recent rows (a running
  `lint` with the stop square), Node marks and the modules collapsed by
  default.
