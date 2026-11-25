// Web apps: one module per top-level folder that is a JS web project, so the
// folder step offers e.g. "Frontend (frontend)" instead of raw folders.
import { jsApps, isWeb } from "./js-apps.js";

export default {
  id: "web",
  title: "Web",
  match: ({ tree }) => (tree ?? []).some((f) => /(^|\/)package\.json$/.test(f)),
  modules: async (ctx) =>
    (await jsApps(ctx))
      .filter(isWeb)
      .map((app) => ({ id: `web:${app.folder}`, title: app.folder, kind: "web", profile: "web", folders: [app.folder], shareRoots: [app.dir ?? app.folder] })),
  items: [],
};
