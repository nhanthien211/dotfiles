// .NET scope rules for worktree-flow: which solutions exist, which folders
// they span, and which folders a selection still needs. Delete this file
// together with profiles/dotnet.js to drop the .NET behaviour.

import { git } from "../lib/flow.js";

const PROJECT = /\.(csproj|fsproj|vbproj|esproj|sqlproj)$/i;
const SOLUTION = /\.(sln|slnx)$/i;

const norm = (path) => path.replace(/\\/g, "/").replace(/^\.\//, "");
const topOf = (path) => norm(path).split("/")[0];

// `base/rel` without "." or ".."; ProjectReference paths are relative.
function join(base, rel) {
  const out = [];
  for (const part of `${base}/${norm(rel)}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

async function filesAt(top, ref, folder) {
  const args = ["ls-tree", "-r", "--name-only", ref];
  if (folder) args.push("--", folder);
  const r = await git(top, args);
  return r.ok ? r.out.split("\n").filter(Boolean) : [];
}

// A .sln lists project paths; a .slnx lists them as XML. Old .sln files can be
// UTF-16: git hands back NULs, so drop them before matching (paths are ASCII).
function projectsIn(text, file) {
  const clean = text.includes("\u0000") ? text.replace(/\u0000/g, "") : text;
  const out = [];
  if (/\.slnx$/i.test(file)) {
    for (const m of clean.matchAll(/<Project\b[^>]*\bPath\s*=\s*"([^"]+)"/gi)) out.push(m[1]);
    return out;
  }
  for (const line of clean.split(/\r?\n/)) {
    const m = line.match(/^Project\("[^"]*"\)\s*=\s*"[^"]*"\s*,\s*"([^"]+)"/);
    if (m && PROJECT.test(norm(m[1]))) out.push(m[1]);
  }
  return out;
}

async function readAt(top, ref, file) {
  const r = await git(top, ["show", `${ref}:${file}`]);
  return r.ok ? r.out : "";
}

// Modules: one per solution, with the first-level folders its projects live in
// (even a solution inside a single folder is worth ticking by name). A repo with
// projects but no solution groups them by folder.
export async function solutionModules({ top, ref, dirs, tree }) {
  const modules = [];
  for (const file of (await filesAt(top, ref)).filter((f) => SOLUTION.test(f))) {
    // A solution lists its projects relative to its own folder, not the repo root.
    const at = norm(file).split("/").slice(0, -1).join("/");
    const projects = projectsIn(await readAt(top, ref, file), file).map((project) => join(at, project));
    const folders = [...new Set(projects.map(topOf))].filter((d) => dirs.includes(d));
    if (!folders.length) continue;
    const base = file.split("/").pop().replace(SOLUTION, "");
    // Sharing looks at the project folders, where local.settings.json lives,
    // not just the top-level folders sparse checkout needs.
    const shareRoots = [...new Set([at, ...projects.map((project) => project.split("/").slice(0, -1).join("/"))])].filter(Boolean);
    modules.push({ id: file, title: folders.length === 1 ? folders[0] : base, kind: "dotnet", profile: "dotnet", folders, shareRoots });
  }
  if (!modules.length) {
    const tops = new Set(
      (tree ?? []).filter((f) => /\.(csproj|fsproj|vbproj)$/i.test(f)).map((f) => f.split("/")[0]),
    );
    for (const dir of dirs) {
      if (tops.has(dir)) modules.push({ id: `dotnet:${dir}`, title: dir, kind: "dotnet", profile: "dotnet", folders: [dir], shareRoots: [dir] });
    }
  }
  return modules;
}

// Needs: folders the current selection still depends on, following
// ProjectReference from selected folders (transitively) and the solutions
// inside them.
export async function dotnetNeeds({ top, ref, dirs, selected }) {
  const missing = new Map();
  const queue = [...selected];
  const seen = new Set();
  const need = (path, why) => {
    const folder = topOf(path);
    if (!folder || !dirs.includes(folder)) return;
    if (selected.includes(folder) || missing.has(folder)) return;
    missing.set(folder, why);
    queue.push(folder);
  };

  // Solutions whose projects can reach a selected folder: one inside it, or a
  // solution at the repo root (which spans folders and is never "inside" one).
  const solutions = (await filesAt(top, ref)).filter(
    (f) => SOLUTION.test(f) && (selected.includes(topOf(f)) || !f.includes("/")),
  );
  for (const file of solutions) {
    const at = norm(file).split("/").slice(0, -1).join("/");
    for (const project of projectsIn(await readAt(top, ref, file), file)) {
      need(join(at, project), `listed in ${file}`);
    }
  }

  while (queue.length) {
    const folder = queue.shift();
    if (seen.has(folder)) continue;
    seen.add(folder);
    for (const file of (await filesAt(top, ref, folder)).filter((f) => PROJECT.test(f))) {
      const text = await readAt(top, ref, file);
      const at = norm(file).split("/").slice(0, -1).join("/");
      for (const m of text.matchAll(/<ProjectReference\b[^>]*\bInclude\s*=\s*"([^"]+)"/gi)) {
        need(join(at, m[1]), `used by ${file}`);
      }
    }
  }

  return [...missing].map(([path, why]) => ({ path, why }));
}
