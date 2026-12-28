// Pi as a provider: `pi --mode rpc`. Uses the person's installed Pi CLI,
// login, settings, skills, extensions and sessions. No HTTP/API shortcuts.
// RPC design and event mapping adapted from ChmaraX/herdr-chat (MIT).

import { spawnProc, killGroup, groupAlive, LineFramer, str, num, capText, toolKind, usageFrom } from "../util.js";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const PI_THINKING = ["off", "minimal", "low", "medium", "high", "xhigh"];

class PiProc {
  constructor({ command, args, cwd, env }) {
    this.child = spawnProc(command, args, { cwd, env });
    this.pid = this.child.pid;
    this.exited = false;
    this.nextId = 0;
    this.pending = new Map();
    this.stderrTail = "";
    this.onEvent = () => {};
    this.onExit = () => {};
    this.onBadLine = () => {};
    const framer = new LineFramer(64 << 20);
    framer.onLine = (line) => this.route(line);
    framer.onOversized = () => this.onBadLine("oversized line");
    this.child.stdout?.on("data", (d) => framer.push(d));
    let stdoutEnded = false;
    let exitArgs = null;
    let spawnError;
    const finish = () => {
      if (this.exited) return;
      this.exited = true;
      const info = { code: exitArgs?.[0] ?? null, signal: exitArgs?.[1] ?? null, stderr: this.stderrTail, ...(spawnError ? { spawnError } : {}) };
      for (const [, p] of this.pending) {
        if (p.timer) clearTimeout(p.timer);
        p.reject(Object.assign(new Error("Pi exited"), { exited: true }));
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
      this.stderrTail = (this.stderrTail + d.toString("utf8")).slice(-8192);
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
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      return this.onBadLine(line);
    }
    if (!r || typeof r !== "object" || Array.isArray(r)) return this.onBadLine(line);
    if (r.type === "response" && typeof r.id === "string" && this.pending.has(r.id)) {
      const p = this.pending.get(r.id);
      this.pending.delete(r.id);
      if (p.timer) clearTimeout(p.timer);
      if (r.success === true) p.resolve(r.data);
      else p.reject(Object.assign(new Error(typeof r.error === "string" ? r.error : `${p.command} failed`), { exited: this.exited }));
      return;
    }
    this.onEvent(r);
  }
  write(rec) {
    if (this.exited || !this.child.stdin || this.child.stdin.destroyed) return false;
    try {
      this.child.stdin.write(JSON.stringify(rec) + "\n");
      return true;
    } catch {
      return false;
    }
  }
  request(type, args = {}, timeoutMs = 30_000) {
    const id = `h${++this.nextId}`;
    return new Promise((resolve, reject) => {
      if (this.exited) return reject(Object.assign(new Error("Pi is not running"), { exited: true }));
      const p = { resolve, reject, command: type, timer: null };
      if (timeoutMs > 0) {
        p.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Pi did not answer ${type} within ${Math.round(timeoutMs / 1000)} s`));
        }, timeoutMs);
      }
      this.pending.set(id, p);
      if (!this.write({ id, type, ...args })) {
        this.pending.delete(id);
        if (p.timer) clearTimeout(p.timer);
        reject(new Error("Pi is not running"));
      }
    });
  }
  async stop() {
    try {
      this.child.stdin?.end();
    } catch {}
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 40 && !this.exited; i++) await wait(25);
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGTERM");
    for (let i = 0; i < 40 && groupAlive(this.pid); i++) await wait(25);
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGKILL");
  }
  killNow() {
    if (groupAlive(this.pid)) killGroup(this.pid, "SIGKILL");
  }
}

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n");
}
function countImages(content) {
  if (!Array.isArray(content)) return 0;
  return content.filter((b) => b && b.type === "image").length;
}
function imageBlocks(content) {
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const b of content) {
    if (b?.type === "image" && typeof b.data === "string" && typeof b.mimeType === "string") out.push({ data: b.data, mimeType: b.mimeType });
  }
  return out;
}
function resultText(result) {
  if (result == null) return "";
  if (typeof result === "string") return result;
  if (typeof result === "object") {
    if (typeof result.output === "string") return result.output;
    const t = contentText(result.content);
    if (t) return t;
    if (result.details && typeof result.details === "object") {
      if (typeof result.details.output === "string") return result.details.output;
      try {
        return JSON.stringify(result.details, null, 2);
      } catch {}
    }
  }
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}
function mapModel(m) {
  if (!m || typeof m !== "object" || typeof m.id !== "string") return null;
  return {
    provider: String(m.provider ?? ""),
    id: m.id,
    name: String(m.name ?? m.id),
    reasoning: m.reasoning === true,
    contextWindow: typeof m.contextWindow === "number" ? m.contextWindow : null,
    input: Array.isArray(m.input) ? m.input.map(String) : ["text"],
  };
}
function usageOf(u) {
  if (!u || typeof u !== "object") return undefined;
  const n = (v) => num(v) ?? 0;
  const cost = u.cost && typeof u.cost === "object" ? num(u.cost.total) ?? null : num(u.cost) ?? null;
  return { input: n(u.input), output: n(u.output), cacheRead: n(u.cacheRead), cacheWrite: n(u.cacheWrite), cost };
}
function assistantEnd(m) {
  const raw = Array.isArray(m.content) ? m.content : typeof m.content === "string" ? [{ type: "text", text: m.content }] : [];
  const content = raw.map((b) => {
    if (!b || typeof b !== "object") return null;
    if (b.type === "text") return { type: "text", text: String(b.text ?? "") };
    if (b.type === "thinking") return { type: "thinking", text: String(b.thinking ?? b.text ?? "") };
    if (b.type === "toolCall") return { type: "toolCall", callId: String(b.id), name: String(b.name ?? "tool"), args: b.arguments };
    return null;
  });
  let stopReason = str(m.stopReason) ?? "stop";
  let error = str(m.errorMessage);
  if (stopReason === "error" && error && /\babort(ed)?\b/i.test(error)) stopReason = "aborted";
  const usage = usageOf(m.usage);
  const model = str(m.provider) && str(m.model) ? `${m.provider}/${m.model}` : undefined;
  return {
    type: "assistant_end",
    content,
    stopReason,
    ...(error ? { error } : {}),
    ...(model ? { model } : {}),
    ...(usage ? { usage } : {}),
    ...(num(m.durationMs) !== undefined ? { durationMs: num(m.durationMs) } : {}),
  };
}

export class PiAdapter {
  constructor(opts) {
    this.opts = opts;
    this.id = "pi";
    this.name = "Pi";
    this.kind = "rpc";
    this.capabilities = {
      steer: true,
      followUp: true,
      permissions: false,
      permissionModes: [],
      thinkingLevels: PI_THINKING,
      images: true,
      cost: true,
      compact: true,
      fork: false,
      rename: true,
      tui: true,
    };
    this.host = null;
    this.proc = null;
    this.session = null;
    this.sessionFile = null;
    this.unechoed = [];
    this.assistantSeq = 0;
    this.openBlocks = new Map(); // index -> kind
    this.blocks = [];
    this.activePrompt = false;
    this.probeTimer = null;
    this.aborting = false;
    this.models = [];
  }
  get alive() {
    return Boolean(this.proc && !this.proc.exited);
  }
  emit(ev) {
    this.host?.emit(ev);
  }
  log(m) {
    this.host?.log?.(m);
  }
  emitModel(m) {
    this.emit({ type: "model", model: m });
    this.emit({ type: "capabilities", capabilities: { images: m.input.includes("image") } });
  }
  applyState(st) {
    const model = mapModel(st?.model);
    if (model) this.emitModel(model);
    if (typeof st?.thinkingLevel === "string") this.emit({ type: "thinking", level: st.thinkingLevel });
    this.sessionFile = typeof st?.sessionFile === "string" ? st.sessionFile : this.sessionFile;
    if (typeof st?.sessionName === "string" || st?.sessionName === null) this.emit({ type: "session", name: st.sessionName || null });
    if (this.sessionFile) {
      this.session = this.sessionFile;
      this.emit({ type: "session", id: this.sessionFile });
    }
  }
  async start(session) {
    const command = this.opts.command ?? "pi";
    const args = ["--mode", "rpc", ...(this.opts.args ?? []), ...(session ? ["--session", session] : [])];
    this.log(`spawn ${command} ${args.join(" ")}`);
    const proc = new PiProc({ command, args, cwd: this.opts.cwd, env: { ...(this.opts.env ?? {}), HERDR_CHAT_HOST: "1" } });
    this.proc = proc;
    proc.onEvent = (rec) => {
      if (this.proc === proc) this.onRecord(rec);
    };
    proc.onBadLine = (l) => this.log(`pi stdout (not JSON): ${String(l).slice(0, 160)}`);
    proc.onExit = (info) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.activePrompt = false;
      this.emit({
        type: "exited",
        code: info.code,
        signal: info.signal,
        stderrTail: info.stderr,
        ...(info.spawnError ? { spawnError: info.spawnError } : {}),
        command,
      });
    };
    const st = await proc.request("get_state", {}, 15_000);
    this.applyState(st);
    if (session) this.emit({ type: "session", id: session });
    return { streaming: st?.isStreaming === true, hasHistory: (st?.messageCount ?? 0) > 0 };
  }
  onRecord(rec) {
    const t = rec.type;
    switch (t) {
      case "response":
        return;
      case "agent_start":
        this.activePrompt = true;
        this.aborting = false;
        this.emit({ type: "run_started" });
        return;
      case "agent_end":
        this.probeSettle();
        return;
      case "agent_settled":
        if (this.probeTimer) clearTimeout(this.probeTimer);
        this.probeTimer = null;
        this.unechoed = this.unechoed.filter((u) => u.kind !== "prompt");
        this.activePrompt = false;
        this.emit({ type: "run_settled", aborted: rec.aborted === true || this.aborting });
        this.aborting = false;
        return;
      case "turn_end":
        this.emit({ type: "turn_end" });
        return;
      case "message_start": {
        const m = rec.message ?? {};
        if (m.role === "user") {
          const matched = this.unechoed.shift();
          this.emit({
            type: "user_message",
            text: contentText(m.content),
            images: countImages(m.content),
            ...(imageBlocks(m.content).length ? { imageBlocks: imageBlocks(m.content) } : {}),
            ...(matched ? { clientId: matched.id } : { source: "external" }),
          });
        } else if (m.role === "assistant") {
          this.assistantSeq++;
          this.blocks = [];
          this.openBlocks.clear();
          this.emit({ type: "assistant_start" });
        }
        return;
      }
      case "message_update":
        this.onMessageUpdate(rec.assistantMessageEvent ?? {});
        return;
      case "message_end":
        if (rec.message?.role === "assistant") {
          const ev = assistantEnd(rec.message);
          // Close any blocks left open by the stream.
          for (const [index, kind] of this.openBlocks) {
            const b = this.blocks[index];
            this.emit({ type: "assistant_block_end", index, kind, ...(b ? { text: b.text } : {}) });
          }
          this.openBlocks.clear();
          this.emit(ev);
        }
        return;
      case "tool_execution_start":
        this.emit({ type: "tool_started", callId: String(rec.toolCallId), name: str(rec.toolName) ?? "tool", args: rec.args });
        return;
      case "tool_execution_update":
        this.emit({
          type: "tool_progress",
          callId: String(rec.toolCallId),
          name: str(rec.toolName) ?? "tool",
          args: rec.args,
          ...(rec.partialResult !== undefined ? { output: capText(resultText(rec.partialResult)) } : {}),
        });
        return;
      case "tool_execution_end": {
        const durationMs = num(rec.durationMs);
        this.emit({
          type: "tool_ended",
          callId: String(rec.toolCallId),
          name: str(rec.toolName) ?? "tool",
          args: rec.args,
          isError: rec.isError === true,
          output: capText(resultText(rec.result)),
          ...(rec.result !== undefined ? { result: rec.result } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        });
        return;
      }
      case "extension_ui_request":
        this.onUi(rec);
        return;
      case "session_info_changed":
        this.emit({ type: "session", name: typeof rec.name === "string" && rec.name ? rec.name : null });
        return;
      case "thinking_level_changed":
        if (typeof rec.level === "string") this.emit({ type: "thinking", level: rec.level });
        return;
      case "extension_error": {
        const ext = typeof rec.extensionPath === "string" ? rec.extensionPath.split(/[\\/]/).pop() : "an extension";
        this.emit({ type: "notice", level: "error", source: "extension_error", text: `Extension error in ${ext}: ${rec.error ?? ""}` });
        return;
      }
      case "compaction_start":
        this.emit({ type: "notice", level: "info", source: "compaction", text: "Compacting the conversation…" });
        return;
      case "compaction_end":
        this.emit({ type: "notice", level: rec.errorMessage ? "error" : "info", source: "compaction", text: rec.errorMessage ? `Compaction failed: ${rec.errorMessage}` : "Compacted the conversation." });
        return;
    }
  }
  onMessageUpdate(u) {
    const index = num(u.contentIndex) ?? 0;
    const key = `${this.assistantSeq}:${index}`;
    switch (u.type) {
      case "text_start":
      case "thinking_start": {
        const kind = u.type === "text_start" ? "text" : "thinking";
        if (!this.openBlocks.has(index)) {
          this.openBlocks.set(index, kind);
          this.blocks[index] = { type: kind, text: "" };
          this.emit({ type: "assistant_block_start", index, kind });
        }
        return;
      }
      case "text_delta":
      case "thinking_delta": {
        const kind = u.type === "text_delta" ? "text" : "thinking";
        if (!this.openBlocks.has(index)) {
          this.openBlocks.set(index, kind);
          this.blocks[index] = { type: kind, text: "" };
          this.emit({ type: "assistant_block_start", index, kind });
        }
        const delta = typeof u.delta === "string" ? u.delta : "";
        if (delta) {
          this.blocks[index].text += delta;
          this.emit({ type: "assistant_delta", index, kind, delta });
        }
        return;
      }
      case "text_end":
      case "thinking_end": {
        const kind = u.type === "text_end" ? "text" : "thinking";
        const text = typeof u.content === "string" ? u.content : this.blocks[index]?.text;
        if (typeof text === "string" && this.blocks[index]) this.blocks[index].text = text;
        this.openBlocks.delete(index);
        this.emit({ type: "assistant_block_end", index, kind, ...(typeof text === "string" ? { text } : {}) });
        return;
      }
    }
  }
  onUi(ev) {
    const id = String(ev.id ?? "");
    switch (ev.method) {
      case "select":
      case "confirm":
      case "input":
      case "editor":
        this.emit({
          type: "ask",
          ask: {
            id,
            kind: ev.method,
            title: String(ev.title ?? ""),
            ...(typeof ev.message === "string" ? { message: ev.message } : {}),
            ...(Array.isArray(ev.options) ? { options: ev.options.map(String) } : {}),
            ...(typeof ev.placeholder === "string" ? { placeholder: ev.placeholder } : {}),
            ...(typeof ev.prefill === "string" ? { prefill: ev.prefill } : {}),
            ...(typeof ev.timeout === "number" && ev.timeout > 0 ? { timeoutAt: Date.now() + ev.timeout } : {}),
          },
        });
        return;
      case "notify":
        this.emit({
          type: "notice",
          level: ev.notifyType === "error" ? "error" : ev.notifyType === "warning" ? "warning" : "info",
          source: "notify",
          text: String(ev.message ?? ""),
        });
        return;
      case "setTitle":
        this.emit({ type: "title", text: typeof ev.title === "string" && ev.title ? ev.title : null });
        return;
      default:
        if (id) this.proc?.write({ type: "extension_ui_response", id, cancelled: true });
    }
  }
  probeSettle() {
    if (this.probeTimer) clearTimeout(this.probeTimer);
    this.probeTimer = setTimeout(async () => {
      this.probeTimer = null;
      const p = this.proc;
      if (!p || p.exited) return;
      try {
        const st = await p.request("get_state", {}, 10_000);
        if (!st?.isStreaming && !st?.isCompacting && !(st?.pendingMessageCount > 0)) {
          this.activePrompt = false;
          this.emit({ type: "run_settled", aborted: false });
        } else {
          this.probeSettle();
        }
      } catch {}
    }, 3000);
  }
  async prompt(p) {
    const proc = this.proc;
    if (!proc || proc.exited) throw new Error("Pi is not running");
    const behavior = p.busy ? (p.mode === "followUp" ? "followUp" : "steer") : undefined;
    const entry = { id: p.id, kind: behavior ?? "prompt", text: p.text };
    this.unechoed.push(entry);
    const images = (p.images ?? []).map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType }));
    try {
      const d = await proc.request("prompt", { message: p.text, ...(images.length ? { images } : {}), ...(behavior ? { streamingBehavior: behavior } : {}) }, 0);
      const disposition = String(d?.disposition ?? "started");
      if (disposition === "handled") {
        const i = this.unechoed.indexOf(entry);
        if (i >= 0) this.unechoed.splice(i, 1);
      }
      return { disposition };
    } catch (e) {
      const i = this.unechoed.indexOf(entry);
      if (i >= 0) this.unechoed.splice(i, 1);
      throw e;
    }
  }
  abort() {
    const p = this.proc;
    if (!p) return;
    this.aborting = true;
    p.request("abort", {}, 0).catch(() => {});
    this.probeSettle();
  }
  answer(askId, ans) {
    const payload = ans && typeof ans === "object" ? ans : { cancelled: true };
    this.proc?.write({ type: "extension_ui_response", id: askId, ...payload });
  }
  async listModels() {
    const p = this.proc;
    if (!p) return [];
    const d = await p.request("get_available_models", {}, 15_000);
    this.models = Array.isArray(d?.models) ? d.models : [];
    return this.models.map((m) => ({ value: `${m.provider}/${m.id}`, name: String(m.name ?? m.id) }));
  }
  async commands() {
    const p = this.proc;
    if (!p) return [];
    const d = await p.request("get_commands", {}, 15_000);
    return (Array.isArray(d?.commands) ? d.commands : [])
      .filter((c) => c && typeof c.name === "string")
      .map((c) => ({ name: c.name, description: typeof c.description === "string" ? c.description : "", source: c.source === "prompt" || c.source === "skill" ? c.source : "extension" }));
  }
  async setModel(value) {
    const p = this.proc;
    if (!p) return;
    let provider = "";
    let modelId = value;
    const found = this.models.find((m) => `${m.provider}/${m.id}` === value);
    if (found) {
      provider = String(found.provider);
      modelId = String(found.id);
    } else {
      const i = value.indexOf("/");
      if (i > 0) {
        provider = value.slice(0, i);
        modelId = value.slice(i + 1);
      }
    }
    const m = await p.request("set_model", { provider, modelId }, 30_000);
    const mapped = mapModel(m);
    if (mapped) this.emitModel(mapped);
  }
  async setThinking(level) {
    await this.proc?.request("set_thinking_level", { level }, 15_000);
    this.emit({ type: "thinking", level });
  }
  async setPermissionMode() {
    throw new Error("Pi has no permission modes");
  }
  async compact(instructions) {
    await this.proc?.request("compact", instructions ? { customInstructions: instructions } : {}, 0);
  }
  async listSessions() {
    const root = join(process.env.PI_CODING_AGENT_DIR || join(process.env.HOME || homedir(), ".pi", "agent"), "sessions");
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 3) return;
      let names = [];
      try {
        names = readdirSync(dir);
      } catch {
        return;
      }
      for (const n of names) {
        const full = join(dir, n);
        let st;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) walk(full, depth + 1);
        else if (n.endsWith(".jsonl")) {
          let name = n.replace(/\.jsonl$/, "");
          try {
            const head = readFileSync(full, "utf8").slice(0, 2000);
            const m = /"(?:name|title)"\s*:\s*"([^"]+)"/.exec(head);
            if (m) name = m[1];
          } catch {}
          out.push({ id: full, name, modified: st.mtimeMs, cwd: this.opts.cwd });
        }
      }
    };
    walk(root, 0);
    return out.sort((a, b) => b.modified - a.modified).slice(0, 50);
  }
  tuiCommand(session) {
    const base = this.opts.command ?? "pi";
    const s = session || this.sessionFile;
    return [base, ...(s ? ["--session", s] : [])];
  }
  async dispose() {
    const p = this.proc;
    this.proc = null;
    if (this.probeTimer) clearTimeout(this.probeTimer);
    if (p) await p.stop();
  }
}
