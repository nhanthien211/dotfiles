// omp (oh-my-pi) profile for the shared ACP v1 adapter.
// Uses the person's installed `omp acp` CLI and omp's own login, settings,
// agents, commands, skills and sessions. No direct HTTP/API calls.

export const ompProfile = {
  id: "omp",
  name: "omp",
  command: "omp",
  args: ["acp"],
  modelProvider: "omp",
  permissionModes: [
    { id: "default", label: "Default", description: "Ask before edits and commands" },
    { id: "plan", label: "Plan", description: "Plan only, then propose" },
  ],
  thinkingLevels: [],
  cost: true,
  tuiArgs: (id) => ["--resume", id],
  // omp resumes by session id (the part after the file's timestamp) or path.
  tuiSessionId: (session) =>
    session && session.includes("_") ? session.replace(/^.*_/, "").replace(/\.jsonl$/, "") : session,
  tuiCommand: (command) => [command],
  tools: true,
};
