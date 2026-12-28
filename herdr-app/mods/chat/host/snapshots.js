// Workspace snapshots for the chat's Revert action.
//
// A private bare git repository lives under data/chat/snapshots/<chat>/ and
// the project folder is used only as its work tree. The folder's own .git,
// index and refs are never touched; ignored files are not captured.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

const run = promisify(execFile);
const MAX_BUF = 16 << 20;

function errText(e) {
  return String(e?.stderr || e?.message || e || "").trim().split(/\r?\n/).slice(-3).join(" | ");
}

export class Snapshots {
  constructor({ chatId, stateDir, folder, log }) {
    this.chatId = chatId;
    this.folder = resolve(folder);
    this.dir = join(stateDir, "snapshots", chatId);
    this.gitDir = join(this.dir, "repo.git");
    this.index = join(this.dir, "index");
    this.metaPath = join(this.dir, "snapshots.json");
    this.log = log ?? (() => {});
    this.entries = [];
    this.ready = false;
    this.gitBroken = false;
    this.chain = Promise.resolve();
    this.loadMeta();
  }

  loadMeta() {
    try {
      const raw = JSON.parse(readFileSync(this.metaPath, "utf8"));
      if (Array.isArray(raw)) {
        this.entries = raw.filter((e) => e && typeof e.tree === "string" && /^[0-9a-f]{40,64}$/i.test(e.tree));
      }
    } catch {}
  }

  saveMeta() {
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.metaPath}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.entries), { mode: 0o600 });
      renameSync(tmp, this.metaPath);
    } catch (e) {
      this.log(`snapshots metadata: ${errText(e)}\n`);
    }
  }

  enqueue(fn) {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(() => {}, () => {});
    return next;
  }

  async ensure() {
    if (this.ready) return;
    if (this.gitBroken) throw new Error("git is not available");
    mkdirSync(this.dir, { recursive: true });
    if (!existsSync(join(this.gitDir, "HEAD"))) {
      const env = { ...process.env };
      delete env.GIT_DIR;
      delete env.GIT_WORK_TREE;
      delete env.GIT_INDEX_FILE;
      try {
        await run("git", ["init", "--bare", "--quiet", this.gitDir], { cwd: this.dir, env, windowsHide: true, maxBuffer: MAX_BUF });
      } catch (e) {
        if (e?.code === "ENOENT") this.gitBroken = true;
        throw new Error(`git init: ${errText(e)}`);
      }
    }
    this.ready = true;
  }

  async git(args) {
    if (this.gitBroken) throw new Error("git is not available");
    try {
      const r = await run("git", ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...args], {
        cwd: this.folder,
        env: {
          ...process.env,
          GIT_DIR: this.gitDir,
          GIT_WORK_TREE: this.folder,
          GIT_INDEX_FILE: this.index,
          GIT_TERMINAL_PROMPT: "0",
        },
        maxBuffer: MAX_BUF,
        windowsHide: true,
      });
      return r.stdout;
    } catch (e) {
      if (e?.code === "ENOENT") this.gitBroken = true;
      throw new Error(`git ${args[0]}: ${errText(e)}`);
    }
  }

  dropIndex() {
    rmSync(this.index, { force: true });
    rmSync(`${this.index}.lock`, { force: true });
  }

  async captureTree() {
    await this.ensure();
    this.dropIndex();
    try {
      await this.git(["add", "-A", "--", ".", ":(exclude).git"]);
      return String(await this.git(["write-tree"])).trim();
    } finally {
      this.dropIndex();
    }
  }

  async treePaths(tree) {
    const out = await this.git(["ls-tree", "-r", "--name-only", "-z", tree]);
    return new Set(String(out).split("\0").filter(Boolean));
  }

  safePath(rel) {
    const base = this.folder.endsWith(sep) ? this.folder : this.folder + sep;
    const abs = resolve(this.folder, ...String(rel).split("/"));
    if (abs === this.folder || !abs.startsWith(base)) return null;
    const gitDir = join(this.folder, ".git");
    if (abs === gitDir || abs.startsWith(gitDir + sep)) return null;
    return abs;
  }

  pruneEmpty(dir) {
    let d = dir;
    const base = this.folder.endsWith(sep) ? this.folder : this.folder + sep;
    while (d && d !== this.folder && d.startsWith(base)) {
      try {
        rmdirSync(d);
      } catch {
        break;
      }
      d = dirname(d);
    }
  }

  // Capture the workspace before a user message is dispatched.
  snapshot(text, sessionId = null) {
    return this.enqueue(async () => {
      if (this.gitBroken) return null;
      try {
        const tree = await this.captureTree();
        this.entries.push({ tree, at: Date.now(), text: String(text ?? "").slice(0, 2000), sessionId: sessionId ?? null });
        this.saveMeta();
        return this.entries.length - 1;
      } catch (e) {
        this.log(`snapshot failed: ${errText(e)}\n`);
        return null;
      }
    });
  }

  // Put the workspace back to the snapshot taken before the chosen message.
  restore(id) {
    return this.enqueue(async () => {
      const entry = this.entries[id];
      if (!entry?.tree) throw new Error("No snapshot for that message");
      const current = await this.captureTree();
      const curPaths = await this.treePaths(current);
      const tgtPaths = await this.treePaths(entry.tree);
      let removed = 0;
      for (const p of curPaths) {
        if (tgtPaths.has(p)) continue;
        const abs = this.safePath(p);
        if (!abs) continue;
        try {
          rmSync(abs, { force: true });
          removed++;
          this.pruneEmpty(dirname(abs));
        } catch {}
      }
      this.dropIndex();
      try {
        await this.git(["read-tree", entry.tree]);
        await this.git(["checkout-index", "-a", "-f"]);
      } finally {
        this.dropIndex();
      }
      return { restored: tgtPaths.size, removed };
    });
  }
}
