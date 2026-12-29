# Agent Chat (`agent-chat`)

A Timeline-style conversation view for a terminal agent in the Herdr app. It
shows the session's existing transcript as a centred, foldable timeline —
user prompts, Markdown replies, thinking, tool calls, files, approvals,
questions and plans — and keeps the CLI running in its terminal. Composer
messages are typed into that terminal, so sessions, logins, skills and
project state stay with the CLI.

**Provenance.** We forked the original `timeline-terminal-chat` mod from
[Hon-Lu/herdr-threads](https://github.com/Hon-Lu/herdr-threads/tree/main/threads/mods/timeline-terminal-chat)
(Apache-2.0). The upstream mod lives at
`threads/mods/timeline-terminal-chat`; this copy was renamed to `agent-chat`
in this dotfiles repo and has the local additions listed below. Upstream is
the source of the original architecture and Timeline UI; keep the fork note
when updating from it.

## Local changes on top of upstream

- **PlantUML**: fenced `puml`/`plantuml` blocks render locally with a
  side-by-side source/preview card, draggable split, PNG export, light/dark
  toggle, source-only toggle and a `Diagram` header. Mermaid was removed from
  this mod and from `herdr-md`; `mermaid` fences are ordinary code blocks.
- **Markdown preview**: fenced `markdown`/`md`/`mdx` code-block headers can
  open the block in `herdr-md` as a normal split pane, or as a floating
  overlay when the chat is in the Threads view stack.
- **Composer tokens**: `@` file mentions become removable file chips; pasted
  URLs become clickable link tokens. Only files/URLs are highlighted (skills
  are not inline-highlighted).
- **OpenCode live view**: while a turn runs, the OpenCode reader overlays
  in-progress messages/parts from OpenCode's SQLite database, so streaming
  text, reasoning and tool calls appear before `opencode session export`
  reports them. Thinking is also shown as a reviewable `Thought` step.
- **Timeline presentation**: removed the duplicate bottom `Working…` row;
  the collapsing operation row carries the spinner. Provider icons/colours
  follow the running CLI and the `You` accent; user message model info is a
  small dim footer (after the model name, no `Model` label, no `❯` in user
  bubbles); headers are vertically centred with a 1px optical baseline nudge;
  gutter line numbers/chevrons sit at the bubble top and the turn rail leaves
  a gap around the chevron without connecting to it.
- **Composer footer**: provider icon + CLI name, then model selector/name,
  then attachment; terminal address and `Ready/Working` status were removed
  from the footer. Remaining controls (mode, context, search, show/hide
  tools, reading settings) stay on the right.
- **Context-only popup**: the context button shows percentage and a popup
  with current tokens vs. the CLI's context window. Usage-limit UI, 5h/7d
  chips and status-line relay syncing were removed.
- **Mod identity**: folder/mod id is `agent-chat`; paths, data folder,
  shared keys and key actions use `agent-chat`.

## Where it shows

- In the Threads layout it is one child of the `view` stack:
  `mod: "agent-chat"`, props `{ follow: "threads.chat", stack: "view",
  child: "timeline", back: "main" }`.
- From the command palette (**Open Timeline - Terminal Chat**) it opens a
  launcher list when several supported agents are in the tab, or splits a
  chat pane beside the one agent. Supported providers are **OpenCode** and
  **Claude Code** (local; remote Claude Code works through the remote reader).
- **Chat ↔ CLI switch**: the segmented header switch lives in the
  `threads-header` mod (`conversationSwitch`): chat bubble = selected
  conversation view, `>_` = tab terminal, toggled by `Ctrl+Shift+K`
  (`threads-header.chat`, `keys.json` `layout:threads`). It uses shared
  `threads.chat` and the layout's `view` stack with children
  `timeline` (`agent-chat`) and `chat` (`terminal-chat`). Standalone panes
  also have `Show terminal` / `Terminal` links (`toTerminal`) that focus the
  matching terminal pane. The `ADE` layout uses the standalone
  `chat-switch` mod instead (`chat-switch.chat`) against its `view` stack
  (`main` CLI vs `timeline`); this mod itself does not draw a header.

## Files

| File | Role |
|---|---|
| `main.js` | The view/controller: source binding, polling, delivery, queue, models, composer state, panes/overlays, reading settings. |
| `timeline.js` | Timeline row drawing: user bubbles, assistant Markdown/code, thinking/tools, PlantUML, file rows, search highlights, rail/gutter. |
| `composer.js` | Prompt editor, drawers (`/`, `@`, questions, model/mode menus), cards, queue, composer footer. |
| `appearance.js` | Theme derivation (`consoleTheme`), reading column/font resolution, page decoration. |
| `ledger.js` | Flat display ledger, page slicing and turn/rail connection flags. |
| `reading.js` | Reading settings popup and persisted reading prefs. |
| `meter.js` | Token formatting and context info (`usageOf`). |
| `ui.js` | Icon helpers and provider icon (`providerIcon`). |
| `content.js` | Composer message/token conversion (file and URL tokens). |
| `rich.js`, `inline.js`, `text.js`, `open-link.js`, `search.js`, `pics.js`, `tool-output.js`, `plantuml.js`, `plantuml/` | Markdown/syntax/PlantUML/picture/search helpers. |
| `providers/claude*`, `providers/opencode*` | Provider adapters: find/read sessions, parse timelines, read screen, send text/keys, status line, live screen parsing, provider metadata. |
| `providers/claude/commands.cjs`, `commands.py`, `read.cjs`, `read.py`, `read.ps1`, `usage-relay.*` | Small local/remote helper scripts. |
| `keys.js` | Composer key context bindings for Herdr's textarea. |
| `mod.json` | `place: "none"`, title and palette entry (args name `agent-chat`). |
| `icons/` | Mod icons (including tintable `claude.svg`). |

`providers/claude/usage-relay.*`, `relay.js` and `collector.js` remain from
the upstream usage-limit implementation but are no longer wired into the UI;
the context popup is read from the transcript/screen only.

## Runtime state

- Data under `~/.config/herdr-app/data/agent-chat/` (PlantUML cache,
  thumbnails/copied pictures, etc.).
- Shared keys `agent-chat.queue`, `agent-chat.reading`,
  `agent-chat.plantumlTheme`; action names `agent-chat-*`; key context
  `AgentChatView`.
- Transcript logs are read from the CLI's own session store; nothing in the
  mod owns or edits provider sessions.

## Install / move

`herdr-app/link.sh` links `herdr-app/mods/agent-chat` into
`~/.config/herdr-app/mods/agent-chat` (like the other repo mods). The
Threads header switch comes from `herdr-app/mods/threads-header`; a layout
that uses the switch should point its view-stack `timeline` block at
`mod: "agent-chat"` and its `chat` block at `mod: "terminal-chat"` (or add
an equivalent switch to the new layout later).

## Verify

- `herdr-app check ~/.config/herdr-app/mods/agent-chat` passes.
- `herdr-app check ~/.config/herdr-app/mods/threads-header` passes.
- `herdr-app status` reports `"errors": []` with the chat open.
- In Threads: `Ctrl+Shift+K` (or the header segmented button) toggles between
  the chat view and the tab's terminal; the chat shows the existing session,
  streams live updates, accepts messages/steers/answers and keeps the CLI
  state intact.
- Fenced PlantUML renders side-by-side with source; markdown fences offer
  `herdr-md` preview; `@` file chips and URL tokens behave as above.
- User bubbles show the model as a small dim footer; context popup shows only
  used/max tokens; no usage-limit controls remain.
