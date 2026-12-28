// Shared host helpers: line framing, child processes in their own process
// group, JSON-RPC over stdio, tool classification and text caps.
// Portions adapted from ChmaraX/herdr-chat (MIT); see LICENSES.md.

import { spawn } from "node:child_process";
import { platform } from "node:os";

export const WIN = platform() === "win32";
export const MAX_LINE = 8 << 20;
export const MAX_OUTPUT = 200_000; // 200 KB per tool/result
export const MAX_LINES = 2000;

export function str(v) {
  return typeof v === "string" ? v : undefined;
}
export function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
export function capText(text, max = MAX_OUTPUT) {
  if (typeof text !== "string") return "";
  const trimmed = text.length > max ? text.slice(0, max) : text;
  const lines = trimmed.split("\n");
  if (lines.length > MAX_LINES) return lines.slice(0, MAX_LINES).join("\n") + "\n… output truncated";
  return trimmed.length > max ? trimmed + "\n… output truncated" : trimmed;
}
export function stripAnsi(s) {
  return String(s ?? "").replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "");
}

// ---- line framing ----
export class LineFramer {
  constructor(max = MAX_LINE) {
    this.max = max;
    this.buf = "";
    this.onLine = () => {};
    this.onOversized = () => {};
  }
  push(chunk) {
    this.buf += chunk.toString("utf8");
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      let line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.length > this.max) this.onOversized({ size: line.length, head: line.slice(0, 4096) });
      else if (line.trim()) this.onLine(line);
    }
    if (this.buf.length > this.max) {
      const head = this.buf.slice(0, 4096);
      const size = this.buf.length;
      this.buf = "";
      this.onOversized({ size, head });
    }
  }
  finish() {
    const line = this.buf;
    this.buf = "";
    if (line.trim()) {
      if (line.length > this.max) this.onOversized({ size: line.length, head: line.slice(0, 4096) });
      else this.onLine(line);
    }
  }
}

// ---- child process helpers ----
export function spawnProc(command, args, { cwd, env } = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...(env ?? {}) },
    stdio: ["pipe", "pipe", "pipe"],
    detached: !WIN,
    windowsHide: true,
  });
  return child;
}

export function groupAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(WIN ? pid : -pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function killGroup(pid, signal = "SIGTERM") {
  if (!pid) return;
  try {
    if (WIN) spawn("taskkill", ["/F", "/T", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
    else process.kill(-pid, signal);
  } catch {}
}

export class Proc {
  constructor({ command, args, cwd, env, label, jsonrpc = false, maxLine = MAX_LINE }) {
    this.label = label ?? command;
    this.envelope = jsonrpc ? { jsonrpc: "2.0" } : {};
    this.child = spawnProc(command, args, { cwd, env });
    this.pid = this.child.pid;
    this.exited = false;
    this.exitInfo = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stderrTail = "";
    this.onNotification = () => {};
    this.onServerRequest = () => {};
    this.onBadLine = () => {};
    this.onExit = () => {};
    this.onStderr = () => {};
    const framer = new LineFramer(maxLine);
    framer.onLine = (line) => this.route(line);
    framer.onOversized = (o) => this.onBadLine("oversized " + o.size);
    this.child.stdout?.on("data", (d) => framer.push(d));
    let stdoutEnded = false;
    let exitArgs = null;
    let spawnError;
    const finish = () => {
      if (this.exited) return;
      this.exited = true;
      const info = { code: exitArgs?.[0] ?? null, signal: exitArgs?.[1] ?? null, stderr: this.stderrTail, ...(spawnError ? { spawnError } : {}) };
      this.exitInfo = info;
      for (const [, p] of this.pending) {
        if (p.timer) clearTimeout(p.timer);
        p.reject(Object.assign(new Error(`${this.label} exited`), { exited: true }));
      }
      this.pending.clear();
      this.onExit(info);
    };
    this.child.stdout?.on("end", () => {
      framer.finish();
      stdoutEnded = true;
      if (exitArgs) finish();
    });
    this.child.stderr?.on("data", (d) => {
      const s = d.toString("utf8");
      this.stderrTail = (this.stderrTail + s).slice(-8192);
      this.onStderr(s);
    });
    this.child.stdin?.on("error", () => {});
    this.child.on("error", (e) => {
      spawnError = e.message;
      if (this.pid === undefined) finish();
    });
    this.child.on("exit", (code, signal) => {
      exitArgs = [code, signal];
      if (stdoutEnded) finish();
      else setTimeout(finish, 250);
    });
  }
  route(line) {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      this.onBadLine(line);
      return;
    }
    if (!m || typeof m !== "object" || Array.isArray(m)) return this.onBadLine(line);
    if (typeof m.method === "string") {
      if (m.id !== undefined && m.id !== null) this.onServerRequest(m.id, m.method, m.params ?? {});
      else this.onNotification(m.method, m.params ?? {});
      return;
    }
    if (m.id !== undefined && this.pending.has(m.id)) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (p.timer) clearTimeout(p.timer);
      if (m.error) {
        const e = new Error(String(m.error.message ?? `${p.method} failed`));
        e.code = typeof m.error.code === "number" ? m.error.code : null;
        e.data = m.error.data;
        p.reject(e);
      } else p.resolve(m.result);
    }
  }
  write(msg) {
    if (this.exited || !this.child.stdin || this.child.stdin.destroyed) return false;
    try {
      this.child.stdin.write(JSON.stringify({ ...this.envelope, ...msg }) + "\n");
      return true;
    } catch {
      return false;
    }
  }
  request(method, params = {}, timeoutMs = 30_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (this.exited) return reject(Object.assign(new Error(`${this.label} is not running`), { exited: true }));
      const p = { resolve, reject, method, timer: null };
      if (timeoutMs > 0) {
        p.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`${this.label} did not answer ${method} within ${Math.round(timeoutMs / 1000)} s`));
        }, timeoutMs);
      }
      this.pending.set(id, p);
      if (!this.write({ id, method, params })) {
        this.pending.delete(id);
        if (p.timer) clearTimeout(p.timer);
        reject(new Error(`${this.label} is not running`));
      }
    });
  }
  notify(method, params) {
    this.write(params === undefined ? { method } : { method, params });
  }
  respond(id, result) {
    this.write({ id, result });
  }
  respondError(id, code, message) {
    this.write({ id, error: { code, message } });
  }
  async stop(graceMs = 1500) {
    try {
      this.child.stdin?.end();
    } catch {}
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const gone = async (ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (this.exited && !groupAlive(this.pid)) return true;
        await wait(25);
      }
      return this.exited && !groupAlive(this.pid);
    };
    if (await gone(graceMs)) return;
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGTERM");
    if (await gone(1000)) return;
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGKILL");
    await gone(300);
  }
  killNow() {
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGKILL");
  }
}

// ---- tool classification / results ----
export function toolKind(name, hint, args) {
  const n = String(name ?? "").toLowerCase();
  const h = String(hint ?? "").toLowerCase();
  if (["shell", "terminal", "bash", "execute", "exec", "command"].includes(h)) return "shell";
  if (["read", "search", "edit", "delete", "move", "fetch", "think", "web"].includes(h)) {
    if (h === "fetch") return "web";
    if (h === "delete" || h === "move") return "edit";
    return h;
  }
  if (/bash|shell|terminal|exec|command|run/.test(n)) return "shell";
  if (/apply_patch|edit|write|patch|replace|create_file|delete_file|move_file/.test(n)) return "edit";
  if (/read|view|cat|open_file|get_file/.test(n)) return "read";
  if (/grep|glob|search|find|list_dir|ls\b|ripgrep/.test(n)) return "search";
  if (/web|fetch|http|browse/.test(n)) return "web";
  if (/task|agent|subagent/.test(n)) return "subagent";
  if (/todo|plan/.test(n)) return "todo";
  if (/edit|write/.test(String(args?.command ?? ""))) return "edit";
  return "generic";
}

export function toolTarget(args) {
  if (!args || typeof args !== "object") return "";
  for (const k of ["path", "file_path", "filePath", "file", "filename", "target_file", "directory", "dir"]) {
    if (typeof args[k] === "string" && args[k]) return args[k];
  }
  for (const k of ["command", "cmd", "script", "query", "pattern", "url", "description", "prompt", "message"]) {
    if (typeof args[k] === "string" && args[k]) return k === "description" ? args[k] : args[k].split("\n")[0].slice(0, 160);
  }
  if (Array.isArray(args.paths) && args.paths.length) return args.paths.join(", ");
  return "";
}

export function extractOutput(u) {
  const parts = [];
  const pushText = (t) => {
    if (typeof t === "string" && t) parts.push(t);
  };
  const content = u?.content;
  if (Array.isArray(content)) {
    for (const entry of content) {
      if (!entry || typeof entry !== "object") continue;
      if (entry.type === "content" && entry.content && typeof entry.content === "object") {
        if (entry.content.type === "text") pushText(entry.content.text);
        else if (entry.content.type === "image") continue;
      } else if (entry.type === "text") pushText(entry.text);
      else if (entry.type === "diff") {
        const p = str(entry.path) ?? "";
        const oldT = str(entry.oldText) ?? "";
        const newT = str(entry.newText) ?? "";
        const lines = [`--- ${p}`, `+++ ${p}`];
        for (const l of oldT.split("\n")) lines.push("-" + l);
        for (const l of newT.split("\n")) lines.push("+" + l);
        pushText(lines.join("\n"));
      }
    }
  } else if (typeof content === "string") pushText(content);
  if (!parts.length) {
    const raw = u?.rawOutput;
    if (typeof raw === "string") pushText(raw);
    else if (raw && typeof raw === "object") {
      if (typeof raw.output === "string") pushText(raw.output);
      else if (typeof raw.content === "string") pushText(raw.content);
      else if (typeof raw.error === "string") pushText(raw.error);
      else {
        try {
          pushText(JSON.stringify(raw, null, 2));
        } catch {}
      }
    }
  }
  return parts.join("\n");
}

export function resultExitCode(result) {
  if (!result || typeof result !== "object") return undefined;
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return (
    n(result.exit_code) ??
    n(result.exitCode) ??
    n(result.structuredContent?.exit_code) ??
    n(result.metadata?.exit_code) ??
    n(result.exit) ??
    undefined
  );
}

export function buildDiff(name, args, output, result) {
  const looksDiff = (s) =>
    typeof s === "string" &&
    (/(^|\n)(--- |\+\+\+ |@@ |diff --git )/.test(s) || (/^\/\/|^#/i.test(name) && false));
  if (result && typeof result === "object") {
    const d = result.diff ?? result.patch ?? result.structuredPatch;
    if (typeof d === "string" && d.trim()) return d;
    if (Array.isArray(d)) {
      // structuredPatch hunks
      const out = [];
      for (const h of d) {
        if (!h || typeof h !== "object") continue;
        const file = h.file ?? args?.path ?? args?.file_path ?? "";
        if (file) out.push(`--- ${file}`, `+++ ${file}`);
        for (const l of h.lines ?? []) out.push(typeof l === "string" ? l : String(l));
      }
      if (out.length) return out.join("\n");
    }
    const oldT = result.oldText ?? result.old_string ?? result.old_str ?? result.old;
    const newT = result.newText ?? result.new_string ?? result.new_str ?? result.new;
    if (typeof oldT === "string" && typeof newT === "string" && (oldT || newT)) {
      const path = result.path ?? args?.path ?? args?.file_path ?? "";
      const out = [`--- ${path}`, `+++ ${path}`];
      for (const l of oldT.split("\n")) out.push("-" + l);
      for (const l of newT.split("\n")) out.push("+" + l);
      return out.join("\n");
    }
    if (Array.isArray(result.changes)) {
      const out = [];
      for (const c of result.changes) {
        if (!c || typeof c !== "object") continue;
        if (typeof c.oldText === "string" || typeof c.newText === "string") {
          out.push(`--- ${c.path ?? ""}`, `+++ ${c.path ?? ""}`);
          for (const l of String(c.oldText ?? "").split("\n")) out.push("-" + l);
          for (const l of String(c.newText ?? "").split("\n")) out.push("+" + l);
        }
      }
      if (out.length) return out.join("\n");
    }
  }
  if (typeof output === "string" && looksDiff(output)) return output;
  const oldT = args?.old_string ?? args?.oldText ?? args?.old_str;
  const newT = args?.new_string ?? args?.newText ?? args?.new_str;
  if (typeof oldT === "string" && typeof newT === "string") {
    const path = args?.path ?? args?.file_path ?? args?.filePath ?? "";
    const out = [`--- ${path}`, `+++ ${path}`];
    for (const l of oldT.split("\n")) out.push("-" + l);
    for (const l of newT.split("\n")) out.push("+" + l);
    return out.join("\n");
  }
  return undefined;
}

export function usageFrom(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  const input = num(raw.input) ?? num(raw.inputTokens) ?? num(raw.input_tokens) ?? 0;
  const output = num(raw.output) ?? num(raw.outputTokens) ?? num(raw.output_tokens) ?? 0;
  const cacheRead = num(raw.cacheRead) ?? num(raw.cachedReadTokens) ?? num(raw.cache_read_input_tokens) ?? 0;
  const cacheWrite = num(raw.cacheWrite) ?? num(raw.cachedWriteTokens) ?? num(raw.cache_creation_input_tokens) ?? 0;
  const cost = num(raw.cost) ?? (raw.cost && typeof raw.cost === "object" ? num(raw.cost.total) : undefined) ?? null;
  if (!input && !output && !cacheRead && !cacheWrite) return undefined;
  return { input, output, cacheRead, cacheWrite, cost };
}
