# Chat keys

Keys work only while the chat pane has the keyboard; they are bound in
`composer.js` (`bindChatKeys`) in the chat's own key contexts.

| Key | Where | Action |
|---|---|---|
| `Enter` | composer | Send; while the agent works: steer when supported, otherwise queue a follow-up |
| `Shift+Enter` | composer | New line |
| `Alt+Enter` | composer | Queue a follow-up for after this run |
| `Esc` | chat | Stop the run / close a menu or picker / cancel a pending ask |
| `Up` / `Down` | menu, picker, question card | Move the selection |
| `Enter` / `Tab` | menu | Pick the highlighted item |
| `1`–`5` | approval or question card (composer empty) | Answer the card |
| `cmd-shift-m` | chat | Model picker |
| `cmd-shift-t` | chat | Thinking / effort picker |
| `cmd-shift-a` | chat | Permission mode picker |
| `cmd-shift-r` | chat | Switch chat session |
| `cmd-shift-n` | chat | New chat with the same provider and folder |
| `alt+cmd+t` | chat | Open the agent's TUI on this session in a new tab |

The command palette **New chat** opens the launcher overlay (add
`"cmd-shift-i": "mod.open:chat"` to the repo's `keys.json` if a global key is
wanted). On Linux/Windows use `Ctrl` in place of `Cmd` in the mod's bindings;
that platform pass is still to be verified by hand.
