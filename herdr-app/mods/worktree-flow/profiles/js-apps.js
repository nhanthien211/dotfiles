// JS apps under a top-level folder, read from the ref the new worktree will
// hold. A folder with its own package.json is classified by that package only
// (a scripts project with an unrelated app nested inside is not an app module);
// a folder whose app lives deeper (Frontend/Presentation) is classified by the
// nested packages.
import { git } from "../lib/flow.js";

const APP_FILES = ["app.json", "eas.json", "app.config.js", "app.config.ts", "app.config.mjs"];
const WEB = ["next", "nuxt", "@sveltejs/kit", "astro", "gatsby", "react-scripts", "vite", "@angular/core", "vue", "remix"];

export async function jsApps({ top, ref, dirs, tree }) {
  const paths = tree ?? [];
  const byFolder = new Map();

  for (const path of paths.filter((p) => p.endsWith("/package.json"))) {
    const folder = path.split("/")[0];
    if (!dirs.includes(folder)) continue;
    const shown = await git(top, ["show", `${ref}:${path}`]);
    let pkg = null;
    try {
      if (shown.ok) pkg = JSON.parse(shown.out);
    } catch {}
    const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
    const dir = path.slice(0, -"/package.json".length);
    const entry = byFolder.get(folder) ?? { folder, root: null, nested: [], packages: [], hasApp: false, dir: folder };
    if (path === `${folder}/package.json`) {
      entry.root = deps;
      entry.dir = folder;
    } else {
      entry.nested.push(deps);
      if (!entry.root && entry.dir === folder) entry.dir = dir;
    }
    byFolder.set(folder, entry);
  }

  for (const path of paths) {
    const parts = path.split("/");
    if (parts.length < 2 || !APP_FILES.includes(parts.at(-1))) continue;
    if (!dirs.includes(parts[0])) continue;
    const entry = byFolder.get(parts[0]) ?? { folder: parts[0], root: null, nested: [], hasApp: false };
    entry.hasApp = true;
    byFolder.set(parts[0], entry);
  }

  return [...byFolder.values()].map((entry) => ({
    folder: entry.folder,
    dir: entry.dir,
    hasApp: entry.hasApp,
    deps: entry.root ?? Object.assign({}, ...entry.nested),
  }));
}

export const isExpo = (app) => app.hasApp || Boolean(app.deps?.expo);
export const isWeb = (app) => !isExpo(app) && WEB.some((key) => Boolean(app.deps?.[key]));
