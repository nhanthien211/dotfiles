# Commands picker

A single-column telescope dialog listing what can be run in the repository
of the focused terminal. A **search box** carries the `Commands` badge on its
top border; below it, separated by a gap, a **list box** holds the Recent
commands and every module expanded by default. Opened from the tmux prefix
with **Ctrl+Space**, then `c`, or with `herdr-app do mod.open --name
command-picker`.

![Commands picker](preview.png)

## What you see

A centered dialog 560 px wide and 55% of the window's height. Its frame is
Herdr's dialog frame (the window behind is dimmed); the mod draws the two
boxes inside on `popover`, 10 px around everything and an 8 px gap between
them. Both boxes use the picker border: 1 px `border` on the left, right and
bottom, plus their own 1 px top line.

- **Search box**, 49 px tall, not growing:
  - Its top line is split around the **Commands** badge, which straddles the
    border exactly like the other pickers: 16 px high, `mt(-8)`, `px(6)`, a
    filled `accent` background, 11 px semibold `accent_foreground` text,
    square corners.
  - An 8 px spacer, then a 32 px search row (`px(8)`, `gap(6)`, centred): a
    14 px `dim` search icon and an input in 12.5 px `foreground`, with no
    placeholder.
  - An 8 px bottom spacer.
- **List box**, the rest of the dialog height:
  - Its top line has no badge (a plain 1 px `border` line), followed by an
    8 px spacer, the scrolling list inset by `px(4)`, and an 8 px bottom
    spacer. The content is the same list as the `tmux-commands` dropdown:
  - **Recent**: up to four rows under a `Recent` heading, then a 1 px
    `border` rule. The `Recent` heading is plain (no count, no chevron, not
    clickable).
  - **Modules**, each a heading and its rows, **all expanded by default**.
    The module that contains the focused folder comes first.
  - **Heading**: 26 px, `px(9)`, `rounded(6)`, `gap(6)`, 10.5 px semibold
    `dim` (`muted` for the focused module). It shows the module's relative
    path cut at the start, the command count and a fold chevron at the right
    (down when open, right when folded). Module headings hover with `hover`,
    their tooltip is `Hide commands` / `Show commands`, and clicking one
    folds or expands that module in this dialog only.
  - **Row**: 28 px, `px(8)`, `gap(8)`, `rounded(6)`, with the command line as
    its tooltip. Left to right: the tool mark, 16 px `muted` (the app's Node
    mark for a script, the .NET mark for a solution command); the command
    name, 12.5 px `foreground`, cut with an ellipsis; and a 12 px icon in a
    3 px padded, 4 px rounded button — a filled play triangle in `done`, or
    a filled stop square in `blocked` while the command's tab is open.
  - **States**: the selected row has the `selected` background, and so does
    a row whose tab is the one shown. Hovering a row moves the selection to
    it (as in the other pickers); the pointer uses `hover`.
  - **Empty**, inside the list box in 12 px: `Scanning…`, `No runnable
    commands found.` or `No matching command.` in `dim`; a scan error in
    `blocked`.
- **No footer**, no hint row, no extra title bar.

## How it behaves

- **Scope.** Uses `where()`: the focused terminal's live folder (falling
  back to the active space's folder) and machine. On open it runs
  `git rev-parse --show-toplevel` and scans that root.
- **Scan.** The same scanner and cache as `tmux-commands`: `git ls-files`,
  package manager from `packageManager` then lockfile (bun, pnpm, yarn, npm)
  then npm, C# grouped by `.sln`/`.slnx` with `dotnet build`, `dotnet test`
  and `dotnet run` for executable members, scripts named `//` and install
  hooks skipped. A fresh result for the repository (under 60 s, produced by
  either surface) is shown at once; otherwise the list shows `Scanning…`
  and rescans in the background, storing the result for both surfaces.
- **Modules start expanded.** Folds are local to this dialog (`this.folded`
  starts empty), so every open shows all modules expanded regardless of the
  dropdown's collapsed state. Clicking a module heading folds it for this
  open only.
- **Search.** Typing filters on command name and module path/label, ignoring
  folds; headings in results show no chevron and cannot fold, and the
  selection returns to the first row. No placeholder is shown.
- **Keys.** The input has the keyboard when the dialog opens (focused in
  `init`, nudged after 100 ms). `Esc` closes; `Up`/`Down` move through the
  pickable rows (wrapping, skipping headings and the rule) and scroll the
  selection into view; `Enter` activates the selected row. There are no
  `1`–`9` jump keys.
- **Run.** `Enter` or a click on an idle row (or its play icon, which bubbles
  to the row) closes the dialog and calls `tab.new {name, folder, argv,
  space}` for the focused (or active) space. The new tab is moved to the end
  of the tab strip with `tab.move`, shown, becomes the run half's label and
  moves to the front of Recent.
- **Running / Show.** A command is running while a tab in the active space
  holds a live terminal started with its argv (`tab.new` wraps argv in a
  login shell, so the terminal's `argv` is matched by suffix and mapped to
  its tab through `panes()` / the `herdr.tab` label). Its row shows the red
  stop square. Clicking a running row closes the dialog and shows that tab
  with `space.select` and `tab.select`.
- **Stop.** Clicking the stop square closes the tab with `tab.close {id,
  confirmed: true}`, keeps the dialog open and refocuses the input.
- **Shared history.** Recent (four shown, forty kept) and Last are the same
  `tmux-commands.recent` / `tmux-commands.last` shared keys the dropdown
  uses, keyed by the repository's common Git directory, so a command run
  from either surface appears on the other and follows the repository into
  worktrees.
- **No timers or watches.** The picker starts no timer or folder watch; it
  reads the shared scan cache and live `spaces()`/`panes()`/`terminals()` on
  each render.

## Built from

- `mods/command-picker/mod.json`:
  `{ "place": "none", "title": "Commands picker", "overlay": { "kind":
  "dialog", "width": 560, "height": 0.55 } }`. `kind: "dialog"` centers and
  dims; `560 × 0.55` is the single-column picker size.
- `mods/command-picker/main.js` — the view:
  - `topLine(t, title)` draws the 1 px top border split into two `flex_1`
    segments around a 16 px `Commands` badge (`mt(-8)`, `px(6)`,
    `bg(t.accent)`, 11 px semibold `accent_foreground`). A `null` title
    leaves one plain line.
  - `box(t, title, body, grow)` wraps a body with `border_l/r/b(1)` in
    `t.border`, the `topLine` and an 8 px spacer; the search box passes a
    fixed body (`flex_none`), the list box passes a `flex_1()` body that
    ends with its own 8 px bottom spacer.
  - `buildModel({modules, recent, filter, focusedDir, running, folded,
    status, error})` mirrors the dropdown's model: flat `items` (headings,
    rows, rule, empty) and `pickable` rows. Folds are read from the local
    `folded` Set (empty on open). Search filters name + `label`/`rel` and
    ignores folds; empty states are `Scanning…`, `No runnable commands
    found.`, `No matching command.`, or the scan error in `blocked`.
  - `load(cx)` resolves the scope, reuses `cachedScan()` when `isFresh()`,
    else shows `Scanning…` and awaits `scanShared()`; a load token drops a
    late result.
  - `init` creates `InputState.new({})`, `ScrollHandle.new()`, `at = 0`,
    `folded = new Set()`, wires `change`/`submit`, focuses the input (plus a
    100 ms nudge), and calls `load`; it returns before focus/load under
    `checking()`.
  - `render(cx)` builds the model, clamps `at`, scrolls `scroll_to_item` to
    the selected row's flat item index when the selection changed, renders
    the rows/headings and the two boxes. `on_key_down` handles Escape, Up
    and Down with `cx.stop_propagation()`; row `on_hover` moves `at`;
    heading clicks toggle `folded` and `cx.notify()`; the stop button stops
    propagation.
- `mods/command-picker/lib/scan.js` and `lib/run.js` — copies of
  `tmux-commands`' modules: `where()`, `findRepo()` (root, common dir,
  name), Git listing, module/command building, `commandLine()`,
  `runningTerminals()`, `matchTab()`, `isShownTab()`, `recentFor()`,
  `lastFor()`, `runCommand()` (with the deferred `tab.move` to the end),
  `showTab()`, `stopTab()`. They use the same shared keys and the same
  `globalThis.tmuxCommandsScan` cache so results and history are shared
  with the dropdown.
- Icons under `mods/command-picker/icons/`: `play-fill.svg`, `stop-fill.svg`
  (24×24, `fill="currentColor"`, rounded triangle/square), `chevron-down.svg`
  and `chevron-right.svg` for the fold chevrons. The search icon is
  `mods/workspace-chrome/search.svg`; tool marks are the app's
  `icons/node.svg` and `icons/dotnet.svg`.
- Herdr calls: `focused`, `spaces`, `panes`, `terminals` (through the lib
  modules), `theme`, `props`, `closeOverlay`, `shared`, `setShared`, `exec`,
  `readTextFile`, `window`, `checking`; commands `tab.new`, `tab.move`,
  `tab.close`, `tab.select`, `space.select`; `git rev-parse`, `git ls-files`.
- Opened by `Ctrl+Space` then `c` in `mods/tmux-prefix/main.js`
  (`["c", "Commands", "mod.open", { name: "command-picker" }]`, Tools
  column), or `herdr-app do mod.open --name command-picker`. `keys.json` is
  unchanged.

## Watch out

- **Two boxes, two flex roles.** The search box is `flex_none()`; the list
  box is `flex_1().min_h(0)` with the list scrollable
  (`overflow_y_scrollbar().track_scroll(scroll)`). The list's child indices
  include headings and the rule, so `scroll_to_item` takes the flat item
  index, not the pickable index.
- **Title belongs to the search box.** The `Commands` badge sits on the
  search box's split top line; the list box's top line is a plain 1 px line.
  Do not merge the boxes back into one telescope pane.
- **It shares code with `tmux-commands` by copy.** `lib/scan.js` and
  `lib/run.js` are copies with the same `globalThis.tmuxCommandsScan` cache
  key and the same `tmux-commands.recent` / `tmux-commands.last` shared keys;
  keep the scans' entry shape and those keys in step when either is edited.
  Folds deliberately differ: the dropdown starts collapsed and stores
  `tmux-commands.folded`; this picker starts expanded and keeps folds local
  to the open dialog.
- **Folds reset on open by design.** `this.folded` is a fresh Set each
  dialog; hovering/clicking must not leak fold state into shared storage.
- **Search ignores folds** and passes no `module` on result headings, so
  they render without a chevron and cannot be toggled.
- **A row's right-hand button** is a child of the row: the stop handler must
  `cx.stop_propagation()` or the row click would also close the dialog and
  show the tab. The idle play icon has no handler of its own and rides the
  row click.
- **`tab.new` inserts next to the selected tab and returns nothing.**
  `lib/run.js` captures tab ids before the call and retries a few frames
  (30 ms, up to 10) until the new id appears, then moves it to the end with
  `tab.move { id, index: tabs.length }`.
- **Running detection is an argv suffix match.** `tab.new` starts a login
  shell whose `argv` ends with the command's; do not compare for equality.
- **Dialogs center and dim; popups do not.** The centered 55%-tall look
  comes from `kind: "dialog"`; an overlay opened with `mod.open` toggles
  closed when opened again.
- **No scan on a folder change while open**: the picker reads the cache
  once on open (`load`) and does not watch folders; reopening picks up
  changes. A stale cache (over 60 s) rescans with `Scanning…`.
- **`herdr-app check` runs `init`.** Guard focus/timers/load with
  `checking()`.
- **Hot reload did not pick up edits through the symlinked mod folder** in
  this setup; a `layout.switch` away and back (or reopening the window)
  loaded the saved files. Remember that when testing edits.
- **Scan caps** match `tmux-commands`: 120 candidate folders, 80 modules,
  3000 files, 20 C# projects, 8 solutions. The commands are the
  repository's own and run as written; trust the repository.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/command-picker` passes, and
  `herdr-app status` reports `errors: []` with the picker open.
- In the tmux prefix panel the Tools column shows `c > Commands`; pressing
  `c` (or `herdr-app do mod.open --name command-picker`) opens the dialog and
  closes the prefix panel.
- The dialog is centered and 55% as tall as the window, with two separate
  bordered boxes: the `Commands` badge is attached to the search box's top
  border (search icon + input inside), and an 8 px gap separates it from the
  list box. No footer.
- In MH the list box opens with `Recent` rows (e.g. `lint`, `format:svg`),
  the rule, then all eight modules **expanded** with their counts, Node marks
  on JS rows and .NET marks on the C# rows; `//` and `postinstall` are not
  listed.
- Clicking a module heading folds it (chevron right), the other modules stay
  expanded; closing and reopening the picker expands it again. Typing `lint`
  lists its matches with no heading chevrons.
- Typing `ios` leaves one row; `Up`/`Down` move and scroll; `Enter` on
  MobileApp `lint` closes the dialog, opens the `lint` tab at the end of the
  strip (focused) and updates the top-bar button to `[• ▶ lint ▾]`.
- While `lint` runs its row shows the red stop square; clicking the stop
  closes the tab and keeps the dialog open with the input focused; clicking
  the row instead closes the dialog and shows that tab.
- `Esc` closes without running anything.
- `preview.png` is the crop of a real `herdr-app shot` showing the two-box
  dialog with the `Commands` badge on the search box and the expanded list.
