// OpenCode profile for the shared ACP v1 adapter.
// Uses the person's installed `opencode acp` CLI and OpenCode's own login,
// settings, agents, commands, skills and sessions. No direct HTTP/API calls.

export const opencodeProfile = {
  id: "opencode",
  name: "OpenCode",
  command: "opencode",
  args: ["acp"],
  modelProvider: "opencode",
  permissionModes: [
    { id: "default", label: "Build", description: "OpenCode's default agent" },
    { id: "plan", label: "Plan", description: "Plan without making changes" },
  ],
  thinkingLevels: [],
  cost: true,
  // OpenCode's TUI validates `--session` as a full `ses_...` id; never shorten it.
  tuiArgs: (id) => ["--session", id],
  tuiSessionId: (session) => session,
  tuiCommand: (command) => [command],
  tools: true,
};
