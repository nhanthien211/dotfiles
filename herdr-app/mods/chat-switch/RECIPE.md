# chat-switch

A standalone Timeline ↔ CLI segmented switch for the `tmux-new` layout's
work-column top-bar card (between the tabs and the right edge). It replaces the standalone switch part that used to live in
`threads-header`; `threads-header` itself is unchanged for the Threads layout.

- Two cells: the left bubble shows `timeline` (`agent-chat`), the right
  terminal icon shows `main` (the tab's CLI). `Ctrl+Shift+K` toggles them via
  `chat-switch.chat` in `keys.json` `layout:tmux-new`.
- State lives in shared `threads.chat` (tab id → agent terminal address), the
  same map `agent-chat` follows with `follow: "threads.chat"`, and the layout's
  `view` stack selects `timeline` or `main`.
- `logic.js` mirrors the relevant parts of threads-header's `chatRoute`,
  `showChat`, `showTerminal`, `toggleChat` and `guardChat`, with its own copy
  of `claude-process.js`; it has no cross-mod imports.
- Styling keeps the pill/cell radius (`LOOK.radius`) and spring thumb motion
  (`LOOK.motion.thumb`) of the Threads switch, but the selected cell uses
  tmux's active highlight colours: thumb `bg(t.accent)` and icon
  `t.accent_foreground`. Inactive cells are `t.dim` with `t.foreground` on
  hover; the pill keeps `t.surface` + `t.input` border.
- The block self-sizes with `layout.resize { id: "chat-switch", px }`: content
  width + 8 px right inset, or 0 when the shown tab has no supported agent, so
  the run command next to it stays flush right. It sits centered vertically in
  the 35 px top-bar card.
- Multiple supported agents in a tab show the small chevron picker overlay
  (`mod: "chat-switch"`, `props: { part: "pick", tab }`).

## Checks

- `herdr-app check mods/chat-switch` passes.
- In `tmux-new`: click or `Ctrl+Shift+K` toggles Timeline/CLI; the accent thumb
  springs between cells; a tab without a supported agent hides the switch and
  the run command stays flush right.
