# Licences and credits

This mod is original work written for this dotfiles repo, with protocol and
UI ideas adapted from the community projects below. No provider API keys or
private endpoints are used; every provider talks only to its installed CLI.

- **herdr-chat** by ChmaraX (MIT): host/process/provider architecture, protocol
  research, tool/diff/status mapping and UI behaviour conventions. Portions of
  `host/util.js`, `host/providers/acp.js`, `host/providers/pi.js`,
  `host/providers/claude.js`, `host/providers/codex.js` are adapted from its
  `host/` sources. <https://github.com/ChmaraX/herdr-chat>
- **herdr-threads** by Hon-Lu (Apache-2.0): Agent Chat reading-column layout,
  file mentions, disclosure and sub-agent-report ideas. Icons from Lucide
  (ISC). <https://github.com/Hon-Lu/herdr-threads>
- **herdr-md** by ryanthedev (MIT): the installed document viewer and its
  native markdown/code-card visual language. <https://github.com/ryanthedev/herdr-md>
- Icons in `icons/` are from Lucide (ISC) via herdr-chat/herdr-threads; provider
  marks are from Herdr's program icon table.

- **highlight.js 11.11.1** (BSD-3-Clause): bundled in `host/vendor/highlight.mjs`
  for server-side syntax highlighting; licence text in
  `host/vendor/highlight.LICENSE`. <https://github.com/highlightjs/highlight.js>
