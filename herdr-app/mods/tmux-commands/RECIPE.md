# tmux-commands

A **Commands** pane fixed at the bottom of the tmux sidebar. It finds runnable
scripts in the repository that contains the focused terminal, groups them by
module, and opens a new tab when one is chosen.

![tmux-commands](preview.png)

## What you see

- A sidebar block on `chrome`, drawn as the same telescope pane as
  `tmux-spaces` and `tmux-agents`.
- Top border: a `Commands` badge on the left (11 px, semibold,
  `accent_foreground` on an `accent` rounded badge, like the pickers) and a
  scan/refresh control on the right (13 px dim icon). In the rail, when the
  sidebar is narrower than 160 px, the badge is `C` and the scan control stays.
- Body: an optional fixed **Recent** section (11 px pin icon and heading, up to
  four rows) above a scrollable module list. The list has 8 px side padding.
- Each module is a 10.5 px semibold dim heading with its relative path, a
  right-aligned command count and a chevron (down when open, right when
  folded). The path ellipsizes at the **start**, so the useful tail stays
  visible; hovering the heading shows the full relative path. The module that
  contains the focused terminal is moved to the top and its heading uses
  `muted`.
- Commands are 28 px rows with an 8 px gap, rounded 6, a 12 px dim play icon
  and a 12.5 px `foreground` label. Recent rows also show the module path in
  10 px dim text on the right. A row's tooltip is the exact command.
- Empty states live inside the pane: `Scanning…`, `Not in a Git repository.`
  with a `Scan this folder` row, `No runnable commands found.`, or an error in
  `blocked`. There is no footer, hint row, chip or activity bar.

## How it behaves

- On start, and whenever the focused terminal's folder changes, the mod runs
  `git rev-parse --show-toplevel`. Inside a repository it scans that root
  automatically. Outside one it stays idle until the person asks for a scan,
  so opening home or a drive root never walks the tree on its own.
- `git ls-files` supplies tracked and untracked files, respecting `.gitignore`
  and following initialized submodules with `--recurse-submodules`. The
  interesting files are `package.json`, `*.csproj`, `*.sln`, `*.slnx` and the
  package-manager lockfiles. Generated trees (`node_modules`, `bin`, `obj`,
  `dist`, `.venv`, `target`, ...) are skipped.
- Modules are folders, sorted by relative path. The module whose path contains
  the focused folder is placed first. Commands inside a module keep
  `package.json` order, then the C# commands.
- Clicking a module heading folds its commands away; clicking again brings
  them back. Folds are kept per repository for the session. The rail has no
  headings and shows every command.
- `package.json` scripts become `npm run <script>`, or pnpm/yarn/bun from the
  `packageManager` field or the lockfile. C# is solution-centric, like an IDE's
  run configuration: a `.sln`/`.slnx` owns every discovered project it
  references and sits in its own directory's module with `dotnet build` and
  `dotnet test` for the solution, plus `dotnet run` for each executable member
  and `dotnet watch` for each web member. Member projects do not get their own
  modules. Projects referenced by no solution keep a standalone module in their
  directory with `dotnet build`, plus `dotnet run` (executable), `dotnet watch`
  (web) or `dotnet test` (test project). A shared project belongs to the first
  solution in path order. Solution commands take a solution-name suffix when
  the scan has more than one solution; member `run`/`watch` commands take a
  project-name suffix when their solution module has more than one runnable
  member or the scan has more than one solution. A directory with a solution
  and non-member projects is one module: solution commands first, then the
  standalone ones.
- Choosing a row runs `tab.new` with the command's argv, the module folder and
  a tab named after the command. The new tab is focused. The command is
  prepended to `tmux-commands.recent` for that repository (four shown, forty
  kept).
- The top-right scan control rescans. In a non-repository folder it scans that
  folder; at home, an ancestor of home, or a drive root it opens the system
  folder picker first (local only). Remote folder scans are capped to depth 3.
  The control spins while a scan is in flight.
- A 2 s timer checks only the folder key; it does no Git or file work unless
  the folder changed, and pauses when `window()?.visible` is false.

## Built from

- `mods/tmux-commands/main.js` — the view: sidebar pane, title badge and scan
  control, recent block, module headings, rows, empty states, run and recent
  state.
- `mods/tmux-commands/lib/scan.js` — `where()` (focused cwd/machine), `findRepo()`,
  repository and folder file listing, module building, package-manager
  detection, C# solution/project association (`.sln` `Project` lines and
  `.slnx` XML `Project Path` attributes resolved relative to the solution's
  directory, case-insensitive against discovered and readable projects) and
  command generation, `commandLine()`.
- `mods/tmux-commands/mod.json` — `{ "place": "none", "title": "Commands" }`;
  the layout owns the surface.
- Icons under `icons/`: `scan.svg`, `spinner.svg`, `pin.svg`, `play.svg`,
  `chevron-down.svg`, `chevron-right.svg`; `jsconfig.json` copied from
  `tmux-spaces`.
- Herdr calls: `focused`, `spaces`, `panes`, `layout`, `theme`, `shared`,
  `setShared`, `exec`, `readTextFile`, `pickFolder`, `run`, `window`,
  `checking`.
- Commands: `tab.new {name, folder, argv, space}`; `git rev-parse`,
  `git ls-files`, `find` or PowerShell `Get-ChildItem`.
- Sidebar block in `layouts/tmux.json`, fixed at the bottom after the agents
  block: `{ "id": "commands", "size": { "px": 240 }, "min": 120, "max": 600 }`.

The root keeps only the files Herdr requires: `main.js` (entry view),
`mod.json` (placement), `jsconfig.json` (written by Herdr), `preview.png` and
`RECIPE.md`. Logic is in `lib/`; SVGs are in `icons/`.

### Tool catalog

| Tool | How it is found | Command |
|---|---|---|
| npm | `package.json` scripts; `packageManager`; `package-lock.json`; default | `npm run <script>` |
| pnpm | `packageManager: "pnpm@..."` or `pnpm-lock.yaml` | `pnpm run <script>` |
| yarn | `packageManager: "yarn@..."` or `yarn.lock` | `yarn run <script>` |
| bun | `packageManager: "bun@..."` or `bun.lock`/`bun.lockb` | `bun run <script>` |
| dotnet | `*.csproj`, `*.sln`, `*.slnx`; solution members resolved from `Project` entries | solution: `dotnet build`, `dotnet test`; members/standalone: `dotnet run`, `dotnet watch`, `dotnet build`, `dotnet test` |

Platforms: macOS and Linux list a non-Git folder with `find`; Windows uses
`powershell.exe` and falls back to `pwsh`; remote machines use `find`.
`pickFolder` is local only. Paths are normalized to `/` for matching and
display and converted to `\` only for local Windows before reading or running.

## Watch out

- Hot reload can lag in a long-running window. The mod scans in `init`, and
  the 2 s timer picks up a changed folder; switching layouts away and back
  starts a fresh copy.
- A sparse checkout lists project files in Git's index that are not in the
  working tree. `lib/scan.js` reads every solution and project file and skips
  missing ones, so commands only point at real files. Solution members that
  are missing, unreadable or not discovered (for example pruned by a cap) are
  ignored; the solution still gets its `dotnet build`/`dotnet test` commands
  with no known members.
- A large repository can exceed the scan caps (120 candidate folders, 80
  modules, 3000 relevant files, 20 C# projects, 8 solutions). The focused
  module is forced into the candidate list, and folders that contain a readable
  solution are placed ahead of the ordinary candidate folders so their modules
  are not lost to the cap. The C# project and solution caps apply globally in
  sorted path order; a project owned by a solution cut by the caps is not
  re-added as standalone.
- `.sln` paths are read from `Project(...)` lines and `.slnx` paths from XML
  `Project Path` attributes, both relative to the solution's directory with
  `\`/`/` and `..` resolved; a `..` escaping the repository root is ignored.
  Project lookup is case-insensitive. A project referenced by two solutions
  goes only to the first in sorted path order.
- The module heading truncates at the start; hover it for the full relative
  path. The right count is the number of commands in that module.
- A solution's `dotnet test` is offered even when no test project is known; it
  is harmless and reports no tests.
- The recent list only shows entries whose module and command still exist in
  the current scan. Renaming a script drops the old entry.
- The layout block is personal; the mod has `place: "none"` and does not dock
  itself.
- No command runs in the current shell: `tab.new` opens a new tab and keeps the
  shell open after the command exits.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/tmux-commands` passes.
- With the pane open in a repository, `herdr-app status` reports `errors: []`.
- A JavaScript repository lists the root and nested `package.json` scripts in
  folder order.
- A C# solution lists one solution module (in the solution's folder) with
  `dotnet build`/`dotnet test` plus `dotnet run` for executable members and
  `dotnet watch` for web members; member project folders do not get their own
  modules.
- A C# project not referenced by any solution keeps its own module with
  `dotnet build`, `dotnet run`/`dotnet watch` when applicable, and
  `dotnet test` for a test project.
- Multiple solutions get solution-name suffixes and member run/watch commands
  get project-name suffixes.
- Moving the focused terminal into a nested module moves that module to the
  top.
- Clicking a module heading folds its commands away; clicking again restores
  them.
- Selecting a command opens a new tab named after the command, in the module
  folder, and the command appears in Recent.
- A non-Git folder shows `Not in a Git repository.` and a scan row; at home, an
  ancestor of home, or a drive root the scan control opens a folder picker.
