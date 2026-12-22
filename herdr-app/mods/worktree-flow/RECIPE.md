# Worktree flow

A step-by-step **New worktree**: pick the repo and branch, say whether it is a monorepo, then tick **modules** (a `.NET` solution, an Expo app, a web app, or a bare folder) instead of guessing folders. The new checkout can be sparse, and expensive or secret files (`.env`, `node_modules`, `local.settings.json`, `firebase/`, `certs/`) are linked or copied from the main checkout so builds start warm. Generated native Expo folders (`ios/`, `android/`) are left out; committed ones can still be shared. Review shows exactly what will happen; Create writes it and opens a space for it.

![Worktree flow](preview.png)

## What you see

A centred dialog, **720×560**, drawn as a **tmux TUI** pane: `kind: "dialog"` with `frame: "none"`, so the mod draws its own chrome. An outer 1 px `t.border` frame sits at the dialog edge, then a 16 px gutter, then the inner 1 px frame. The inner top line carries the centered title and the step count at its right; the inner bottom line carries the centered action buttons. The gap is what lets those border-mounted elements overhang without touching the outer edge. The terminal font (`settings().font_family`, fallback `MesloLGS NF`) and 12.5 px text carry the TUI look. There is no header or footer row. Every colour is a `theme()` name, so switching theme restyles the dialog.

- **Title**: a `New worktree` badge (`h(16)`, `mt(-8)`, `px(8)`, `t.accent` / `t.accent_foreground`, 11 px semibold) is centered on the inner top border. The step count `[n/m]` (10 px `t.muted`) sits on the same border at the right with an 8 px inset. No `escape` label is drawn; Esc still closes.
- **Repository step**: one informational line `Repository: <name>` (label 13 px `t.dim`, name 13 px semibold) — no path, change action or linked-worktree note; outside git it reads `Repository: not a git repository`. `Branch` and `From` are inline rows: a 72 px 10.5 px `t.dim` label and a 26 px square input (1 px `t.input`, `t.background`, 12.5 px text). `From` starts empty with placeholder `HEAD (default) — a branch, tag or commit`. Under the focused field, suggestions are a square 1 px `t.border` box (up to 6 rows, 22 px): a `›` in `t.accent` on the highlighted row, name 11.5 px, `remote`/`tag` 10 px, relative date 10 px `t.dim`. The destination preview sits indented under the input (10.5 px `t.dim`), e.g. `~/.herdr/worktrees/Application/feature-login`.
- **Space name step**: uppercase `SPACE NAME`, the same inline `Name` field prefilled with the branch name and focused with its text selected, and the dim note `Shown in Herdr.`
- **Shape step**: uppercase `IS THIS A MONOREPO?` and two 24 px single-line option rows: an ASCII `(*)` / `( )` mark (accent when picked), the title in 12.5 px, and the detail in 10.5 px `t.dim`; the picked row is `t.selected`. Below, `Detected: <reason>` (pnpm-workspace.yaml, package.json workspaces, Cargo workspace, `.sln`, or “N folders with their own manifest”) or `Nothing monorepo-like found here.`
- **Scope step** (monorepos only): uppercase `HOW MUCH SHOULD THE NEW WORKTREE CHECK OUT?` with `Everything` and `Only some folders`, same rows.
- **Modules step**: uppercase headings `MODULES` and `FOLDERS` (10 px semibold `t.dim`). Rows are 22 px: an ASCII `[x]` / `[ ]` in `t.accent` / `t.dim`, a 12 px semibold module title or folder path, and a 10 px `t.dim` detail — `expo`, `web`, `dotnet`, or `N folders`; `needed` is accent and `module` dim. The keyboard row is `t.selected`, the pointer row `t.hover`. Both lists share the dialog's remaining height in one scroll area, and a note under the list lists dependencies that Continue will add: `Needed by this selection, added on Continue: …`.
- **Share step** (only when the selection has items): uppercase `SHARE FROM THE MAIN CHECKOUT` and `n of m shared` (10 px `t.dim`). Rows are 22 px: path (240 px, 11.5 px), a truncated 10 px note, and the action in 10.5 px — `link` (`t.accent`), `copy` (`t.foreground`), `skip` (`t.dim`).
- **Review step**: uppercase `READY TO CREATE`, then label/value rows (100 px 10 px uppercase `t.dim` label, 11.5 px value) for Repository, Branch, Space, From, Destination, Checkout (`everything` or `N folders`), Folders (when sparse), Share (one per line), and `Added for you` when dependencies were pulled in. Then `Creates the checkout, then a space for it (named as above).`
- **Actions**: the plain `Back` (when not first), `Cancel`, and `Continue` / `Create worktree` buttons are centered on the inner bottom border (`h(20)`, `mt(-10)`, no brackets; `Continue`/`Create` is an accent block). Errors appear above the inner bottom border, prefixed `!`, in 11 px `t.blocked`. There is no footer, key cap row or key-usage hint line.

## How it behaves

Steps are dynamic: `repo → name → shape → (scope → folders when mono) → (share when there is something) → review`; only the applicable ones exist, and Back/Continue walk that list. Tab and ↑↓ move the choice on every step; Enter advances (or creates); Escape cancels; clicking a row picks it. On the first step Tab cycles **Branch ↔ From** (Shift+Tab reverses), implemented as a `key_context("WorktreeFlow")` binding so GPUI's focus traversal never inserts the dialog root or buttons.

- **Repo step**: the folder comes from the focused terminal (`focused().cwd`) or the shown space; there is no in-dialog folder picker. The repo is resolved with `git rev-parse --show-toplevel` + `--path-format=absolute --git-common-dir`, so a linked worktree resolves to its main checkout. Branch suggestions are existing local branches; `From` lists `HEAD`, local branches, remote branches (aliases like `origin`/`origin/HEAD` filtered) and tags, each with a relative date. ↓/↑ highlights, Enter takes it (branch → advance, base → fill), typing filters. The destination is `<worktrees.directory>/<repo>/<slug(branch)>`.
- **Space name**: prefilled with the branch name and focused with the text selected, so typing replaces it; Enter takes the prefill. The value is the `name` given to `space.new`; an empty field falls back to the branch name when continuing or creating.
- **Shape**: preselected from detection (`pnpm-workspace.yaml`, `lerna/nx/turbo/rush.json`, `go.work`, Bazel `WORKSPACE`, `package.json` workspaces, `Cargo.toml [workspace]`, a root `.sln`, a nested `.sln`/`.slnx`, ≥2 first-level folders with `.NET` projects, or ≥2 folders with their own manifest). Clicking an option selects and advances.
- **Modules**: every profile's `modules` hook runs, so a mixed repo shows all kinds. Ticking a module ticks every folder it spans; unticking frees folders no other selected module needs; a module reads “on” only while all its folders are. Folders without a module stay tickable below the `Folders` heading. Toggling recomputes **needs** (see below) and marks rows `needed`.
- **Needs** (guardrails): profiles with a `needs` hook report folders the selection still depends on — `.NET` follows solution project lists (root-level solutions always, solutions inside a selected folder, and `<ProjectReference>` transitively) — and `Continue` adds them automatically, remembers them, and shows them on Review as `Added for you`. Continue requires at least one folder.
- **Share**: items come from the **selected modules'** profiles, resolved inside each module's *share root* (project directories for a solution, the app directory for JS apps) and prefixed with that root, then deduped. Folders ticked by hand get the repo profile's (and generic) items inside them. With no modules (or scope “Everything”), items are resolved at the repo root. Each resolved item starts at its profile's action (`copy`, `link`, `skip`); the lockfile guard turns a `node_modules` link into `skip` when that root's lockfile differs from the main checkout, and the managed-native guard turns a generated `ios`/`android` link into `skip` (see **Watch out**). Space cycles `link → copy → skip`. An item that resolves to the root `opencode-docs` is dropped: Create always links that folder after sharing.
- **Create**: validates the branch name (`git check-ref-format --branch`), refuses an existing destination, creates the parent, then `git worktree add --no-checkout <dest> -b <branch> <base>` (or `<dest> <branch>` when it exists), `git sparse-checkout set --cone <folders>` for a sparse checkout, and `git checkout`. Any failure after the add removes the checkout (`git worktree remove --force`, then `prune`). Sharing then runs (links via `ln -sfn` with absolute main-checkout targets, copies via `cp -p`/`cp -R -p`); a share failure also removes the checkout. Last, the root `opencode-docs` folder is linked from the main checkout: if it exists there, whatever the checkout or sharing produced is replaced with an absolute symlink, so agent docs live once and sparse selection never hides them; a link failure removes the checkout too. Finally it closes and runs `space.new { name: spaceName || branch, folder: dest, machine: "" }` — the name comes from the Space name step, so the new space is named even though it follows the folder.
- **Back** skips a Share step that resolved to nothing (otherwise Review → Share → Review would loop).

## Built from

```
mods/worktree-flow/
  main.js              view + step machine (no stack knowledge)
  mod.json             { place: "none", title: "Worktree flow", overlay: { kind: "dialog", width: 720, height: 560, frame: "none" } }
  lib/flow.js          git plumbing: repo, refs, entries, modules, branch, create/remove, locks
  lib/share.js         plan (existence + lockfile/managed-native guards) → link/copy execution
  profiles/index.js    registry: expo, dotnet, web
  profiles/generic.js  .env* / local.settings.json (copy)
  profiles/expo.js     Expo modules + share items
  profiles/web.js      web modules (no share items)
  profiles/dotnet-profile.js  .NET share items + modules/needs hooks
  profiles/dotnet-scope.js    solution modules, ProjectReference needs
  profiles/js-apps.js  top-level JS apps from nested package.json/app configs
```

- **Profile interface**: `id`, `title`, `match({files, dirs, tree, pkg})` (first match supplies the repo-wide items), `items[]` (`{path, how, guard?, note?}`; guards: `lockfile`, `managed-native`), and optional top-level hooks `modules(ctx)` → `{id, title, kind, profile, folders[], shareRoots[]}` and `needs(ctx)` → `{path, why}[]`, both receiving `{top, ref, dirs, tree, selected}`.
- **TUI skin**: `mono()` reads `settings().font_family`; `section()` uppercases 10 px headings; `option()` draws `(*)` / `( )` single-line rows on `t.selected`; folder ticks are ASCII `[x]` / `[ ]`; buttons are square label blocks (accent when primary). The root draws an outer `t.border` frame with `p(16)`; inside it a second frame has the centered title badge and the step count at the top-right, with the action buttons centered on its bottom line. Nothing is rounded and no colour is hardcoded — the look follows `tmux-bar` (inverse accent block), `tmux-agents` (small uppercase headings, square bands) and `tmux-prefix` (chevrons, border-mounted title).
- **Modules**: `.NET` — one per `.sln`/`.slnx` (title = the folder when it spans one, else the file name; `folders` = first-level folders of its projects; `shareRoots` = solution dir + each project dir), or one per project folder when there is no solution. `Expo` — top-level folders whose root `package.json` has `expo`, or with `app.json`/`eas.json`/`app.config.*`, or (no root package) whose shallowest nested package is Expo. `web` — the same rule for Next/Nuxt/SvelteKit/Astro/Gatsby/CRA/Vite/Angular/Vue/Remix, excluding Expo. A folder with its own root `package.json` is classified by that package only (a scripts root with a nested app does not become a module).
- **Share items**: `expo` → `.env`/`.env.local` copy; `node_modules` link guarded by the lockfile; `ios`, `android` link guarded as managed-native (skipped when git-ignored, i.e. generated by prebuild), `firebase`, `certs`, `opencode-docs`, `AGENTS.md` link; `yarn.lock`/`package-lock.json`/`pnpm-lock.yaml` skip. The root `opencode-docs` is not listed as a share item because Create always links it after sharing; an `opencode-docs` inside a module's share root still appears. `dotnet` → `local.settings.json`, `appsettings.Development.json`, `.env` copy. `generic` → `.env*`, `local.settings.json` copy. Missing paths are dropped by an existence check on the main checkout (`sh -c 'test -e "$1"'`), so untracked files qualify.
- **Git/commands**: `ls-tree -d/-r --name-only`, `show <ref>:<file>`, `for-each-ref` (heads/remotes/tags, relative dates), `check-ref-format --branch`, `hash-object -- <lock>`, `rev-parse <ref>:<lock>`, `worktree add --no-checkout`, `sparse-checkout set --cone`, `checkout`, `worktree remove --force`, `worktree prune`, `mkdir -p`; Herdr: `run("space.new", {name, folder, machine: ""})`, `readTextFile` (settings.json), `exec`, `checking()`, `home`, `focused`, `spaces`.
- **Settings**: `worktrees.directory` is read from `settings.json` (default `~/.herdr/worktrees`), `~` expanded on this machine; the destination slug uses the shipped worktree mod's rule (branch slashes become dashes, non-word characters become `-`).
- **Async model**: event handlers call `start(cx, work)` → `cx.spawn(async (acx) => …)`; async bodies (`advance`, `enter`, `prepareShare`, `refreshNeeds`, `runCreate`) only use the spawned `AsyncContext`, and errors surface above the buttons. Render code never keeps a `Context`.
- **Keys**: opened from the tmux-prefix panel (`Ctrl+Space`, `w` → `mod.open:worktree-flow`). The mod installs its own `tab`/`shift-tab` bindings under `key_context("WorktreeFlow")`; there is no `keys.json` in the folder.
- **Local only**: every git call runs on this computer; there is no remote-machine path.

## Watch out

- `.sln` project paths are relative to the **solution's folder**, not the repo root; forgetting that silently yields an empty module (a real bug here). Solution folders (`Project("{2150E333…}")` without a project extension) must be skipped, and nested solutions/projects are found with `ls-tree -r`.
- **Share roots are not checkout folders**: `local.settings.json` lives in project directories, `node_modules` in the app directory. Resolving items only at first-level folders finds nothing on real repos.
- Raw file checks (`test -e`) run against the **main checkout**, so untracked artifacts (`.env`, `local.settings.json`, `node_modules`) resolve; do not switch to `git show` for those.
- Module discovery is deliberately conservative about a root `package.json` (Contentful's migration scripts must not turn its nested sample app into a module). If a repo is misclassified, fix the classification rule, not the module list.
- Profile hooks are **top-level** (`modules`, `needs`), not nested under a `scope` object; the flow reads `profile.modules`.
- Imported files are cached for the app session: after renaming or heavy edits, a stale profile can survive a reload — reopen the mod or restart Herdr if behavior ignores your change.
- The dialog root must not stash a `Context` from `render` for later use ("reports clearly once that call has returned"); that produced the `cx.spawn`/dead-button bugs. Use the handler's `cx` and `start()`.
- Tab on a text field is consumed by the Input; hence the context key binding. Don't reintroduce `on_key_down` Tab handling at the root.
- **The TUI skin is the only difference from the working flow.** `frame: "none"` removes the app's rounded dialog chrome, so the root draws an outer `t.border` frame with `p(16)`, then the inner frame (top line, body side borders, bottom line). The title and step count overhang the inner top border, and the buttons overhang the inner bottom border, all into that gutter but never the outer frame; there is no header or footer row, no visible Esc label and no key-usage hint line. Keep colours on `theme()` names; a new custom theme must restyle the dialog with no code edit. Inputs, ticks, keys and mouse handlers are unchanged from the pre-reskin behaviour.
- Sparse checkout uses cone mode, so root files always come; ticked folders include their subtrees. An empty selection is refused. The root `opencode-docs` is linked after the checkout even when it was not selected (or was selected and materialized), so it is always the main checkout's copy.
- **Generated native folders must not be symlinked.** Expo's `expo-updates` decides managed vs bare by testing whether `android/app/build.gradle`, the Android manifest and the iOS `project.pbxproj` exist and are **not** git-ignored (`resolveWorkflowAsync`). With `android/` or `ios/` as a symlink, `fs.existsSync` follows it and finds the marker, but `git check-ignore` refuses the path through the symlink (`fatal: pathspec '…' is beyond a symbolic link`), so the app is read as bare and `expo start` throws *“You're currently using the bare workflow, where runtime version policies are not supported”* for `runtimeVersion: { policy: "appVersion" }`. The `managed-native` guard skips such a folder when it is git-ignored in the main checkout; a committed (bare-workflow) native folder is still linked. If a worktree does need a native build, cycle the row to `copy`: real directories keep Expo on the managed workflow, a link is the one action that breaks it. To confirm the cause: `node -e "require('expo-updates/utils/build/workflow.js').resolveWorkflowAsync(process.cwd(),'android').then(console.log)"` prints `generic` with the link and `managed` without it.
- Because `node_modules` is shared, running `yarn install` inside a worktree writes into (or replaces) the main checkout's `node_modules`; install in the main checkout, or cycle that row to `copy`, when the branch changes dependencies.
- `node_modules` and Metro are **not** the problem: a symlinked `node_modules` resolves and bundles fine — Metro follows it, and the bundle log just shows the real path under the main checkout. `watchFolders` only adds extra roots outside the project root for a workspace; it does not change Expo's workflow detection and does not fix this error.
- Share can legitimately resolve to nothing; the Share step then disappears and Back from Review must skip it (it does).
- Worktree creation is local; `space.new` is given the Space name step's value (falling back to the branch), so a created space is named while still following the folder. A failed create/share leaves no half-built checkout.

## Done when

- `herdr-app check mods/worktree-flow` passes.
- Opening the dialog shows the square TUI pane with no header/footer rows: an outer frame, a 16 px gutter, then the inner frame with the centered accent `New worktree` badge and the inset `[n/m]` on its top line, and the centered `Back` / `Cancel` / `Continue` buttons on its bottom line. No border-mounted element touches the outer frame.
- Switching theme restyles the dialog (accent, background, selection, borders, text, status colours) without editing `main.js`.
- `Ctrl+Space`, `w` opens the dialog; Tab cycles Branch ↔ From and does not jump to a hidden element; ↑↓/Enter work on the shape and scope steps.
- After the repository step, the Space name field is focused and prefilled with the branch; Enter accepts it, typing replaces the prefill, and the created space carries the name (or the branch when left empty).
- On a `.NET` monorepo, the `Modules` section lists each solution (e.g. `MediaHubApi — 8 folders · 13 projects`); ticking it marks cross-folder dependencies `needed` and lists them under “added on Continue”.
- Sharing for that module offers each project's `local.settings.json` as `copy` (nested paths preserved); ticking an Expo module offers `.env` copy, `node_modules`/`firebase`/`certs`/`AGENTS.md` links, the lockfile skip, and `ios`/`android` as `skip` when they are generated (committed native folders still show `link`); the root `opencode-docs` is linked separately, after sharing.
- Ticking Mobile + a solution shows the union of both item sets.
- Create on a scratch monorepo produces `git sparse-checkout list` equal to the ticked folders, with root files present and unticked folders absent; `.env` is copied, `node_modules` is a symlink to the main checkout, and a lockfile mismatch turns that link into `skip`. In a generated-native (managed) Expo app, `ios`/`android` resolve to `skip`, so `yarn start` (or `expo start`) serves a manifest without the bare-workflow runtime-version error; in a repo where they are committed they still resolve to `link`. With a root `opencode-docs` in the main checkout, every worktree has `opencode-docs` as a symlink to it, including a sparse checkout that did not tick it.
- A bad base ref fails with a message and leaves no destination folder.
- Back from Review with an empty Share step lands on Modules/Folders, not back on Review.

## Windows / cross-platform follow-up

The mod is written for macOS/Linux today. If it is used on Windows, fix the
process and path layer before adding features. Read the platform once with
`window()?.platform` (`"macos"`, `"windows"`, `"linux"`); keep the git commands
as they are — `git` itself is cross-platform.

### Shell calls

- `lib/flow.js:11` runs `sh -c` for `exists`, `moduleDirs` and the other small
  probes. Windows has no `/bin/sh` in the core environment. Replace the probes:
  - `exists` → `fs.stat`/`readTextFile`, or PowerShell `Test-Path -LiteralPath`.
  - `moduleDirs` → `git ls-tree` plus a JS check, or PowerShell `Test-Path` for
    each manifest.
  - `share.js`'s `kinds` probe (`lib/share.js:9-12`) → `fs.stat`, or PowerShell
    `Test-Path -PathType Container`.
- `lib/flow.js:143` and `lib/share.js:55` use `mkdir -p`. Use PowerShell
  `New-Item -ItemType Directory -Force`, or `cmd /c mkdir`.
- `lib/share.js:57` uses `ln -sfn`. On Windows use
  `New-Item -ItemType SymbolicLink` or a directory junction via
  `cmd /c mklink /J`; symlinks may need Developer Mode or elevation. When link
  creation fails, fall back to `Copy-Item -Recurse`.
- `lib/share.js:64` uses `cp -R -p` / `cp -p`. Use
  `Copy-Item -Recurse -Force` for folders and `Copy-Item -Force` for files,
  keeping the existing “already exists” guard.
- Keep `git worktree add|remove|prune`, `sparse-checkout` and `checkout`; they
  work on Windows.

### Paths

- `lib/flow.js:25-27` detects the main checkout with
  `.endsWith("/.git")` and `split("/")`. Accept both separators (`/[\\/]/`,
  `lastIndexOf` of either); the main path may be `C:\repo` or `C:/repo`.
- `lib/flow.js:50-53` normalizes `\` to `/` and then requires
  `startsWith("/")`. A Windows absolute path such as `C:\...` or `C:/...`
  fails. Expand `~` from `home()`, accept drive-letter paths and use a real
  absolute-path check instead of a leading slash.
- `lib/flow.js:142` derives the parent with `lastIndexOf("/")`. Use the last
  `/` or `\`, or a path helper. The same applies to the destination and share
  paths:
  - `main.js` `dest()` currently builds `${root}/${repo}/${slug}`.
  - `lib/share.js:52-54` builds `src`/`dst`/`parent` with `/`.
  - Git tree entries are POSIX-style, but local filesystem paths need the
    native separator. Join with one helper and keep display strings separate.
- Keep `worktrees.directory` exactly as the user wrote it, including
  `C:\...`; only normalize for display.

### Test matrix when Windows support is added

- A repo under `C:\`, a path with spaces, and a Unicode folder name.
- A `worktrees.directory` setting using `~\...`, `C:\...`, and a forward-slash
  Windows path.
- A linked worktree whose `.git` path ends in `\.git`; the sidebar and this mod
  must resolve the same main checkout.
- A share item that is a file and one that is a folder; link succeeds, link is
  refused (fallback copies), and copy/guard behavior matches.
- `herdr-app check mods/worktree-flow` and `herdr-app status` stay clean after
  the port.

### Other follow-up from the audit

- The border-mounted title (`New worktree`) and centered action buttons are the
  deliberate form/wizard exception to the no-header/footer picker rule. Esc
  still closes but has no drawn label. Keep them for a form; if the rule ever
  becomes global, move the step actions into the body and make the title a
  pane badge instead.
