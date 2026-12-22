// Sharing files and folders from the main checkout into a new one.
// Deliberately knows nothing about Expo or .NET: it runs the plan it is given.
import { exec } from "herdr";
import { sh } from "./flow.js";

// Is the path git-ignored in the main checkout? Generated native folders are,
// committed bare-workflow ones are not. Checked at the main checkout because
// `git check-ignore` refuses paths through a symlink ("beyond a symbolic link").
async function ignored(main, path) {
  const r = await exec("git", ["-C", main, "check-ignore", "-q", path]);
  return r.code === 0;
}

// What each candidate path is in the main checkout: "d" or "f". Missing ones
// are left out, so a profile can list files most repos don't have.
async function kinds(paths, cwd) {
  const out = {};
  if (!paths.length) return out;
  const script = 'for p in "$@"; do if [ -d "$p" ]; then printf "d\\t%s\\n" "$p"; elif [ -e "$p" ]; then printf "f\\t%s\\n" "$p"; fi; done';
  const r = await sh(script, paths, cwd);
  for (const line of r.out.split("\n")) {
    const at = line.indexOf("\t");
    if (at > 0) out[line.slice(at + 1)] = line.slice(0, at);
  }
  return out;
}

// The share plan for this repo: deduped by path, only what exists, with the
// lockfile guard applied. `lock` is flow.lockState's answer (or null).
export async function resolve(items, main, lock) {
  const seen = new Set();
  const wanted = [];
  for (const item of items) {
    if (!item || seen.has(item.path)) continue;
    seen.add(item.path);
    wanted.push(item);
  }
  const found = await kinds(wanted.map((i) => i.path), main);
  const out = [];
  for (const item of wanted) {
    const kind = found[item.path];
    if (!kind) continue;
    let how = item.how ?? (kind === "d" ? "link" : "copy");
    let note = item.note ?? "";
    const lockfile = item.lock ?? lock;
    if (item.guard === "lockfile" && lockfile && !lockfile.same) {
      how = "skip";
      note = `${lockfile.file} differs from the main checkout, so its dependencies may not match`;
    }
    // A generated native folder is the managed workflow's prebuild output.
    // Linking it into a checkout makes Expo's workflow detection find
    // android/ios through a symlink; `git check-ignore` fails on that path, so
    // Expo reads the app as bare and rejects the appVersion runtime policy.
    if (item.guard === "managed-native" && (await ignored(main, item.path))) {
      how = "skip";
      note = "generated native folder: a link makes Expo treat the app as bare, which rejects the appVersion runtime policy; expo start works without it";
    }
    out.push({ path: item.path, kind, how, note });
  }
  return out;
}

// Runs the plan: links point at the main checkout (absolute), copies are local
// to the new worktree. Returns one line per problem; an empty array is success.
export async function apply(items, main, dest) {
  const problems = [];
  for (const item of items) {
    const src = `${main}/${item.path}`;
    const dst = `${dest}/${item.path}`;
    const parent = dst.slice(0, dst.lastIndexOf("/"));
    await exec("mkdir", ["-p", parent]);
    if (item.how === "link") {
      const r = await exec("ln", ["-sfn", src, dst]);
      if (r.code !== 0) problems.push(`${item.path}: ${(r.stderr || r.stdout || "ln failed").trim()}`);
    } else if (item.how === "copy") {
      if (item.kind === "d" && (await sh('test -e "$1"', [dst])).ok) {
        problems.push(`${item.path}: already exists in the new checkout`);
        continue;
      }
      const r = await exec("cp", item.kind === "d" ? ["-R", "-p", src, dst] : ["-p", src, dst]);
      if (r.code !== 0) problems.push(`${item.path}: ${(r.stderr || r.stdout || "cp failed").trim()}`);
    }
  }
  return problems;
}
