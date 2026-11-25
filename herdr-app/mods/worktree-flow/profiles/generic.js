// Local files every project tends to need. Always offered, no project
// knowledge, so this file can stay when a project profile is dropped.
export default {
  id: "generic",
  title: "Local files",
  items: [
    { path: ".env", how: "copy", note: "secrets: copied, so edits stay in this worktree" },
    { path: ".env.local", how: "copy" },
    { path: ".env.development", how: "copy" },
    { path: ".env.development.local", how: "copy" },
    { path: "local.settings.json", how: "copy", note: "Azure Functions secrets: copied" },
  ],
};
