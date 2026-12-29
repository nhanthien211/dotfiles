# chat-switch

A standalone Timeline ↔ CLI segmented switch for the `ADE` layout's
right-hand `actions` card. It replaces the standalone switch part that used to
live in `threads-header`; `threads-header` itself is unchanged for Threads.

- Two cells: left bubble = `timeline` (`agent-chat`), right terminal icon =
  `main` (the tab's CLI). `Ctrl+Shift+K` toggles via `chat-switch.chat` in
  `keys.json` `layout:ade`.
- State lives in shared `threads.chat` (tab id → agent terminal address), the
  same map `agent-chat` follows with `follow: "threads.chat"`; the layout's
  `view` stack selects `timeline` or `main`.
- `logic.js` mirrors the relevant parts of threads-header's `chatRoute`,
  `showChat`, `showTerminal`, `toggleChat` and `guardChat`, with its own copy
  of `claude-process.js`; no cross-mod imports.
- Styling keeps the pill/cell radius (`LOOK.radius`) and spring thumb motion
  (`LOOK.motion.thumb`) of the Threads switch, but the selected cell uses
  tmux's active highlight colours: thumb `bg(t.accent)` and icon
  `t.accent_foreground`. Inactive cells are `t.dim` with a `t.hover` overlay
  fading in 110ms; the pill keeps `t.surface` + `t.input` border. It sits
  centered vertically in the 30px actions card.
- The block self-sizes with `layout.resize { id: "chat-switch", px }` from the
  measured fit-child width, or 0 when the shown tab has no supported agent.
  `props().noInset` removes the mod's default 8px right padding so the
  actions card can hug it. While the `commands` block has width > 0, the fit
  child gets an 8px left inset (checked on a 200ms timer) so the switch is
  spaced from the run command without a fixed layout gap that would clip it
  when alone.
- Multiple supported agents in a tab show the chevron picker overlay
  (`mod: "chat-switch"`, `props: { part: "pick", tab }`).

## Checks

- `herdr-app check mods/chat-switch` passes.
- In `ADE`: click or `Ctrl+Shift+K` toggles Timeline/CLI; accent thumb
  springs between cells; switch alone is unclipped and symmetric; with a
  runnable command it sits 8px to the right of the run control; a tab without
  a supported agent hides the switch and the actions card shrinks/turns 0.
