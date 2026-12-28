// The host's chat core: one provider conversation, a normalized timeline of
// blocks, the follow-up queue, pending approvals/questions and the snapshot +
// patch log served to the Herdr mod.

import { readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { createAdapter, PROVIDERS } from "./providers/index.js";
import { Snapshots } from "./snapshots.js";
import { capText, toolKind, toolTarget, buildDiff, resultExitCode, num, str } from "./util.js";
import { highlightLines } from "./highlight.js";
import { renderPlantumlFile } from "./plantuml.js";

const MAX_BLOCKS = 1200;
const MAX_PATCHES = 300;
// Herdr's mod fetch rejects responses over 8 MiB; keep state payloads well
// below that and page full snapshots instead.
const MAX_STATE_BYTES = 3 << 20;
const MAX_ATTACH = 16 << 20;
const IMAGE_MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

// The same fenced-code segmentation the mod uses (rich.js splitMarkdown): each
// code segment in order maps to block.codeBlocks[i].
function splitFences(text) {
  const lines = String(text ?? "").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const m = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)?.*$/.exec(lines[i]);
    if (!m) {
      i++;
      continue;
    }
    const fence = m[1];
    const lang = (m[2] || "").toLowerCase();
    i++;
    const body = [];
    const close = new RegExp("^ {0,3}" + (fence[0] === "`" ? "`" : "~") + "{" + fence.length + ",}\\s*$");
    while (i < lines.length && !close.test(lines[i])) {
      body.push(lines[i]);
      i++;
    }
    if (i < lines.length) i++;
    const code = body.join("\n");
    out.push({ lang, code, hi: highlightLines(lang, code) });
  }
  return out;
}

export class Chat {
  constructor(opts) {
    this.id = opts.id;
    this.provider = opts.provider;
    this.folder = opts.folder;
    this.dataDir = opts.dataDir;
    this.figureDir = opts.figureDir || join(this.dataDir, "figures");
    this.session = opts.session || null;
    this.hooks = opts.hooks ?? {};
    this.log = opts.log ?? (() => {});
    this.adapterOpts = { provider: opts.provider, cwd: opts.folder, command: opts.command, args: opts.args, env: opts.env, dataDir: opts.dataDir };
    this.info = {
      id: this.id,
      provider: this.provider,
      providerName: PROVIDERS[this.provider]?.name ?? this.provider,
      folder: this.folder,
      title: opts.title || null,
      sessionId: this.session,
      model: null,
      thinking: null,
      permissionMode: null,
      capabilities: {},
      permissionModes: [],
      thinkingLevels: [],
      commands: [],
      usage: null,
      status: "starting",
      error: null,
      version: null,
    };
    this.blocks = [];
    this.blockMap = new Map();
    this.pendingAsks = new Map();
    this.pendingSends = new Map();
    this.seenSends = new Set();
    this.queue = { steer: [], followUp: [] };
    this.seq = 0;
    this.patches = [];
    this.dirty = new Set();
    this.removed = [];
    this.flushTimer = null;
    this.infoDirty = true;
    this.queueDirty = false;
    this.forceReset = false;
    this.running = false;
    this.assistantKey = 0;
    this.assistantBlocks = new Map();
    this.assistantStarted = 0;
    this.closed = false;
    this.adapter = null;
    this.sessionRef = this.session;
    this.sentTitle = undefined;
    this.snapshots = new Snapshots({ chatId: this.id, stateDir: this.dataDir, folder: this.folder, log: (m) => this.log(m) });
    this.snapshotCursor = 0;
    this.replaying = false;
    this.frozen = null;
  }

  async start() {
    await this.openAdapter(this.sessionRef);
  }

  async openAdapter(session) {
    const def = PROVIDERS[this.provider];
    if (!def) throw new Error(`Unknown provider: ${this.provider}`);
    const adapter = createAdapter({ ...this.adapterOpts });
    this.adapter = adapter;
    adapter.host = { emit: (ev) => this.handleEvent(ev), log: (m) => this.log(m) };
    this.info.capabilities = { ...(adapter.capabilities ?? {}) };
    this.info.permissionModes = adapter.capabilities?.permissionModes ?? [];
    this.info.thinkingLevels = adapter.capabilities?.thinkingLevels ?? [];
    this.infoDirty = true;
    this.snapshotCursor = 0;
    try {
      this.replaying = true;
      try {
        await adapter.start(session || null);
      } finally {
        this.replaying = false;
      }
      const commands = await adapter.commands?.().catch(() => []);
      if (Array.isArray(commands)) this.info.commands = commands;
      this.info.status = "idle";
      this.infoDirty = true;
      this.flush(true);
      this.hooks.status?.("idle");
    } catch (e) {
      this.info.status = "error";
      this.info.error = e?.message ?? String(e);
      const last = [...this.blocks].reverse().find((b) => b.kind === "error");
      if (!last || Date.now() - (last.at ?? 0) > 2000) {
        this.addBlock({ kind: "error", text: `${this.info.providerName}: ${this.info.error}`, level: "error" });
      }
      this.flush(true);
      throw e;
    }
  }

  // ---- block helpers ----
  addBlock(block, immediate = false) {
    const id = block.id ?? newId(block.kind?.[0] ?? "b");
    const b = { id, at: Date.now(), ...block };
    this.blocks.push(b);
    this.blockMap.set(id, b);
    if (this.blocks.length > MAX_BLOCKS) {
      const drop = this.blocks.splice(0, this.blocks.length - MAX_BLOCKS);
      for (const d of drop) {
        if (this.dirty.delete(d.id)) this.removed.push(d.id);
        this.blockMap.delete(d.id);
      }
    }
    this.dirty.add(id);
    this.schedule(immediate);
    return b;
  }

  touch(block, immediate = false) {
    if (!block) return;
    if (!this.blockMap.has(block.id)) {
      this.blocks.push(block);
      this.blockMap.set(block.id, block);
    }
    this.dirty.add(block.id);
    this.schedule(immediate);
  }

  infoChanged(immediate = false) {
    this.infoDirty = true;
    this.schedule(immediate);
  }

  // Tell the host terminal's title (OSC 0) when the provider title changes;
  // an empty string means no title yet, so the host shows the provider name.
  syncTitle() {
    const title = this.info.title ?? "";
    if (this.sentTitle === title) return;
    this.sentTitle = title;
    this.hooks.title?.(title);
  }

  schedule(immediate = false) {
    if (immediate) return this.flush();
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flush(false);
      }, 60);
    }
  }

  flush(immediate = false, reset = false) {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const hasBlocks = this.dirty.size > 0 || this.removed.length > 0;
    if (!immediate && !hasBlocks && !this.infoDirty && !this.queueDirty && !this.forceReset) return;
    const seq = ++this.seq;
    const patch = {
      seq,
      info: { ...this.info },
      queue: { steer: [...this.queue.steer], followUp: [...this.queue.followUp] },
    };
    if (reset || this.forceReset) {
      // Full snapshots are fetched through /snapshot in bounded pages; a reset
      // only tells connected mods their patch cursor is stale.
      patch.reset = true;
    } else {
      if (hasBlocks) {
        patch.upsert = [...this.dirty].map((id) => this.blockMap.get(id)).filter(Boolean);
        if (this.removed.length) patch.remove = [...this.removed];
      }
    }
    this.dirty.clear();
    this.removed = [];
    this.infoDirty = false;
    this.queueDirty = false;
    this.forceReset = false;
    this.patches.push(patch);
    if (this.patches.length > MAX_PATCHES) this.patches.splice(0, this.patches.length - MAX_PATCHES);
    this.hooks.onPatch?.(patch);
    this.hooks.status?.(this.info.status);
    this.syncTitle();
  }

  snapshot() {
    return { seq: this.seq, info: { ...this.info }, blocks: this.blocks.map((b) => ({ ...b })), queue: { steer: [...this.queue.steer], followUp: [...this.queue.followUp] } };
  }

  stateSince(since) {
    if (since === this.seq) return { seq: this.seq, same: true };
    if (typeof since === "number" && since >= 0 && since < this.seq) {
      const last = this.patches[0]?.seq ?? 0;
      if (since >= last - 1) {
        const ps = this.patches.filter((p) => p.seq > since);
        if (ps.some((p) => p.reset) === false && ps.length && ps[0].seq === since + 1) {
          if (Buffer.byteLength(JSON.stringify(ps)) <= MAX_STATE_BYTES) return { seq: this.seq, patches: ps };
        }
      }
    }
    return { seq: this.seq, needSnapshot: true };
  }

  // A frozen snapshot served in bounded pages. Freezing the serialized blocks
  // lets a large history be transferred while the host keeps streaming.
  startFrozen() {
    const raw = this.blocks.map((b) => JSON.stringify(b));
    this.frozen = {
      id: randomBytes(6).toString("hex"),
      at: Date.now(),
      seq: this.seq,
      info: { ...this.info },
      queue: { steer: [...this.queue.steer], followUp: [...this.queue.followUp] },
      raw,
    };
    return this.frozen;
  }

  snapshotPage(sid, offset = 0) {
    let f = this.frozen;
    if (!sid || !f || f.id !== sid || Date.now() - f.at > 120_000) {
      f = this.startFrozen();
      offset = 0;
    }
    const total = f.raw.length;
    const start = Math.max(0, Math.min(total, Math.floor(offset) || 0));
    let end = start;
    let bytes = 0;
    while (end < total) {
      const n = Buffer.byteLength(f.raw[end]) + 1;
      if (end > start && bytes + n > MAX_STATE_BYTES) break;
      bytes += n;
      end++;
    }
    return {
      sid: f.id,
      seq: f.seq,
      info: f.info,
      queue: f.queue,
      total,
      offset: start,
      next: end < total ? end : null,
      blocks: f.raw.slice(start, end).map((s) => JSON.parse(s)),
    };
  }

  // ---- events from adapters ----
  handleEvent(ev) {
    if (!ev || this.closed) return;
    switch (ev.type) {
      case "user_message": {
        if (ev.clientId) {
          const existing = this.pendingSends.get(ev.clientId);
          if (existing) {
            existing.status = "confirmed";
            if (ev.text && !existing.text) existing.text = ev.text;
            this.pendingSends.delete(ev.clientId);
            this.touch(existing);
            this.hooks.transcript?.(`\n> ${existing.text}\n`);
            return;
          }
        }
        const block = this.addBlock({
          kind: "user",
          text: ev.text ?? "",
          images: ev.images ?? 0,
          source: ev.source ?? "external",
          from: ev.from ?? null,
          status: "confirmed",
        });
        if (this.replaying) this.bindSnapshot(block);
        this.hooks.transcript?.(`\n> ${block.text}\n`);
        return;
      }
      case "assistant_start":
        this.assistantKey++;
        this.assistantBlocks.clear();
        this.assistantStarted = Date.now();
        return;
      case "assistant_block_start": {
        const kind = ev.kind === "thinking" ? "thinking" : "assistant";
        const block = this.addBlock({ kind, text: "", streaming: true, startedAt: Date.now() });
        this.assistantBlocks.set(ev.index, block.id);
        return;
      }
      case "assistant_delta": {
        let id = this.assistantBlocks.get(ev.index);
        let block = id ? this.blockMap.get(id) : null;
        if (!block) {
          const kind = ev.kind === "thinking" ? "thinking" : "assistant";
          block = this.addBlock({ kind, text: "", streaming: true, startedAt: Date.now() });
          this.assistantBlocks.set(ev.index, block.id);
        }
        block.text = (block.text ?? "") + (ev.delta ?? "");
        if (block.codeBlocks) block.codeBlocks = undefined;
        this.touch(block);
        return;
      }
      case "assistant_block_end": {
        let id = this.assistantBlocks.get(ev.index);
        let block = id ? this.blockMap.get(id) : null;
        if (!block) {
          const kind = ev.kind === "thinking" ? "thinking" : "assistant";
          block = this.addBlock({ kind, text: ev.text ?? "", streaming: true, startedAt: Date.now() });
          this.assistantBlocks.set(ev.index, block.id);
        }
        if (typeof ev.text === "string" && ev.text) block.text = ev.text;
        block.streaming = false;
        block.durationMs = block.startedAt ? Date.now() - block.startedAt : undefined;
        this.updateHighlights(block);
        this.touch(block);
        if (block.kind === "assistant" && block.text) this.hooks.transcript?.(`${block.text}\n`);
        return;
      }
      case "assistant_end": {
        for (const [, id] of this.assistantBlocks) {
          const b = this.blockMap.get(id);
          if (b && b.streaming) {
            b.streaming = false;
            if (b.startedAt) b.durationMs = Date.now() - b.startedAt;
            this.updateHighlights(b);
            this.touch(b);
          } else if (b) this.updateHighlights(b);
        }
        const content = Array.isArray(ev.content) ? ev.content : [];
        // If a provider sent only a final message without deltas, add it.
        if (!this.assistantBlocks.size) {
          content.forEach((part, i) => {
            if (!part) return;
            if (part.type === "text" && part.text) {
              const b = this.addBlock({ kind: "assistant", text: part.text, streaming: false, durationMs: ev.durationMs, model: ev.model ?? null });
              this.assistantBlocks.set(i, b.id);
              this.updateHighlights(b);
            } else if (part.type === "thinking" && part.text) {
              const b = this.addBlock({ kind: "thinking", text: part.text, streaming: false, durationMs: ev.durationMs });
              this.assistantBlocks.set(i, b.id);
            } else if (part.type === "toolCall") {
              this.ensureTool(part.callId, part.name, part.args);
            }
          });
        }
        if (ev.model) this.info.lastModel = ev.model;
        if (ev.usage) {
          const prev = this.info.usage ?? {};
          const cost = ev.usage.cost !== null && ev.usage.cost !== undefined ? ev.usage.cost : prev.cost ?? null;
          this.info.usage = {
            contextTokens: prev.contextTokens ?? null,
            contextWindow: prev.contextWindow ?? this.info.model?.contextWindow ?? null,
            percent: prev.percent ?? null,
            cost,
            inputTokens: (prev.inputTokens ?? 0) + (ev.usage.input ?? 0),
            outputTokens: (prev.outputTokens ?? 0) + (ev.usage.output ?? 0),
          };
          if (this.info.usage.contextWindow && this.info.usage.contextTokens) this.info.usage.percent = Math.min(100, (this.info.usage.contextTokens / this.info.usage.contextWindow) * 100);
          this.infoDirty = true;
        }
        if (ev.stopReason === "error" && ev.error) this.addBlock({ kind: "error", text: ev.error, level: "error" });
        else if (ev.stopReason === "aborted") this.addBlock({ kind: "notice", text: "Stopped.", level: "info" }, false);
        return;
      }
      case "tool_call":
      case "tool_started": {
        const callId = String(ev.callId ?? newId("call"));
        let block = this.blockMap.get(`tool-${callId}`);
        if (!block) {
          const args = ev.args && typeof ev.args === "object" ? ev.args : {};
          block = this.addBlock({
            id: `tool-${callId}`,
            kind: "tool",
            callId,
            name: String(ev.name ?? "tool"),
            title: ev.title ?? null,
            toolKind: toolKind(ev.name, ev.kindHint, args),
            target: toolTarget(args),
            args,
            status: "running",
            output: "",
            startedAt: Date.now(),
          });
        } else if (ev.args && typeof ev.args === "object" && Object.keys(ev.args).length) {
          block.args = ev.args;
          block.target = toolTarget(ev.args) || block.target;
          this.touch(block);
        }
        if (ev.title && !block.title) block.title = ev.title;
        return;
      }
      case "tool_progress": {
        const block = this.blockMap.get(`tool-${ev.callId}`);
        if (!block) return;
        if (typeof ev.output === "string" && ev.output.length >= (block.output?.length ?? 0)) {
          block.output = capText(ev.output);
          this.touch(block);
        }
        return;
      }
      case "tool_ended": {
        const callId = String(ev.callId);
        let block = this.blockMap.get(`tool-${callId}`);
        if (!block) {
          const args = ev.args && typeof ev.args === "object" ? ev.args : {};
          block = this.addBlock({
            id: `tool-${callId}`,
            kind: "tool",
            callId,
            name: String(ev.name ?? "tool"),
            title: ev.title ?? null,
            toolKind: toolKind(ev.name, ev.kindHint, args),
            target: toolTarget(args),
            args,
            status: "running",
            output: "",
            startedAt: Date.now(),
          });
        }
        block.name = String(ev.name ?? block.name ?? "tool");
        if (ev.title && !block.title) block.title = ev.title;
        if (ev.args && typeof ev.args === "object" && Object.keys(ev.args).length) {
          block.args = ev.args;
          block.target = toolTarget(ev.args) || block.target;
        }
        const output = capText(ev.output ?? "", 200_000);
        block.output = output;
        block.status = ev.declined ? "denied" : ev.isError ? "error" : "done";
        block.exitCode = resultExitCode(ev.result);
        block.diff = buildDiff(block.name, block.args ?? {}, output, ev.result) ?? block.diff;
        if (ev.result !== undefined) block.result = ev.result;
        block.durationMs = num(ev.durationMs) ?? (block.startedAt ? Date.now() - block.startedAt : undefined);
        this.touch(block);
        this.hooks.transcript?.(`\n[tool ${block.name}${block.target ? ` ${block.target}` : ""}: ${block.status}]\n`);
        return;
      }
      case "ask": {
        const ask = ev.ask ?? {};
        const askId = String(ask.id ?? newId("ask"));
        const blockId = `ask-${askId}`;
        let block;
        if (ask.kind === "permission") {
          block = {
            id: blockId,
            kind: "approval",
            askId,
            title: ask.title ?? "Allow action?",
            message: ask.message ?? null,
            tool: ask.tool ?? null,
            choices: (Array.isArray(ask.choices) ? ask.choices : []).map((c) => ({ id: String(c.id), label: String(c.label ?? c.id), kind: c.kind ?? "other", description: c.description ?? null })),
            status: "pending",
          };
        } else if (ask.kind === "questions") {
          block = {
            id: blockId,
            kind: "question",
            askId,
            formKind: "questions",
            title: ask.title ?? "Question",
            questions: (Array.isArray(ask.questions) ? ask.questions : []).map((q, i) => ({
              id: String(q.id ?? `q${i}`),
              header: q.header ?? null,
              question: String(q.question ?? ""),
              options: (Array.isArray(q.options) ? q.options : []).map((o) => ({ label: String(o.label ?? o), description: o.description ?? null, recommended: !!o.recommended })),
              multiSelect: !!q.multiSelect,
              allowOther: q.allowOther !== false,
            })),
            status: "pending",
          };
        } else {
          // Pi extension dialogs: select / confirm / input / editor.
          block = {
            id: blockId,
            kind: "question",
            askId,
            formKind: ask.kind,
            title: ask.title ?? "Question",
            message: ask.message ?? null,
            options: (Array.isArray(ask.options) ? ask.options : []).map((o) => ({ label: String(o), description: null, recommended: false })),
            placeholder: ask.placeholder ?? null,
            prefill: ask.prefill ?? null,
            questions: [],
            status: "pending",
          };
        }
        this.addBlock(block, true);
        this.pendingAsks.set(askId, { blockId, ask });
        this.info.status = "blocked";
        this.infoDirty = true;
        this.schedule(true);
        this.hooks.status?.("blocked");
        return;
      }
      case "ask_closed": {
        const pending = this.pendingAsks.get(ev.id);
        if (!pending) return;
        this.pendingAsks.delete(ev.id);
        const block = this.blockMap.get(pending.blockId);
        if (block) {
          block.status = "closed";
          this.touch(block, true);
        }
        this.info.status = this.running ? "working" : "idle";
        this.infoDirty = true;
        this.flush(true);
        return;
      }
      case "plan": {
        const steps = Array.isArray(ev.steps) ? ev.steps : [];
        let block = [...this.blocks].reverse().find((b) => b.kind === "plan");
        if (!block) block = this.addBlock({ kind: "plan", steps });
        else {
          block.steps = steps;
          this.touch(block);
        }
        return;
      }
      case "notice": {
        if (!ev.text) return;
        this.addBlock({ kind: "notice", text: String(ev.text), level: ev.level ?? "info", source: ev.source ?? "host" });
        return;
      }
      case "title":
        this.info.title = ev.text ?? null;
        this.infoChanged();
        this.syncTitle();
        return;
      case "session":
        if (ev.id !== undefined) {
          this.info.sessionId = ev.id;
          this.sessionRef = ev.id;
          this.infoDirty = true;
        }
        if (ev.name !== undefined) {
          this.info.title = ev.name ?? this.info.title;
          this.infoDirty = true;
          this.syncTitle();
        }
        this.hooks.registry?.();
        return;
      case "model":
        if (ev.model) {
          this.info.model = { ...ev.model };
          if (this.info.usage && ev.model.contextWindow) {
            this.info.usage.contextWindow = ev.model.contextWindow;
          }
          this.infoDirty = true;
        }
        return;
      case "thinking":
        this.info.thinking = ev.level ?? null;
        this.infoDirty = true;
        return;
      case "permission_mode":
        this.info.permissionMode = ev.mode ?? null;
        this.infoDirty = true;
        return;
      case "capabilities": {
        const caps = ev.capabilities ?? {};
        this.info.capabilities = { ...(this.info.capabilities ?? {}), ...caps };
        if (Array.isArray(caps.permissionModes)) this.info.permissionModes = caps.permissionModes;
        if (Array.isArray(caps.thinkingLevels)) this.info.thinkingLevels = caps.thinkingLevels;
        this.infoDirty = true;
        return;
      }
      case "commands_changed":
        Promise.resolve(this.adapter?.commands?.())
          .then((list) => {
            if (Array.isArray(list)) {
              this.info.commands = list;
              this.infoDirty = true;
              this.schedule();
            }
          })
          .catch(() => {});
        return;
      case "usage":
        if (ev.usage) {
          const prev = this.info.usage ?? {};
          this.info.usage = {
            ...prev,
            ...ev.usage,
            cost: ev.usage.cost ?? prev.cost ?? null,
          };
          this.infoDirty = true;
        }
        return;
      case "version":
        this.info.version = ev.version ?? null;
        return;
      case "run_started":
        this.running = true;
        this.info.status = "working";
        this.info.error = null;
        this.infoDirty = true;
        this.flush(true);
        this.hooks.status?.("working");
        return;
      case "run_settled": {
        this.running = false;
        if (this.pendingAsks.size) this.info.status = "blocked";
        else this.info.status = "idle";
        this.infoDirty = true;
        for (const b of this.blocks) {
          if ((b.kind === "assistant" || b.kind === "thinking") && b.streaming) {
            b.streaming = false;
            this.dirty.add(b.id);
          }
        }
        this.flush(true);
        this.hooks.status?.(this.info.status);
        this.drainFollowUp();
        return;
      }
      case "turn_end":
        return;
      case "exited": {
        this.running = false;
        this.info.status = "error";
        const tail = (ev.stderrTail ?? "").trim().split("\n").slice(-6).join("\n");
        const msg = ev.spawnError ? `Could not start ${this.info.providerName}: ${ev.spawnError}` : `${this.info.providerName} exited${ev.code !== null && ev.code !== undefined ? ` (code ${ev.code})` : ""}${tail ? `\n${tail}` : ""}`;
        this.info.error = msg;
        this.addBlock({ kind: "error", text: msg, level: "error" }, true);
        for (const [id, p] of [...this.pendingAsks]) {
          this.pendingAsks.delete(id);
          const b = this.blockMap.get(p.blockId);
          if (b) {
            b.status = "closed";
            this.touch(b);
          }
        }
        this.infoDirty = true;
        this.flush(true);
        this.hooks.status?.("error");
        return;
      }
      case "retry":
        if (ev.phase === "start") this.addBlock({ kind: "notice", text: `Retrying (attempt ${ev.attempt ?? 1})…`, level: "warning" });
        return;
      default:
        return;
    }
  }

  updateHighlights(block) {
    if (!block || block.kind !== "assistant") return;
    if (block.streaming) return;
    try {
      const fences = splitFences(block.text ?? "");
      const next = fences.map((f) => f.hi);
      const prev = block.codeBlocks;
      const same = prev && prev.length === next.length && prev.every((p, i) => p && next[i] && p.lang === next[i].lang && JSON.stringify(p.lines) === JSON.stringify(next[i].lines));
      if (!same) block.codeBlocks = next;
      const diags = block.diagrams && typeof block.diagrams === "object" ? block.diagrams : {};
      block.diagrams = diags;
      fences.forEach((f, i) => {
        const kind = /^(plantuml|puml)$/i.test(f.lang) ? "plantuml" : null;
        if (!kind) return;
        const cur = diags[i];
        if (cur && cur.kind === kind && cur.source === f.code && (cur.path || cur.error || cur.loading)) return;
        diags[i] = { kind, source: f.code, loading: true };
        renderPlantumlFile(f.code, this.figureDir)
          .then((r) => {
            diags[i] = { kind, source: f.code, ...r };
            this.dirty.add(block.id);
            this.schedule();
          })
          .catch((e) => {
            diags[i] = { kind, source: f.code, error: String(e?.message ?? e).slice(0, 300) };
            this.dirty.add(block.id);
            this.schedule();
          });
      });
      this.dirty.add(block.id);
    } catch {}
  }

  ensureTool(callId, name, args) {
    const id = `tool-${callId}`;
    if (this.blockMap.has(id)) return;
    this.addBlock({
      id,
      kind: "tool",
      callId,
      name: String(name ?? "tool"),
      toolKind: toolKind(name, null, args),
      target: toolTarget(args),
      args: args ?? {},
      status: "running",
      output: "",
      startedAt: Date.now(),
    });
  }

  // ---- attachments ----
  prepareAttachments(list) {
    const out = [];
    for (const a of Array.isArray(list) ? list : []) {
      if (!a || typeof a.path !== "string") continue;
      const abs = resolve(a.path);
      const root = resolve(this.dataDir, "attachments");
      if (abs !== root && !abs.startsWith(root + sep)) continue;
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      if (!st.isFile() || st.size > MAX_ATTACH) continue;
      const mime = a.mime || IMAGE_MIME[extname(abs).toLowerCase()] || "application/octet-stream";
      const name = a.name || basename(abs);
      if (mime.startsWith("image/")) {
        try {
          const data = readFileSync(abs).toString("base64");
          out.push({ name, mime, path: abs, image: { data, mimeType: mime } });
        } catch {}
      } else {
        out.push({ name, mime, path: abs, image: null });
      }
    }
    return out;
  }

  // Snapshots are taken just before a user message reaches the provider, so
  // Revert on that message restores the workspace it was sent against.
  async snapshotFor(block, text) {
    if (!block || !this.snapshots) return;
    const snapId = await this.snapshots.snapshot(text, this.info.sessionId ?? null);
    if (typeof snapId !== "number") return;
    block.snapId = snapId;
    this.touch(block, true);
  }

  bindSnapshot(block) {
    const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    const want = norm(block.text);
    if (!want) return;
    const sid = this.info.sessionId ?? null;
    const entries = this.snapshots?.entries ?? [];
    for (let i = this.snapshotCursor; i < entries.length; i++) {
      const e = entries[i];
      if (!e) continue;
      if (e.sessionId && sid && e.sessionId !== sid) continue;
      if (norm(e.text) !== want) continue;
      block.snapId = i;
      this.snapshotCursor = i + 1;
      return;
    }
  }

  makeUserBlock(msg) {
    const attachments = (msg.attachments ?? []).map((a) => ({ name: a.name, path: a.path, mime: a.mime, image: Boolean(a.image) }));
    return this.addBlock({
      kind: "user",
      text: msg.text ?? "",
      clientId: msg.id,
      images: attachments.filter((a) => a.image).length,
      attachments,
      source: "composer",
      status: "pending",
    }, true);
  }

  async sendMessage(msg) {
    if (!msg || typeof msg.text !== "string") throw new Error("Invalid message");
    if (msg.id && this.seenSends.has(msg.id)) return { duplicate: true };
    if (!msg.text.trim() && !(msg.attachments?.length)) throw new Error("Nothing to send");
    if (msg.id) this.seenSends.add(msg.id);
    const prepared = this.prepareAttachments(msg.attachments);
    const images = prepared.filter((a) => a.image).map((a) => a.image);
    let text = msg.text;
    const files = prepared.filter((a) => !a.image);
    if (files.length) text += files.map((f) => `\n\n[file: ${f.name}]`).join("");
    const item = { id: msg.id || newId("m"), text, images, attachments: prepared };
    if (!this.adapter) throw new Error("Provider is not running");
    if (this.running || this.info.status === "working") {
      if (msg.mode === "steer" && this.info.capabilities?.steer) {
        const block = this.makeUserBlock({ ...msg, text: item.text, attachments: prepared });
        this.pendingSends.set(item.id, block);
        try {
          await this.snapshotFor(block, item.text);
          await this.adapter.prompt({ id: item.id, text: item.text, images, mode: "steer", busy: true });
          return { queued: false, disposition: "steer" };
        } catch (e) {
          block.status = "failed";
          this.touch(block, true);
          this.addBlock({ kind: "error", text: e?.message ?? String(e), level: "error" }, true);
          return { queued: false, error: e?.message ?? String(e) };
        }
      }
      this.queue.followUp.push({ id: item.id, text: item.text, attachments: prepared });
      this.queueDirty = true;
      this.flush(true);
      return { queued: true, disposition: "followUp" };
    }
    const block = this.makeUserBlock({ ...msg, text: item.text, attachments: prepared });
    this.pendingSends.set(item.id, block);
    this.running = true;
    this.info.status = "working";
    this.infoDirty = true;
    this.flush(true);
    this.hooks.status?.("working");
    await this.snapshotFor(block, item.text);
    try {
      const res = await this.adapter.prompt({ id: item.id, text: item.text, images, mode: "auto", busy: false });
      if (res?.disposition === "handled") {
        this.running = false;
        this.info.status = "idle";
        this.infoDirty = true;
        this.flush(true);
      }
      return { queued: false, disposition: res?.disposition ?? "started" };
    } catch (e) {
      this.running = false;
      this.info.status = "error";
      this.infoDirty = true;
      block.status = "failed";
      this.touch(block);
      this.addBlock({ kind: "error", text: e?.message ?? String(e), level: "error" }, true);
      this.flush(true);
      return { failed: true, error: e?.message ?? String(e) };
    }
  }

  async drainFollowUp() {
    if (this.running || this.closed) return;
    const next = this.queue.followUp.shift();
    if (!next) return;
    this.queueDirty = true;
    this.flush(true);
    const block = this.makeUserBlock({ id: next.id, text: next.text, attachments: next.attachments });
    this.pendingSends.set(next.id, block);
    this.running = true;
    this.info.status = "working";
    this.infoDirty = true;
    this.flush(true);
    await this.snapshotFor(block, next.text);
    try {
      await this.adapter.prompt({ id: next.id, text: next.text, images: (next.attachments ?? []).filter((a) => a.image).map((a) => a.image), mode: "auto", busy: false });
    } catch (e) {
      this.running = false;
      this.info.status = "error";
      block.status = "failed";
      this.touch(block);
      this.addBlock({ kind: "error", text: e?.message ?? String(e), level: "error" }, true);
      this.flush(true);
    }
  }

  // ---- operations ----
  async op(name, args = {}) {
    switch (name) {
      case "send":
        return this.sendMessage(args);
      case "queueRemove": {
        const i = this.queue.followUp.findIndex((q) => q.id === args.id);
        if (i < 0) return {};
        const [q] = this.queue.followUp.splice(i, 1);
        this.queueDirty = true;
        this.flush(true);
        return { text: q.text };
      }
      case "stop": {
        const queued = [...this.queue.steer, ...this.queue.followUp];
        this.queue = { steer: [], followUp: [] };
        this.queueDirty = true;
        this.flush(true);
        if (this.running || this.info.status === "working") this.adapter?.abort?.();
        return { queued: queued.map((q) => ({ id: q.id, text: q.text })) };
      }
      case "approve": {
        const pending = this.pendingAsks.get(args.askId);
        if (!pending) throw new Error("That approval is no longer open");
        this.pendingAsks.delete(args.askId);
        const block = this.blockMap.get(pending.blockId);
        const choice = (pending.ask.choices ?? []).find((c) => c.id === args.choice);
        const declined = args.cancelled || !args.choice || (choice && choice.kind === "deny");
        await this.adapter.answer(pending.ask.id ?? args.askId, args.cancelled ? { cancelled: true } : { choice: args.choice, ...(args.message ? { message: args.message } : {}) });
        if (block) {
          block.status = "answered";
          block.answer = args.cancelled ? "Cancelled" : `${declined ? "Denied" : "Allowed"}${choice ? ` · ${choice.label}` : ""}${args.message ? ` · ${args.message}` : ""}`;
          block.declined = declined;
          this.touch(block, true);
        }
        this.info.status = this.running ? "working" : "idle";
        this.infoDirty = true;
        this.flush(true);
        return {};
      }
      case "answer": {
        const pending = this.pendingAsks.get(args.askId);
        if (!pending) throw new Error("That question is no longer open");
        this.pendingAsks.delete(args.askId);
        const block = this.blockMap.get(pending.blockId);
        let answer;
        if (pending.ask.kind === "questions") {
          answer = args.cancelled ? { cancelled: true } : { answers: args.answers ?? {} };
        } else if (pending.ask.kind === "confirm") {
          answer = args.cancelled ? { cancelled: true } : { confirmed: !!args.confirmed };
        } else if (pending.ask.kind === "select" || pending.ask.kind === "input" || pending.ask.kind === "editor") {
          answer = args.cancelled ? { cancelled: true } : { value: args.value ?? "" };
        } else {
          answer = args.cancelled ? { cancelled: true } : { choice: args.choice, ...(args.message ? { message: args.message } : {}) };
        }
        await this.adapter.answer(pending.ask.id ?? args.askId, answer);
        if (block) {
          block.status = "answered";
          const val = args.cancelled ? "Cancelled" : args.value ?? args.choice ?? (args.confirmed !== undefined ? (args.confirmed ? "Yes" : "No") : null) ?? (args.answers ? Object.values(args.answers).flat().join(", ") : "Answered");
          block.answer = String(val);
          this.touch(block, true);
        }
        this.info.status = this.running ? "working" : "idle";
        this.infoDirty = true;
        this.flush(true);
        return {};
      }
      case "config": {
        const kind = args.kind;
        const value = args.value;
        if (kind === "model") await this.adapter.setModel(value);
        else if (kind === "thinking") await this.adapter.setThinking(value);
        else if (kind === "mode") await this.adapter.setPermissionMode(value);
        else throw new Error(`Unknown config: ${kind}`);
        this.infoDirty = true;
        this.flush(true);
        return {};
      }
      case "models":
        return { models: await this.adapter.listModels?.() ?? [] };
      case "sessions":
        return { sessions: await this.adapter.listSessions?.() ?? [] };
      case "commands":
        return { commands: await this.adapter.commands?.() ?? [] };
      case "compact":
        await this.adapter.compact?.(args.instructions);
        return {};
      case "tui": {
        const argv = this.adapter.tuiCommand?.(this.info.sessionId) ?? null;
        return { argv };
      }
      case "resume": {
        if (!args.session) throw new Error("Missing session");
        await this.switchSession(args.session);
        return {};
      }
      case "new": {
        await this.switchSession(null);
        return {};
      }
      case "reload": {
        await this.restart(this.info.sessionId);
        return {};
      }
      case "setTitle": {
        this.info.title = args.title || null;
        this.infoDirty = true;
        this.flush(true);
        return {};
      }
      case "debug":
        return { info: this.info, blocks: this.blocks.length, seq: this.seq };
      case "revert": {
        if (this.running || this.info.status === "working") throw new Error("Stop the agent before reverting");
        if (this.pendingAsks.size) throw new Error("Answer or cancel the pending request before reverting");
        if (this.queue.steer.length || this.queue.followUp.length) throw new Error("Clear queued messages before reverting");
        const block = this.blockMap.get(args.id);
        if (!block || block.kind !== "user") throw new Error("That message is no longer in this chat");
        if (typeof block.snapId !== "number") throw new Error("No workspace snapshot for that message");
        const res = await this.snapshots.restore(block.snapId);
        this.addBlock({
          kind: "notice",
          text: `Reverted workspace to before this message (${res.restored} file${res.restored === 1 ? "" : "s"} restored${res.removed ? `, ${res.removed} removed` : ""}). Ignored files were not touched.`,
          level: "info",
        }, true);
        return res;
      }
      case "close":
        await this.dispose();
        return {};
      default:
        throw new Error(`Unknown op: ${name}`);
    }
  }

  async switchSession(session) {
    const old = this.adapter;
    this.adapter = null;
    if (old) await old.dispose().catch(() => {});
    this.running = false;
    this.pendingAsks.clear();
    this.pendingSends.clear();
    this.queue = { steer: [], followUp: [] };
    this.blocks = [];
    this.blockMap.clear();
    this.dirty.clear();
    this.removed = [];
    this.patches = [];
    this.info = {
      ...this.info,
      sessionId: session,
      title: null,
      model: null,
      thinking: null,
      permissionMode: null,
      commands: [],
      usage: null,
      status: "starting",
      error: null,
    };
    this.sessionRef = session;
    this.forceReset = true;
    this.flush(true, true);
    await this.openAdapter(session);
    this.forceReset = true;
    this.flush(true, true);
  }

  async restart(session) {
    await this.switchSession(session);
  }

  async dispose() {
    this.closed = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    const adapter = this.adapter;
    this.adapter = null;
    if (adapter) await adapter.dispose().catch(() => {});
  }
}
