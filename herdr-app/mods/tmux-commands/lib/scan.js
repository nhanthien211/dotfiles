// Project discovery for tmux-commands: find the repository at or above the
// focused terminal, list every package.json and C# project inside it, and turn
// their scripts into runnable commands. C# solutions own their member projects:
// one module per solution (build/test the solution, run/watch its runnable
// members), with only projects not referenced by any solution standing alone.
// Used by main.js; split out so the view code stays about the sidebar.
//
// Cross-platform notes:
// - repository files come from `git ls-files` (POSIX and Windows Git), so
//   .gitignore does the pruning and nested submodules are included when the
//   installed Git supports --recurse-submodules.
// - a folder outside Git is scanned by `find` (macOS/Linux/remote) or
//   PowerShell (local Windows). Both get a depth limit and skip generated
//   folders such as node_modules, bin and obj.
// - paths are normalized to "/" for matching and display, and turned back into
//   native separators only when the local platform needs it.

import { exec, focused, home, panes, readTextFile, spaces, window as appWindow } from "herdr";

const MAX_FILES = 3000;
const MAX_CANDIDATE_DIRS = 120;
const MAX_MODULES = 80;
const MAX_COMMANDS = 80;
const MAX_CS_PROJECTS = 20;
const MAX_SOLUTIONS = 8;

const LOCKFILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

// Generated trees that never hold a project the person wants to run.
const SKIP = new Set([
  "node_modules",
  ".git",
  "bin",
  "obj",
  ".venv",
  "venv",
  "vendor",
  "target",
  "dist",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".vs",
]);

const norm = (p) => String(p ?? "").replace(/\\/g, "/");
const stripSlash = (p) => {
  const n = norm(p);
  return n === "/" ? n : n.replace(/\/+$/, "");
};
const baseName = (p) => {
  const n = stripSlash(p);
  const parts = n.split("/");
  return parts[parts.length - 1] || n;
};
const stem = (p) => baseName(p).replace(/\.[^.]+$/, "");
const dirOf = (rel) => {
  const n = norm(rel);
  const i = n.lastIndexOf("/");
  return i === -1 ? "" : n.slice(0, i);
};

const isWindows = () => {
  const platform = appWindow()?.platform;
  if (platform) return platform === "windows";
  return /^[A-Za-z]:[\\/]/.test(home());
};

function nativePath(p, on) {
  const n = norm(p);
  // Remote machines are almost always POSIX; only the local Windows app needs
  // backslashes, and only for paths on this computer.
  return !on && isWindows() ? n.replace(/\//g, "\\") : n;
}

function join(root, rel, on) {
  const r = stripSlash(root);
  const p = norm(rel).replace(/^\/+/, "");
  if (!p) return nativePath(r, on);
  return nativePath(r === "/" ? `${r}${p}` : `${r}/${p}`, on);
}

function relOf(root, path) {
  const r = stripSlash(root);
  const p = norm(path);
  const rl = r.toLowerCase();
  const pl = p.toLowerCase();
  if (pl === rl) return "";
  if (rl === "/" && pl.startsWith("/")) return p.slice(1);
  if (pl.startsWith(`${rl}/`)) return p.slice(r.length + 1);
  return p.replace(/^\.\/+/, "").replace(/^\/+/, "");
}

function excluded(rel) {
  return norm(rel).split("/").some((part) => SKIP.has(part));
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** The focused terminal's live folder and machine, or the active space's. */
export function where() {
  const f = focused();
  const active = spaces().find((s) => s.active);
  let pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  if (pane && !pane.terminal) {
    pane = panes().find((p) => p.tab === pane.tab && p.terminal && p.cwd) ?? null;
  }
  const on =
    f?.pane === null
      ? f?.terminal?.includes("/")
        ? f.terminal.split("/")[0]
        : null
      : active?.machine ?? null;
  return { cwd: pane?.cwd ?? f?.cwd ?? active?.folder ?? null, on: on ?? null };
}

/** A folder broad enough that a recursive scan should be opt-in (home, an
 *  ancestor of home, or a drive root). */
export function isBroadFolder(path) {
  const p = stripSlash(path).toLowerCase();
  if (!p) return true;
  if (p === "/" || /^[a-z]:$/.test(p)) return true;
  const h = stripSlash(home()).toLowerCase();
  return p === h || h.startsWith(`${p}/`);
}

/** The repository root containing `cwd`, or null. */
export async function findRepo(cwd, on) {
  if (!cwd) return null;
  try {
    const r = await exec("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      timeout: 5000,
      ...(on ? { on } : {}),
    });
    if (r.code !== 0) return null;
    const root = r.stdout.trim();
    return root || null;
  } catch {
    return null;
  }
}

async function gitFiles(root, on) {
  const options = { cwd: root, timeout: 20000, ...(on ? { on } : {}) };
  const list = async (args) => {
    try {
      const r = await exec("git", args, options);
      return r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
    } catch {
      return [];
    }
  };

  const [tracked, untracked] = await Promise.all([
    list(["ls-files", "-z", "--cached", "--recurse-submodules"]),
    list(["ls-files", "-z", "--others", "--exclude-standard"]),
  ]);
  // Older Git, or a submodule that cannot be entered, falls back to the
  // superproject's own index. The repository itself is still scanned.
  const cached = tracked.length ? [] : await list(["ls-files", "-z", "--cached"]);
  // Keep only project and lock files before the cap: a large repository's
  // ordinary source paths would otherwise fill it before later modules appear.
  return [...new Set([...tracked, ...cached, ...untracked])]
    .filter((rel) => {
      const base = norm(rel).split("/").pop();
      return (
        base === "package.json" ||
        /\.(csproj|sln|slnx)$/i.test(base) ||
        LOCKFILES.has(base)
      );
    })
    .filter((rel) => !excluded(rel))
    .slice(0, MAX_FILES);
}

async function findFiles(root, on, depth) {
  if (!on && isWindows()) return powershellFiles(root, depth);

  const args = [
    root,
    "-maxdepth",
    String(depth),
    "-type",
    "d",
    "(",
    "-name",
    "node_modules",
    "-o",
    "-name",
    ".git",
    "-o",
    "-name",
    "bin",
    "-o",
    "-name",
    "obj",
    "-o",
    "-name",
    ".venv",
    "-o",
    "-name",
    "venv",
    "-o",
    "-name",
    "vendor",
    "-o",
    "-name",
    "target",
    "-o",
    "-name",
    "dist",
    "-o",
    "-name",
    "coverage",
    "-o",
    "-name",
    ".next",
    "-o",
    "-name",
    ".nuxt",
    "-o",
    "-name",
    ".turbo",
    "-o",
    "-name",
    ".cache",
    "-o",
    "-name",
    ".vs",
    ")",
    "-prune",
    "-o",
    "-type",
    "f",
    "(",
    "-name",
    "package.json",
    "-o",
    "-name",
    "*.csproj",
    "-o",
    "-name",
    "*.sln",
    "-o",
    "-name",
    "*.slnx",
    "-o",
    "-name",
    "pnpm-lock.yaml",
    "-o",
    "-name",
    "yarn.lock",
    "-o",
    "-name",
    "bun.lock",
    "-o",
    "-name",
    "bun.lockb",
    "-o",
    "-name",
    "package-lock.json",
    ")",
    "-print0",
  ];

  try {
    const r = await exec("find", args, {
      timeout: 20000,
      ...(on ? { on } : {}),
    });
    return r.stdout.split("\0").filter(Boolean).slice(0, MAX_FILES);
  } catch {
    return [];
  }
}

async function powershellFiles(root, depth) {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$root = ${psQuote(root)}
Get-ChildItem -LiteralPath $root -Recurse -Depth ${depth} -Force -File -ErrorAction SilentlyContinue |
  Where-Object {
    $_.FullName -notmatch '[\\\\/](node_modules|\\.git|bin|obj|\\.venv|venv|vendor|target|dist|coverage|\\.next|\\.nuxt|\\.turbo|\\.cache|\\.vs)[\\\\/]' -and
    ($_.Name -eq 'package.json' -or $_.Extension -in '.csproj','.sln','.slnx' -or $_.Name -in @('pnpm-lock.yaml','yarn.lock','bun.lock','bun.lockb','package-lock.json'))
  } |
  Select-Object -First ${MAX_FILES} -ExpandProperty FullName`;
  for (const exe of ["powershell.exe", "pwsh"]) {
    try {
      const r = await exec(exe, ["-NoProfile", "-NonInteractive", "-Command", script], {
        timeout: 20000,
      });
      if (r.code === 0) return r.stdout.split(/\r?\n/).filter(Boolean);
    } catch {
      // Try the other PowerShell name.
    }
  }
  return [];
}

// A `Project(...) = "Name", "path", "{guid}"` line in a .sln file.
const SLN_PROJECT =
  /^\s*Project\s*\([^)]*\)\s*=\s*"(?:[^"\\]|\\.)*"\s*,\s*"((?:[^"\\]|\\.)*)"\s*(?:,\s*"(?:[^"\\]|\\.)*")?\s*$/;

function slnMembers(text) {
  const out = [];
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  for (const line of src.split(/\r?\n/)) {
    const m = SLN_PROJECT.exec(line);
    if (!m) continue;
    // Backslashes are Windows path separators here, not general escapes.
    const p = norm(m[1].replace(/\\"/g, '"'));
    if (/\.csproj$/i.test(p)) out.push(p);
  }
  return out;
}

function decodeXml(s) {
  return String(s)
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function slnxMembers(text) {
  const out = [];
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const tag = /<Project\b[^>]*>/gi;
  let m;
  while ((m = tag.exec(src))) {
    const attr = /\bPath\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
    if (!attr) continue;
    const p = norm(decodeXml(attr[1] ?? attr[2] ?? ""));
    if (/\.csproj$/i.test(p)) out.push(p);
  }
  return out;
}

/** Resolve a solution-relative path, or null if it climbs above the repo root. */
function resolveRel(baseDir, path) {
  const stack = norm(baseDir).split("/").filter((part) => part && part !== ".");
  for (const part of norm(path).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!stack.length) return null;
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join("/");
}

function classifyProject(rel, text) {
  const name = stem(rel);
  const testName = /\btests?\b/i.test(name);
  const web = /Microsoft\.NET\.Sdk\.Web/i.test(text);
  return {
    name,
    exe: /<OutputType>\s*(Exe|WinExe)\s*</i.test(text) || web,
    web,
    test:
      /<IsTestProject>\s*true\s*</i.test(text) ||
      /Microsoft\.NET\.Test\.Sdk/i.test(text) ||
      /\b(xunit|nunit|mstest)\b/i.test(text) ||
      testName,
  };
}

// Read the capped solution and project files once, then attach projects to the
// first solution (in path order) that references them.
async function planCs(root, on, groups) {
  const slnRels = [];
  const projRels = [];
  for (const group of groups.values()) {
    slnRels.push(...group.slns);
    projRels.push(...group.csprojs);
  }
  slnRels.sort((a, b) => a.localeCompare(b));
  projRels.sort((a, b) => a.localeCompare(b));

  // Sparse checkouts can list files in the index that are not in the working
  // tree; skip unreadable files so only real solutions and projects are offered.
  const solutions = [];
  for (const rel of slnRels.slice(0, MAX_SOLUTIONS)) {
    const text = await readTextFile(join(root, rel, on), { on }).catch(() => null);
    if (text == null) continue;
    const baseDir = dirOf(rel);
    const raw = /\.slnx$/i.test(rel) ? slnxMembers(text) : slnMembers(text);
    const refs = new Set();
    for (const p of raw) {
      const resolved = resolveRel(baseDir, p);
      if (resolved != null) refs.add(resolved.toLowerCase());
    }
    solutions.push({
      rel,
      abs: join(root, rel, on),
      name: stem(rel),
      dir: baseDir,
      refs,
      members: [],
    });
  }

  const projects = [];
  for (const rel of projRels.slice(0, MAX_CS_PROJECTS)) {
    const text = await readTextFile(join(root, rel, on), { on }).catch(() => null);
    if (text == null) continue;
    projects.push({
      rel,
      abs: join(root, rel, on),
      dir: dirOf(rel),
      ...classifyProject(rel, text),
      owner: -1,
    });
  }
  const byRel = new Map(projects.map((p, i) => [p.rel.toLowerCase(), i]));

  for (let s = 0; s < solutions.length; s++) {
    const sln = solutions[s];
    for (const ref of sln.refs) {
      const idx = byRel.get(ref);
      if (idx == null) continue;
      const project = projects[idx];
      if (project.owner !== -1) continue;
      project.owner = s;
      sln.members.push(project);
    }
    sln.members.sort((a, b) => a.rel.localeCompare(b.rel));
  }

  const byDir = new Map();
  const entry = (dir) => {
    let e = byDir.get(dir);
    if (!e) {
      e = { solutions: [], standalone: [] };
      byDir.set(dir, e);
    }
    return e;
  };
  for (const sln of solutions) entry(sln.dir).solutions.push(sln);
  for (const project of projects) {
    if (project.owner === -1) entry(project.dir).standalone.push(project);
  }
  return { manySolutions: solutions.length > 1, byDir };
}

/**
 * Scans one root. `kind` "repo" uses Git's index (respecting .gitignore and
 * submodules); "folder" walks the tree with find/PowerShell. `prefer` is the
 * focused folder: it keeps that module in the candidate list even when a large
 * repository has more modules than the cap.
 */
export async function scanProjects(root, on, kind, depth = 5, prefer = null) {
  const files = kind === "repo" ? await gitFiles(root, on) : await findFiles(root, on, depth);

  const groups = new Map();
  for (const raw of files) {
    const rel = relOf(root, raw);
    if (!rel || excluded(rel)) continue;
    const base = rel.split("/").pop();
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const isPackage = base === "package.json";
    const isProject = /\.csproj$/i.test(base);
    const isSolution = /\.slnx?$/i.test(base);
    const isLock = LOCKFILES.has(base);
    if (!isPackage && !isProject && !isSolution && !isLock) continue;

    let group = groups.get(dir);
    if (!group) {
      group = { packages: [], csprojs: [], slns: [], locks: new Set() };
      groups.set(dir, group);
    }
    if (isPackage) group.packages.push(rel);
    else if (isProject) group.csprojs.push(rel);
    else if (isSolution) group.slns.push(rel);
    else group.locks.add(base);
  }

  const all = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  let dirs = all.slice(0, MAX_CANDIDATE_DIRS);
  let preferDir = null;

  if (prefer) {
    const relPrefer = relOf(root, prefer);
    preferDir = all
      .filter((dir) => dir === "" || relPrefer === dir || relPrefer.startsWith(`${dir}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (preferDir != null && !dirs.includes(preferDir)) {
      dirs = [preferDir, ...dirs.slice(0, MAX_CANDIDATE_DIRS - 1)];
    } else if (preferDir != null) {
      dirs = [preferDir, ...dirs.filter((dir) => dir !== preferDir)];
    }
  }

  const plan = await planCs(root, on, groups);

  // Solution folders are few (MAX_SOLUTIONS) and hold the repository's C#
  // commands, so keep them ahead of the ordinary candidate cap.
  const solDirs = [...plan.byDir.keys()]
    .filter((dir) => plan.byDir.get(dir).solutions.length > 0)
    .sort((a, b) => a.localeCompare(b));
  if (solDirs.length) {
    const lead = preferDir != null && !solDirs.includes(preferDir) ? [preferDir] : [];
    const rest = dirs.filter((dir) => !lead.includes(dir) && !solDirs.includes(dir));
    dirs = [...lead, ...solDirs, ...rest].slice(0, Math.max(MAX_CANDIDATE_DIRS, MAX_SOLUTIONS));
  }

  const modules = [];
  for (const dir of dirs) {
    const module = await buildModule(root, on, dir, groups.get(dir), plan);
    if (module) modules.push(module);
    if (modules.length >= MAX_MODULES) break;
  }
  return modules;
}

async function buildModule(root, on, dir, group, plan) {
  const commands = [];
  let pm = "npm";

  for (const rel of group.packages.slice(0, 4)) {
    const text = await readTextFile(join(root, rel, on), { on }).catch(() => null);
    if (!text) continue;
    let pkg;
    try {
      pkg = JSON.parse(text);
    } catch {
      continue;
    }
    const scripts = Object.entries(pkg.scripts ?? {}).filter(([, body]) => typeof body === "string");
    if (!scripts.length) continue;
    const manager = pickPm(pkg, group.locks);
    if (commands.length === 0) pm = manager;
    for (const [name, body] of scripts.slice(0, MAX_COMMANDS)) {
      if (commands.some((c) => c.name === name)) continue;
      commands.push({
        name,
        argv: commandFor(manager, name),
        kind: "js",
        detail: body,
      });
    }
  }

  const cs = plan?.byDir.get(dir);
  if (cs) {
    const manySolutions = plan.manySolutions;
    const push = (cmd) => {
      if (commands.some((c) => c.name === cmd.name)) return;
      commands.push(cmd);
    };
    for (const sln of cs.solutions) {
      for (const cmd of csSolutionCommands(sln, manySolutions)) push(cmd);
    }
    if (cs.standalone.length) {
      const forceSuffix = cs.solutions.length > 0;
      for (const cmd of csStandaloneCommands(cs.standalone, forceSuffix)) push(cmd);
    }
  }

  if (!commands.length) return null;
  return {
    root: join(root, dir, on),
    rel: dir,
    label: dir || baseName(root),
    on: on ?? null,
    pm,
    commands: commands.slice(0, MAX_COMMANDS),
  };
}

function pickPm(pkg, locks) {
  const declared = /^(npm|pnpm|yarn|bun)@/i.exec(String(pkg.packageManager ?? ""))?.[1];
  if (declared) return declared.toLowerCase();
  if (locks.has("bun.lock") || locks.has("bun.lockb")) return "bun";
  if (locks.has("pnpm-lock.yaml")) return "pnpm";
  if (locks.has("yarn.lock")) return "yarn";
  return "npm";
}

function commandFor(pm, name) {
  return pm === "yarn" ? ["yarn", "run", name] : [pm, "run", name];
}

function csSolutionCommands(sln, manySolutions) {
  const suffix = manySolutions ? ` ${sln.name}` : "";
  const out = [
    {
      name: `dotnet build${suffix}`,
      argv: ["dotnet", "build", sln.abs],
      kind: "cs",
      detail: sln.rel,
    },
    {
      name: `dotnet test${suffix}`,
      argv: ["dotnet", "test", sln.abs],
      kind: "cs",
      detail: sln.rel,
    },
  ];
  const runnables = sln.members.filter((p) => p.exe || p.web);
  const needSuffix = runnables.length > 1 || manySolutions;
  for (const project of runnables) {
    const s = needSuffix ? ` ${project.name}` : "";
    if (project.exe) {
      out.push({
        name: `dotnet run${s}`,
        argv: ["dotnet", "run", "--project", project.abs],
        kind: "cs",
        detail: project.rel,
      });
    }
    if (project.web) {
      out.push({
        name: `dotnet watch${s}`,
        argv: ["dotnet", "watch", "--project", project.abs, "run"],
        kind: "cs",
        detail: project.rel,
      });
    }
  }
  return out;
}

function csStandaloneCommands(projects, forceSuffix = false) {
  const needSuffix = projects.length > 1 || forceSuffix;
  const out = [];
  for (const project of projects) {
    const suffix = needSuffix ? ` ${project.name}` : "";
    out.push({
      name: `dotnet build${suffix}`,
      argv: ["dotnet", "build", project.abs],
      kind: "cs",
      detail: project.rel,
    });
    if (project.exe) {
      out.push({
        name: `dotnet run${suffix}`,
        argv: ["dotnet", "run", "--project", project.abs],
        kind: "cs",
        detail: project.rel,
      });
    }
    if (project.web) {
      out.push({
        name: `dotnet watch${suffix}`,
        argv: ["dotnet", "watch", "--project", project.abs, "run"],
        kind: "cs",
        detail: project.rel,
      });
    }
    if (project.test) {
      out.push({
        name: `dotnet test${suffix}`,
        argv: ["dotnet", "test", project.abs],
        kind: "cs",
        detail: project.rel,
      });
    }
  }
  return out;
}

/** The command as it would be typed, for tooltips. */
export function commandLine(cmd) {
  return (cmd?.argv ?? [])
    .map((arg) => {
      const s = String(arg);
      return /[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
    })
    .join(" ");
}
