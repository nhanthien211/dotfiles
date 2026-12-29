// OpenCode's exported session JSON into the Claude-like records that the shared timeline
// builder already knows how to lay out. Pure data in/data out so Node can test it directly.
import { buildTimeline, askQuestions, askAnswers } from "../claude/parse.js";

export { buildTimeline, askQuestions, askAnswers };

/** "deepseek-v4.1-flash" -> "Deepseek V4.1 Flash"; an already readable name is left alone. */
export function modelLabel(id) {
  const s = String(id ?? "").trim();
  if (!s) return "";
  if (/[A-Z]/.test(s) || /\s/.test(s)) return s;
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const iso = (ms) => { const n = Number(ms); return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : undefined; };

function mapTool(part) {
  const i = part.state?.input ?? {};
  switch (part.name) {
    case "shell":
      return ["Bash", { command: String(i.command ?? ""), ...(i.workdir ? { workdir: i.workdir } : {}) }];
    case "read":
      return ["Read", { file_path: String(i.path ?? ""), ...(i.offset ? { offset: i.offset } : {}), ...(i.limit ? { limit: i.limit } : {}) }];
    case "write":
      return ["Write", { file_path: String(i.path ?? ""), content: String(i.content ?? "") }];
    case "edit":
      return ["Edit", { file_path: String(i.path ?? ""), old_string: String(i.oldString ?? ""), new_string: String(i.newString ?? "") }];
    case "grep":
      return ["Grep", { pattern: String(i.pattern ?? ""), ...(i.path ? { path: i.path } : {}) }];
    case "glob":
      return ["Glob", { pattern: String(i.pattern ?? "") }];
    case "webfetch":
      return ["WebFetch", { url: String(i.url ?? "") }];
    case "websearch":
      return ["WebSearch", { query: String(i.query ?? "") }];
    case "subagent":
      return ["Agent", { description: String(i.description ?? i.agent ?? ""), prompt: String(i.prompt ?? "") }];
    case "question":
      return ["AskUserQuestion", { questions: Array.isArray(i.questions) ? i.questions : [] }];
    case "todowrite":
      return ["TodoWrite", { todos: Array.isArray(i.todos) ? i.todos : [] }];
    default:
      return [String(part.name ?? "tool"), i];
  }
}

function toolResultText(part) {
  const s = part.state ?? {};
  if (Array.isArray(s.content)) {
    const text = s.content
      .map((c) => (c?.type === "text" ? String(c.text ?? "") : c?.type === "image" ? "[image]" : ""))
      .filter(Boolean)
      .join("\n");
    if (text) return text;
  }
  if (typeof s.content === "string" && s.content) return s.content;
  if (s.error?.message) return String(s.error.message);
  return "";
}

function answersOf(part) {
  const answers = part.state?.metadata?.answers;
  if (!Array.isArray(answers)) return null;
  const out = {};
  const qs = part.state?.input?.questions ?? [];
  answers.forEach((a, i) => {
    const q = qs[i]?.question;
    if (!q) return;
    out[q] = Array.isArray(a) ? a.join(", ") : String(a ?? "");
  });
  return out;
}

/** OpenCode export ({info, messages}) -> Claude-like JSONL records for buildTimeline. */
export function recordsFromExport(data) {
  const info = data?.info ?? {};
  const cwd = info.location?.directory ?? null;
  const records = [];
  let seq = 0;
  const uid = (prefix, id) => id || `${prefix}-${++seq}`;
  if (info.title) records.push({ type: "custom-title", customTitle: String(info.title) });
  let lastAgent = null;

  for (const msg of data?.messages ?? []) {
    const at = msg?.time?.created;
    if (msg?.type === "agent-switched" && msg.agent) {
      if (msg.agent !== lastAgent) {
        records.push({ type: "permission-mode", permissionMode: String(msg.agent) });
        lastAgent = String(msg.agent);
      }
      continue;
    }
    if (msg?.type === "compaction") {
      records.push({ type: "system", subtype: "compact_boundary", timestamp: iso(at) });
      continue;
    }
    if (msg?.type === "user") {
      const text = String(msg.text ?? "");
      if (!text.trim()) continue;
      records.push({
        type: "user",
        uuid: uid("u", msg.id),
        parentUuid: null,
        timestamp: iso(at),
        cwd,
        message: { role: "user", content: text },
      });
      continue;
    }
    if (msg?.type !== "assistant") continue;
    if (msg.agent && msg.agent !== lastAgent) {
      records.push({ type: "permission-mode", permissionMode: String(msg.agent) });
      lastAgent = String(msg.agent);
    }
    const blocks = [];
    const tools = [];
    for (const part of msg.content ?? []) {
      if (part?.type === "reasoning" && String(part.text ?? "").trim()) {
        blocks.push({ type: "thinking", thinking: String(part.text) });
      } else if (part?.type === "text" && String(part.text ?? "").trim()) {
        blocks.push({ type: "text", text: String(part.text) });
      } else if (part?.type === "tool") {
        const [name, input] = mapTool(part);
        blocks.push({ type: "tool_use", id: String(part.id ?? uid("tool", null)), name, input });
        if (part.state?.status && part.state.status !== "running") tools.push({ part, name });
      }
    }
    if (!blocks.length) continue;
    const tok = msg.tokens;
    const usage = tok ? {
      input_tokens: num(tok.input),
      output_tokens: num(tok.output),
      cache_read_input_tokens: num(tok.cache?.read),
      cache_creation_input_tokens: num(tok.cache?.write),
    } : undefined;
    const msgTime = msg.time ?? {};
    records.push({
      type: "assistant",
      uuid: uid("a", msg.id),
      parentUuid: null,
      timestamp: iso(msgTime.created ?? at),
      cwd,
      version: msg.model?.providerID ?? null,
      message: {
        role: "assistant",
        model: msg.model?.id ?? null,
        content: blocks,
        ...(usage ? { usage } : {}),
      },
    });
    for (const { part, name } of tools) {
      const state = part.state ?? {};
      const ok = state.status === "completed" && (state.metadata?.exit == null || state.metadata.exit === 0);
      const result = {
        type: "user",
        uuid: `res:${part.id ?? ++seq}`,
        parentUuid: null,
        timestamp: iso(part.time?.completed ?? part.time?.ran ?? part.time?.created ?? msgTime.completed ?? msgTime.created ?? at),
        cwd,
        message: {
          role: "user",
          content: [{
            type: "tool_result",
            tool_use_id: String(part.id ?? ""),
            content: [{ type: "text", text: toolResultText(part) }],
            is_error: !ok,
          }],
        },
      };
      if (name === "AskUserQuestion") {
        const answers = answersOf(part);
        if (answers) result.toolUseResult = { answers };
      }
      records.push(result);
    }
  }
  return records;
}
