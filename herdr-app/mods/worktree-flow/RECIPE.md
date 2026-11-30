# Worktree flow

A step-by-step **New worktree**: pick the repo and branch, say whether it is a monorepo, then tick **modules** (a `.NET` solution, an Expo app, a web app, or a bare folder) instead of guessing folders. The new checkout can be sparse, and expensive or secret files (`.env`, `node_modules`, `ios`, `android`, `local.settings.json`, `firebase/`, `certs/`) are linked or copied from the main checkout so builds start warm. Review shows exactly what will happen; Create writes it and opens a space for it.

![Worktree flow](preview.png)

## What you see

A centred dialog, **720×560** (`mods/worktree-flow/mod.json`, `kind: "dialog"`), `p(18)`, `gap(12)`, `t.popover`, 13 px text.

- **Header**: `New worktree` (15 px semibold) and an `Esc` chip (11 px `t.dim`) on the right.
- **Repository step**: section label `Repository` (11 px semibold `t.dim`); repo name 14 px semibold with its main-checkout path in 11 px `t.dim` and an accent `Change…`; when opened from a linked worktree, a note that the flow starts from the main checkout. Then `Branch` and `From` fields: 11 px labels, 36 px inputs (`rounded(9)`, 1 px `t.input`, `t.background`, 12.8 px text). `From` starts empty with placeholder `HEAD (default) — a branch, tag or commit`. Under each focused field a suggestion list (up to 6 rows, 26 px, `rounded(8)`, 1 px `t.border`, `t.background`): name 12 px, `remote`/`tag` tag 10 px, relative date 10 px `t.dim`. The destination preview sits under them (11 px `t.dim`), e.g. `~/.herdr/worktrees/Application/feature-login`.
- **Space name step**: section label `Space name`, a `Name` field prefilled with the branch name and focused with its text selected, and the hint `Shown in Herdr. Enter accepts the worktree name.`.
- **Shape step**: `Is this a monorepo?` and two full-width option rows (min 44 px, `p(10,6)`, `rounded(8)`, accent border when chosen, a 14 px radio with a 6 px dot): `No · one project` / `Yes · several packages`, each with one line of detail. Below, `Detected: <reason>` (pnpm-workspace.yaml, package.json workspaces, Cargo workspace, `.sln`, or “N folders with their own manifest”) or `Nothing monorepo-like found here.`, then `↑↓ choose · Enter continues · y / n also work`.
- **Scope step** (monorepos only): `How much should the new worktree check out?` with `Everything` and `Only some folders`, same rows; hint `↑↓ choose · Enter continues · 1 / 2 also work`.
- **Modules step**: headings `Modules` and `Folders` (11 px semibold `t.dim`), no helper text. Module rows are 32 px: 16 px checkbox, 12.5 px semibold title, and a 10.5 px `t.dim` detail — `expo`, `web`, `dotnet`, or `N folders`. Folder rows are 30 px: checkbox, 12.5 px path, `needed` in `t.accent` when a selected module depends on it, or `module` in `t.dim` when it holds a manifest. Both lists share the dialog's remaining height in one scroll area; the footer reads `space toggles · a all · n none · Enter continues`. A note under the list lists dependencies that Continue will add: `Needed by this selection, added on Continue: …`.
- **Share step** (only when the selection has items): `Share from the main checkout` (11 px semibold) and `n of m shared` (11 px `t.dim`). Rows are 34 px: path (260 px, 12.5 px), a truncated 10.5 px note, and the action in 11 px — `link` (`t.accent`), `copy` (`t.foreground`), `skip` (`t.dim`). Footer: `space cycles link / copy / skip · Enter continues · links point at the main checkout`.
- **Review step**: `Ready to create`, then label/value rows (110 px 11 px `t.dim` label, 12 px value) for Repository, Branch, Space, From, Destination, Checkout (`everything` or `N folders`), Folders (when sparse), Share (one per line), and `Added for you` when dependencies were pulled in. Then `Creates the checkout, then a space for it (named as above).`
- **Footer everywhere**: `[n/m]` (11.5 px `t.muted`) right-aligned above the button row; buttons are 32 px, `px(14)`, `rounded(8)`: `Back` (when not first), `Cancel`, and `Continue` / `Create worktree` (solid). Errors appear above the footer in 11.5 px `t.blocked`.

## How it behaves

Steps are dynamic: `repo → name → shape → (scope → folders when mono) → (share when there is something) → review`; only the applicable ones exist, and Back/Continue walk that list. Tab and ↑↓ move the choice on every step; Enter advances (or creates); Escape cancels; clicking a row picks it. On the first step Tab cycles **Branch ↔ From** (Shift+Tab reverses), implemented as a `key_context("WorktreeFlow")` binding so GPUI's focus traversal never inserts the dialog root or buttons.

- **Repo step**: the folder comes from the focused terminal (`focused().cwd`) or the shown space; `Change…` opens `pickFolder`. The repo is resolved with `git rev-parse --show-toplevel` + `--path-format=absolute --git-common-dir`, so a linked worktree resolves to its main checkout. Branch suggestions are existing local branches; `From` lists `HEAD`, local branches, remote branches (aliases like `origin`/`origin/HEAD` filtered) and tags, each with a relative date. ↓/↑ highlights, Enter takes it (branch → advance, base → fill), typing filters. The destination is `<worktrees.directory>/<repo>/<slug(branch)>`.
- **Space name**: prefilled with the branch name and focused with the text selected, so typing replaces it; Enter takes the prefill. The value is the `name` given to `space.new`; an empty field falls back to the branch name when continuing or creating.
- **Shape**: preselected from detection (`pnpm-workspace.yaml`, `lerna/nx/turbo/rush.json`, `go.work`, Bazel `WORKSPACE`, `package.json` workspaces, `Cargo.toml [workspace]`, a root `.sln`, a nested `.sln`/`.slnx`, ≥2 first-level folders with `.NET` projects, or ≥2 folders with their own manifest). Clicking an option selects and advances.
- **Modules**: every profile's `modules` hook runs, so a mixed repo shows all kinds. Ticking a module ticks every folder it spans; unticking frees folders no other selected module needs; a module reads “on” only while all its folders are. Folders without a module stay tickable below the `Folders` heading. Toggling recomputes **needs** (see below) and marks rows `needed`.
- **Needs** (guardrails): profiles with a `needs` hook report folders the selection still depends on — `.NET` follows solution project lists (root-level solutions always, solutions inside a selected folder, and `<ProjectReference>` transitively) — and `Continue` adds them automatically, remembers them, and shows them on Review as `Added for you`. Continue requires at least one folder.
- **Share**: items come from the **selected modules'** profiles, resolved inside each module's *share root* (project directories for a solution, the app directory for JS apps) and prefixed with that root, then deduped. Folders ticked by hand get the repo profile's (and generic) items inside them. With no modules (or scope “Everything”), items are resolved at the repo root. Each resolved item starts at its profile's action (`copy`, `link`, `skip`); the lockfile guard turns a `node_modules` link into `skip` when that root's lockfile differs from the main checkout. Space cycles `link → copy → skip`. An item that resolves to the root `opencode-docs` is dropped: Create always links that folder after sharing.
- **Create**: validates the branch name (`git check-ref-format --branch`), refuses an existing destination, creates the parent, then `git worktree add --no-checkout <dest> -b <branch> <base>` (or `<dest> <branch>` when it exists), `git sparse-checkout set --cone <folders>` for a sparse checkout, and `git checkout`. Any failure after the add removes the checkout (`git worktree remove --force`, then `prune`). Sharing then runs (links via `ln -sfn` with absolute main-checkout targets, copies via `cp -p`/`cp -R -p`); a share failure also removes the checkout. Last, the root `opencode-docs` folder is linked from the main checkout: if it exists there, whatever the checkout or sharing produced is replaced with an absolute symlink, so agent docs live once and sparse selection never hides them; a link failure removes the checkout too. Finally it closes and runs `space.new { name: spaceName || branch, folder: dest, machine: "" }` — the name comes from the Space name step, so the new space is named even though it follows the folder.
- **Back** skips a Share step that resolved to nothing (otherwise Review → Share → Review would loop).

## Built from

```
mods/worktree-flow/
  main.js              view + step machine (no stack knowledge)
  mod.json             { place: "none", title: "Worktree flow", overlay: { kind: "dialog", width: 720, height: 560 } }
  lib/flow.js          git plumbing: repo, refs, entries, modules, branch, create/remove, locks
  lib/share.js         plan → link/copy execution
  profiles/index.js    registry: expo, dotnet, web
  profiles/generic.js  .env* / local.settings.json (copy)
  profiles/expo.js     Expo modules + share items
  profiles/web.js      web modules (no share items)
  profiles/dotnet-profile.js  .NET share items + modules/needs hooks
  profiles/dotnet-scope.js    solution modules, ProjectReference needs
  profiles/js-apps.js  top-level JS apps from nested package.json/app configs
```

- **Profile interface**: `id`, `title`, `match({files, dirs, tree, pkg})` (first match supplies the repo-wide items), `items[]` (`{path, how, guard?, note?}`), and optional top-level hooks `modules(ctx)` → `{id, title, kind, profile, folders[], shareRoots[]}` and `needs(ctx)` → `{path, why}[]`, both receiving `{top, ref, dirs, tree, selected}`.
- **Modules**: `.NET` — one per `.sln`/`.slnx` (title = the folder when it spans one, else the file name; `folders` = first-level folders of its projects; `shareRoots` = solution dir + each project dir), or one per project folder when there is no solution. `Expo` — top-level folders whose root `package.json` has `expo`, or with `app.json`/`eas.json`/`app.config.*`, or (no root package) whose shallowest nested package is Expo. `web` — the same rule for Next/Nuxt/SvelteKit/Astro/Gatsby/CRA/Vite/Angular/Vue/Remix, excluding Expo. A folder with its own root `package.json` is classified by that package only (a scripts root with a nested app does not become a module).
- **Share items**: `expo` → `.env`/`.env.local` copy; `node_modules` link guarded by the lockfile; `ios`, `android`, `firebase`, `certs`, `opencode-docs`, `AGENTS.md` link; `yarn.lock`/`package-lock.json`/`pnpm-lock.yaml` skip. The root `opencode-docs` is not listed as a share item because Create always links it after sharing; an `opencode-docs` inside a module's share root still appears. `dotnet` → `local.settings.json`, `appsettings.Development.json`, `.env` copy. `generic` → `.env*`, `local.settings.json` copy. Missing paths are dropped by an existence check on the main checkout (`sh -c 'test -e "$1"'`), so untracked files qualify.
- **Git/commands**: `ls-tree -d/-r --name-only`, `show <ref>:<file>`, `for-each-ref` (heads/remotes/tags, relative dates), `check-ref-format --branch`, `hash-object -- <lock>`, `rev-parse <ref>:<lock>`, `worktree add --no-checkout`, `sparse-checkout set --cone`, `checkout`, `worktree remove --force`, `worktree prune`, `mkdir -p`; Herdr: `run("space.new", {name, folder, machine: ""})`, `pickFolder`, `readTextFile` (settings.json), `exec`, `checking()`, `home`, `focused`, `spaces`.
- **Settings**: `worktrees.directory` is read from `settings.json` (default `~/.herdr/worktrees`), `~` expanded on this machine; the destination slug uses the shipped worktree mod's rule (branch slashes become dashes, non-word characters become `-`).
- **Async model**: event handlers call `start(cx, work)` → `cx.spawn(async (acx) => …)`; async bodies (`advance`, `enter`, `prepareShare`, `refreshNeeds`, `choose`, `runCreate`) only use the spawned `AsyncContext`, and errors surface above the buttons. Render code never keeps a `Context`.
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
- Sparse checkout uses cone mode, so root files always come; ticked folders include their subtrees. An empty selection is refused. The root `opencode-docs` is linked after the checkout even when it was not selected (or was selected and materialized), so it is always the main checkout's copy.
- Share can legitimately resolve to nothing; the Share step then disappears and Back from Review must skip it (it does).
- Worktree creation is local; `space.new` is given the Space name step's value (falling back to the branch), so a created space is named while still following the folder. A failed create/share leaves no half-built checkout.

## Done when

- `herdr-app check mods/worktree-flow` passes.
- `Ctrl+Space`, `w` opens the dialog; Tab cycles Branch ↔ From and does not jump to a hidden element; ↑↓/Enter work on the shape and scope steps.
- After the repository step, the Space name field is focused and prefilled with the branch; Enter accepts it, typing replaces the prefill, and the created space carries the name (or the branch when left empty).
- On a `.NET` monorepo, the `Modules` section lists each solution (e.g. `MediaHubApi — 8 folders · 13 projects`); ticking it marks cross-folder dependencies `needed` and lists them under “added on Continue”.
- Sharing for that module offers each project's `local.settings.json` as `copy` (nested paths preserved); ticking an Expo module offers `.env` copy, `node_modules`/`ios`/`android`/`firebase`/`certs`/`AGENTS.md` links and the lockfile skip (the root `opencode-docs` is linked separately, after sharing).
- Ticking Mobile + a solution shows the union of both item sets.
- Create on a scratch monorepo produces `git sparse-checkout list` equal to the ticked folders, with root files present and unticked folders absent; `.env` is copied, `node_modules` is a symlink to the main checkout, and a lockfile mismatch turns that link into `skip`. With a root `opencode-docs` in the main checkout, every worktree has `opencode-docs` as a symlink to it, including a sparse checkout that did not tick it.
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

- The dialog header (`New worktree`, `Esc`) and bottom action row are a
  deliberate form/wizard exception to the no-header/footer picker rule. Keep
  them for a form; if the rule ever becomes global, move the step actions into
  the body and make the title a pane badge instead.
