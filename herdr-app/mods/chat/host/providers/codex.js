// Codex as a provider: `codex app-server` (JSON-RPC over stdio). Uses the
// person's installed Codex CLI, login, settings, MCP servers and sessions.
// Protocol mapping adapted from ChmaraX/herdr-chat (MIT).

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { Proc, str, num, capText, toolKind } from "../util.js";

const MODES = [
  { id: "untrusted", label: "Ask first", description: "Asks before running any command that isn't known to be safe; edits stay in the workspace" },
  { id: "read-only", label: "Read only", description: "Reads files; asks before editing or running anything else" },
  { id: "auto", label: "Auto", description: "Edits files and runs commands in the workspace; asks before going outside it" },
  { id: "plan", label: "Plan", description: "Plan mode: proposes a plan instead of making changes" },
  { id: "full", label: "Full access", description: "No sandbox and no approvals (only when you choose it)" },
];
const PRESETS = {
  untrusted: { approvalPolicy: "untrusted", sandbox: "workspaceWrite", reviewer: "user" },
  "read-only": { approvalPolicy: "on-request", sandbox: "readOnly", reviewer: "user" },
  auto: { approvalPolicy: "on-request", sandbox: "workspaceWrite", reviewer: "user" },
  full: { approvalPolicy: "never", sandbox: "dangerFullAccess", reviewer: "user" },
  plan: { approvalPolicy: "on-request", sandbox: "readOnly", reviewer: "user", plan: true },
};
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.jsonl)?$/i;
const THREAD_CONFIG = { "tools.update_plan.enabled": true };
const TEXT_ITEMS = new Set(["agentMessage", "reasoning", "plan"]);
const NON_TOOLS = new Set(["userMessage", "agentMessage", "reasoning", "plan", "contextCompaction", "hookPrompt", "enteredReviewMode", "exitedReviewMode", "subAgentActivity"]);

function threadIdOf(session) {
  if (!session) return null;
  const m = UUID.exec(String(session).split(/[\\/]/).pop());
  return m ? m[1] : null;
}
function userText(content) {
  if (!Array.isArray(content)) return "";
  return content
    .filter((p) => p && p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("\n");
}
function itemArgs(item) {
  switch (item.type) {
    case "commandExecution":
      return { command: item.command, cwd: item.cwd };
    case "fileChange":
      return { changes: item.changes ?? [] };
    case "mcpToolCall":
      return { server: item.server, tool: item.tool, arguments: item.arguments };
    case "dynamicToolCall":
      return { tool: item.tool, arguments: item.arguments };
    case "webSearch":
      return { query: item.query ?? "" };
    case "imageView":
      return { path: item.path };
    case "collabAgentToolCall":
      return { tool: item.tool, prompt: item.prompt, receiverThreadIds: item.receiverThreadIds ?? [] };
    default: {
      const { id, type, status, ...rest } = item;
      return rest;
    }
  }
}
function itemOutput(item, streamed) {
  switch (item.type) {
    case "commandExecution":
      return str(item.aggregatedOutput) ?? streamed ?? "";
    case "fileChange":
      return item.status === "failed" ? "The patch did not apply." : "";
    case "mcpToolCall": {
      const parts = [];
      for (const b of item.result?.content ?? []) {
        if (b?.type === "text" && typeof b.text === "string") parts.push(b.text);
      }
      if (!parts.length && item.result?.structuredContent != null) parts.push(JSON.stringify(item.result.structuredContent, null, 2));
      if (item.error?.message) parts.push(String(item.error.message));
      return parts.join("\n");
    }
    case "dynamicToolCall": {
      const parts = [];
      for (const c of item.contentItems ?? []) if (c?.type === "inputText") parts.push(String(c.text ?? ""));
      return parts.join("\n");
    }
    case "webSearch":
      return Array.isArray(item.results) ? item.results.slice(0, 10).map((r) => [r?.title, r?.url].filter(Boolean).join(" — ")).join("\n") : "";
    case "collabAgentToolCall": {
      const states = item.agentsStates && typeof item.agentsStates === "object" ? Object.values(item.agentsStates) : [];
      return states.map((s) => str(s?.message) ?? (s?.status ? `(${s.status})` : "")).filter(Boolean).join("\n\n");
    }
    default:
      return streamed ?? "";
  }
}
function planStatus(s) {
  return s === "completed" ? "completed" : s === "inProgress" || s === "in_progress" ? "in_progress" : "pending";
}

export class CodexAdapter {
  constructor(opts) {
    this.opts = opts;
    this.id = "codex";
    this.name = "Codex";
    this.kind = "jsonrpc";
    this.capabilities = {
      steer: true,
      followUp: true,
      permissions: true,
      permissionModes: MODES,
      thinkingLevels: [],
      images: true,
      cost: false,
      compact: true,
      fork: false,
      rename: true,
      tui: true,
    };
    this.host = null;
    this.proc = null;
    this.thread = null;
    this.threadFile = null;
    this.fresh = true;
    this.models = [];
    this.settings = { model: null, modelProvider: "openai", effort: null, summary: null, approvalPolicy: null, approvalsReviewer: "user", sandboxPolicy: null, collaborationMode: "default" };
    this.turnOverrides = {};
    this.asks = new Map();
    this.skills = [];
    this.activeTurn = null;
    this.runOpen = false;
    this.aborting = false;
    this.tools = new Map();
    this.streamed = new Map();
    this.blockIndexes = new Map();
    this.streamContent = [];
    this.streamOpen = false;
    this.nextIndex = 0;
    this.emittedModel = "";
    this.usage = null;
    this.abortTimer = null;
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
  modelRef() {
    return this.settings.model ? `${this.settings.modelProvider || "openai"}/${this.settings.model}` : undefined;
  }
  async start(session) {
    const command = this.opts.command ?? "codex";
    const args = ["-c", "notify=[]", ...(this.opts.args ?? []), "app-server"];
    this.log(`spawn ${command} ${args.join(" ")}`);
    const p = new Proc({ command, args, cwd: this.opts.cwd, env: this.opts.env, label: "Codex", jsonrpc: false, maxLine: 64 << 20 });
    this.proc = p;
    p.onNotification = (m, params) => this.onNotification(m, params ?? {});
    p.onServerRequest = (id, m, params) => this.onServerRequest(id, m, params ?? {});
    p.onBadLine = (l) => this.log(`codex stdout (not JSON-RPC): ${String(l).slice(0, 160)}`);
    p.onExit = (info) => {
      if (this.proc !== p) return;
      this.proc = null;
      if (this.abortTimer) clearTimeout(this.abortTimer);
      this.activeTurn = null;
      this.runOpen = false;
      for (const [id] of [...this.asks]) {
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
    const init = await p.request("initialize", { clientInfo: { name: "herdr_chat", title: "Herdr chat", version: "0.1.0" }, capabilities: { experimentalApi: true } }, 30_000);
    const version = /^[^/\s]+\/(\d+\.\d+\.\d+[\w.-]*)/.exec(str(init?.userAgent) ?? "")?.[1] ?? null;
    this.emit({ type: "version", version });
    p.notify("initialized");
    p.request("model/list", { includeHidden: true }, 30_000)
      .then((r) => {
        this.models = Array.isArray(r?.data) ? r.data : [];
        this.emitModel();
      })
      .catch(() => {});
    const id = threadIdOf(session);
    if (id) {
      try {
        const r = await p.request("thread/resume", { threadId: id, excludeTurns: true, cwd: this.opts.cwd, config: THREAD_CONFIG }, 60_000);
        this.applyThread(r, true);
      } catch (e) {
        this.log(`thread/resume failed: ${e?.message ?? e}`);
        this.emit({ type: "notice", level: "warning", source: "host", text: `Could not resume the Codex session (${e?.message ?? e}); started a new one.` });
        const r = await p.request("thread/start", { cwd: this.opts.cwd, config: THREAD_CONFIG }, 60_000);
        this.applyThread(r, false);
      }
    } else {
      const r = await p.request("thread/start", { cwd: this.opts.cwd, config: THREAD_CONFIG }, 60_000);
      this.applyThread(r, false);
    }
    this.emitModel();
    return { streaming: false, hasHistory: Boolean(id) };
  }
  applyThread(r, resumed) {
    const t = r?.thread ?? {};
    this.thread = str(t.id) ?? null;
    this.threadFile = str(t.path) ?? null;
    this.fresh = !resumed;
    this.emit({ type: "session", id: this.thread, name: str(t.name) || null });
    this.applySettings({
      model: str(r?.model) ?? str(t.model) ?? null,
      modelProvider: str(r?.modelProvider) ?? str(t.modelProvider) ?? "openai",
      effort: str(r?.reasoningEffort) ?? str(t.reasoningEffort) ?? null,
      approvalPolicy: r?.approvalPolicy ?? null,
      approvalsReviewer: str(r?.approvalsReviewer) ?? "user",
      sandboxPolicy: r?.sandbox && typeof r.sandbox === "object" ? r.sandbox : null,
      collaborationMode: str(r?.collaborationMode?.mode) ?? "default",
    });
  }
  applySettings(patch) {
    this.settings = { ...this.settings, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
    this.emitModel();
    const s = this.settings;
    let mode = null;
    if (s.collaborationMode === "plan") mode = "plan";
    else {
      for (const [id, p] of Object.entries(PRESETS)) {
        if (p.plan) continue;
        if (p.approvalPolicy === s.approvalPolicy && p.sandbox === s.sandboxPolicy?.type && p.reviewer === (s.approvalsReviewer ?? "user")) {
          mode = id;
          break;
        }
      }
    }
    if (mode) {
      this.emit({ type: "capabilities", capabilities: { permissionModes: MODES } });
      this.emit({ type: "permission_mode", mode });
    }
  }
  emitModel() {
    const id = this.settings.model;
    if (!id) return;
    const m = this.models.find((x) => x.id === id || x.model === id);
    const efforts = Array.isArray(m?.supportedReasoningEfforts) ? m.supportedReasoningEfforts.map((e) => String(e.reasoningEffort)) : [];
    const effort = this.settings.effort ?? str(m?.defaultReasoningEffort) ?? null;
    const info = {
      provider: this.settings.modelProvider || "openai",
      id,
      name: str(m?.displayName) ?? id,
      reasoning: true,
      contextWindow: num(this.usage?.modelContextWindow) ?? null,
      input: Array.isArray(m?.inputModalities) ? m.inputModalities.map(String) : ["text", "image"],
    };
    const key = JSON.stringify([info, efforts, effort]);
    if (key === this.emittedModel) return;
    this.emittedModel = key;
    this.emit({ type: "model", model: info });
    this.emit({ type: "capabilities", capabilities: { thinkingLevels: efforts } });
    if (effort) this.emit({ type: "thinking", level: effort });
  }
  // ---- streamed assistant segment ----
  ensureSegment() {
    if (this.streamOpen) return;
    this.streamOpen = true;
    this.nextIndex = 0;
    this.blockIndexes = new Map();
    this.streamed = new Map();
    this.streamContent = [];
    this.emit({ type: "assistant_start" });
  }
  blockIndex(itemId, kind) {
    this.ensureSegment();
    let idx = this.blockIndexes.get(`${kind}:${itemId}`);
    if (idx === undefined) {
      idx = this.nextIndex++;
      this.blockIndexes.set(`${kind}:${itemId}`, idx);
      this.streamContent[idx] = null;
      this.emit({ type: "assistant_block_start", index: idx, kind });
    }
    return idx;
  }
  delta(itemId, kind, text) {
    if (!text) return;
    const idx = this.blockIndex(itemId, kind);
    this.streamed.set(`${kind}:${itemId}`, (this.streamed.get(`${kind}:${itemId}`) ?? "") + text);
    this.emit({ type: "assistant_delta", index: idx, kind, delta: text });
  }
  closeSegment(stopReason, error) {
    if (!this.streamOpen) return;
    this.streamOpen = false;
    this.emit({
      type: "assistant_end",
      content: this.streamContent,
      ...(stopReason ? { stopReason } : {}),
      ...(error ? { error } : {}),
      ...(this.modelRef() ? { model: this.modelRef() } : {}),
    });
    this.streamContent = [];
    this.blockIndexes = new Map();
    this.streamed = new Map();
  }
  onNotification(method, p) {
    const threadOk = !str(p.threadId) || p.threadId === this.thread;
    if (method.startsWith("account/")) return;
    switch (method) {
      case "turn/started":
        if (!threadOk) return;
        this.activeTurn = str(p.turn?.id) ?? null;
        if (this.fresh) {
          this.fresh = false;
          this.emit({ type: "session", id: this.thread, file: this.threadFile ?? this.thread });
        }
        if (!this.runOpen) {
          this.runOpen = true;
          this.emit({ type: "run_started" });
        }
        return;
      case "turn/completed":
        if (!threadOk) return;
        this.onTurnCompleted(p.turn ?? {});
        return;
      case "thread/name/updated":
        if (threadOk) this.emit({ type: "session", name: str(p.threadName) || null });
        return;
      case "thread/settings/updated":
        if (threadOk && p.threadSettings) {
          const s = p.threadSettings;
          this.applySettings({
            model: str(s.model),
            modelProvider: str(s.modelProvider),
            effort: str(s.effort) ?? null,
            approvalPolicy: s.approvalPolicy,
            approvalsReviewer: str(s.approvalsReviewer),
            sandboxPolicy: s.sandboxPolicy ?? null,
            collaborationMode: str(s.collaborationMode?.mode),
          });
        }
        return;
      case "thread/tokenUsage/updated": {
        if (!threadOk) return;
        const u = p.tokenUsage;
        if (u?.total) {
          this.usage = u;
          const tokens = num(u.last?.totalTokens) ?? num(u.total.totalTokens) ?? null;
          const win = num(u.modelContextWindow) ?? null;
          this.emit({
            type: "usage",
            usage: { contextTokens: tokens, contextWindow: win, percent: tokens !== null && win ? Math.round((tokens / win) * 1000) / 10 : null, cost: null },
          });
        }
        return;
      }
      case "serverRequest/resolved": {
        const id = String(p.requestId);
        if (this.asks.delete(id)) this.emit({ type: "ask_closed", id });
        return;
      }
      case "error":
        if (!threadOk) return;
        if (p.willRetry) this.emit({ type: "notice", level: "warning", source: "notify", text: `Codex will retry: ${str(p.error?.message) ?? "error"}` });
        else if (!this.activeTurn) this.emit({ type: "notice", level: "error", source: "host", text: `Codex: ${str(p.error?.message) ?? "error"}` });
        return;
      case "warning":
        if (threadOk) this.emit({ type: "notice", level: "warning", source: "notify", text: String(p.message ?? "") });
        return;
      case "item/started":
        if (threadOk) this.onItem("started", p.item);
        return;
      case "item/completed":
        if (threadOk) this.onItem("completed", p.item);
        return;
      case "item/agentMessage/delta":
        if (threadOk) this.delta(String(p.itemId), "text", str(p.delta) ?? "");
        return;
      case "item/plan/delta":
        if (threadOk) this.delta(String(p.itemId), "text", str(p.delta) ?? "");
        return;
      case "item/reasoning/summaryPartAdded":
        if (threadOk) {
          const k = `thinking:${String(p.itemId)}`;
          if (this.streamed.get(k)) this.delta(String(p.itemId), "thinking", "\n\n");
        }
        return;
      case "item/reasoning/summaryTextDelta":
      case "item/reasoning/textDelta":
        if (threadOk) this.delta(String(p.itemId), "thinking", str(p.delta) ?? "");
        return;
      case "item/commandExecution/outputDelta":
      case "item/fileChange/outputDelta": {
        if (!threadOk) return;
        const t = this.tools.get(String(p.itemId));
        if (!t) return;
        t.output = capText((t.output ?? "") + (str(p.delta) ?? ""));
        this.emit({ type: "tool_progress", callId: String(p.itemId), name: t.name, output: t.output });
        return;
      }
      case "item/mcpToolCall/progress": {
        if (!threadOk) return;
        const t = this.tools.get(String(p.itemId));
        if (!t || !str(p.message)) return;
        t.output = capText((t.output ? `${t.output}\n` : "") + p.message);
        this.emit({ type: "tool_progress", callId: String(p.itemId), name: t.name, output: t.output });
        return;
      }
      case "turn/plan/updated": {
        if (!threadOk) return;
        const steps = Array.isArray(p.plan) ? p.plan.map((s) => ({ text: String(s?.step ?? ""), status: planStatus(s?.status) })).filter((s) => s.text) : [];
        this.emit({ type: "plan", steps });
        return;
      }
    }
  }
  onItem(phase, item) {
    if (!item || typeof item !== "object" || typeof item.id !== "string") return;
    const id = item.id;
    const type = str(item.type) ?? "unknown";
    if (TEXT_ITEMS.has(type)) {
      const kind = type === "reasoning" ? "thinking" : "text";
      if (phase === "started") {
        this.blockIndex(id, kind);
        return;
      }
      const idx = this.blockIndex(id, kind);
      let text;
      if (type === "reasoning") {
        const summary = Array.isArray(item.summary) ? item.summary.map(String).filter(Boolean) : [];
        const raw = Array.isArray(item.content) ? item.content.map(String).filter(Boolean) : [];
        text = summary.join("\n\n") || raw.join("\n\n") || (this.streamed.get(`${kind}:${id}`) ?? "");
      } else text = str(item.text) ?? (this.streamed.get(`${kind}:${id}`) ?? "");
      if (text || this.streamed.has(`${kind}:${id}`)) {
        this.streamContent[idx] = kind === "thinking" ? { type: "thinking", text } : { type: "text", text };
        this.emit({ type: "assistant_block_end", index: idx, kind, text });
      }
      return;
    }
    if (type === "userMessage") {
      if (phase !== "completed") return;
      this.closeSegment("stop");
      const text = userText(item.content);
      const clientId = str(item.clientId);
      this.emit({
        type: "user_message",
        text,
        images: 0,
        ...(clientId ? { clientId } : { source: "external" }),
      });
      return;
    }
    if (type === "contextCompaction") {
      if (phase === "completed") {
        this.closeSegment("stop");
        this.emit({ type: "notice", level: "info", source: "compaction", text: "Compacted the conversation." });
      }
      return;
    }
    if (NON_TOOLS.has(type)) return;
    this.closeSegment("toolUse");
    const args = itemArgs(item);
    const open = this.tools.get(id);
    if (phase === "started") {
      if (!open) this.tools.set(id, { name: type, args, output: "" });
      this.emit({ type: "tool_started", callId: id, name: type, args });
      return;
    }
    if (str(item.status) === "inProgress") return;
    const t = this.tools.get(id) ?? { name: type, args, output: "" };
    this.tools.delete(id);
    const output = capText(itemOutput(item, t.output));
    const status = str(item.status);
    const failed = status === "failed" || status === "interrupted";
    const declined = status === "declined";
    const exitCode = num(item.exitCode);
    const result = { ...item };
    if (type === "fileChange" && Array.isArray(item.changes)) {
      // Normalize Codex fileChange into a unified diff for the tool card.
      const diffs = [];
      for (const c of item.changes) {
        const path = str(c.path) ?? "";
        const diff = str(c.diff) ?? "";
        if (diff) diffs.push(diff.startsWith("diff ") || diff.startsWith("--- ") ? diff : `--- ${path}\n+++ ${path}\n${diff}`);
      }
      if (diffs.length) result.diff = diffs.join("\n");
    }
    this.emit({
      type: "tool_ended",
      callId: id,
      name: type,
      args,
      isError: failed || declined || (exitCode !== undefined && exitCode !== 0),
      ...(declined ? { declined: true } : {}),
      output,
      result,
      ...(num(item.durationMs) !== undefined ? { durationMs: num(item.durationMs) } : {}),
    });
  }
  onTurnCompleted(turn) {
    const status = str(turn.status);
    const error = str(turn.error?.message);
    const aborted = status === "interrupted" || this.aborting;
    this.closeSegment(aborted ? "aborted" : status === "failed" ? "error" : "stop", status === "failed" ? error ?? "The turn failed" : undefined);
    for (const [id, t] of [...this.tools]) {
      this.tools.delete(id);
      this.emit({ type: "tool_ended", callId: id, name: t.name, args: t.args, isError: true, output: t.output ? `${t.output}\nInterrupted.` : "Interrupted." });
    }
    this.emit({ type: "turn_end" });
    this.activeTurn = null;
    this.aborting = false;
    if (this.abortTimer) clearTimeout(this.abortTimer);
    this.abortTimer = null;
    if (!this.runOpen) return;
    this.runOpen = false;
    this.emit({ type: "run_settled", aborted });
  }
  onServerRequest(id, method, p) {
    const askId = String(id);
    let ask = null;
    let open = { rpcId: id, method, params: p };
    const choicesFor = (available) => {
      const list = Array.isArray(available) && available.length ? available : ["accept", "acceptForSession", "decline", "cancel"];
      const choices = [];
      const decisions = new Map();
      const add = (c, d) => {
        choices.push(c);
        decisions.set(c.id, d);
      };
      list.forEach((d, i) => {
        if (d === "accept") add({ id: "accept", label: "Allow once", kind: "allow" }, d);
        else if (d === "acceptForSession") add({ id: "acceptForSession", label: "Always allow (this session)", kind: "allow_always" }, d);
        else if (d === "decline") add({ id: "decline", label: "Deny", kind: "deny" }, d);
        else if (d === "cancel") {
          if (!decisions.has("decline")) add({ id: "decline", label: "Deny", kind: "deny" }, "decline");
          add({ id: "cancel", label: "Deny and stop", kind: "deny" }, d);
        } else if (d && typeof d === "object") {
          if (d.acceptWithExecpolicyAmendment) add({ id: `amend${i}`, label: "Always allow this command", kind: "allow_always" }, d);
          else if (d.applyNetworkPolicyAmendment) add({ id: `net${i}`, label: "Always allow this host", kind: "allow_always" }, d);
        }
      });
      if (!decisions.has("decline")) add({ id: "decline", label: "Deny", kind: "deny" }, "decline");
      return { choices, decisions };
    };
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const { choices, decisions } = choicesFor(p.availableDecisions);
        open.decisions = decisions;
        const command = str(p.command) ?? "";
        ask = {
          id: askId,
          kind: "permission",
          title: "Run this command?",
          ...(str(p.reason) ? { message: p.reason } : {}),
          tool: { name: "commandExecution", args: { command, ...(p.cwd ? { cwd: p.cwd } : {}) }, callId: String(p.itemId) },
          choices,
        };
        break;
      }
      case "item/fileChange/requestApproval": {
        open.decisions = new Map([["accept", "accept"], ["acceptForSession", "acceptForSession"], ["decline", "decline"], ["cancel", "cancel"]]);
        const args = this.tools.get(String(p.itemId))?.args ?? { changes: [] };
        ask = {
          id: askId,
          kind: "permission",
          title: "Apply this change?",
          ...(str(p.reason) ? { message: p.reason } : {}),
          tool: { name: "fileChange", args, callId: String(p.itemId) },
          choices: [
            { id: "accept", label: "Allow once", kind: "allow" },
            { id: "acceptForSession", label: "Always allow (this session)", kind: "allow_always" },
            { id: "decline", label: "Deny", kind: "deny" },
            { id: "cancel", label: "Deny and stop", kind: "deny" },
          ],
        };
        break;
      }
      case "item/permissions/requestApproval": {
        open.perms = p.permissions ?? {};
        const msg = [str(p.reason), p.permissions?.network?.enabled ? "Network access" : null].filter(Boolean).join("\n");
        ask = {
          id: askId,
          kind: "permission",
          title: "Grant Codex more permissions?",
          ...(msg ? { message: msg } : {}),
          choices: [
            { id: "turn", label: "Allow for this turn", kind: "allow" },
            { id: "session", label: "Allow for this session", kind: "allow_always" },
            { id: "deny", label: "Deny", kind: "deny" },
          ],
        };
        break;
      }
      case "item/tool/requestUserInput":
      case "tool/requestUserInput": {
        const qs = Array.isArray(p.questions) ? p.questions : [];
        const questions = qs.map((q, i) => ({
          id: str(q.id) ?? `q${i}`,
          ...(str(q.header) ? { header: q.header } : {}),
          question: str(q.question) ?? "",
          options: (Array.isArray(q.options) ? q.options : []).map((o) => ({ label: String(o?.label ?? ""), ...(str(o?.description) ? { description: o.description } : {}) })),
          multiSelect: false,
          allowOther: q.isOther === true || !Array.isArray(q.options) || !q.options.length,
        }));
        ask = { id: askId, kind: "questions", title: questions.length === 1 ? questions[0].header || "Codex has a question" : "Codex has some questions", questions };
        break;
      }
      case "mcpServer/elicitation/request": {
        const server = str(p.serverName) ?? "an MCP server";
        const schema = p.requestedSchema ?? {};
        const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
        const questions = Object.entries(props).map(([key, s]) => {
          const enumVals = Array.isArray(s?.enum) ? s.enum.map(String) : [];
          const options = s?.type === "boolean" ? [{ label: "Yes" }, { label: "No" }] : enumVals.map((v) => ({ label: v }));
          return { id: key, question: str(s?.title) ?? str(s?.description) ?? key, options, multiSelect: s?.type === "array", allowOther: !options.length };
        });
        open.fields = props;
        ask = { id: askId, kind: "questions", title: `${server}: ${str(p.message) ?? "needs input"}`, questions };
        break;
      }
      default:
        this.proc?.respondError(id, -32601, `${method} is not supported by this client`);
        return;
    }
    this.asks.set(askId, open);
    this.emit({ type: "ask", ask });
  }
  answer(askId, a) {
    const open = this.asks.get(askId);
    const p = this.proc;
    if (!open || !p) return;
    this.asks.delete(askId);
    const cancelled = !a || a.cancelled === true;
    switch (open.method) {
      case "item/commandExecution/requestApproval":
      case "item/fileChange/requestApproval": {
        const choice = a?.choice ?? null;
        const decision = cancelled ? "cancel" : choice ? open.decisions?.get(choice) ?? "decline" : "decline";
        p.respond(open.rpcId, { decision });
        return;
      }
      case "item/permissions/requestApproval": {
        const choice = a?.choice ?? "deny";
        const perms = open.perms ?? {};
        if (cancelled || choice === "deny") p.respond(open.rpcId, { permissions: {}, scope: "turn" });
        else p.respond(open.rpcId, { permissions: perms, scope: choice === "session" ? "session" : "turn" });
        return;
      }
      case "item/tool/requestUserInput":
      case "tool/requestUserInput": {
        const answers = {};
        if (a?.answers) for (const [k, v] of Object.entries(a.answers)) answers[k] = { answers: Array.isArray(v) ? v : [v] };
        p.respond(open.rpcId, { answers });
        return;
      }
      case "mcpServer/elicitation/request": {
        if (cancelled) {
          p.respond(open.rpcId, { action: "cancel", content: null, _meta: null });
          return;
        }
        const content = {};
        if (a?.answers) {
          for (const [k, v] of Object.entries(a.answers)) {
            const s = open.fields?.[k] ?? {};
            const one = Array.isArray(v) ? v[0] ?? "" : v;
            if (s.type === "boolean") content[k] = one === "Yes" || one === "true";
            else if (s.type === "number" || s.type === "integer") content[k] = Number(one);
            else if (s.type === "array") content[k] = Array.isArray(v) ? v : [v];
            else content[k] = one;
          }
        }
        p.respond(open.rpcId, { action: "accept", content, _meta: null });
        return;
      }
    }
  }
  buildInput(p) {
    const input = [];
    if (p.text) input.push({ type: "text", text: p.text, text_elements: [] });
    const imgs = p.images ?? [];
    if (imgs.length) {
      const dir = join(this.opts.dataDir ?? process.cwd(), "attachments");
      mkdirSync(dir, { recursive: true });
      for (const img of imgs) {
        const ext = img.mimeType === "image/jpeg" ? "jpg" : img.mimeType === "image/gif" ? "gif" : img.mimeType === "image/webp" ? "webp" : "png";
        const file = join(dir, `codex-${randomUUID()}.${ext}`);
        writeFileSync(file, Buffer.from(img.data, "base64"));
        input.push({ type: "localImage", path: file });
      }
    }
    return input;
  }
  async prompt(p) {
    const proc = this.proc;
    if (!proc || proc.exited) throw new Error("Codex is not running");
    if (!this.thread) throw new Error("Codex has no thread open");
    const input = this.buildInput(p);
    if (p.busy) {
      if (this.activeTurn) {
        await proc.request("turn/steer", { threadId: this.thread, expectedTurnId: this.activeTurn, input, clientUserMessageId: p.id }, 30_000);
        return { disposition: "queued" };
      }
      throw new Error("Codex has no active turn to steer");
    }
    const params = { threadId: this.thread, input, clientUserMessageId: p.id, ...this.turnOverrides };
    if (!this.settings.summary) params.summary = "auto";
    await proc.request("turn/start", params, 60_000);
    this.turnOverrides = {};
    return { disposition: "started" };
  }
  abort() {
    const p = this.proc;
    if (!p) return;
    this.aborting = true;
    if (this.activeTurn) p.request("turn/interrupt", { threadId: this.thread, turnId: this.activeTurn }, 15_000).catch(() => {});
    if (this.abortTimer) clearTimeout(this.abortTimer);
    this.abortTimer = setTimeout(() => {
      this.abortTimer = null;
      if (!this.aborting) return;
      this.closeSegment("aborted");
      this.activeTurn = null;
      this.runOpen = false;
      this.aborting = false;
      this.emit({ type: "run_settled", aborted: true });
    }, 5000);
  }
  async updateSettings(patch) {
    const p = this.proc;
    if (!p) return;
    try {
      await p.request("thread/settings/update", { threadId: this.thread, ...patch }, 30_000);
    } catch (e) {
      if (e?.code !== -32601) throw e;
      Object.assign(this.turnOverrides, patch);
    }
  }
  async listModels() {
    if (!this.models.length && this.proc) {
      const r = await this.proc.request("model/list", { includeHidden: true }, 30_000);
      this.models = Array.isArray(r?.data) ? r.data : [];
    }
    return this.models.map((m) => ({ value: String(m.id), name: String(m.displayName ?? m.id) }));
  }
  async commands() {
    const out = [];
    if (this.proc) {
      try {
        const r = await this.proc.request("skills/list", { cwds: [this.opts.cwd] }, 15_000);
        const skills = (Array.isArray(r?.data) ? r.data : []).flatMap((d) => (Array.isArray(d?.skills) ? d.skills : []));
        this.skills = skills.filter((s) => typeof s?.name === "string" && s.enabled !== false).map((s) => ({ name: s.name, description: str(s.interface?.shortDescription) ?? str(s.description) ?? "" }));
        for (const s of this.skills) out.push({ name: s.name, description: s.description, source: "skill" });
      } catch {}
    }
    return out;
  }
  async setModel(value) {
    await this.listModels();
    const m = this.models.find((x) => x.id === value);
    if (this.models.length && !m) throw new Error(`Codex has no model "${value}"`);
    const efforts = Array.isArray(m?.supportedReasoningEfforts) ? m.supportedReasoningEfforts.map((e) => String(e.reasoningEffort)) : [];
    const effort = this.settings.effort && (!efforts.length || efforts.includes(this.settings.effort)) ? this.settings.effort : str(m?.defaultReasoningEffort) ?? null;
    const patch = { model: value, ...(effort ? { effort } : {}) };
    await this.updateSettings(patch);
    this.applySettings({ model: value, effort });
  }
  async setThinking(level) {
    await this.updateSettings({ effort: level });
    this.settings.effort = level;
    this.emit({ type: "thinking", level });
  }
  async setPermissionMode(mode) {
    const preset = PRESETS[mode];
    if (!preset) throw new Error(`Unknown permission mode "${mode}"`);
    const sandbox = preset.sandbox === "workspaceWrite" ? { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false } : preset.sandbox === "readOnly" ? { type: "readOnly", networkAccess: false } : { type: "dangerFullAccess" };
    const collaborationMode = { mode: preset.plan ? "plan" : "default", settings: { model: this.settings.model ?? "", reasoning_effort: this.settings.effort, developer_instructions: null } };
    const patch = { approvalPolicy: preset.approvalPolicy, approvalsReviewer: preset.reviewer, sandboxPolicy: sandbox, collaborationMode };
    await this.updateSettings(patch);
    this.applySettings({ approvalPolicy: preset.approvalPolicy, approvalsReviewer: preset.reviewer, sandboxPolicy: sandbox, collaborationMode: preset.plan ? "plan" : "default" });
  }
  async compact() {
    if (!this.proc || !this.thread) return;
    await this.proc.request("thread/compact/start", { threadId: this.thread }, 30_000);
  }
  async setName(name) {
    if (!this.proc || !this.thread) return;
    await this.proc.request("thread/name/set", { threadId: this.thread, name }, 15_000);
    this.emit({ type: "session", name: name || null });
  }
  async listSessions() {
    const p = this.proc;
    if (!p) return [];
    try {
      const r = await p.request("thread/list", { cwd: this.opts.cwd, limit: 50, sortKey: "updated_at" }, 30_000);
      return (Array.isArray(r?.data) ? r.data : []).filter((t) => typeof t.id === "string" && !t.ephemeral).map((t) => ({
        id: str(t.path) ?? t.id,
        name: str(t.name) || str(t.preview) || t.id,
        modified: (num(t.updatedAt) ?? 0) * 1000,
        cwd: str(t.cwd) ?? this.opts.cwd,
      }));
    } catch {
      return [];
    }
  }
  tuiCommand(session) {
    const base = this.opts.command ?? "codex";
    const id = threadIdOf(session) ?? this.thread ?? "";
    return [base, ...(this.opts.args ?? []), "resume", "--no-daemon", id];
  }
  async dispose() {
    const p = this.proc;
    this.proc = null;
    if (this.abortTimer) clearTimeout(this.abortTimer);
    if (p) await p.stop();
  }
}
