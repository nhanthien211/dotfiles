# General setup

## Homebrew

`/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
`
More info here: https://brew.sh/

## Terminal
Please choose one of the following setup

### iTerm2
1. Installation: `brew install --cask iterm2`
2. Configuration: use the iterm-profile.json for restoring.
3. Send key guide to fix some key mapping via terminal setting: https://stackoverflow.com/questions/16359878/how-to-map-shift-enter 

### WezTerm
1. Installation: `brew install --cask wezterm` 
2. Create .config folder if not existing under $HOME.
3. Create symbolic link from repo to .config: `ln -s ~/Documents/dotfiles/wezterm ~/.config/`

### OhMyZsh
`sh -c "$(curl -fsSL https://raw.githubusercontent.com/robbyrussell/oh-my-zsh/master/tools/install.sh)"`

### Powerline10k
1. `git clone --depth=1 https://github.com/romkatv/powerlevel10k.git ${ZSH_CUSTOM:-$HOME/.oh-my-zsh/custom}/themes/powerlevel10k`
2. `nano ~/.zshrc`
3. Set `ZSH_THEME="powerlevel10k/powerlevel10k"`
4. `p10k configure`
5. Choose `Yes` when prompt to install Meslo Nerd Font

More info here: https://github.com/romkatv/powerlevel10k

### zsh-syntax-highlighting 
1. `git clone https://github.com/zsh-users/zsh-syntax-highlighting.git ${ZSH_CUSTOM:-~/.oh-my-zsh/custom}/plugins/zsh-syntax-highlighting`
2. `nano ~/.zshrc`
3. `plugins=( [plugins...] zsh-syntax-highlighting)`

### zsh-autosuggestions
1. `git clone https://github.com/zsh-users/zsh-autosuggestions ${ZSH_CUSTOM:-~/.oh-my-zsh/custom}/plugins/zsh-autosuggestions`
2. `nano ~/.zshrc`
3. `plugins=( [plugins...] zsh-autosuggestions)`
4. `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE='fg=245'`
Note: see `https://coderwall.com/p/pb1uzq/z-shell-colors` for more background color

### TheFuck
1. https://github.com/ohmyzsh/ohmyzsh/blob/master/plugins/thefuck/README.md

### Miscellaneous
- Install `fd`:
`brew install fd`
- Install `ripgrep`:
`brew install ripgrep`
- Install `tree-sitter-cli`
`brew install tree-sitter-cli`
- Change syntax suggest color: 
  - `nvim ~/.zshrc`
  - `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE='fg=248'`
  - More color number: https://coderwall.com/p/pb1uzq/z-shell-colors
- Display only last folder in path:
  - `nvim ~/.p10k.zsh`
  - `POWERLEVEL9K_SHORTEN_STRATEGY=truncate_to_last`
- Remove limit for branch name:
  - `nvim ~/.p10k.zsh`
  -`(( $#branch > 32 )) && branch[13,-13]="…"  # <-- this line`
- Remove Ruby version from prompt:
  - `nvim ~/.p10k.zsh`
  - Comment out ruby
- Send key guide to fix some key mapping via terminal setting: https://stackoverflow.com/questions/16359878/how-to-map-shift-enter 
- Common alias:
    ```
    alias y="yarn"
    alias lg="lazygit"
    alias tx="tmuxinator"
    alias cl="clear"
    ```

## Herdr

1. Installation: `curl -fsSL https://releases.herdr.dev/app/install.sh | sh`
   (or the `.dmg` from https://herdr.dev/download/; not on Homebrew, the app updates itself).
2. Open Herdr once, then quit it. This creates `~/.config/herdr-app` and the `herdr-app` / `hc` commands.
3. Link the files you own from this repo into the config folder:
   ```sh
   ~/Documents/dotfiles/herdr-app/link.sh --dry-run   # see what it would link
   ~/Documents/dotfiles/herdr-app/link.sh
   ```
   It links `settings.json`, `keys.json` (and `programs.json` if present), every
   `layouts/*.json` (and `layouts/*.svg` previews), `themes/*.json` and `mods/*/`
   in this repo, and links the `mdh` CLI onto `~/.local/bin`. `mods/herdr-md/` is
   copied (not linked) to `~/.config/herdr-app/mods/herdr-md` because the markdown
   viewer writes its cache and first-run renderer install inside its own folder.
   It also runs `install-huntaway.sh` and `install-terminal-chat.sh`, which fetch
   their pinned external layout/mod into the local Herdr home (skipped when
   already installed). Safe to re-run; it never replaces a real file or folder
   it did not create.
4. Verify: `herdr-app status` shows `"errors": []`.

### Huntaway layout

The [Huntaway](https://github.com/Hon-Lu/herdr-threads/tree/main/herdr-huntaway/huntaway)
layout (Apache 2.0) is not vendored in this repo.
`herdr-app/install-huntaway.sh` fetches Hon-Lu/herdr-threads at the pinned
commit `b94585c` and installs real copies of `layouts/huntaway.json`,
`layouts/huntaway.svg` and the `huntaway-*` mods into `~/.config/herdr-app/`.
The repo only keeps that command and the key bindings in `keys.json`; the
installed files live in local config, so `huntaway-chrome`'s run-time layout
rewrites and generated mod files never dirty the repo. `link.sh` runs the
installer automatically; a marker at `~/.config/herdr-app/.huntaway-commit`
makes later runs skip the download. On a new machine the same `link.sh`
command restores everything (needs `git` and network the first time).

It turns the window into frosted cards on a blurred wallpaper: spaces with
their agents underneath, a tab card with a sliding yellow selection, a bell
inbox for agents waiting on you, a Files/Changes panel, and the New space
dialog. It follows dark and light themes.

- Run `herdr-app/install-huntaway.sh` alone to install or refresh it; bump the
  `commit` in that script to update from upstream, then rerun `link.sh`.
- Switch to it from the layout picker, Settings, or
  `herdr-app do layout.switch --name huntaway`; `Ctrl+Shift+L` cycles layouts.
  `Ctrl+Shift+N` opens New space while Huntaway shows (`keys.json`
  `layout:huntaway`), and `Ctrl+Shift+I` jumps to the waiting agent at the top
  of the bell list (`global`).
- The mods run `git` for branch and change info and use the platform's file
  tools (`open`, `Start-Process`, `xdg-open`, Trash/Recycle Bin) to view and
  manage files; the Files panel's Markdown preview downloads web images into
  `~/.config/herdr-app/.cache/huntaway-files/`. Files also browses folders of
  ssh machines when a space is on another machine.
- These are restyled copies of Herdr's own `spaces`, `tabs`, `pane`,
  `workspace-chrome`, `workspace-status` and `changes` mods, so after a Herdr
  update compare them with the shipped originals if something looks off.
- `huntaway-chrome` swaps the installed layout's pane fill, rims and wallpaper
  when the theme or appearance changes. Rerunning the installer replaces the
  installed copies, so reapply manual tweaks (such as your own wallpaper)
  afterwards.

### Markdown viewer (`herdr-md`)

The repo ships the unchanged [herdr-md](https://github.com/ryanthedev/herdr-md)
mod in `herdr-app/mods/herdr-md/` (its `RECIPE.md` is inside). After `link.sh`
it is installed as a copy at `~/.config/herdr-app/mods/herdr-md` and `mdh` is
on PATH, so a new machine restores it with the same command.

- Open a markdown file in a pane with `mdh open FILE` (or have an agent run
  `mdh hl FILE --lines 40-52 --note "…"` and `mdh sel`).
- Needs Python 3 for `mdh` (already on macOS).
- Math and Mermaid diagrams are optional: they need Node.js + npm (the mod
  runs `npm install` in its `render/` folder the first time, ~400 MB) and, for
  Mermaid only, an installed Chrome/Chromium/Brave/Edge. Without them the rest
  of the viewer works and figures show their source.
- After pulling changes to the mod, run `link.sh` again to refresh the copy;
  its `.cache/` and `render/node_modules/` are kept.

### Agent chat (`agent-chat`)

`herdr-app/mods/agent-chat/` is our fork of the
[Timeline Terminal Chat](https://github.com/Hon-Lu/herdr-threads/tree/main/threads/mods/timeline-terminal-chat)
mod (Apache-2.0) from Hon-Lu/herdr-threads. It reads an existing **OpenCode**
or **Claude Code** terminal session as a centred timeline — user prompts,
Markdown replies, thinking, tool calls, files, approvals, questions and plans
— and types composer messages back into the same terminal, keeping the CLI's
login, skills, sessions and folder. It supports PlantUML diagrams
(side-by-side source/preview, resizable split, PNG export and light/dark
toggle), `herdr-md` preview for fenced Markdown blocks, `@` file chips, URL
tokens, OpenCode live streaming from its SQLite store, and a context-only
usage popup.

Details, local changes and the upstream fork note are in
`herdr-app/mods/agent-chat/RECIPE.md`. `link.sh` links it automatically (data
lives under `~/.config/herdr-app/data/agent-chat/`).

The **Chat ↔ CLI switch** has two homes. The Threads layout keeps its
segmented control in `herdr-app/mods/threads-header/`: the chat bubble shows
the selected conversation view and the terminal icon shows the tab's CLI;
`Ctrl+Shift+K` (`threads-header.chat`) toggles them, using the Threads `view`
stack (`timeline` = `agent-chat`, `chat` = `terminal-chat`). The `ADE`
layout uses the standalone `herdr-app/mods/chat-switch/` mod instead
(`Ctrl+Shift+K`, `chat-switch.chat`) against its `view` stack (`main` CLI vs
`timeline` `agent-chat`), sharing the `threads.chat` map. Standalone chat panes
also expose `Show terminal` links.

### Agent Chat for Claude Code (`terminal-chat`)

This is a **separate mod** from our `agent-chat` fork above and from our
former `chat` mod: it lives at `~/.config/herdr-app/mods/terminal-chat`
(installed by `herdr-app/install-terminal-chat.sh` from Hon-Lu/herdr-threads
at pinned commit `b94585c`), uses `~/.config/herdr-app/data/terminal-chat`,
and has its own palette entry **Open Agent Chat**. The two do not share files
or commands. Like Huntaway, it is not vendored in the repo; `link.sh` runs
the installer automatically and skips it when the pinned commit is already
installed.

- Start or focus a terminal running **Claude Code** in the current tab, then
  open the command palette and choose **Open Agent Chat**. With one Claude
  agent in the tab, its chat splits to the right of that terminal; with
  several, a small list asks which one. With no local Claude agent it shows
  "No local Claude Code agent in this tab". Close the chat pane like any pane;
  the Claude agent keeps running in its terminal.
- It reads Claude Code's session log and screen and types into its terminal,
  so the conversation and the terminal stay in sync. Only local Claude Code is
  supported today (not SSH tabs, Codex, OpenCode or Pi). Use our `agent-chat`
  mod for OpenCode and Claude Code.
- In the composer, `/` lists Claude Code commands and skills, `@` mentions
  files, and the chips switch model, effort and permission mode. Messages,
  tool calls and sub-agent reports are shown in the chat; text files can be
  opened/located from file rows. `Esc` and Stop can interrupt a pending send;
  if a send says not confirmed, check the terminal or dismiss it (dismissal
  never resends).
- The context card shows usage; in this layout it has **Turn on usage limits**
  (and Turn off once on). That wraps Claude Code's `statusLine` setting with a
  local relay and restores the previous command when turned off. Turn it off
  before removing the mod. Mermaid diagrams use Node.js (`mermaid/render.cjs`).
- Run `herdr-app/install-terminal-chat.sh` alone to reinstall; bump `commit` in
  that script to update, then rerun `link.sh`.

### ADE layout (`ade`)

`layouts/ade.json` is the ADE layout: a Huntaway-like arrangement of separated
cards on the canvas (`padding: 10`, `gap: 10`, root title `ADE`,
`traffic_lights: [24, 18]`), built from the tmux sidebar panes and top-bar
controls. The old `tmux` layout was removed.

- **Traffic-light / brand card** (`ade-brand`): top of the left column, 30 px
  tall, radius 8, leaves room for macOS traffic lights, shows the Herdr logo +
  name, and keeps only the sidebar-toggle button on the right. It collapses the
  sidebar to a 76 px rail on macOS (44 px elsewhere) and restores the previous
  width.
- **Header top row** (`work-top`, 30 px): three groups — traffic-light card,
  tabs card, right actions card.
  - `ade-bar` is the separate compact tabs card (30 px, radius 8, `t.surface`):
    left-aligned tabs, no dividers/plus, 4 px gap, sliding active chip
    (`raised` fill, compact 6 px radius, soft accent border, accent text/icon)
    with 110 ms hover fades. Its width shrinks to the tab count. A leading
    `lights-gap` spacer is resized by `ade-bar` when the sidebar is
    collapsed/hidden so tabs stay clear of traffic lights.
  - The right `actions` card (radius 8, `t.surface`, width fits content) groups
    `tmux-commands` (run button/menu, `noInset`) and `chat-switch`
    (Timeline ↔ CLI, `Ctrl+Shift+K`, `chat-switch.chat`). It collapses to 0
    when neither is shown.
- **Left sidebar**: below the brand card, separated by canvas gaps, holding
  `tmux-spaces` (`insetTop: 10` so the full Spaces badge shows naturally and
  its top border aligns with the main pane), `tmux-agents`, and
  `provider-usage`. Those three mods accept optional `bg` and `radius` props;
  `ADE` passes `bg: "background"`, `radius: 8`, and paints backgrounds/borders
  on the inner pane so badge overhang padding stays transparent.
- **Right main pane**: below the header with a 20 px gap so its top border
  lines up with the `tmux-spaces` top border. The `view` stack holds `main`
  (CLI, active by default, radius 8) and `timeline` (`agent-chat`, radius 8
  with a 1 px `accent` border).

Rerun `link.sh` after pulling to link the layout and mods.

### PlantUML viewer (`plantuml`)

The separate `herdr-app/mods/plantuml/` mod opens `.puml` files as a rendered
diagram in their own pane (palette **Open PlantUML file**, `pane.split`/`tab.new`
with `mod: "plantuml", props: { file }`, or a `.puml` link in a chat message),
with Source/Rendered toggle, **Export PNG**, Reload and Open…; edits to the
file re-render automatically. It uses the same white/light monochrome PlantUML
style as chat but is independent of the chat mod. `link.sh` links it too.

`settings.json` holds the look: `theme`, `colors`, `font`, `font_size`, `zoom`, sounds.
It asks for FiraCode Nerd Font; install it from `fonts/FiraCode.zip` on a fresh machine.

Adding your own layout, mod or theme: put it in `herdr-app/` (`layouts/`,
`mods/<name>/`, `themes/`) and run `link.sh` again. To change a mod Herdr ships,
clone it first (`herdr-app do mod.clone '{"name":"files","as":"my-files"}'`), move
the clone into `herdr-app/mods/`, then link. The folders themselves can't be
linked, because Herdr rebuilds `frame/`, `icons/`, `*.d.ts`, `AGENTS.md` and its
shipped layouts, mods and themes on every start, and writes state there
(`view.json`, `shared.json`, `data/`, `installed.json`, `window*.json`,
`layouts/.state/`).

Getting a mod from herdr.dev: copy its `mods/<name>/` folder into
`herdr-app/mods/`, run `link.sh`, merge any `keys.json` it ships into `keys.json`,
then check it with `herdr-app check mods/<name>`.

After a Herdr update, if you have changed any key binding, run:
```sh
node ~/Documents/dotfiles/herdr-app/merge-keys.js
```
It adds new default shortcuts without touching yours.

## Neovim
1. Installation: `brew install neovim`
2. Create .config folder if not existing under $HOME.
3. Create symbolic link from repo to .config: `ln -s ~/Documents/dotfiles/nvim ~/.config/`

## Tmux
1. Installation `brew install tmux`
2. Create .config folder if not existing under $HOME.
3. Create tmux folder under ~/.config if not existing
4. Create symbolic link from repo to .config: `ln -s ~/Documents/dotfiles/tmux/tmux.conf ~/.config/tmux/`

### Tmuxinator
1. Installation: `brew install tmuxinator`
2. Run `tmuxinator new PROJECT_NAME`, which creates a file under `~/.config/tmuxinator/PROJECT_NAME.yml`

## NVM / Node / Yarn

Please follow this guideline to install node / rpm: https://nodejs.org/en/download/package-manager

`npm install --global yarn`

## RVM / Ruby / Bundler / Cocoapods

1. `brew install gnupg`
2. `echo "standard-resolver" >  ~/.gnupg/dirmngr.conf`
3. `sudo pkill dirmngr`
4. `gpg --keyserver keyserver.ubuntu.com --recv-keys 409B6B1796C275462A1703113804BB82D39DC0E3 7D2BAF1CF37B13E2069D6956105BD0E739499BDB`
5. `\curl -sSL https://get.rvm.io | bash -s stable`
6. `source ~/.rvm/scripts/rvm`
7. `rvm get master`
8. `rvm install ruby-3.3.6`
9. `rvm use 3.3.6 --default`
10. `ruby -v`
11. `gem install bundler`
12. `sudo gem install cocoapods`

Also keep in mind:
- Step 4: check https://rvm.io/ for latest GPG server and key
- Step 8: check https://www.ruby-lang.org/en/downloads/ for latest Ruby version

## MacOS
- Show hidden files Finder
`defaults write com.apple.finder AppleShowAllFiles true`

- Disable C-Space shortcut
`https://apple.stackexchange.com/questions/423971/disable-controlspace-keyboard-shortcut`
