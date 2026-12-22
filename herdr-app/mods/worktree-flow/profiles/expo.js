// Expo / React Native: one module per top-level folder that is an Expo app, and
// the cheap way to reuse its git-ignored pieces. Delete this file and its line
// in profiles/index.js to drop it.
import { jsApps, isExpo } from "./js-apps.js";
export default {
  id: "expo",
  title: "Expo / React Native",
  match: ({ files, pkg }) =>
    files.includes("app.json") ||
    files.includes("app.config.js") ||
    files.includes("app.config.ts") ||
    Boolean(pkg?.dependencies?.expo || pkg?.devDependencies?.expo),
  modules: async (ctx) =>
    (await jsApps(ctx))
      .filter(isExpo)
      .map((app) => ({ id: `expo:${app.folder}`, title: app.folder, kind: "expo", profile: "expo", folders: [app.folder], shareRoots: [app.dir ?? app.folder] })),
  items: [
    { path: ".env", how: "copy", note: "secrets: copied, so edits stay in this worktree" },
    { path: ".env.local", how: "copy" },
    {
      path: "node_modules",
      how: "link",
      guard: "lockfile",
      note: "shares installed deps; skipped when the lockfile differs from the main checkout",
    },
    { path: "ios", how: "link", guard: "managed-native", note: "shares a committed prebuild; skipped when it is generated, because a link flips Expo to the bare workflow" },
    { path: "android", how: "link", guard: "managed-native", note: "shares a committed prebuild; skipped when it is generated, because a link flips Expo to the bare workflow" },
    { path: "firebase", how: "link", note: "app config and rules shared with the main checkout" },
    { path: "certs", how: "link", note: "signing material shared with the main checkout" },
    { path: "opencode-docs", how: "link", note: "agent docs shared with the main checkout" },
    { path: "AGENTS.md", how: "link", note: "agent instructions shared with the main checkout" },
    { path: "yarn.lock", how: "skip", note: "the branch keeps its own lockfile" },
    { path: "package-lock.json", how: "skip" },
    { path: "pnpm-lock.yaml", how: "skip" },
  ],
};
