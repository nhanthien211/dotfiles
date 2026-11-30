// Git plumbing for worktree-flow. Local machine only: every call runs here.
import { exec, readTextFile, appHome } from "herdr";

export async function git(cwd, args, timeout) {
  const r = await exec("git", args, { cwd, ...(timeout ? { timeout } : {}) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

// One shell call for many small questions (existence, kinds, manifests).
export async function sh(script, args = [], cwd) {
  const r = await exec("sh", ["-c", script, "sh", ...args], cwd ? { cwd } : {});
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

export async function exists(path) {
  return (await sh('test -e "$1"', [path])).ok;
}

// The repo a folder belongs to: the main checkout (even from inside a linked
// worktree), its name, and the folder itself. null outside git.
export async function repoOf(folder) {
  const top = await git(folder, ["rev-parse", "--show-toplevel"]);
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!top.ok || !common.ok) return null;
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  const parts = main.split("/");
  const name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  return { top: top.out, main, name, linked: main !== top.out };
}

// A branch as a folder: Herdr's rule, so paths match the New worktree dialog.
export function slug(branch) {
  const normalized = branch.normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

// Where worktrees go: the app's own setting, so New/Open/Remove worktree and
// the sidebar agree about this checkout.
export async function worktreesRoot(userHome) {
  let dir = "~/.herdr/worktrees";
  try {
    const raw = await readTextFile(`${appHome()}/settings.json`);
    const value = raw ? JSON.parse(raw)?.worktrees?.directory : null;
    if (typeof value === "string" && value.trim()) dir = value.trim();
  } catch {}
  let path = dir.replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = userHome.replace(/\\/g, "/").replace(/\/$/, "") + path.slice(1);
  if (!path.startsWith("/")) throw new Error("worktrees.directory must be an absolute path or start with ~/.");
  return path.replace(/\/+$/, "");
}

// First-level tracked folders and files at `ref`.
export async function entries(cwd, ref) {
  const dirs = await git(cwd, ["ls-tree", "-d", "--name-only", ref]);
  const all = await git(cwd, ["ls-tree", "--name-only", ref]);
  const folders = dirs.ok ? dirs.out.split("\n").filter(Boolean) : [];
  const files = (all.ok ? all.out.split("\n").filter(Boolean) : []).filter((f) => !folders.includes(f));
  return { dirs: folders, files };
}

// Folders that hold their own project manifest, looked for in one shell call.
export async function moduleDirs(cwd, dirs) {
  if (!dirs.length) return [];
  const script =
    'for d in "$@"; do ' +
    'for m in package.json pyproject.toml go.mod pubspec.yaml Cargo.toml composer.json pom.xml build.gradle build.gradle.kts; do ' +
    'if [ -e "$d/$m" ]; then printf "%s\\n" "$d"; continue 2; fi; done; ' +
    'if [ -n "$(find "$d" -maxdepth 1 -name "*.csproj" -print -quit 2>/dev/null)" ]; then printf "%s\\n" "$d"; fi; ' +
    "done";
  const r = await sh(script, dirs, cwd);
  return r.ok ? r.out.split("\n").filter(Boolean) : [];
}

// Whether the repo looks like a monorepo, and why.
export async function detectMono(cwd, files, dirs, tree = []) {
  const reasons = [];
  for (const marker of ["pnpm-workspace.yaml", "lerna.json", "nx.json", "turbo.json", "rush.json", "go.work", "WORKSPACE", "WORKSPACE.bazel"]) {
    if (files.includes(marker)) reasons.push(marker);
  }
  if (files.includes("package.json")) {
    const pkg = await git(cwd, ["show", "HEAD:package.json"]);
    try {
      if (pkg.ok && JSON.parse(pkg.out)?.workspaces) reasons.push("package.json workspaces");
    } catch {}
  }
  if (files.includes("Cargo.toml")) {
    const cargo = await git(cwd, ["show", "HEAD:Cargo.toml"]);
    if (cargo.ok && /^\s*\[workspace\]/m.test(cargo.out)) reasons.push("Cargo workspace");
  }
  const sln = files.find((f) => f.toLowerCase().endsWith(".sln"));
  if (sln) reasons.push(sln);
  // Solutions and projects at any depth: a C# repo usually keeps them under src/.
  const nested = tree.find((f) => /\.(sln|slnx)$/i.test(f));
  if (!sln && nested) reasons.push(nested);
  const projectTops = new Set(tree.filter((f) => /\.(csproj|fsproj|vbproj)$/i.test(f)).map((f) => f.split("/")[0]));
  if (projectTops.size >= 2) reasons.push(`${projectTops.size} folders with .NET projects`);
  const modules = await moduleDirs(cwd, dirs);
  if (modules.length >= 2) reasons.push(`${modules.length} folders with their own manifest`);
  return { mono: reasons.length > 0, reason: reasons[0] ?? null, moduleDirs: modules };
}

export async function branchExists(main, branch) {
  return (await git(main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).ok;
}

// Existing refs for the suggestions: recent local branches, remote branches and
// tags, each with a relative date for the right-hand column.
export async function refs(cwd) {
  const parse = (result) =>
    result.ok
      ? result.out
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const at = line.indexOf("\t");
            return at < 0 ? { name: line, when: "" } : { name: line.slice(0, at), when: line.slice(at + 1) };
          })
      : [];
  const heads = await git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%09%(committerdate:relative)", "refs/heads"]);
  const remotes = await git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%09%(committerdate:relative)", "refs/remotes"]);
  const tags = await git(cwd, ["for-each-ref", "--sort=-creatordate", "--format=%(refname:short)%09%(creatordate:relative)", "refs/tags"]);
  return {
    local: parse(heads),
    // "origin" and "origin/HEAD" are aliases, not branches to start from.
    remote: parse(remotes).filter((r) => r.name.includes("/") && !r.name.endsWith("/HEAD")),
    tags: parse(tags),
  };
}

export async function validBranch(cwd, branch) {
  const r = await git(cwd, ["check-ref-format", "--branch", branch]);
  return { ok: r.ok, err: r.err || "Not a valid branch name." };
}

// `git worktree add --no-checkout`, sparse patterns, then the checkout. Any
// failure after the add removes the half-built checkout again.
export async function createWorktree({ top, main, dest, branch, base, sparse }) {
  const parent = dest.slice(0, dest.lastIndexOf("/"));
  await exec("mkdir", ["-p", parent]);
  const existing = await branchExists(main, branch);
  const add = existing
    ? ["worktree", "add", "--no-checkout", dest, branch]
    : ["worktree", "add", "--no-checkout", "-b", branch, dest, base || "HEAD"];
  const added = await git(top, add, 600_000);
  if (!added.ok) throw new Error(added.err || "git worktree add failed.");
  try {
    if (sparse.length) {
      const pattern = await git(dest, ["sparse-checkout", "set", "--cone", ...sparse], 600_000);
      if (!pattern.ok) throw new Error(pattern.err || "git sparse-checkout failed.");
    }
    const checkout = await git(dest, ["checkout"], 600_000);
    if (!checkout.ok) throw new Error(checkout.err || "git checkout failed.");
  } catch (error) {
    await removeWorktree(main, dest);
    throw error;
  }
  return dest;
}

// Agent docs live once in the main checkout: every new worktree gets the root
// opencode-docs folder as a symlink, whether or not the sparse checkout picked
// it. A real folder from the checkout is replaced, so docs never fork.
export async function linkDocs(main, dest) {
  const src = `${main}/opencode-docs`;
  if (!(await exists(src))) return false;
  const dst = `${dest}/opencode-docs`;
  await sh('rm -rf "$1"', [dst]);
  const link = await exec("ln", ["-s", src, dst]);
  if (link.code !== 0) throw new Error((link.stderr || link.stdout || "ln failed").trim());
  return true;
}

export async function removeWorktree(main, dest) {
  await git(main, ["worktree", "remove", "--force", dest], 600_000);
  await git(main, ["worktree", "prune"]);
}

// Is the main checkout's working lockfile the same file the new branch will
// get? Decides whether sharing node_modules is safe.
export async function lockState(main, ref, folder = "") {
  const prefix = folder ? `${folder}/` : "";
  for (const name of ["yarn.lock", "package-lock.json", "pnpm-lock.yaml", "bun.lock", "bun.lockb"]) {
    const file = `${prefix}${name}`;
    const working = await git(main, ["hash-object", "--", file]);
    if (!working.ok) continue; // not in the main working tree
    const at = await git(main, ["rev-parse", `${ref}:${file}`]);
    if (!at.ok) return { file: name, same: false };
    return { file: name, same: working.out === at.out };
  }
  return null;
}
