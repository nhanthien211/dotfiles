// Claude Code as a provider: `claude -p` stream-json mode with the CLI's own
// control protocol. Uses the person's installed CLI, login, settings, skills,
// MCP servers and sessions; no API keys, no direct HTTP, no bypass flags.
// Protocol mapping adapted from ChmaraX/herdr-chat (MIT).

import { randomUUID } from "node:crypto";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { spawnProc, killGroup, groupAlive, LineFramer, str, num, capText, toolKind, usageFrom } from "../util.js";

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
const MODES = [
  { id: "default", label: "Ask", description: "Ask before edits and commands" },
  { id: "acceptEdits", label: "Accept edits", description: "Edit files without asking; ask for commands" },
  { id: "plan", label: "Plan", description: "Read and plan only, no changes" },
  { id: "auto", label: "Auto", description: "Decide per tool call" },
];
const STOP = { end_turn: "stop", stop_sequence: "stop", pause_turn: "stop", tool_use: "toolUse", max_tokens: "length", refusal: "error", model_context_window_exceeded: "length" };

class ClaudeProc {
  constructor({ command, args, cwd, env }) {
    this.child = spawnProc(command, args, { cwd, env });
    this.pid = this.child.pid;
    this.exited = false;
    this.nextId = 0;
    this.pending = new Map();
    this.stderrTail = "";
    this.onRecord = () => {};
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
        p.reject(Object.assign(new Error("Claude Code exited"), { exited: true }));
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
    if (r.type === "control_response") {
      const resp = r.response ?? {};
      const p = typeof resp.request_id === "string" ? this.pending.get(resp.request_id) : null;
      if (p) {
        this.pending.delete(resp.request_id);
        if (p.timer) clearTimeout(p.timer);
        if (resp.subtype === "success") p.resolve(resp.response ?? {});
        else p.reject(new Error(typeof resp.error === "string" ? resp.error : `${p.subtype} failed`));
      }
    }
    this.onRecord(r);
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
  control(request, timeoutMs = 30_000) {
    const id = `r${++this.nextId}`;
    return new Promise((resolve, reject) => {
      if (this.exited) return reject(Object.assign(new Error("Claude Code is not running"), { exited: true }));
      const p = { resolve, reject, subtype: request.subtype, timer: null };
      if (timeoutMs > 0) {
        p.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Claude Code did not answer ${request.subtype} within ${Math.round(timeoutMs / 1000)} s`));
        }, timeoutMs);
      }
      this.pending.set(id, p);
      if (!this.write({ type: "control_request", request_id: id, request })) {
        this.pending.delete(id);
        if (p.timer) clearTimeout(p.timer);
        reject(new Error("Claude Code is not running"));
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

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b) => b && b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
}
function imagesOf(content) {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b) => b && b.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string")
    .map((b) => ({ data: b.source.data, mimeType: typeof b.source.media_type === "string" ? b.source.media_type : "image/png" }));
}
function contentBlocksText(blocks) {
  const out = [];
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (b?.type === "text" && typeof b.text === "string") out.push({ type: "text", text: b.text });
    else if (b?.type === "thinking" && typeof b.thinking === "string") out.push({ type: "thinking", text: b.thinking });
    else if (b?.type === "tool_use") out.push({ type: "toolCall", callId: String(b.id), name: String(b.name ?? "tool"), args: b.input });
  }
  return out;
}
function displayName(m) {
  return String(m.displayName ?? m.value ?? m.id ?? "model").replace(/\s*\(recommended\)\s*$/i, "");
}

export class ClaudeAdapter {
  constructor(opts) {
    this.opts = opts;
    this.id = "claude";
    this.name = "Claude Code";
    this.kind = "stream-json";
    this.capabilities = {
      steer: true,
      followUp: true,
      permissions: true,
      permissionModes: MODES,
      thinkingLevels: EFFORT_LEVELS,
      images: true,
      cost: true,
      compact: true,
      fork: false,
      rename: true,
      tui: true,
    };
    this.host = null;
    this.proc = null;
    this.sessionId = null;
    this.file = null;
    this.models = [];
    this.commandList = [];
    this.modelValue = null;
    this.effort = null;
    this.permissionMode = "default";
    this.asks = new Map();
    this.sent = new Set();
    this.toolNames = new Map();
    this.activePrompt = false;
    this.aborting = false;
    this.totalCost = 0;
    this.contextWindow = null;
    this.msg = null;
    this.turnText = false;
    this.turnError = false;
    this.settleTimer = null;
    this.streamBlocks = new Map();
    this.toolEmitted = new Set();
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
  modelInfo() {
    const id = this.modelValue || "default";
    let m = this.models.find((x) => x.value === id);
    if (!m) m = this.models.find((x) => x.value === "default");
    return {
      provider: "anthropic",
      id,
      name: m ? displayName(m) : id,
      reasoning: m ? m.supportsEffort !== false : true,
      contextWindow: this.contextWindow,
      input: ["text", "image"],
    };
  }
  emitModel() {
    this.emit({ type: "model", model: this.modelInfo() });
    const m = this.models.find((x) => x.value === this.modelInfo().id);
    const levels = Array.isArray(m?.supportedEffortLevels) && m.supportedEffortLevels.length ? m.supportedEffortLevels.map(String) : m && m.supportsEffort === false ? [] : EFFORT_LEVELS;
    this.emit({ type: "capabilities", capabilities: { thinkingLevels: levels } });
  }
  async start(session) {
    const command = this.opts.command ?? "claude";
    let id;
    let resume = false;
    if (session) {
      id = session.endsWith(".jsonl") ? session.split(/[\\/]/).pop().replace(/\.jsonl$/, "") : session;
      resume = true;
      this.file = session.endsWith(".jsonl") ? session : null;
    } else {
      id = randomUUID();
    }
    this.sessionId = id;
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--input-format",
      "stream-json",
      "--include-partial-messages",
      "--replay-user-messages",
      "--permission-prompt-tool",
      "stdio",
      "--permission-mode",
      this.permissionMode,
      "--thinking-display",
      "summarized",
      ...(this.modelValue ? ["--model", this.modelValue] : []),
      ...(this.effort ? ["--effort", this.effort] : []),
      ...(resume ? ["--resume", id] : ["--session-id", id]),
      ...(this.opts.args ?? []),
    ];
    this.log(`spawn ${command} ${args.join(" ")}`);
    const env = { ...(this.opts.env ?? {}), CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1" };
    delete env.NODE_OPTIONS;
    const p = new ClaudeProc({ command, args, cwd: this.opts.cwd, env });
    this.proc = p;
    p.onRecord = (r) => {
      if (this.proc === p) this.onRecord(r);
    };
    p.onBadLine = (l) => this.log(`claude stdout (not JSON): ${String(l).slice(0, 160)}`);
    p.onExit = (info) => {
      if (this.proc !== p) return;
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
    this.emit({ type: "session", id, name: null });
    const init = await p.control({ subtype: "initialize" }, 30_000);
    this.models = Array.isArray(init?.models) ? init.models : [];
    this.commandList = Array.isArray(init?.commands) ? init.commands : [];
    if (typeof init?.claude_code_version === "string") this.emit({ type: "version", version: init.claude_code_version });
    if (typeof init?.current_permission_mode === "string") {
      this.permissionMode = init.current_permission_mode;
      this.emit({ type: "permission_mode", mode: this.permissionMode });
    } else this.emit({ type: "permission_mode", mode: this.permissionMode });
    this.emit({ type: "capabilities", capabilities: { permissionModes: MODES, thinkingLevels: EFFORT_LEVELS, steer: true, followUp: true, permissions: true, images: true, tui: true, compact: true } });
    this.emitModel();
    if (this.effort) this.emit({ type: "thinking", level: this.effort });
    this.emit({ type: "commands_changed" });
    return { streaming: false, hasHistory: resume };
  }
  reply(requestId, response) {
    this.proc?.write({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });
  }
  onRecord(rec) {
    if (this.settleTimer && rec.type !== "control_response") {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    switch (rec.type) {
      case "control_request":
        this.onControlRequest(rec);
        return;
      case "control_cancel_request": {
        const id = String(rec.request_id ?? "");
        if (this.asks.delete(id)) this.emit({ type: "ask_closed", id });
        return;
      }
      case "control_response":
        return;
      case "stream_event":
        if (!rec.parent_tool_use_id) this.onStream(rec.event ?? {});
        return;
      case "assistant":
        this.onAssistant(rec);
        return;
      case "user":
        this.onUser(rec);
        return;
      case "result":
        this.onResult(rec);
        return;
      case "system":
        this.onSystem(rec);
        return;
    }
  }
  onStream(e) {
    switch (e.type) {
      case "message_start": {
        const m = e.message ?? {};
        this.msg = { id: str(m.id) ?? null, model: str(m.model), blocks: new Map(), open: null, stop: null, usage: m.usage };
        this.streamBlocks = this.msg.blocks;
        this.turnText = false;
        this.turnError = false;
        this.emit({ type: "assistant_start" });
        return;
      }
      case "content_block_start": {
        const m = this.msg;
        if (!m || typeof e.index !== "number") return;
        const cb = e.content_block ?? {};
        m.open = e.index;
        if (cb.type === "text" || cb.type === "thinking") {
          m.blocks.set(e.index, { kind: cb.type, text: "", started: false, ended: false });
        } else if (typeof cb.id === "string" && typeof cb.name === "string") {
          m.blocks.set(e.index, { kind: "tool", text: "", started: true, ended: false, callId: cb.id, name: cb.name, args: {} });
          this.toolNames.set(cb.id, cb.name);
          if (!this.toolEmitted.has(cb.id)) {
            this.toolEmitted.add(cb.id);
            this.emit({ type: "tool_started", callId: cb.id, name: cb.name, args: {} });
          }
        }
        return;
      }
      case "content_block_delta": {
        const m = this.msg;
        const b = m && typeof e.index === "number" ? m.blocks.get(e.index) : null;
        if (!b) return;
        const d = e.delta ?? {};
        if (d.type === "text_delta" && b.kind === "text" && typeof d.text === "string" && d.text) {
          b.text += d.text;
          if (!b.started) {
            b.started = true;
            this.emit({ type: "assistant_block_start", index: e.index, kind: "text" });
          }
          this.turnText = true;
          this.emit({ type: "assistant_delta", index: e.index, kind: "text", delta: d.text });
        } else if (d.type === "thinking_delta" && b.kind === "thinking" && typeof d.thinking === "string" && d.thinking) {
          b.text += d.thinking;
          if (!b.started) {
            b.started = true;
            this.emit({ type: "assistant_block_start", index: e.index, kind: "thinking" });
          }
          this.emit({ type: "assistant_delta", index: e.index, kind: "thinking", delta: d.thinking });
        } else if (d.type === "input_json_delta" && b.kind === "tool" && typeof d.partial_json === "string") {
          b.partial = (b.partial ?? "") + d.partial_json;
        }
        return;
      }
      case "content_block_stop": {
        const m = this.msg;
        const b = m && typeof e.index === "number" ? m.blocks.get(e.index) : null;
        if (m && m.open === e.index) m.open = null;
        if (!b || b.ended) return;
        if (b.kind === "tool") {
          b.ended = true;
          try {
            if (b.partial) {
              b.args = JSON.parse(b.partial);
              this.emit({ type: "tool_started", callId: b.callId, name: b.name, args: b.args });
            }
          } catch {}
          return;
        }
        if (!b.started) return;
        b.ended = true;
        this.emit({ type: "assistant_block_end", index: e.index, kind: b.kind, text: b.text });
        return;
      }
      case "message_delta":
        if (this.msg) {
          if (typeof e.delta?.stop_reason === "string") this.msg.stop = e.delta.stop_reason;
          if (e.usage) this.msg.usage = { ...(this.msg.usage ?? {}), ...e.usage };
        }
        return;
      case "message_stop":
        this.endMessage();
        return;
    }
  }
  endMessage() {
    const m = this.msg;
    if (!m) return;
    this.msg = null;
    const max = Math.max(-1, ...m.blocks.keys());
    const content = [];
    for (let i = 0; i <= max; i++) {
      const b = m.blocks.get(i);
      if (!b) content.push(null);
      else if (b.kind === "tool") content.push({ type: "toolCall", callId: b.callId, name: b.name, args: b.args });
      else if (b.text) content.push({ type: b.kind, text: b.text });
      else content.push(null);
    }
    const stop = m.stop ? STOP[m.stop] ?? "stop" : undefined;
    const usage = usageFrom(m.usage);
    this.emit({
      type: "assistant_end",
      content,
      ...(stop ? { stopReason: stop } : {}),
      ...(usage ? { usage, model: m.model ? `anthropic/${m.model}` : undefined } : {}),
    });
  }
  onAssistant(rec) {
    const m = rec.message ?? {};
    const blocks = Array.isArray(m.content) ? m.content : [];
    if (rec.parent_tool_use_id) {
      const content = [];
      for (const b of blocks) {
        if (b.type === "text" && b.text) content.push({ type: "text", text: b.text });
        else if (b.type === "thinking" && b.thinking) content.push({ type: "thinking", text: b.thinking });
        else if (b.type === "tool_use") this.ensureTool(b);
      }
      if (content.length) this.emit({ type: "assistant_end", content, model: `anthropic/${m.model ?? ""}` });
      return;
    }
    for (const b of blocks) if (b.type === "tool_use") this.ensureTool(b);
    if (m.model === "<synthetic>" || !this.msg || (this.msg.id && m.id && this.msg.id !== m.id)) {
      const text = textOf(blocks);
      if (text || typeof rec.error === "string") {
        const isError = typeof rec.error === "string";
        const hint = rec.error === "authentication_failed" || rec.error === "billing_error" ? " Sign in with `claude auth login` in a terminal." : "";
        this.emit({
          type: "assistant_end",
          content: text ? [{ type: "text", text }] : [],
          stopReason: isError ? "error" : "stop",
          ...(isError ? { error: (text || rec.error) + hint } : {}),
        });
        this.turnText = true;
        if (isError) this.turnError = true;
      }
      return;
    }
    // Streaming: update blocks with completed content.
    const msg = this.msg;
    for (const b of blocks) {
      if (b.type === "tool_use") {
        for (const [, x] of msg.blocks) if (x.kind === "tool" && x.callId === b.id) x.args = b.input;
        continue;
      }
      if (b.type !== "text" && b.type !== "thinking") continue;
      const kind = b.type;
      const text = String(kind === "text" ? b.text ?? "" : b.thinking ?? "");
      let index = msg.open;
      if (index === null || msg.blocks.get(index)?.kind !== kind) {
        index = null;
        for (const [i, x] of msg.blocks) if (x.kind === kind && !x.ended) index = i;
      }
      if (index === null) continue;
      const x = msg.blocks.get(index);
      if (!text && !x.started) continue;
      x.text = text;
      x.started = true;
      x.ended = true;
      if (kind === "text") this.turnText = true;
      this.emit({ type: "assistant_block_end", index, kind, text });
    }
    if (typeof rec.error === "string") this.turnError = true;
  }
  ensureTool(b) {
    const callId = String(b.id);
    const name = String(b.name ?? "tool");
    this.toolNames.set(callId, name);
    if (!this.toolEmitted.has(callId)) {
      this.toolEmitted.add(callId);
      this.emit({ type: "tool_started", callId, name, args: b.input });
    } else {
      this.emit({ type: "tool_started", callId, name, args: b.input });
    }
  }
  onUser(rec) {
    const parent = str(rec.parent_tool_use_id);
    const c = rec.message?.content;
    if (rec.isReplay) {
      const uuid = str(rec.uuid);
      if (uuid && this.sent.has(uuid)) return;
      const text = typeof c === "string" ? c : textOf(c);
      if (!text.trim()) return;
      if (/^\s*<(local-command-stdout|local-command-stderr|command-name|local-command-caveat)>/.test(text)) return;
      this.emit({ type: "user_message", text, images: imagesOf(c).length, ...(imagesOf(c).length ? { imageBlocks: imagesOf(c) } : {}), source: "external" });
      return;
    }
    if (!Array.isArray(c)) return;
    const meta = Array.isArray(rec.tool_result_meta) ? rec.tool_result_meta : [];
    for (const b of c) {
      if (b?.type !== "tool_result") continue;
      const m = meta.find((x) => x?.id === b.tool_use_id);
      const declined = m?.permission_decision?.decision === "reject" || m?.non_execution_kind === "permission-rule";
      const name = this.toolNames.get(String(b.tool_use_id)) ?? "tool";
      let output = textOf(b.content);
      const t = rec.tool_use_result && typeof rec.tool_use_result === "object" ? rec.tool_use_result : null;
      if (name === "Read" && typeof t?.file?.content === "string") output = t.file.content;
      else if ((name === "Agent" || name === "Task") && Array.isArray(t?.content)) output = textOf(t.content) || output;
      this.emit({
        type: "tool_ended",
        callId: String(b.tool_use_id),
        name,
        isError: b.is_error === true,
        ...(declined ? { declined: true } : {}),
        output: capText(output),
        ...(t ? { result: t } : {}),
      });
    }
  }
  onResult(rec) {
    if (this.msg) this.endMessage();
    if (typeof rec.total_cost_usd === "number") this.totalCost = rec.total_cost_usd;
    const mu = rec.modelUsage ?? {};
    const win = Object.values(mu).map((x) => x?.contextWindow).find((x) => typeof x === "number");
    if (typeof win === "number") this.contextWindow = win;
    if (rec.is_error && !this.aborting && !this.turnError) {
      const errors = Array.isArray(rec.errors) ? rec.errors.filter((x) => typeof x === "string" && !x.startsWith("[ede_diagnostic]")) : [];
      const error = errors.join("\n") || str(rec.result) || String(rec.subtype ?? "error");
      this.emit({ type: "assistant_end", content: [], stopReason: "error", error });
    }
    if (rec.local_command && !this.turnText && typeof rec.result === "string" && rec.result) {
      this.emit({ type: "assistant_end", content: [{ type: "text", text: rec.result }], stopReason: "stop" });
    }
    this.turnText = false;
    this.turnError = false;
    this.emit({ type: "turn_end" });
    const aborted = this.aborting;
    this.aborting = false;
    this.activePrompt = false;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      this.toolEmitted.clear();
      this.emit({ type: "run_settled", aborted });
    }, 150);
    this.emitUsage();
  }
  onSystem(rec) {
    switch (rec.subtype) {
      case "init":
        if (typeof rec.session_id === "string" && rec.session_id !== this.sessionId) {
          this.sessionId = rec.session_id;
          this.emit({ type: "session", id: rec.session_id });
        }
        if (typeof rec.model === "string" && rec.model !== this.modelInfo().id) {
          this.modelValue = rec.model;
          this.emitModel();
        }
        if (typeof rec.permissionMode === "string" && rec.permissionMode !== this.permissionMode) {
          this.permissionMode = rec.permissionMode;
          this.emit({ type: "permission_mode", mode: rec.permissionMode });
        }
        return;
      case "session_state_changed":
        if (rec.state === "idle") {
          const aborted = this.aborting;
          this.aborting = false;
          this.activePrompt = false;
          this.toolEmitted.clear();
          this.emit({ type: "run_settled", aborted });
        } else if (rec.state === "running" && !this.activePrompt) {
          this.activePrompt = true;
          this.emit({ type: "run_started" });
        }
        return;
      case "session_title_changed":
        if (typeof rec.title === "string") this.emit({ type: "session", name: rec.title || null });
        return;
      case "notification":
        if (typeof rec.text === "string" && rec.text) this.emit({ type: "notice", level: rec.priority === "high" ? "warning" : "info", source: "notify", text: rec.text });
        return;
      case "api_retry":
        this.emit({ type: "notice", level: "warning", source: "notify", text: `Claude Code is retrying an API request (attempt ${rec.attempt ?? 1}).` });
        return;
    }
  }
  onControlRequest(rec) {
    const id = String(rec.request_id ?? "");
    const r = rec.request ?? {};
    switch (r.subtype) {
      case "can_use_tool":
        this.onCanUseTool(id, r);
        return;
      case "elicitation":
        this.reply(id, { action: "decline" });
        this.emit({ type: "notice", level: "warning", source: "host", text: "An MCP server asked for input the chat cannot show yet; declined. Use /tui to answer it there." });
        return;
      default:
        this.proc?.write({ type: "control_response", response: { subtype: "error", request_id: id, error: `Unsupported request: ${r.subtype}` } });
    }
  }
  onCanUseTool(id, r) {
    const name = String(r.tool_name ?? "tool");
    const input = r.input && typeof r.input === "object" ? r.input : {};
    if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
      const questions = input.questions.map((q, i) => ({
        id: `q${i}`,
        ...(typeof q.header === "string" ? { header: q.header } : {}),
        question: String(q.question ?? ""),
        options: Array.isArray(q.options) ? q.options.map((o) => ({ label: String(o.label ?? ""), ...(typeof o.description === "string" && o.description !== o.label ? { description: o.description } : {}) })) : [],
        multiSelect: q.multiSelect === true,
        allowOther: true,
      }));
      this.asks.set(id, { kind: "questions", request: r });
      this.emit({ type: "ask", ask: { id, kind: "questions", title: questions.length > 1 ? "Claude Code has some questions" : "Claude Code has a question", questions } });
      return;
    }
    if (name === "ExitPlanMode") {
      this.asks.set(id, { kind: "plan", request: r });
      this.emit({
        type: "ask",
        ask: {
          id,
          kind: "permission",
          title: "Claude Code's plan is ready",
          ...(typeof input.plan === "string" ? { message: input.plan } : {}),
          choices: [
            { id: "approve", label: "Approve", kind: "allow", description: "Leave plan mode and start; ask before edits" },
            { id: "approve_edits", label: "Approve, accept edits", kind: "other", description: "Leave plan mode and edit without asking" },
            { id: "keep", label: "Keep planning", kind: "deny", description: "Tell Claude what to change" },
          ],
        },
      });
      return;
    }
    const rules = Array.isArray(r.permission_suggestions) ? r.permission_suggestions.filter((s) => s?.type === "addRules" || s?.type === "addDirectories") : [];
    const choices = [
      { id: "allow", label: "Allow once", kind: "allow" },
      ...(rules.length && r.suppress_always_allow_rule !== true ? [{ id: "always", label: "Always allow", kind: "allow_always" }] : []),
      { id: "deny", label: "Deny", kind: "deny" },
    ];
    this.asks.set(id, { kind: "permission", request: r });
    const display = String(r.display_name ?? name);
    const message = [r.decision_reason, r.description].filter((x) => typeof x === "string" && x).join("\n") || undefined;
    this.emit({
      type: "ask",
      ask: {
        id,
        kind: "permission",
        title: typeof r.title === "string" && r.title ? r.title : `Allow ${display}?`,
        ...(message ? { message } : {}),
        tool: { name, args: input, ...(typeof r.tool_use_id === "string" ? { callId: r.tool_use_id } : {}) },
        choices,
      },
    });
  }
  answer(askId, a) {
    const ask = this.asks.get(askId);
    if (!ask) return;
    this.asks.delete(askId);
    const r = ask.request;
    const input = r.input && typeof r.input === "object" ? r.input : {};
    const toolUseID = typeof r.tool_use_id === "string" ? { toolUseID: r.tool_use_id } : {};
    const allow = (extra = {}) => this.reply(askId, { behavior: "allow", updatedInput: input, ...extra, ...toolUseID });
    const deny = (message) => this.reply(askId, { behavior: "deny", message, ...toolUseID });
    if (!a || a.cancelled) return deny(ask.kind === "questions" ? "The user dismissed the question." : "The user cancelled this.");
    if (ask.kind === "questions") {
      if (!a.answers) return deny("The user dismissed the question.");
      const answers = {};
      (input.questions ?? []).forEach((q, i) => {
        const v = a.answers[`q${i}`] ?? a.answers[String(q.question)];
        if (v !== undefined) answers[String(q.question)] = Array.isArray(v) ? v.join(", ") : v;
      });
      return allow({ updatedInput: { ...input, answers } });
    }
    const choice = a.choice ?? (a.confirmed !== undefined ? (a.confirmed ? "allow" : "deny") : "deny");
    const msg = a.message;
    if (ask.kind === "plan") {
      if (choice === "approve") return allow({ updatedPermissions: [{ type: "setMode", mode: "default", destination: "session" }] });
      if (choice === "approve_edits") return allow({ updatedPermissions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] });
      return deny(msg || "Keep planning: the user did not approve the plan yet.");
    }
    if (choice === "allow") return allow();
    if (choice === "always") {
      const rules = Array.isArray(r.permission_suggestions) ? r.permission_suggestions.filter((s) => s?.type === "addRules" || s?.type === "addDirectories") : [];
      return allow({ updatedPermissions: rules });
    }
    return deny(msg || "The user denied this.");
  }
  async prompt(p) {
    const proc = this.proc;
    if (!proc || proc.exited) throw new Error("Claude Code is not running");
    const uuid = p.id;
    this.sent.add(uuid);
    const priority = p.busy && p.mode === "followUp" ? "later" : "next";
    const content = p.images?.length
      ? [...p.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mimeType, data: i.data } })), ...(p.text ? [{ type: "text", text: p.text }] : [])]
      : p.text;
    if (!proc.write({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, uuid, priority })) throw new Error("Claude Code is not running");
    this.emit({ type: "user_message", text: p.text, images: (p.images ?? []).length, clientId: p.id });
    if (!p.busy) {
      this.activePrompt = true;
      this.aborting = false;
      this.emit({ type: "run_started" });
    }
    return { disposition: p.busy ? "queued" : "started" };
  }
  abort() {
    const p = this.proc;
    if (!p) return;
    this.aborting = true;
    p.control({ subtype: "interrupt", cancel_queued: true }, 0).catch(() => {});
    this.emit({ type: "thinking", level: null });
    // Fallback settle if the CLI never emits a result after an interrupt.
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      if (this.proc !== p || !this.activePrompt) return;
      this.activePrompt = false;
      this.aborting = false;
      this.toolEmitted.clear();
      this.emit({ type: "run_settled", aborted: true });
    }, 4000);
  }
  emitUsage() {
    this.emit({
      type: "usage",
      usage: {
        contextTokens: null,
        contextWindow: this.contextWindow,
        percent: null,
        cost: this.totalCost > 0 ? this.totalCost : null,
      },
    });
  }
  async listModels() {
    const p = this.proc;
    if (!p) return [];
    try {
      const r = await p.control({ subtype: "list_models" }, 15_000);
      if (Array.isArray(r?.models) && r.models.length) this.models = r.models;
    } catch {}
    return this.models.map((m) => ({ value: String(m.value), name: displayName(m) }));
  }
  async commands() {
    return this.commandList
      .filter((c) => c && typeof c.name === "string")
      .map((c) => ({ name: c.name, description: typeof c.description === "string" ? c.description : "", source: /\((user|project|plugin[^)]*|managed)\)\s*$/.test(c.description ?? "") ? "skill" : "extension" }));
  }
  async setModel(value) {
    await this.proc?.control({ subtype: "set_model", model: value }, 30_000);
    this.modelValue = value;
    this.emitModel();
  }
  async setThinking(level) {
    if (!EFFORT_LEVELS.includes(level)) throw new Error(`Claude Code's effort levels are ${EFFORT_LEVELS.join(", ")}`);
    await this.proc?.control({ subtype: "apply_flag_settings", settings: { effortLevel: level } }, 15_000);
    this.effort = level;
    this.emit({ type: "thinking", level });
  }
  async setPermissionMode(mode) {
    if (!MODES.some((m) => m.id === mode)) throw new Error(`Unknown permission mode: ${mode}`);
    const r = await this.proc?.control({ subtype: "set_permission_mode", mode }, 15_000);
    this.permissionMode = typeof r?.mode === "string" ? r.mode : mode;
    this.emit({ type: "permission_mode", mode: this.permissionMode });
  }
  async compact(instructions) {
    const text = instructions ? `/compact ${instructions}` : "/compact";
    this.proc?.write({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, uuid: randomUUID(), priority: "next" });
  }
  async setName(name) {
    await this.proc?.control({ subtype: "rename_session", title: name, source: "host" }, 15_000);
    this.emit({ type: "session", name: name || null });
  }
  async listSessions() {
    const root = join(process.env.HOME || homedir(), ".claude", "projects");
    const out = [];
    let dirs = [];
    try {
      dirs = readdirSync(root);
    } catch {
      return out;
    }
    for (const d of dirs) {
      try {
        for (const f of readdirSync(join(root, d))) {
          if (!f.endsWith(".jsonl")) continue;
          const full = join(root, d, f);
          let st;
          try {
            st = statSync(full);
          } catch {
            continue;
          }
          let name = f.replace(/\.jsonl$/, "");
          let cwd = null;
          try {
            const head = readFileSync(full, "utf8").slice(0, 4000);
            const m = /"cwd"\s*:\s*"([^"]+)"/.exec(head);
            if (m) cwd = m[1];
            const t = /"type"\s*:\s*"summary"[\s\S]*?"summary"\s*:\s*"([^"]+)"/.exec(head);
            if (t) name = t[1];
          } catch {}
          if (d.includes("-") && cwd && cwd !== this.opts.cwd) continue;
          out.push({ id: full, name, modified: st.mtimeMs, cwd: cwd ?? this.opts.cwd });
        }
      } catch {}
    }
    return out.sort((a, b) => b.modified - a.modified).slice(0, 50);
  }
  tuiCommand(session) {
    const base = this.opts.command ?? "claude";
    const id = session ? (session.endsWith(".jsonl") ? session.split(/[\\/]/).pop().replace(/\.jsonl$/, "") : session) : this.sessionId;
    return [base, ...(id ? ["--resume", id] : [])];
  }
  async dispose() {
    const p = this.proc;
    this.proc = null;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    if (p) await p.stop();
  }
}
