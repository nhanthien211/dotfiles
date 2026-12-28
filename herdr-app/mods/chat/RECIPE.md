# Chat

A native agent chat for the Herdr app, in the shape of T3 Code's conversation
view and the community Agent Chat / herdr-chat mods: your prompt and the
agent's reply in one centred column, with thinking, tool calls, diffs,
approvals, questions, file mentions, generated code and diagrams as clear,
foldable blocks. The agent is still the CLI you already use — OpenCode, Pi,
omp, Claude Code and Codex — with its login, settings, skills, sessions and
project folder.

The mod is one folder, `mods/chat/`, plus a small Node host it starts in
`herdr-core` with `hc run --bg`. It is deliberately self-contained: no copies
of Herdr's shipped agents list/menu mods, no layout rewrite, no second agent
runtime. `mods/herdr-md/` stays the separate, unchanged document viewer that
the chat links to when it opens a markdown file.

**Status:** implemented v1, including the design-polish pass. `link.sh` links
`mods/chat/` into the app home; the menu command **New chat** opens the
launcher overlay. Verified live with OpenCode (`opencode acp`) and Pi
(`pi --mode rpc`): streaming, thinking, tool cards, fenced code cards with
rich highlight.js syntax colours on theme-coloured cards, PlantUML diagrams
rendered locally on white light-theme bodies with dark headers, a
source/render switch and PNG export, full-height chat
column with the scrollbar at the pane's right edge and a 820 px centred
reading column, taller composer with the footer chips ordered Model – Variant
– Mode, searchable pickers that dismiss on an outside click, context usage
ring beside the send button, hover Copy/Reply/timestamp actions on assistant
messages, `hc send`/`hc read`, hidden host pane with agent status/title in
the sidebar, reattach to a running host, launcher detection. omp, Claude Code
and Codex adapters are implemented on the same seam but those CLIs are not
installed in the current shell — they show a clear error if started without
the CLI and are marked unverified until tested here. Still later phases
(MathJax/TeX, zoom viewer, sub-agent report cards and dialogs,
Continue-as-chat, Windows/Linux hands-on verification) are not in this build
yet.

## Taken from the three community mods

| From | What we keep |
|---|---|
| **Hon-Lu/herdr-threads** (`terminal-chat`, Apache-2.0) | The T3 Code reading experience: centred column, user bubbles, live thinking/tool cards, file rows that open the document at its line, sub-agent reports in a collapsed card, pending-send recovery (`Dismiss` never resends), provider seam, optional usage limits. |
| **ChmaraX/herdr-chat** (MIT) | The host architecture that makes a chat reliable and rich: a Node host in a hidden `herdr-core` pane, local token-only WebSocket, normalised timeline for every agent, streaming markdown/code/Mermaid, diff/tool cards, approvals, steer/follow-up queue, model/effort/permission chips, `/` commands and skill pills, `/tui` handoff, resume/fork, `hc send`/`hc read` as a normal agent. |
| **ryanthedev/herdr-md** (MIT) | Native markdown quality and colour discipline: theme-coloured heading scale, code cards with syntax colours and a copy button, tables, callouts, task lists, inline TeX, Mermaid figures, local-image handling, block highlights and notes. The md mod itself is installed unchanged alongside this chat. |

What we do **not** copy from them: terminal screen/log scraping and typing into
a live TUI (the host talks to each CLI over its structured protocol instead),
install-time clones of Herdr's own `agents`/`menu`/`sheet-side` mods (they go
stale on every Herdr update), and the 80 % × 80 % sub-agent dialog in v1 (its
protocol seam is kept for a later phase).

## Where it shows

- **A chat pane**, opened by the command palette entry **New chat**, which
  opens the launcher overlay, picks a provider and folder, then runs
  `tab.new { mod: "chat", props: { chat, provider, folder } }`. A split works
  too: `pane.split { direction: "right", mod: "chat", props: { provider, folder, session? } }`.
  Supported providers: **OpenCode, Pi, omp, Claude Code and Codex**.
  With `props.new` (or no props) the pane shows the **start screen**; with
  `provider` + `folder` it starts a chat; with `session` and a live host it
  reattaches to that conversation.
- The default launch in this repo is a new tab in the current space, in the
  focused terminal's folder (the same folder rules as
  `open-with`: focused terminal `cwd`, else pane `cwd`, else space folder,
  else home). A worktree space therefore starts in the worktree checkout.
  The optional global binding to add later is `cmd-shift-i` — a free key in
  this repo's `keys.json` — mapped to that `tab.new` command. No layout change
  is required; a user who wants a permanent slot can add the `chat` block to
  their own layout later.
- **The launcher overlay** (`mod.open { name: "chat" }`, 560 × 0.55 dialog):
  a telescope-style `New chat` pane listing providers installed on this
  computer (OpenCode, Pi, omp, Claude Code, Codex; detected through `PATH` plus
  the usual install folders), a folder row resolved from the focused terminal
  and space with a `Change` folder-picker button. `Up`/`Down` moves, `Enter`
  starts the chat in a new tab, `Esc` closes. If no provider is installed, the
  list says which CLIs are expected. The last provider and folder are
  remembered in `shared("chat.recent")`. The pane itself can also be opened
  directly with `props: { chat, provider, folder, session? }` for reattaching.
- **The chat** fills its pane: a compact 34 px session strip at the top, the
  scrolling timeline in the middle, the composer fixed at the bottom. It only
  runs while the pane is shown. Closing the pane closes its host; closing the
  window or quitting the app leaves the host in `herdr-core` so reopening the
  app reattaches to the same conversation. A pane with no host says so and
  offers `Restart` (resume the same provider session) and `Open TUI`.
- **A sub-agent chat dialog** (later phase): 80 % × 80 % over the window with
  a header bar — name, status, "from <parent>", `Open as tab`, `×`. A helper
  started as `hc run --bg --name <n> chat --provider <p> "<task>"` opens there;
  closing it leaves the helper running. Not in v1.

## What you see

Everything is drawn on `background`; only the theme's names (`surface`,
`raised`, `hover`, `selected`, `border`, `foreground`, `muted`, `dim`,
`accent`, `accent_foreground`, `working`, `blocked`, `done`, `idle`,
`ansi0..15`, `selection`) are used. Deliberate exceptions: rendered
**diagram** cards use a fixed light palette (`#ffffff` body, simple
grey/black ink) on a white background with a fixed dark header
(`#14171c`) in every theme; and user bubbles use fixed neutral dark grey
(`#2f333b` / `#424750` / `#e8eaee`). Fenced code cards follow the app theme
like every other surface. The scroll container spans the
full pane width so its scrollbar stays at the pane's right edge; each row
centres a reading column of at most **820 px** with 16 px side padding, and
the composer uses the same column. Body text is 15 px in
`settings().font_family`, line height 1.6, `foreground`. Type scale: the
chat's original 14 px base became 15 px and smaller sizes were scaled by
15/14, rounded to 0.5 px (14→15, 13→14, 12.5→13.5, 12→13, 11.5→12.5,
11→12, 10.5→11.5, 10→11, 9→10; line heights 21→22.5, 18→19, 17→18 px).

### Session strip (34 px, pinned top)

A 1 px `border` line under it. Left: the provider's 16 px icon, the session
title in 13.5 px semibold `foreground` (truncated; provider title until the
person renames it), and the folder basename in 12 px `dim`. Right: the live
state in 12.5 px — a 12 px spinner + `Working 2m` in `working`, `Needs
approval` with a shield in `blocked`, `Done` with a check in `done`, `Idle`
in `muted` — and three 24 px icon buttons (`new-chat`, `history`, `square-
terminal` for TUI) in `muted`, turning `foreground` with a `hover` fill. No
branding, no second header row.

### The timeline

Rows are spaced 14 px apart on `background`; an assistant turn's parts are
10 px apart. New output follows the bottom while the view is at the bottom;
scrolling up stops that and shows a floating 30 px pill `Jump to latest` with
a down arrow in `accent`. Wheel, drag, page keys and `Home`/`End` work as in
any scroll area. The scrollbar sits at the pane's right edge even on wide
windows, while the rows stay centred in the 820 px column.

- **User message** — right-aligned, max 82 % width, rounded 12 px,
  `px(12) py(8)`, fixed neutral dark grey background `#2f333b` with a 1 px
  `#424750` border and fixed light text `#e8eaee` — it deliberately does not
  follow the theme accent/background so it stays neutral in every colour
  scheme. Text is as typed (not Markdown-rendered) in 15 px; attachments are
  64 px thumbnails/chips above it. While a send is pending the bubble has a
  1 px `working` border; a failed send gets a `blocked` border. Pending /
  failed status text shows under the text (`Sending…`, `Not sent`). A hover
  footer under the bubble holds icon-only **Copy** (`Copy`) and **Revert**
  (`rotate-ccw`): Revert restores the workspace to the snapshot taken just
  before that message was sent (two clicks within 3 s confirm; disabled with
  a tooltip when no snapshot exists). While the agent is working, a pending
  request or queued messages exist, Revert is refused by the host.
- **Assistant message** — no bubble. An 18 px header line: provider icon
  14 px and the **model only** (the provider prefix is stripped) in 12 px
  `muted` — no provider name. A hover action row under the response shows
  icon-only **Copy** (tooltip `Copy`/`Copied`), **Reply** (`corner-up-right`,
  tooltip `Reply with a quote`; quotes the response into the composer) and a
  relative timestamp such as `1m ago`; the row fades in on hover of the whole
  assistant message. The body is Markdown:
  - Prose in 15 px `foreground`, paragraphs 8 px apart; bold `foreground`
    semibold, emphasis italic, strikethrough `muted`. Inline code in
    `ansi6` on `surface`, rounded 4 px, ~13.7 px mono, `px(4)`.
  - Headings follow herdr-md's theme scale around the 15 px base:
    H1 21.5 px `ansi4`, H2 18 px `ansi5`, H3 16.5 px `ansi6`,
    H4 15.5 px `ansi2`, H5/H6 15 px `muted`; H1/H2 get a 1 px `border`
    rule below.
  - Lists: `•` / numbers in `accent`; completed tasks `✓` in `ansi2` with
    dimmed text; open tasks `○` in `dim`.
  - Blockquote: 2 px `ansi5` left bar, `muted` text. Callouts (`[!NOTE]`,
    `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`): 2 px left bar and
    label in `ansi4`, `ansi2`, `ansi5`, `ansi3`, `ansi1`; body `foreground`.
  - Links in `ansi4`, underlined on hover. `@path:line` mentions and inline
    file links become clickable **file rows**: file icon 13 px `dim`, the
    basename in mono `ansi4`, the directory in `dim`, and `:line` in
    `accent`. Clicking opens the file at that line; markdown files open in
    `herdr-md` (reusing a viewer beside the chat or splitting one), other
    text files open in a Herdr file view / OS opener, folders in the system
    file manager. Hover uses `hover`; the tooltip is the full path.
  - **Code cards** (theme-coloured, same shape as herdr-md): rounded 8 px
    card with a 1 px `border`, `surface` body and a 28 px `canvas` header;
    language in 12 px `dim` on the left and a `copy` button on the right (it turns
    `ansi2` + `Copied` for 1.5 s and copies the source, never the wrapped
    display). The host highlights every finalized code fence with highlight.js
    (common langs, semantics/aliases like TS/TSX, JS/JSX, Python, Rust, Go,
    C/C++, Java, C#, Ruby, PHP, Bash, JSON, YAML, XML/HTML, CSS, SQL,
    Markdown, diff), sends neutral token classes per line
    (`block.codeBlocks`, indexed by fence order, matching the mod's fence
    index even when prose sits between fences) and the mod maps them to the
    theme: keyword `ansi5`, string `ansi2`, number `ansi3`, comment `dim`
    italic, type/class `ansi6`, function `ansi4`, built-in `ansi4`,
    attr/property `ansi3`/`ansi6`, variable/params `foreground`, tag `ansi1`,
    operator/punctuation `muted`, addition `ansi2`, deletion `ansi1`. Changing
    the app theme recolours the card, its header and every token (both light
    and dark themes use the theme's own colours). Code text matches the
    terminal font: size and weight come from `settings().font_size` /
    `font_weight` (15 px / 500 here), with a terminal-like 1.4 line step
    (21 px); the right-aligned `dim` line-number gutter is sized to the line
    count (28 px minimum). The card body has `px(12) py(10)` padding and the
    gutter `pr(10)`, so numbers sit clear of the border; header padding is
    `pl(12) pr(10)`. Lines wrap at spans. Blocks show **all lines by default**;
    above 24 lines a `Show less` footer folds to 24 and `Show all N lines`
    reopens, and Copy always copies the whole source. While a fence is
    still streaming it renders plain until the block finalizes.
  - **Tables** — rounded 8 px card with 1 px `border`; header row on
    `surface` in `ansi4` semibold, body rows alternating `background` and
    `surface`/`canvas`, cells 13.5 px `foreground` with `muted` for
    secondary columns, cell padding 6×8 px.
  - **Images** — local images in a rounded 8 px card, natural size fitted to
    the column, at most 420 px tall, alt text as a 12 px `dim` caption;
    clicking opens the zoom viewer (10 %–800 %, pan, `Esc` closes; later
    phase). Remote images are a placeholder and are never fetched.
  - **PlantUML diagrams (Mermaid support dropped)** — fenced ` ```plantuml `
    and ` ```puml ` blocks render as diagrams; fenced `mermaid` blocks are
    ordinary code cards (no Mermaid renderer or bundled Mermaid library).
    Rendered PlantUML blocks keep a **dark header bar** (`#14171c`, like the
    code card) with a white light-theme **body** (`#ffffff`) and a white
    background with simple monochrome grey/black ink, independent of the app
    colour scheme. The header has an icon-only **Export PNG** button
    (`download`, tooltip “Export diagram as PNG”) beside the source/render
    switch (`<>` for source / eye for rendered, with its own hover tooltip)
    and Copy (tooltip “Copy” / “Copied”); the switch toggles between the
    rendered image and highlighted source on the theme code card with line
    numbers. PlantUML is rendered with
    the local `plantuml` CLI or `java -jar
    ~/.config/herdr-app/data/chat/render/plantuml.jar` (the jar is a local,
    untracked install under `data/chat/render/`, never downloaded by the
    host); its theme is stripped and a light prelude is injected (white
    background, monochrome, no shadow/font colour) so annotations and boxes
    stay simple grey/black rather than a colourful editor theme. SVG is
    converted to 2× PNG on white with `rsvg-convert -b #ffffff`, `magick` or
    `convert` when one is installed; otherwise the SVG is used. Results
    (including errors) are cached under `data/chat/figures/plantuml-<hash>.{svg,png}`
    in `block.diagrams` keyed by fence index; a render error is shown in the
    card in `blocked` with a hint to view the source. **Export PNG** opens the
    system save dialog (macOS `choose file name` via `osascript`, Windows
    `SaveFileDialog` via PowerShell, Linux `zenity`/`kdialog` with a Herdr
    folder-picker fallback), appends `.png` if omitted, copies or converts
    the diagram to the chosen path with a white background, and flashes the
    saved location. The separate `mods/plantuml/` viewer mod displays `.puml`
    files in their own pane (and Chat opens `.puml` links there), without
    sharing code with the embedded fence renderer. MathJax/TeX is still a
    later phase.

### One disclosure pattern for thinking, tools and reports

Every foldable block uses the same 30 px header row:

- a 12 px chevron at the left (`dim`; right when closed, down when open —
  it crossfades in 150 ms), then an icon, a title/target, and at the right a
  status mark and duration;
- the whole header is the click target; hover fills `hover`; tooltip
  `Expand` / `Collapse`; a focused header toggles with `Enter`/`Space`;
- the state is stored per block id for the life of the session and overrides
  the automatic default below;
- opening/closing never moves the reader: the timeline keeps its anchor and
  does not force-scroll to the bottom.

Defaults, so the same gesture always does the same thing:

| Block | While live | When finished |
|---|---|---|
| **Thinking** | open, with a spinner and `Thinking…` in `ansi5`; body 14 px `muted` in the reading column, no card border | auto-closes to one line: `brain` icon + `Thought for 12s` in `muted`; reopening shows the full text, and if the user toggled it while live, their choice wins |
| **Tool call** | open, header spinner in `working`, live last 3 output lines visible | auto-closes to one summary line; a **failed** or denied call stays open and shows its error |
| **Tool diff** | open while applying | in the card, collapsed header shows `M path.ts` and `+12 −3` in `ansi2`/`ansi1` |
| **Sub-agent report** | open as a compact card with the child's name/status | collapses to a one-line card (`✦ <name>` + result summary); opening shows the report as Markdown with a `subagent` label |
| **Approval / question / plan** | always open; never auto-closes | collapses to one `dim` line (`Allowed once · Bash echo hi`, `Answered: Use Postgres`, …) with a check/cross |
| **Local command** (`/compact`, …) | one 28 px row `Running…` with a spinner | check + `Done`/`Failed`; an uncertain receipt stays `Not confirmed · Dismiss` and is never retried automatically |

### Thinking, tool, approval and question blocks (the colour language)

- **Tool card** — `surface`, 1 px `border`, rounded 8 px (or 2 px `blocked`
  border when it failed). Header: kind icon 14 px `muted` (`terminal`, `code`,
  `pencil`, `search`, `globe`, `bot`, `list-checks`, `wrench`), the action in
  `foreground` 13.5 px and its target as a clickable file row/path
  (`ansi4`, `:line` in `accent`); right side has the state mark (spinner
  `working`, `✓` `ansi2`, `✗` `blocked`, `−` `dim`) and the elapsed time in
  12 px `dim` once it ran at least a second. Expanded bodies:
  - **Shell** — a code card with a `$` prompt in `ansi5` and the command,
    then the output as coloured spans (ANSI colours mapped onto
    `ansi0..15`/theme, bold preserved, raw escapes stripped); a right-aligned
    `exit 0` in `ansi2` or `exit N` in `blocked`. Output is capped at 200 KB
    / 2000 lines; first 12 lines visible, `Show N more lines` expands, the
    remainder says `output truncated` in `dim` when the cap was hit.
  - **File edit/write** — file header row, then a diff: `+` lines in `ansi2`
    on `ansi2` at 12 % background, `-` lines in `ansi1` on `ansi1` at 12 %,
    context in `muted`, hunk headers in `ansi4`, line numbers in `dim`;
    `+12 −3` counts in the header. New files show their first lines as
    additions.
  - **Read / search / glob** — result lines as file rows with `:line` in
    `accent`; matching substrings tinted with `accent` at 16 % (the
    "highlight from tool" the CLI shows) and `selection` for a whole line;
    search hits grouped by file with the match count in `dim`.
  - **Plain output** — readonly `Editor` code card with theme colours.
- **Approval card** — 1 px `working` border, `working` at 8 % background,
  rounded 8 px, `p(10)`. Header `shield` icon + `Needs approval` in
  `working` 13.5 px semibold. Body names the requested action
  (`Bash: rm -rf …`) and any diff/file target; buttons at the right:
  `Deny (3)` and `Always allow (2)` in `surface` with `border`,
  `Allow once (1)` solid `accent` with `accent_foreground`. While a card is
  open, `1`/`2`/`3` answer it when the composer is not being typed in;
  clicking a card focuses it so the digits work; typing a reply in the
  composer and pressing Enter declines with that message where the provider
  supports it; `Esc` denies. After an answer the card folds to its one-line
  summary (`ansi2` check or `blocked` cross).
- **Question / plan card** — 1 px `accent` border at 45 %, `accent` at 6 %
  background, rounded 8 px; header `message-circle`/`check-square` icon in
  `accent`, label `Question` (or `Plan`). Body is the provider's question as
  Markdown. Options are 30 px rows on `surface` with a radio/checkbox; the
  chosen one is `selected` with `accent` ink. `Up`/`Down` move, `Space`
  toggles multi-select, `Enter` or the solid `Send` button answers; a
  single-choice question can also be answered by clicking an option. A
  free-text answer goes through the composer and declines/answers with the
  typed text (provider-dependent). Answered cards fold like approvals.
- **Error / notice** — an error block has a 2 px `blocked` left bar, 8 %
  `blocked` background, `blocked` text and a `Retry`/`Open terminal` action
  where one exists; neutral notices (`context compacted`, `session resumed`)
  are one 13 px `dim` line, no card.
- **Local command card** — 28 px row on `surface` with a `terminal` icon,
  the command in mono, and its state at the right; it never looks like an
  assistant message.

### Composer

A card in the reading column, `surface`, 1 px `border` (`accent` at 55 %
when focused), rounded 12 px, `px(10) py(8)`. It has three parts from top to
bottom:

1. **Queue lanes** (only while something is queued): a 26 px `Steer · next
   turn` row in `ansi4` and a 26 px `Follow-up · after this run` row in
   `ansi3`, each with its 26 px message chips on `raised`/`surface` with a
   1 px `border`. Clicking a chip loads it back into the composer; the swap
   arrow moves it to the other lane; `×` removes it. A provider that cannot
   steer shows only the follow-up lane, labelled `Queue · after this run`.
2. **Attachment chips / text area**: image thumbnails (64 px, rounded 6 px,
   `×` remove, click preview) or file chips (file icon + name) above a
   taller textarea that starts at 3 lines and grows to 12 (`set_auto_grow(3,
   12)`, 15 px, line-height 22.5 px, placeholder `Message <Agent>` in `dim`).
   `Enter` sends; `Shift+Enter` and paste keep newlines.
3. **Control row** (42 px): left, the 16 px paperclip button and the footer
   chips in this order: **Model** (provider mark + short model name), **Variant**
   (`sparkles` + thinking/effort label), **Mode** (`shield` + permission
   label). A chip is a 24 px `surface` pill with 1 px `border`, `px(7)`,
   rounded 6 px; the whole pill is the click/hover target, labels cap at
   170 px with truncation, and a control the provider does not expose is
   hidden, not disabled. Clicking a chip opens its picker (below). Right:
   the **context usage ring** — a 30 px SVG percentage ring generated by
   `ensureRing` under `data/chat/icons/ring-<pct>-<sig>.svg`, immediately
   left of the send button; the arc is theme-coloured (`ansi2` below 70 %,
   `ansi3` 70–89 %, `ansi1` 90 %+), track `border`, percentage in 8 px
   `foreground`, with a tooltip showing percent and context tokens (a plain
   circular fallback is drawn until the SVG is written). Then the 28 px
   send button — solid `accent` with `accent_foreground` arrow when the
   composer has text or chips, `raised` + `dim` when empty; while a run is
   active it is a stop button with a `blocked` square and 14 % `blocked`
   background, hover 24 %.

While a run is active: `Enter` steers when the provider supports steering,
otherwise queues a follow-up; `Alt+Enter` always queues a follow-up; `Esc`
(or the stop button, or `Ctrl+C`) stops the run and returns queued messages
to the composer. A pending send can be taken back with `Esc` before it is
confirmed.

### Menus and pickers

- `/` anywhere in the text opens a 420 px popover above the composer
  (`popover`, 1 px `border`, rounded 8 px, shadow) listing the agent's
  commands and skills plus built-ins (`/new`, `/session`, `/fork` where
  supported, `/compact`, `/model`, `/thinking`, `/mode`, `/tui`, `/clear`),
  grouped under small 11.5 px semibold `dim` headings. Rows are 30 px:
  icon, command/skill name, and a right-aligned `command`/`skill`/`built-in`
  tag in `dim`. Typing filters; `Up`/`Down` move; `Enter`/`Tab` picks;
  `Esc` closes. A picked skill becomes an inline pill in the composer
  (`accent` at 15 % background, `accent` text, rounded full); sent, it
  becomes the leading `/command` of the message and heads the user bubble,
  opening to what the agent received.
- `@` opens the same popover with a file finder rooted at the session folder
  (`git ls-files`, falling back to `fd`/a bounded directory walk, respecting
  `.gitignore`). Rows show the path relative to the folder, basename in
  `foreground`, directories in `dim`, and a file icon; `Enter` inserts a
  mention chip (`@path`) at the cursor. Paths with spaces are kept as one
  token. A mention that points at a directory appends `/`.
- **Model / Variant / Mode** pickers share one popup above the composer
  (`renderPicker`, `popover`, 1 px `border`, rounded 10 px, shadow). The
  first row is a **search field** (`InputState`, placeholder `Search…`); it
  filters the list case-insensitively/fuzzily by label and value (`rank`),
  resets the selection on change, shows `No matches for “…”` when empty, and
  supports `Up`/`Down`/`Enter`/`Tab`/`Esc`/typing while focused. Rows are
  30 px with the current value's `accent` check at the right; clicking a row
  chooses it. Clicking anywhere outside the popup — timeline, header,
  composer/chat box, sidebar, or the same chip — dismisses it (capture-phase
  `on_mouse_down_out`; clicking inside the popup/search/rows keeps it open),
  and the root's `on_mouse_up` refocuses the composer; a 300 ms dismissal
  guard prevents a chip click from reopening immediately. `Escape` closes
  and returns focus to the composer. Changing a value sends `config` to the
  host and optimistically updates the chip; a provider error reverts it and
  flashes an error. `Shift+Tab` cycles permission mode when supported. The
  Switch session picker uses the same search field and outside-click
  dismissal. Slash/`@` menus are different: they filter directly from the
  composer text and need no second search field.
- **Switch session** (`/session`, the history button, `cmd-shift-r`) lists
  the provider's sessions for this folder (title, folder, relative time;
  search in the dialog) and opens the picked one in the same pane. `Fork` (where
  supported) starts a new session from a chosen earlier message with that
  message back in the composer.
- **Context usage** — the percentage ring next to the send button shows
  context used with a tooltip (`Context 42% · 12,345 tokens`); provider
  usage limits stay in the separate `provider-usage` mod. No relay or
  settings rewrite is done by this mod in v1.

### `/tui` and the viewer

`/tui` (`alt+cmd+t`) opens the agent's own terminal UI on the same session in
a new tab (`tab.new` with the provider's resume argv: `opencode --session`,
`pi --session`, `omp --resume`, `claude --resume`, `codex resume`). The chat
host stays connected to the session; returning to the chat tab continues
there. A layout-overlay bar and image/diagram zoom viewer are later phases.

## How it behaves

- **One host per chat.** Starting a chat creates an id, runs the host with
  `hc run --bg --json --keep --no-parent --label chat.chat=<id> -- node
  mods/chat/host/main.js --chat <id> --provider <p> --cwd <folder>` in
  `herdr-core`, and the host writes its registry entry under
  `data/chat/sessions/<id>.json` (mode 0600) with its port, random token,
  pid and terminal address. The host claims the entry with a lock (a second
  host refuses), spawns the provider in its own process group, and serves
  the timeline over a token-protected loopback HTTP API — `GET /state` with
  `since` returns ordered patches or asks for a snapshot, `GET /snapshot`
  pages a frozen snapshot, `POST /op` sends an op. The
  mod only draws and sends ops; slow work (agent I/O, file search/read for
  attachments, session listing) goes through the host.
- **Outlives the window, reattaches.** The host is a kept `herdr-core`
  terminal, so closing/reopening the window or tab reattaches to the same
  host (snapshot, then patches). The mod stops polling when its pane goes;
  the host exits on its own after 30 s with no poll (5 min if a run is still
  active) and writes `pid: null`, so reopening later resumes the saved
  session by starting a fresh host. If a connected host disappears the pane
  shows a `Retry` banner and never starts a second host automatically; it
  never silently drops a prompt. Closing a tab or pane stops the mod's
  polling; a running host exits on its idle timeout or via `op: close`.
- **A normal Herdr agent.** The host reports state with OSC 7501 (working /
  blocked / done / idle, title and provider) so the agents list, tab bar and
  `tmux-agents` show it. `hc send <address> "text"` on the host's terminal
  feeds the same `send` op as the composer (steer/queue rules apply); `hc
  read` prints a plain transcript without ANSI. `hc wait`, `hc ls` and
  `hc kill` work as with a TUI. Provider title changes update the tab title
  until the person renames it.
- **Sending is explicit.** The mod sends the message op and shows the pending
  user bubble; when the provider acknowledges it, the bubble is confirmed.
  `Esc` or Stop before confirmation takes the text (and attachments) back
  into the composer. `Dismiss` only removes the bubble; it never retries.
  While working, the queue rules above apply; when the turn ends, queued
  follow-ups run in order and the steer/queue rows clear as they are
  delivered. Every op is idempotent by message id, so a reconnect cannot
  double-send.
- **Approvals and questions** come from the provider as first-class blocks,
  not parsed from the screen. An approval answer calls the provider's own
  permission reply (`once`/`always`/`reject`, with a message where
  supported); a question/form answer returns the selected option ids or text
  to the provider. (OpenCode permissions, Claude can_use_tool/AskUserQuestion/
  ExitPlanMode, Pi extension_ui dialogs and Codex approval requests are
  mapped; a typed free-text denial via the composer is a follow-up phase.)
- **Tool blocks are incremental.** A tool block is created on start, patched
  as input/output/diff arrive, and closed with status and duration. Output
  is diffed/coalesced by the host per frame (at most ~20 updates a second)
  so long command output cannot flood the mod. Diff/content payloads are
  capped; the card says when the cap was hit.
- **Files and links.** File mentions in answers come from structured tool
  events and Markdown links, resolved against the session folder (and the
  provider's known file operations for relative names, as in Agent Chat).
  Clicking a markdown file uses `herdr-md`: with one viewer open in the tab,
  set `herdr-md.open` shared state to `{ file }` and run `herdr-md.open`;
  otherwise split a `herdr-md` pane with `props: { file }`; `.md` links in
  tool output use the same path. Other files go through the OS opener/Files
  panel, and `:line` is passed where the opener understands it. If
  `mods/herdr-md` is not installed, fall back to the system opener.
- **Model / effort / mode.** The host reports the provider's current values
  and capabilities. Chips only show controls the provider supports and
  always display the provider's own labels; changing one calls the
  provider's config API (OpenCode ACP `session/set_config_option`, Claude's
  control request, Pi's RPC) and the next turn uses it. A provider change
  made from the TUI or another client is pushed back through the host's
  event stream and updates the chips.
- **`/` commands and skills.** The host forwards the provider's available
  commands/skills list; built-ins are handled in the host and mod. A picked
  skill is sent as a normal leading `/command` in the prompt (the same text
  the TUI sends), with a local `command` block showing what was dispatched.
  Unknown `/text` is sent to the agent as typed (provider-dependent).
- **Attachments.** Paste an image from the clipboard, drag a file onto the
  composer, or use the paperclip (`Input` file dialog). Local files are
  copied to `data/chat/attachments/<chat-id>/` (so Herdr can draw them and
  the host can read them) and sent as provider content blocks (images/files;
  a provider that does not accept images says so in a `dim` notice and keeps
  the chip as text). Attachments are removed when the chat is closed.
- **Folder and session.** A chat's folder is fixed at start; it is the
  provider's `cwd`. Resume lists only sessions for that folder (or its
  project). Remote machines are refused with a clear notice in v1: chats run
  on this computer only, like herdr-chat. The host uses each CLI's own
  storage: OpenCode sessions live in OpenCode's database, Claude in
  `~/.claude/projects`, Pi in `~/.pi/agent/sessions`, Codex in
  `~/.codex/sessions`.
- **Errors** show in place as the error block (missing CLI, bad folder, auth
  needed with the command to run, provider protocol failure, host lost) and
  never as a silent empty timeline. `herdr-app status` must stay clean while
  a chat is open.

## Built from

### Process shape

```
Herdr window
 ├─ mod pane "chat"  (mods/chat, GPUI JS: strip, timeline, composer, pickers)
 │      │  loopback HTTP 127.0.0.1:<port>/?token=…   GET /state (same/patches), GET /snapshot (paged), POST /op
 └─ kept herdr-core background terminal (hc run --bg, label chat.chat=<id>)
        └─ node mods/chat/host/main.js --chat <id> --provider <p> --cwd <folder> [--session <id>]
               ├─ OpenCode:  opencode acp                        (ACP v1 JSON-RPC over stdio)
               ├─ omp:       omp acp                             (ACP v1 JSON-RPC over stdio)
               ├─ Pi:        pi --mode rpc                       (JSON-RPC mode)
               ├─ Claude:    claude -p --output-format stream-json --input-format stream-json (control protocol)
               └─ Codex:     codex app-server                    (JSON-RPC)
```

The host is plain Node 20+ using only built-ins (no `npm install`, no build
step). It serves HTTP on `127.0.0.1` with a per-chat random token (compared in
constant time; browser Origins refused) and keeps a bounded patch log (300
patches) so a poll with `since` gets only what changed. The mod uses the
app's `fetch`; all external text/paths stay data, never shell strings. No
network is made outside the loopback socket and the provider CLI's own
traffic.

The host owns: the provider process group; the normalised timeline (blocks
keyed by id with monotonically increasing `seq`); the send queue; pending
approvals/questions; session metadata; output caps; and the registry entry.
The mod owns: rendering, focus/key handling, text selection, local fold
overrides and the composer draft. The mod never parses provider protocols
and the host never draws.

### Files

```
mods/chat/
  mod.json            { "place": "none", "title": "Chat", "focusable": true,
                        "overlay": dialog 560 × 0.55,
                        "palette": [ { "title": "New chat", "command": "mod.open",
                          "args": { "name": "chat" },
                          "words": "agent opencode pi omp claude codex chat" } ] }
  main.js             View root: launcher overlay | chat pane (session strip,
                      timeline, queue lanes, composer, footer chips + context
                      ring, searchable pickers with outside-click dismissal,
                      composer actions, ensureRing/keepHost)
  cards.js            user accent bubbles, assistant header (icon + model) and
                      hover Copy/Reply/timestamp row, markdown/code, thinking,
                      tool cards (shell/diff/search/plain), approvals,
                      questions/forms/plan, notices, errors; disclosure header
  rich.js             markdown prose via TextView.markdown, theme-coloured
                      fenced code cards rendered from host highlight.js token
                      spans + line numbers, PlantUML diagram cards (fixed dark
                      header/white body, source switch, icon-only Export PNG),
                      file-path linkification, icon-only copy buttons, diff view
  composer.js         TextareaState composer (auto-grow 3–12 lines),
                      attachment chips, action-key bindings/key contexts
  connection.js       host launch (hc run --bg), registry read, HTTP poll
                      snapshot/patches, ops, provider/folder detection, restart
  hostpane.js         adds the host terminal as a hidden pane in the chat tab
                      and labels herdr.space/herdr.tab for sidebar status/title
  util.js             icons, provider marks, theme alpha, formatting,
                      clipboard copy, short model name, splitMarkdown helpers
  host/
    main.js           CLI entry, lock, registry, HTTP server, stdin (hc send),
                      stdout transcript (hc read), OSC 7501 status/title,
                      idle exit, signals
    chat.js           chat state, blocks, queue, asks, patches/snapshot, ops,
                      code fence segmentation + codeBlocks annotation
    highlight.js      highlight.js token spans per code line (HTML → spans)
    snapshots.js      per-chat private bare git snapshots for Revert: capture
                      the workspace before each user message, restore files
                      (and delete files created after) without touching the
                      project's own .git/index; ignored files are not captured
    plantuml.js       PlantUML renderer: strips themes, injects the light
                      monochrome prelude, white-background PNG conversion,
                      cache hash
    vendor/           bundled highlight.js ESM (common langs) + licence
    util.js           line framing, child process groups, JSON-RPC, caps,
                      tool classification/targets, diff/result extraction
    providers/
      acp.js          shared ACP v1 adapter (OpenCode, omp)
      opencode.js     OpenCode profile (modes, config options, TUI argv)
      omp.js          omp profile (modes, thinking, TUI argv)
      pi.js           pi --mode rpc adapter
      claude.js       stream-json + control protocol adapter
      codex.js        codex app-server adapter
      index.js        provider registry, PATH resolution, adapter factory
  icons/              Lucide icons (ISC) + provider marks (opencode, pi, omp,
                      claude, codex)
  LICENSES.md         credits and licence notices
  RECIPE.md           this file
  preview.png         crop of a real herdr-app shot of the chat pane
```

Data lives in the app home, never in the mod folder (the repo links mods):
`data/chat/sessions/<id>.json` (registry: provider, folder, native session
id, title, port/token/pid/terminal, status, updated time),
`data/chat/sessions/<id>.lock`, `data/chat/attachments/<chat-id>/`,
`data/chat/snapshots/<chat-id>/` (`repo.git` bare snapshot repo, `index`,
`snapshots.json`: ordered `{ tree, at, text, sessionId }` entries; grows with
each user message until manually cleared),
`data/chat/figures/<kind>-<hash>.{svg,png}` (diagram cache),
`data/chat/icons/ring-<pct>-<sig>.svg` (context ring cache),
`data/chat/host.log` (spawn/errors only, never prompt bodies or tokens), and
optionally `data/chat/render/plantuml.jar` (local user-installed PlantUML
jar; not committed). Writes only inside `data/chat/`; no secrets are
rendered or committed.
Settings/keys override files are a later phase; defaults live in the mod.

### Host ↔ mod protocol

- JSON over the token-protected loopback HTTP API. `GET /state?since=N`
  returns `{ seq, same: true }`, `{ seq, patches: [...] }` when the patch log
  covers `N` (and the serialized patches fit 3 MiB), or
  `{ seq, needSnapshot: true }`. The mod then fetches full state through
  `GET /snapshot` (first page; freezes the current blocks as `sid`) and
  `GET /snapshot?sid=…&offset=N`, each returning
  `{ sid, seq, info, queue, total, offset, next, blocks }` with pages capped
  at 3 MiB, and assembles the blocks before rendering. This keeps every
  response under Herdr's 8 MiB fetch limit, so long histories and resumed
  sessions no longer fail with a response-size error. Each patch carries the
  full `info`/`queue` and/or `upsert` blocks or `remove` ids; resets are never
  sent as patches (a reset only makes `/state` say `needSnapshot`).
  `POST /op` takes `{ op, args }` and returns `{ ok, data }` or
  `{ ok: false, error }`.
- Ops implemented: `send` (`{ id, text, attachments, mode: "auto" |
  "steer" | "followUp" }`), `stop`, `approve` (`{ askId, choice }`),
  `answer` (`{ askId, answers | value | confirmed | cancelled }`), `config`
  (`{ kind: "model" | "thinking" | "mode", value }`), `models`, `sessions`,
  `resume` (`{ session }`), `new`, `compact`, `tui`, `queueRemove`,
  `revert` (`{ id }`: restore the workspace to the snapshot taken before the
  user block with that id), `close`, `reload`, `debug`.
- **Revert snapshots.** Just before a user message is dispatched the host
  asks `host/snapshots.js` to capture the workspace into a private bare git
  repo under `data/chat/snapshots/<chat>/` (a temporary index, `git add -A`
  respecting `.gitignore`, `git write-tree`); the user block gets `snapId`.
  Revert blocks while the agent is working, a request is pending or messages
  are queued, then removes files created since the snapshot, restores the
  snapshot's files without changing the project's own git index/refs, and
  adds a notice with the counts; ignored files are not touched. On host
  restart replayed ACP user messages are matched to persisted entries by
  text/order so Revert survives a resume when the snapshot still exists.
- Host → mod: `snapshot` (`{ info: { id, provider, title, folder, model,
  effort, mode, status, capabilities }, blocks: [...], queue, pending }`),
  `patch` (`{ seq, block | { id, patch } | remove }`), `queue`, `status`,
  `toast`/`error`, `closed`. Assistant blocks carry `codeBlocks` (highlight.js
  token spans per fence line, indexed by fence order) and `diagrams`
  (`{ kind, source, path?, w?, h?, error? }` keyed by fence index). Blocks are
  normalized: `user`, `assistant`/`text` (Markdown accumulated), `thinking`,
  `tool` (`id`, `kind`, `name`, `target`, `input`,
  `status`, `output`, `ansi`, `diff`, `exit`, `duration`), `approval`,
  `question`, `plan`, `command`, `subagent`, `image`, `error`, `notice`.
  Unknown block types render as a plain notice, never crash the view.
- Provider adapter contract: `start(session)`, `prompt({ id, text, images,
  mode, busy })`, `abort()`, `answer(askId, answer)`, `setModel(value)`,
  `setThinking(level)`, `setPermissionMode(mode)`, `listSessions()`,
  `listModels()`, `commands()`, `compact()`, `setName()`, `tuiCommand()`,
  `dispose()`, plus `capabilities` and `host.emit(normalizedEvent)`. Adapters
  translate provider events into the normalized events (`run_started`,
  `assistant_*`, `tool_*`, `ask`, `ask_closed`, `plan`, `notice`, `session`,
  `model`, `thinking`, `permission_mode`, `capabilities`, `usage`, `run_settled`,
  `exited`); one broken provider cannot affect another chat (one host per chat).
- Provider specifics for v1:
  - **OpenCode** (`opencode acp`, ACP v1): `session/new` with absolute
    `cwd`; `session/prompt`; streamed `session/update` chunks
    (`agent_message_chunk`, `reasoning`, `tool_call`,
    `tool_call_update`, `plan`, `available_commands_update`,
    `config_option_update`); `session/request_permission` with three options
    (`once`, `always`, `reject`) and diff content; `elicitation/form` for
    questions when the client advertises the capability; `session/cancel`;
    `session/set_config_option` for `model`, `effort`, `mode`;
    `session/list` / `load` / `resume` / `fork` / `close` / `delete`;
    TUI `opencode --session <id>`. OpenCode runs one prompt at a time over
    ACP, so Enter queues a follow-up unless a steer is accepted; the host
    hides the steer lane when it cannot. Tested target: `opencode v2.6.6`
    (installed here). A later optional adapter can use `opencode serve`
    HTTP/SSE v2 if durable inbox/steer is needed.
  - **Pi** (`pi --mode rpc`): streamed message/thinking/tool events,
    approvals, model/thinking config, skills/commands, session file, steer
    and queue; TUI `pi --session <id>`; installed target `pi 1.11.0`.
  - **omp** (`omp acp`, ACP v1, oh-my-pi): same ACP adapter with omp's
    profile — modes `default` and `plan`, `thought_level` option id
    `thinking`, session files under its agent dir, TUI `omp --resume <id>`.
    Installed target: latest `omp` on `PATH`; show it in the start screen
    only when found.
  - **Claude Code** (`claude -p` stream-json + control protocol): same
    adapter seam as herdr-chat's MIT `providers/claude` research; model /
    effort / permission mode, approvals, plans, skills/commands, resume,
    TUI `claude --resume <id>`. `claude` is not installed in the current
    shell — keep it feature-flagged until it is installed and tested here,
    rather than shipping an untested provider silently.
  - **Codex** (`codex app-server` JSON-RPC): session/new, thread start,
    streamed items, approvals, model/effort, TUI `codex resume <id>`;
    `codex` is not installed in the current shell, so gate it on detection
    and mark it unverified in the handoff until tested.
  - **Other ACP agents** beyond OpenCode and omp are out of scope for v1.

### Host transparency and Herdr integration

- Start: the mod generates a chat id, runs `hc run --bg --json --keep
  --no-parent --cwd <folder> --label chat.chat=<id> -- node host/main.js
  --chat <id> --provider <p> --cwd <folder> --state-dir <data/chat> --app-home
  <appHome> [--session <id>]`. The host claims `sessions/<id>.lock`, binds
  `127.0.0.1:0`, writes `sessions/<id>.json` atomically (mode 0600, random
  32-byte token), then starts the provider. The mod reads the registry and
  polls `/state` (140 ms while working, 500 ms while visible idle, 1.5 s when
  the window is hidden) until connected; `Restart` in the error banner calls
  `ensureHost` again with the saved session id.
- Host as a terminal: stdout is plain transcript text for `hc read`; stdin
  lines from `hc send` become `send` ops (`<hc from="…">…</hc>` envelopes are
  stripped); OSC 7501 reports status and OSC 0 reports title. SIGTERM/close
  walks the provider process group and removes the lock; a 30 s no-poll idle
  timeout (5 min while running) exits an orphaned host and leaves
  `pid: null` in the registry. On Windows, process-tree kill uses
  `taskkill`; on POSIX, signal the process group.
- Sidebar/tab-bar status: after the mod connects, `keepHost` reads the
  host's terminal id from the registry and calls `hostpane.js` (`hideHost`),
  which edits the app layout document over `hc connect` to add that terminal
  as a `hidden` pane in the chat tab and label `herdr.space` / `herdr.tab`.
  The host's OSC status and title then appear as the tab's agent row in the
  sidebar/tab bar without adding a visible pane. The edit waits until the
  layout document is in step with the app's tabs/panes and retries on later
  ticks; if it is unavailable the chat still works with a background host.
- The host is a script in the mod folder launched with `node` resolved from
  the user's shell; if Node 20+ or a provider CLI is missing, the chat pane
  shows an error block with the actual spawn error. `checking()` guards host
  creation so `herdr-app check` has no side effects.
- No changes to Herdr's shipped `agents`/`sheet-side`/`menu` mods: the host
  is a background `herdr-core` terminal with a `chat.chat=<id>` label, made a
  hidden pane of the chat tab by `hostpane.js` as described above. A later
  optional integration can add an "Open chat" action to this repo's own
  `tmux-agents` mod.

### Build order

1. **Skeleton and OpenCode path**: `mod.json`, start screen, pane host
   launch + lock/registry, WebSocket snapshot/patch, `opencode acp`
   adapter, session strip, user/assistant text, thinking + tool + approval
   cards, composer send/stop, `herdr-app check` and status clean.
2. **Reading and writing polish**: full Markdown blocks, code cards
   (host highlight.js token spans + theme colours), tables, callouts, file rows/links (md
   opens via `herdr-md`), diffs/search highlights, shared disclosure
   defaults, question/plan cards, model/effort/mode chips + pickers,
   `/` + `@`, attachments, queue lanes, context popup.
3. **Providers and sessions**: Pi, omp and Claude adapters, Codex adapter,
   session list/resume, `/tui`, local command cards, `hc send`/`hc read`,
   persisted registry/reattach, error/restart states, `KEYS.md`.
4. **Later**: MathJax/TeX math renderer and image/diagram zoom viewer,
   sub-agent report cards and `hc run … chat` dialog, Continue-as-chat from
   an idle TUI, Windows/Linux hardening passes.

### Keys (defaults; all rebindable in `data/chat/keys.json`)

| Key | Where | Action |
|---|---|---|
| palette **New chat** | command palette | Launcher overlay (Add `cmd-shift-i` in `keys.json` optionally: `mod.open:chat`) |
| `Enter` / `Shift+Enter` | composer | Send / newline; while running: steer (or queue if unsupported) |
| `Alt+Enter` | composer | Queue follow-up |
| `Esc` / `Ctrl+C` | chat | Stop run / close menu / take back a pending send |
| `1` `2` `3` | approval card (composer not typing) | Allow once / always / deny |
| `Up` `Down` `Space` `Enter` | question card | Choose / toggle / answer |
| `Shift+Tab` | composer | Next permission mode |
| `cmd-shift-m` / `cmd-shift-t` / `cmd-shift-a` | chat | Model / thinking / permission picker |
| `cmd-shift-r` | chat | Switch chat session (`/session`) |
| `cmd-shift-n` | chat | New chat with the same provider and folder |
| `/` / `@` | composer | Commands & skills / files |
| `alt+cmd+t` | chat | `/tui` (same session, new tab) |
| `cmd+f` | chat | Find in the timeline (later phase) |

Keys work only while the chat pane has the keyboard. Bindings live in
`composer.js` (`bindChatKeys`); a user-overridable `data/chat/keys.json` and
`KEYS.md` are a later phase. `Shift+Tab` mode cycling is a later phase too —
the mode picker chip and `cmd-shift-a` work now.

## Provider safety and acceptable use

The chat is a local front end for the person's own signed-in CLIs. It must
never look like, or act as, an unofficial provider API client.

- **Official CLI only.** Each provider is reached through the CLI the person
  installed (`opencode acp`, `omp acp`, `pi --mode rpc`, `claude -p
  --output-format stream-json`, `codex app-server`), using the person's own
  login, settings, MCP servers, skills and sessions. The mod and host make
  **no direct HTTP calls to provider services**, hold no API keys, do not
  copy tokens out of config files, do not spoof client names, user agents,
  versions or identities, and do not call private/undocumented endpoints.
  Whatever local server an ACP/RPC CLI starts is its own private loopback
  server with its own auth; the host only speaks the documented stdio
  protocol to the CLI.
- **No credential or configuration tampering.** Never read, log, print,
  store, rotate or modify auth files, API keys, OAuth tokens, provider
  settings, system prompts or status-line hooks. Never add flags such as
  `--dangerously-skip-permissions`, `--auto`, `--unrestricted`,
  `--no-approve`/`--approve`, or `--yolo` on the person's behalf; only pass
  through arguments the person explicitly put in `data/chat/settings.json`
  or their CLI config. Never change the provider's default model, permission
  mode or telemetry in the background.
- **One human-initiated turn at a time.** A chat sends only what the person
  typed (or an explicit `hc send`), one active prompt per session, no
  self-prompting, no background loops, no "keep going" automation, no
  parallel fan-out of requests to the same account, no synthetic load tests
  and no bulk requests. Follow the provider's own rate limits and retry
  hints; do not retry a failed/uncertain send automatically, do not rotate
  credentials/IPs/fingerprints, and do not circumvent quotas, moderation or
  usage limits. A queued/steered message is only what the person asked to
  queue.
- **Respect permissions and consent.** Default to the CLI's normal
  ask/approval behaviour; surface every approval/question from the provider
  faithfully and send back exactly the person's answer. Never auto-approve,
  widen permissions, or silently change a permission mode. A deny is always
  available. Do not execute tool actions outside the provider process.
- **Cost and surprise.** Show provider-reported usage/cost where available;
  never trigger hidden turns to fetch usage; stop kills the active run
  promptly; closing a chat ends its host; no auto-restart of a crashed agent
  without the person clicking `Restart`; no automatic session takeover or
  `Continue as chat` that kills a running TUI unless the person explicitly
  chose it.
- **Data handling.** Prompts, transcripts, attachments and the local
  registry stay in the app home (`data/chat/`); nothing is sent anywhere
  except through the chosen provider CLI as part of the person's message.
  Do not log prompt bodies, secrets or credentials to stdout/stderr or files;
  redact tokens in errors. Attachments are only sent to the provider the
  person is chatting with. Remote machines are refused in v1.
- **No bypass of provider terms.** This mod is for interactive use of the
  person's own accounts under each provider's terms and acceptable-use
  policy. It does not support shared/resold accounts, automated scraping,
  evading bans, or abusing trial/usage limits. If a provider rejects a
  request, the error is shown to the person; the host does not retry around
  it, and the mod does not provide workarounds.
- **Local security.** The host binds `127.0.0.1` only, requires the
  per-chat random token, accepts no browser origins, quotes paths/arguments
  as arrays (never shell strings), validates every op, and writes only under
  `data/chat/`. Localhost does not excuse unsafe process handling: kill the
  whole provider process group on stop/exit, and never let a queued op
  replay after a reconnect (message ids are idempotent).

## Watch out

- **Theme only, with fixed diagram/bubble palettes.** Every other surface and
  colour comes from `theme()` (including fenced code cards, whose highlight.js
  tokens map to theme names), so light `catppuccin-latte` and dark
  `catppuccin-mocha` both read correctly. The intentional exceptions are:
  fixed-light rendered diagram cards (white body/PNG background, simple
  monochrome grey/black ink) with a fixed dark header (`#14171c`); and fixed
  neutral dark grey user bubbles (`#2f333b` / `#424750` / `#e8eaee`). They
  live in documented constants in rich.js and cards.js. No other hardcoded hex
  except the white glyph on a provider mark if unavoidable, with a comment.
- **Herdr house rules.** One view, `size_full()`; `cx.spawn` for async;
  `cx.timer.after/every` in the mod (never `setTimeout`/`setInterval`; Node
  timers are only in the host); never keep a `cx`; native
  `.loop`/`.frames`/`.spin`/`.transition` for motion, not redraw timers;
  timers pause while `window()?.visible` is false; guard `checking()` before
  host/pane side effects; palette/pickers follow the repo's
  no-header/no-footer telescope style; the composer uses `TextareaState`,
  prose uses `TextView.markdown`, and code/diffs use host-highlighted token
  spans plus `TextView` (not an `EditorState` per block). Generated SVG/PNG
  images need a delayed repaint after decode (`refreshImagesSoon`).
- **Text selection and copy.** Selection must work across blocks; code
  cards copy the full source even when soft-wrapped or collapsed. Don't put
  search text into a token's `text` field (herdr-md's bug: it corrupts copy
  and TeX).
- **Long output and updates.** Host coalesces patches to ~20/s, caps tool
  output (200 KB / 2000 lines) and never sends raw control bytes; strip
  ANSI but map SGR colours to `ansi*` theme indices. A tool that floods
  output must not block typing or approvals.
- **Approval keys vs typing.** Digits must not fire while the person is
  typing a normal message; either the approval card has focus or the
  composer is not the key target. Esc must not both deny and stop a run.
- **Host lifecycle.** One host per chat, claimed by lock; a reloaded mod
  (or a reopened tab within the grace window) reconnects to the same host,
  not a second one. The HTTP API is loopback-only and token-protected with
  constant-time comparison and no browser Origin; never log tokens, prompt
  bodies or provider stderr secrets. Closing a tab stops polling; the idle
  timeout exits orphans, and a connected-then-dead host requires an explicit
  Retry (no automatic restart loops). On Windows process-tree kill differs
  from POSIX signals; use the platform branches from the repo's AGENTS.md.
- **No writes outside the app home.** Host registry, attachments, renderer
  caches and settings all live under `data/chat/` (or `~/.cache` for md's
  own cache). The chat mod folder is symlinked from dotfiles by `link.sh`;
  do not write `node_modules`, `.cache` or logs inside it. `herdr-md` is
  copied by `link.sh` precisely because it writes inside its own folder.
- **Paths and shells.** Resolve mentions against the session folder, handle
  both separators, shorten `~` only at a path boundary, never join shell
  strings; pass argv arrays to provider CLIs and process kills. `@` file
  search and file opening must not block the render thread — use exec/async.
- **Provider drift.** OpenCode ACP and Pi RPC are moving targets; isolate
  every wire name in the provider module, version the host/mod protocol,
  and test with the installed versions (`opencode v2.6.6`, `pi 1.11.0`).
  OpenCode rejects relative `cwd` and a second prompt while one is active;
  Claude transcripts are not a public format (keep a screen fallback only
  where needed); never assume model/effort labels are the same across
  providers. Claude is not installed in the current shell, so mark that
  adapter "implemented, not verified here" until tested.
- **Mods can't import each other.** If markdown tokenization/TeX/renderer
  helpers come from `herdr-md` (MIT), copy the needed files into `chat/`
  and keep `LICENSES.md` and their licence headers; edit only the copies.
  Do not fork or vendor `herdr-md` changes into this recipe.
- **Sub-agents and sessions.** `hc send`/`hc read` must not duplicate what
  the mod sends; message ids make ops idempotent. A sub-agent chat in the
  later phase must not offer `/tui`/fork (its session belongs to the
  parent). Remote machines are refused in v1, not silently local.
- **Images and diagrams.** Herdr's `image()` only loads files under the app
  home; copy pasted/dropped images and diagram output under `data/chat/`
  (attachments, figures, ring icons), never draw a path outside it. Remote
  images are placeholders and are never fetched. PlantUML only (no Mermaid):
  it needs the local `plantuml` CLI or the untracked jar under
  `data/chat/render/`, and missing tooling/errors show in the card with a
  source toggle. Diagrams render white/light with simple monochrome ink under
  a dark header; PNG conversion forces white background/alpha removal so
  exported PNGs are readable in any viewer. Export uses the OS save dialog and
  writes only the chosen destination path. After writing a new SVG/PNG, notify
  after a short timer and again later (decoding can take longer for large
  diagrams) so GPUI finishes decoding it

## Done when

- `herdr-app check mods/chat` passes (once `mod.json`/`main.js` exist) and
  `herdr-app status` reports `errors: []` with a chat open and after closing
  it. The md mod still passes its own check and its `mdh` remains on PATH.
- The palette **New chat** opens the start screen in a new tab in the focused
  folder; it lists OpenCode, Pi, omp, Claude Code and Codex when installed,
  hides missing providers, and starts a chat with `Enter`.
- A prompt to OpenCode streams into the timeline: prose with themed
  headings/lists/callouts/tables, fenced code in a surface code card with
  theme syntax colours and a working `copy` button, long code wrapped and
  copy still exact. Thinking is open with `Thinking…` live and folds to
  `Thought for Ns`; tool calls show command/output/diff/highlight with
  `✓`/`✗`, elapsed time and `Show N more lines`; a failed tool card is open
  and red.
- Clicking a `@path:42` mention opens the file at line 42 (a `.md` in
  `herdr-md`, other files in the OS/Files view); switching light/dark changes
  every colour.
- An approval card answers with `1`/`2`/`3` or a typed denial; a
  multiple-choice question answers with arrows/space/Enter; both fold to
  their summary line. Typing in the composer does not trigger approval keys.
- Footer chips (Model – Variant – Mode) show the provider's values with
  the whole pill clickable, open searchable pickers (type to filter,
  Up/Down/Enter/Escape, click outside dismisses), and change the next turn;
  the context ring is theme-coloured left of the accent send button, and a
  fenced PlantUML block renders on a dark-header/white-body card with simple
  monochrome ink, a source switch, Export PNG (prompts for a save path) and a
  clean error card; Mermaid fences render as ordinary code cards; `/` lists
  commands and skills and makes
  a skill pill; `@` finds project files; image paste/drop attaches and
  previews; pending/uncertain sends can be taken back or dismissed without
  resending.
- While working, `Enter` steers where supported (OpenCode queues and hides
  the steer lane), `Alt+Enter` queues a follow-up, `Esc` stops and returns
  queued text to the composer; the timeline follows live output and shows
  `Jump to latest` when scrolled up.
- `/tui` opens the same session's TUI in the overlay and returns to chat;
  `/session` lists and switches to a session; quitting and reopening Herdr
  reattaches a chat, closing its tab ends its host, and `hc send`/`hc read`
  reach the same conversation.
- The hidden host appears as an agent (status/title in `tmux-agents`), no
  files are written outside `data/chat/`, and the host works with only
  Node 20+ and the chosen provider CLI installed. Windows and Linux paths
  are implemented (process kill, CLI `.cmd`/paths, clipboard/drop) and
  noted as verified or not in the handoff.
