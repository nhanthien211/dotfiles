// Shared ACP v1 adapter (Agent Client Protocol, JSON-RPC 2.0 over stdio).
// Used by OpenCode (`opencode acp`) and omp (`omp acp`). It talks only to the
// CLI's own documented stdio protocol with the person's existing login and
// settings; it makes no provider HTTP calls and never writes auth/config.
// ACP design and mapping ideas adapted from ChmaraX/herdr-chat (MIT).

import { Proc, str, num, capText, extractOutput, toolKind, usageFrom, resultExitCode, MAX_LINE } from "../util.js";

const CLIENT_NAME = "herdr-chat";
const CLIENT_VERSION = "0.1.0";

function mapPermissionKind(kind) {
  switch (kind) {
    case "allow_once":
      return "allow";
    case "allow_always":
      return "allow_always";
    case "reject_once":
    case "reject_always":
      return "deny";
    default:
      return "other";
  }
}

function mapStopReason(raw) {
  switch (raw) {
    case "end_turn":
      return "stop";
    case "max_tokens":
    case "max_turn_requests":
      return "length";
    case "cancelled":
      return "aborted";
    case "refusal":
      return "error";
    default:
      return "stop";
  }
}

function toolArgsOf(u) {
  const raw = u.args ?? u.rawInput;
  if (raw && (typeof raw !== "object" || Object.keys(raw).length)) return raw;
  const p = str(u.locations?.[0]?.path);
  return p ? { path: p } : raw && typeof raw === "object" ? raw : {};
}

export class AcpAdapter {
  constructor(opts, profile) {
    this.opts = opts;
    this.profile = profile;
    this.id = profile.id;
    this.name = profile.name;
    this.kind = "acp";
    this.capabilities = {
      steer: false,
      followUp: true,
      permissions: true,
      permissionModes: profile.permissionModes ?? [],
      thinkingLevels: profile.thinkingLevels ?? [],
      images: true,
      cost: profile.cost !== false,
      compact: false,
      fork: false,
      rename: false,
      tui: true,
    };
    this.host = null;
    this.proc = null;
    this.sessionId = null;
    this.configOptions = [];
    this.availableModels = [];
    this.currentModelId = null;
    this.currentModeId = profile.permissionModes?.[0]?.id ?? "default";
    this.availableModes = [...(profile.permissionModes ?? [])];
    this.availableCommands = [];
    this.asks = new Map();
    this.contextUsed = null;
    this.contextWindow = null;
    this.cost = null;
    this.activePrompt = false;
    this.aborting = false;
    this.promptGen = 0;
    this.replaying = false;
    this.replayOut = [];
    this.assistantSeq = 0;
    this.openBlock = null; // {index, kind, text}
    this.blocks = [];
    this.inAssistant = false;
    this.turnStart = 0;
    this.nextIndex = 0;
    this.pendingUserReplay = null;
    this.toolSeen = new Map();
    this.titles = new Map();
  }

  get alive() {
    return Boolean(this.proc && !this.proc.exited);
  }

  emit(ev) {
    if (this.host) this.host.emit(ev);
  }
  emitAll(evs) {
    for (const ev of evs) this.emit(ev);
  }
  log(msg) {
    this.host?.log?.(msg);
  }

  // ---- config ----
  configOpt(id) {
    return this.configOptions.find((o) => o && o.id === id) ?? this.configOptions.find((o) => o && o.category === id);
  }

  modelInfo() {
    const opt = this.configOpt("model");
    if (opt && typeof opt.currentValue === "string") {
      const id = opt.currentValue;
      const found = Array.isArray(opt.options) ? opt.options.find((x) => x && x.value === id) : null;
      const thought = this.configOpt("thought_level");
      return {
        provider: this.profile.modelProvider,
        id,
        name: str(found?.name) ?? id,
        reasoning: Boolean(thought && Array.isArray(thought.options) && thought.options.length > 0),
        contextWindow: this.contextWindow,
        input: ["text", "image"],
      };
    }
    const id = this.currentModelId ?? "default";
    const found = this.availableModels.find((m) => m.modelId === id);
    return {
      provider: this.profile.modelProvider,
      id,
      name: found?.name ?? id,
      reasoning: true,
      contextWindow: this.contextWindow,
      input: ["text", "image"],
    };
  }

  modelRef() {
    const m = this.modelInfo();
    return `${m.provider}/${m.id}`;
  }

  emitConfig() {
    const thought = this.configOpt("thought_level");
    const levels = Array.isArray(thought?.options)
      ? thought.options.map((o) => str(o?.value)).filter(Boolean)
      : [];
    const modeOpt = this.configOpt("mode");
    if (modeOpt && Array.isArray(modeOpt.options) && modeOpt.options.length) {
      const list = modeOpt.options
        .filter((o) => o && typeof o.value === "string")
        .map((o) => ({ id: o.value, label: str(o.name) ?? o.value, ...(str(o.description) ? { description: o.description } : {}) }));
      if (list.length) this.availableModes = list;
    }
    const mode = str(modeOpt?.currentValue) ?? this.currentModeId;
    this.emit({ type: "model", model: this.modelInfo() });
    this.emit({
      type: "capabilities",
      capabilities: {
        thinkingLevels: levels,
        permissionModes: this.availableModes,
        steer: false,
        followUp: true,
        permissions: true,
        images: true,
        cost: this.profile.cost !== false,
        tui: true,
      },
    });
    if (typeof thought?.currentValue === "string") this.emit({ type: "thinking", level: thought.currentValue });
    else this.emit({ type: "thinking", level: null });
    if (mode) {
      this.currentModeId = mode;
      this.emit({ type: "permission_mode", mode });
    }
  }

  applySessionMeta(res) {
    if (Array.isArray(res?.configOptions)) this.configOptions = res.configOptions;
    if (res?.models && typeof res.models === "object") {
      if (Array.isArray(res.models.availableModels)) {
        this.availableModels = res.models.availableModels.filter((m) => typeof m?.modelId === "string").map((m) => ({ modelId: m.modelId, name: str(m.name) ?? m.modelId }));
      }
      if (typeof res.models.currentModelId === "string") this.currentModelId = res.models.currentModelId;
    }
    if (res?.modes && typeof res.modes === "object") {
      if (Array.isArray(res.modes.availableModes) && res.modes.availableModes.length) {
        this.availableModes = res.modes.availableModes
          .filter((m) => typeof m?.id === "string")
          .map((m) => ({ id: m.id, label: str(m.name) ?? m.id, ...(str(m.description) ? { description: m.description } : {}) }));
      }
      if (typeof res.modes.currentModeId === "string") this.currentModeId = res.modes.currentModeId;
    }
    this.emitConfig();
  }

  async start(session) {
    const args = [...(this.profile.args ?? ["acp"]), ...(this.opts.args ?? [])];
    const command = this.opts.command ?? this.profile.command;
    this.log(`spawn ${command} ${args.join(" ")}`);
    const p = new Proc({
      command,
      args,
      cwd: this.opts.cwd,
      env: this.opts.env,
      label: this.name,
      jsonrpc: true,
      maxLine: MAX_LINE,
    });
    this.proc = p;
    p.onNotification = (method, params) => {
      if (this.proc === p) this.onNotification(method, params);
    };
    p.onServerRequest = (id, method, params) => {
      if (this.proc === p) this.onServerRequest(id, method, params);
    };
    p.onBadLine = (line) => this.log(`${this.id} stdout (not JSON): ${String(line).slice(0, 200)}`);
    p.onExit = (info) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.activePrompt = false;
      for (const id of [...this.asks.keys()]) {
        this.asks.delete(id);
        this.emit({ type: "ask_closed", id });
      }
      this.emit({
        type: "exited",
        code: info.code,
        signal: info.signal,
        stderrTail: info.stderr,
        ...(info.spawnError ? { spawnError: info.spawnError } : {}),
        command,
      });
    };
    // A failed spawn is reported by the child error handler.
    const init = await p.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
      },
      30_000,
    );
    const version = str(init?.agentInfo?.version) ?? null;
    this.emit({ type: "version", version });
    if (init?.agentCapabilities?.promptCapabilities?.image === false) {
      this.emit({ type: "capabilities", capabilities: { images: false } });
    }
    if (session) {
      this.replaying = true;
      this.replayOut = [];
      this.resetMapper();
      this.sessionId = session;
      const titlesLoaded = this.refreshTitles(p);
      const res = await p.request("session/load", { sessionId: session, cwd: this.opts.cwd, mcpServers: [] }, 30_000);
      await titlesLoaded;
      const sid = str(res?.sessionId) ?? session;
      this.sessionId = sid;
      const replayEvents = this.finishReplay();
      this.replaying = false;
      this.emit({ type: "session", id: sid, name: this.titles.get(sid) ?? null });
      this.applySessionMeta(res);
      this.emitAll(replayEvents);
    } else {
      const res = await p.request("session/new", { cwd: this.opts.cwd, mcpServers: [] }, 30_000);
      const sid = str(res?.sessionId);
      if (!sid) throw new Error(`${this.name} did not return a sessionId`);
      this.sessionId = sid;
      this.contextUsed = 0;
      this.cost = null;
      this.emit({ type: "session", id: sid, name: null });
      this.applySessionMeta(res);
    }
    return { streaming: false, hasHistory: false };
  }

  resetMapper() {
    this.assistantSeq++;
    this.inAssistant = false;
    this.openBlock = null;
    this.blocks = [];
    this.nextIndex = 0;
    this.turnStart = 0;
    this.pendingUserReplay = null;
    this.toolSeen.clear();
  }

  ensureAssistant(out) {
    if (this.inAssistant) return;
    this.inAssistant = true;
    this.nextIndex = 0;
    this.openBlock = null;
    this.blocks = [];
    this.turnStart = Date.now();
    out.push({ type: "assistant_start" });
  }

  closeOpenBlock(out) {
    if (!this.openBlock) return;
    const { index, kind, text } = this.openBlock;
    this.openBlock = null;
    out.push({ type: "assistant_block_end", index, kind, text });
  }

  flushReplayUser(out) {
    if (!this.pendingUserReplay) return;
    const u = this.pendingUserReplay;
    this.pendingUserReplay = null;
    out.push({ type: "user_message", text: u.text, images: u.images, source: "external" });
  }

  finishReplay() {
    const out = [...(this.replayOut ?? [])];
    this.replayOut = [];
    this.flushReplayUser(out);
    if (this.inAssistant) {
      this.closeOpenBlock(out);
      out.push({ type: "assistant_end", content: this.blocks, stopReason: "stop", model: this.modelRef() });
    }
    this.resetMapper();
    return out;
  }

  finishTurn(opts = {}) {
    const out = [];
    if (this.pendingUserReplay) this.flushReplayUser(out);
    if (!this.inAssistant) {
      if (opts.stopReason === "error" || opts.stopReason === "aborted") {
        out.push({ type: "assistant_start" });
        out.push({
          type: "assistant_end",
          content: [],
          stopReason: opts.stopReason,
          ...(opts.error ? { error: opts.error } : {}),
          model: opts.model ?? this.modelRef(),
          ...(opts.usage ? { usage: opts.usage } : {}),
        });
      }
    } else {
      this.closeOpenBlock(out);
      out.push({
        type: "assistant_end",
        content: this.blocks,
        stopReason: opts.stopReason ?? "stop",
        ...(opts.error ? { error: opts.error } : {}),
        model: opts.model ?? this.modelRef(),
        ...(opts.usage ? { usage: opts.usage } : {}),
        durationMs: this.turnStart ? Math.max(0, Date.now() - this.turnStart) : undefined,
      });
    }
    this.inAssistant = false;
    this.openBlock = null;
    this.blocks = [];
    this.turnStart = 0;
    this.nextIndex = 0;
    return out;
  }

  onNotification(method, params) {
    if (method !== "session/update") return;
    const sid = str(params.sessionId);
    if (this.sessionId && sid && sid !== this.sessionId) return;
    const u = params.update;
    if (!u || typeof u !== "object") return;
    const kind = str(u.sessionUpdate);
    if (!kind) return;
    if (kind === "available_commands_update") {
      if (Array.isArray(u.availableCommands)) {
        this.availableCommands = u.availableCommands
          .filter((c) => typeof c?.name === "string" && c.name.trim())
          .map((c) => ({ name: String(c.name).replace(/^\//, ""), description: str(c.description) ?? "", source: "extension" }));
        this.emit({ type: "commands_changed" });
      }
      return;
    }
    if (kind === "usage_update") {
      const used = num(u.used);
      const size = num(u.size);
      if (used !== undefined) this.contextUsed = used;
      if (size !== undefined && size > 0) this.contextWindow = size;
      const cost = u.cost && typeof u.cost === "object" ? num(u.cost.amount) : undefined;
      if (cost !== undefined && (str(u.cost.currency) ?? "USD") === "USD") this.cost = cost;
      this.emitUsage();
      return;
    }
    if (kind === "config_option_update") {
      if (Array.isArray(u.configOptions)) {
        this.configOptions = u.configOptions;
        this.emitConfig();
      }
      return;
    }
    if (kind === "current_mode_update") {
      const mode = str(u.currentModeId);
      if (mode) {
        this.currentModeId = mode;
        const opt = this.configOpt("mode");
        if (opt) opt.currentValue = mode;
        this.emit({ type: "permission_mode", mode });
      }
      return;
    }
    const out = this.mapUpdate(u);
    if (this.replaying) {
      for (const ev of out) {
        if (ev.type === "permission_mode" || ev.type === "session") this.emit(ev);
        else this.replayOut.push(ev);
      }
    } else this.emitAll(out);
  }

  emitUsage() {
    const used = this.contextUsed;
    const win = this.contextWindow && this.contextWindow > 0 ? this.contextWindow : null;
    const percent = used !== null && win !== null ? Math.min(100, (used / win) * 100) : null;
    this.emit({ type: "usage", usage: { contextTokens: used, contextWindow: win, percent, cost: this.profile.cost ? this.cost : null } });
  }

  mapUpdate(u) {
    const out = [];
    const kind = str(u.sessionUpdate);
    if (!kind) return out;
    if (kind === "user_message_chunk") {
      if (this.inAssistant) out.push(...this.finishTurn({ stopReason: "stop" }));
      const c = u.content;
      if (!this.pendingUserReplay) this.pendingUserReplay = { text: "", images: 0 };
      if (c?.type === "text" && typeof c.text === "string") this.pendingUserReplay.text += c.text;
      else if (c?.type === "image") this.pendingUserReplay.images++;
      return out;
    }
    if (this.replaying) this.flushReplayUser(out);
    switch (kind) {
      case "agent_thought_chunk":
      case "agent_message_chunk": {
        const blockKind = kind === "agent_thought_chunk" ? "thinking" : "text";
        const c = u.content;
        const delta = c?.type === "text" && typeof c.text === "string" ? c.text : "";
        if (!delta) break;
        this.ensureAssistant(out);
        if (this.openBlock && this.openBlock.kind !== blockKind) this.closeOpenBlock(out);
        if (!this.openBlock) {
          const index = this.nextIndex++;
          this.openBlock = { index, kind: blockKind, text: "" };
          this.blocks[index] = { type: blockKind, text: "" };
          out.push({ type: "assistant_block_start", index, kind: blockKind });
        }
        const blk = this.blocks[this.openBlock.index];
        if (blk) blk.text += delta;
        this.openBlock.text += delta;
        out.push({ type: "assistant_delta", index: this.openBlock.index, kind: blockKind, delta });
        break;
      }
      case "tool_call": {
        this.ensureAssistant(out);
        this.closeOpenBlock(out);
        const callId = str(u.toolCallId) ?? `call_${this.nextIndex}`;
        const name = str(u.name) ?? str(u.title) ?? "tool";
        const args = toolArgsOf(u);
        const index = this.nextIndex++;
        this.blocks[index] = { type: "toolCall", callId, name, args };
        this.toolSeen.set(callId, { name, args, ended: false });
        const title = str(u.title) ?? null;
        out.push({ type: "tool_call", index, callId, name, args, kindHint: u.kind, title });
        out.push({ type: "tool_started", callId, name, args, kindHint: u.kind, title });
        const status = str(u.status);
        if (status === "completed" || status === "failed" || status === "cancelled") {
          this.toolSeen.get(callId).ended = true;
          out.push(this.toolEnded(u, status, callId, name, args));
        }
        break;
      }
      case "tool_call_update": {
        const callId = str(u.toolCallId);
        if (!callId) break;
        const prev = this.toolSeen.get(callId);
        const name = str(u.name) ?? prev?.name ?? str(u.title) ?? "tool";
        const nextArgs = u.args ?? u.rawInput;
        const args = prev ? (nextArgs && typeof nextArgs === "object" ? { ...(prev.args && typeof prev.args === "object" ? prev.args : {}), ...nextArgs } : prev.args) : toolArgsOf(u);
        if (!prev) {
          this.ensureAssistant(out);
          this.closeOpenBlock(out);
          const index = this.nextIndex++;
          this.blocks[index] = { type: "toolCall", callId, name, args: args ?? {} };
          this.toolSeen.set(callId, { name, args: args ?? {}, ended: false });
          const title = str(u.title) ?? null;
          out.push({ type: "tool_call", index, callId, name, args: args ?? {}, kindHint: u.kind, title });
          out.push({ type: "tool_started", callId, name, args: args ?? {}, kindHint: u.kind, title });
        }
        const status = str(u.status);
        const output = extractOutput(u);
        if (status === "completed" || status === "failed" || status === "cancelled") {
          const entry = this.toolSeen.get(callId);
          if (entry.ended) break;
          entry.ended = true;
          out.push(this.toolEnded(u, status, callId, name, args, output));
        } else if (output) out.push({ type: "tool_progress", callId, name, args, output });
        break;
      }
      case "plan": {
        const entries = Array.isArray(u.entries) ? u.entries : [];
        out.push({
          type: "plan",
          steps: entries
            .map((e) => ({
              text: str(e?.content) ?? str(e?.text) ?? "",
              status: e?.status === "completed" || e?.status === "done" ? "completed" : e?.status === "in_progress" || e?.status === "active" ? "in_progress" : "pending",
            }))
            .filter((s) => s.text),
        });
        break;
      }
      case "session_info_update": {
        const title = str(u.title);
        if (title) {
          if (this.sessionId) this.titles.set(this.sessionId, title);
          out.push({ type: "session", name: title });
        }
        break;
      }
    }
    return out;
  }

  toolEnded(u, status, callId, name, args, output) {
    const out = output ?? extractOutput(u);
    const exitCode = num(u.rawOutput?.exit_code) ?? num(u._meta?.terminal_exit?.exit_code);
    const result = u.rawOutput !== undefined ? u.rawOutput : exitCode !== undefined ? { exit_code: exitCode } : undefined;
    return {
      type: "tool_ended",
      callId,
      name,
      args,
      title: str(u.title) ?? null,
      kindHint: u.kind,
      isError: status === "failed" || (exitCode !== undefined && exitCode !== 0),
      ...(status === "cancelled" ? { declined: true } : {}),
      output: capText(out),
      ...(result !== undefined ? { result } : {}),
    };
  }

  onServerRequest(rpcId, method, params) {
    if (method === "session/request_permission") {
      const askId = `${this.id}-perm-${String(rpcId)}`;
      const tc = params.toolCall && typeof params.toolCall === "object" ? params.toolCall : {};
      const options = Array.isArray(params.options) ? params.options : [];
      const choices = options
        .filter((o) => typeof o?.optionId === "string")
        .map((o) => ({ id: o.optionId, label: str(o.name) ?? o.optionId, kind: mapPermissionKind(o.kind) }));
      if (!choices.length) {
        choices.push(
          { id: "allow_once", label: "Allow once", kind: "allow" },
          { id: "reject_once", label: "Deny", kind: "deny" },
        );
      }
      this.asks.set(askId, { rpcId, kind: "permission", optionIds: new Set(choices.map((c) => c.id)) });
      const seen = tc.toolCallId ? this.toolSeen.get(str(tc.toolCallId)) : null;
      const toolName = str(tc.name) ?? seen?.name ?? str(tc.title);
      const toolArgs = tc.args ?? tc.rawInput ?? seen?.args;
      const title = str(tc.title) ?? (toolName ? `Allow ${toolName}?` : "Allow action?");
      this.emit({
        type: "ask",
        ask: {
          id: askId,
          kind: "permission",
          title,
          ...(toolName ? { tool: { name: toolName, args: toolArgs, ...(str(tc.toolCallId) ? { callId: tc.toolCallId } : {}) } } : {}),
          choices,
        },
      });
      return;
    }
    if (method === "elicitation/create") {
      const askId = `${this.id}-form-${String(rpcId)}`;
      const schema = params?.requestedSchema ?? {};
      const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
      const questions = Object.entries(props).map(([key, v]) => ({
        id: key,
        question: str(v?.title) ?? str(v?.description) ?? key,
        options: Array.isArray(v?.enum) ? v.enum.map((x) => ({ label: String(x) })) : [],
        multiSelect: Array.isArray(v?.enum) && v?.type === "array",
        allowOther: true,
      }));
      this.asks.set(askId, { rpcId, kind: "form", questions });
      this.emit({
        type: "ask",
        ask: {
          id: askId,
          kind: "questions",
          title: str(params?.message) ?? "The agent asked a question",
          questions: questions.length ? questions : [{ id: "answer", question: str(params?.message) ?? "Answer", options: [], multiSelect: false, allowOther: true }],
        },
      });
      return;
    }
    this.proc?.respondError(rpcId, -32601, `Unsupported client method: ${method}`);
  }

  answer(askId, ans) {
    const open = this.asks.get(askId);
    if (!open) return;
    this.asks.delete(askId);
    if (open.kind === "permission") {
      if (!ans || ans.cancelled) this.proc?.respond(open.rpcId, { outcome: { outcome: "cancelled" } });
      else if (ans.choice && open.optionIds.has(ans.choice)) this.proc?.respond(open.rpcId, { outcome: { outcome: "selected", optionId: ans.choice } });
      else this.proc?.respond(open.rpcId, { outcome: { outcome: "cancelled" } });
      return;
    }
    if (open.kind === "form") {
      if (!ans || ans.cancelled) {
        this.proc?.respond(open.rpcId, { action: "decline" });
        return;
      }
      const content = {};
      for (const [k, v] of Object.entries(ans.answers ?? {})) content[k] = v;
      this.proc?.respond(open.rpcId, { action: "accept", content });
    }
  }

  async prompt(p) {
    const proc = this.proc;
    if (!proc || proc.exited) throw new Error(`${this.name} is not running`);
    if (!this.sessionId) throw new Error(`${this.name} has no session open`);
    if (this.activePrompt) throw new Error(`${this.name} is still working`);
    this.activePrompt = true;
    this.aborting = false;
    this.resetMapper();
    const gen = this.promptGen;
    const blocksOut = [];
    if (p.text) blocksOut.push({ type: "text", text: p.text });
    for (const img of p.images ?? []) blocksOut.push({ type: "image", data: img.data, mimeType: img.mimeType });
    if (!blocksOut.length) {
      this.activePrompt = false;
      throw new Error("Nothing to send");
    }
    this.emit({ type: "user_message", text: p.text, images: (p.images ?? []).length, clientId: p.id });
    this.emit({ type: "run_started" });
    proc
      .request("session/prompt", { sessionId: this.sessionId, prompt: blocksOut }, 0)
      .then(
        (res) => this.settle(proc, gen, { stopReason: mapStopReason(res?.stopReason), usage: usageFrom(res?.usage) }),
        (err) => {
          if (err && err.exited) return;
          this.settle(proc, gen, { stopReason: "error", error: err?.message ?? String(err) });
        },
      );
    return { disposition: "started" };
  }

  settle(proc, gen, end) {
    if (this.proc !== proc || gen !== this.promptGen) return;
    const aborted = this.aborting;
    this.activePrompt = false;
    this.aborting = false;
    const stopReason = aborted ? "aborted" : end.stopReason;
    this.emitAll(
      this.finishTurn({
        stopReason,
        model: this.modelRef(),
        ...(end.usage ? { usage: end.usage } : {}),
        ...(!aborted && end.error ? { error: end.error } : {}),
      }),
    );
    this.emit({ type: "turn_end" });
    this.emit({ type: "run_settled", aborted });
  }

  abort() {
    if (!this.proc || this.proc.exited || !this.sessionId) return;
    this.aborting = true;
    for (const [id, open] of this.asks) {
      this.asks.delete(id);
      this.proc.respond(open.rpcId, { outcome: { outcome: "cancelled" } });
      this.emit({ type: "ask_closed", id });
    }
    this.proc.notify("session/cancel", { sessionId: this.sessionId });
  }

  async dispose() {
    const p = this.proc;
    this.proc = null;
    this.promptGen++;
    this.activePrompt = false;
    if (p) await p.stop();
  }

  // Sessions carry their titles in session/list, not in session/load replay.
  async refreshTitles(proc) {
    try {
      const res = await proc.request("session/list", { cwd: this.opts.cwd }, 5_000);
      const list = Array.isArray(res?.sessions) ? res.sessions : [];
      for (const s of list) {
        if (typeof s?.sessionId !== "string") continue;
        this.titles.set(s.sessionId, str(s.title) ?? null);
      }
    } catch {}
  }

  async listSessions() {
    const proc = this.proc;
    if (!proc || proc.exited) return [];
    const res = await proc.request("session/list", { cwd: this.opts.cwd }, 15_000);
    const raw = Array.isArray(res?.sessions) ? res.sessions.filter((s) => typeof s?.sessionId === "string") : [];
    return raw.map((s) => {
      const title = str(s.title) ?? null;
      this.titles.set(s.sessionId, title);
      const updated = str(s.updatedAt);
      return {
        id: s.sessionId,
        name: title ?? s.sessionId,
        modified: updated ? Date.parse(updated) || 0 : 0,
        cwd: str(s.cwd) ?? this.opts.cwd,
      };
    });
  }

  async listModels() {
    const opt = this.configOpt("model");
    if (opt && Array.isArray(opt.options) && opt.options.length) {
      return opt.options.filter((o) => typeof o?.value === "string").map((o) => ({ value: o.value, name: str(o.name) ?? o.value }));
    }
    return this.availableModels.map((m) => ({ value: m.modelId, name: m.name }));
  }

  async commands() {
    return this.availableCommands;
  }

  async setModel(value) {
    const proc = this.proc;
    if (!proc || !this.sessionId) return;
    const opt = this.configOpt("model");
    if (opt && Array.isArray(opt.options) && opt.options.some((o) => o?.value === value)) {
      const configId = str(opt.id) ?? "model";
      try {
        const res = await proc.request("session/set_config_option", { sessionId: this.sessionId, configId, value }, 15_000);
        if (Array.isArray(res?.configOptions)) this.configOptions = res.configOptions;
        else opt.currentValue = value;
        this.emitConfig();
        return;
      } catch (e) {
        if (e?.code !== -32601) throw e;
        opt.currentValue = value;
      }
    }
    await proc.request("session/set_model", { sessionId: this.sessionId, modelId: value }, 15_000);
    this.currentModelId = value;
    this.emitConfig();
  }

  async setThinking(level) {
    const proc = this.proc;
    if (!proc || !this.sessionId) return;
    const opt = this.configOpt("thought_level");
    const configId = str(opt?.id) ?? "thought_level";
    const res = await proc.request("session/set_config_option", { sessionId: this.sessionId, configId, value: level }, 15_000);
    if (Array.isArray(res?.configOptions)) this.configOptions = res.configOptions;
    this.emitConfig();
  }

  async setPermissionMode(mode) {
    const proc = this.proc;
    if (!proc || !this.sessionId) return;
    try {
      await proc.request("session/set_mode", { sessionId: this.sessionId, modeId: mode }, 15_000);
    } catch (e) {
      if (e?.code !== -32601) throw e;
      const opt = this.configOpt("mode");
      const configId = str(opt?.id) ?? "mode";
      const res = await proc.request("session/set_config_option", { sessionId: this.sessionId, configId, value: mode }, 15_000);
      if (Array.isArray(res?.configOptions)) this.configOptions = res.configOptions;
    }
    this.currentModeId = mode;
    const opt = this.configOpt("mode");
    if (opt) opt.currentValue = mode;
    this.emit({ type: "permission_mode", mode });
  }

  async compact() {
    throw new Error(`${this.name} can't compact from the chat`);
  }

  tuiCommand(session) {
    const raw = session || this.sessionId || "";
    // Profiles that need the ACP session id reshaped for their TUI do it here;
    // OpenCode's TUI wants the full `ses_...` id and rejects anything else.
    const id = this.profile.tuiSessionId ? this.profile.tuiSessionId(raw) : raw;
    const base = this.opts.command ?? this.profile.command;
    return [base, ...this.profile.tuiArgs(id)];
  }
}
