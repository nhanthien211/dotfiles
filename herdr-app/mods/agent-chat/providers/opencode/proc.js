// Finding and running the local OpenCode CLI, and recognizing an OpenCode terminal.
// Herdr opened from the Dock has only the system PATH, so the CLI may need a login shell
// or its default ~/.opencode/bin path.
import { exec, home, appHome, terminals, window } from "herdr";
import { nodeBin } from "../../nodebin.js";

const MOD_ID = "agent-chat";

const OPENCODE = /(^|[\\/])opencode(?:\.exe)?$/i;
const SHELL = /(^|[\\/])-?(powershell|pwsh|cmd|bash|sh|zsh|fish|nu)(\.exe)?$/i;
const NODE = /(^|[\\/])node(?:\.exe)?$/i;

export function opencodeProcess(fg) {
  const name = fg?.name ?? "";
  if (OPENCODE.test(name) || OPENCODE.test(fg?.argv?.[0] ?? "")) return true;
  // Older OpenCode ran as a Node program. Do not mistake another Node app whose
  // arguments merely mention opencode (for example a chat host) for the TUI.
  return NODE.test(name) && (fg?.argv ?? []).slice(1).some((a) => /(^|[\\/])opencode(?:\.js|\.mjs|\.cjs)?$/i.test(String(a ?? "")));
}

function terminalOf(x) {
  if (!x || x.foreground || x.argv) return x;
  if (x.address) {
    const t = terminals().find((x2) => x2.address === x.address);
    if (t) return t;
  }
  return x;
}

/** Whether a terminal (or a Herdr agent entry for one) runs the OpenCode TUI. */
export function isOpencode(x) {
  const k = terminalOf(x);
  if (!k) return false;
  const apps = [k.app, k.status?.app, k.report?.app].filter(Boolean);
  if (apps.some((app) => app !== "opencode")) return false;
  const fg = k.foreground;
  if (fg?.name || fg?.argv?.[0]) return opencodeProcess(fg);
  return Boolean(apps.length || k.program?.key === "opencode" || k.report?.state);
}

async function works(cmd) {
  const r = await exec(cmd, ["--version"], { timeout: 8000 }).catch(() => null);
  return r?.code === 0 && Boolean(r.stdout.trim());
}

let found = null;

export async function opencodeBin() {
  if (found) return found;
  const candidates = [
    `${home()}/.opencode/bin/opencode`,
    `${home()}/.opencode/bin/opencode.exe`,
    `${home()}/.local/bin/opencode`,
  ];
  for (const path of candidates) if (await works(path)) return (found = path);
  if (await works("opencode")) return (found = "opencode");
  if (window()?.platform === "windows") {
    const r = await exec("where", ["opencode"], { timeout: 8000 }).catch(() => null);
    const path = r?.code === 0 ? r.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) : null;
    if (path && await works(path)) return (found = path);
  } else {
    for (const sh of ["/bin/zsh", "/bin/bash", "sh"]) {
      const r = await exec(sh, ["-lic", "command -v opencode"], { timeout: 8000 }).catch(() => null);
      if (r?.code !== 0) continue;
      const path = r.stdout.trim().split(/\r?\n/).at(-1);
      if (/^\/[^\x00-\x1f\x7f]+\/opencode$/.test(path) && await works(path)) return (found = path);
    }
  }
  return null;
}

export async function runOpencode(args, opts = {}) {
  const bin = await opencodeBin();
  if (!bin) return null;
  return exec(bin, args, { timeout: 30000, ...opts }).catch(() => null);
}

/** Cheap change stamp for one session, read from OpenCode's local database. */
export async function sessionVersion(id) {
  if (!/^[\w-]+$/.test(String(id ?? ""))) return null;
  const db = `${home().replace(/\\/g, "/")}/.local/share/opencode/opencode.db`;
  const sql = `SELECT time_updated||':'||COALESCE(time_idle,0)||':'||COALESCE(time_busy,0)||':'||COALESCE(time_created,0) FROM session_v2 WHERE id='${id}';`;
  const r = await exec("sqlite3", [db, sql], { timeout: 5000 }).catch(() => null);
  if (r?.code !== 0 || !r.stdout.trim()) return null;
  return r.stdout.trim();
}

/** The in-progress assistant message(s) from OpenCode's database, in export shape.
 *  `session export` only includes a message after it completes; this lets the timeline
 *  show the current thought/response while it is still streaming. */
export async function liveOpencodeExport(id) {
  if (!/^[\w-]+$/.test(String(id ?? ""))) return null;
  const db = `${home().replace(/\\/g, "/")}/.local/share/opencode/opencode.db`;
  const sql = `SELECT m.id AS id, m.data AS message, p.data AS part, s.directory AS directory
    FROM session_message m
    JOIN session_part p ON p.message_id = m.id
    JOIN session_v2 s ON s.id = m.session_id
    WHERE m.session_id = '${id}' AND m.type = 'assistant'
      AND json_extract(m.data, '$.time.completed') IS NULL
    ORDER BY m.time_created ASC, p.ordinal ASC;`;
  const r = await exec("sqlite3", ["-json", db, sql], { timeout: 5000 }).catch(() => null);
  if (r?.code !== 0 || !r.stdout.trim()) return null;
  let rows;
  try { rows = JSON.parse(r.stdout); } catch { return null; }
  if (!Array.isArray(rows) || !rows.length) return null;
  const byId = new Map();
  let directory = null;
  for (const row of rows) {
    if (!row?.id) continue;
    directory ??= row.directory ?? null;
    let msg = byId.get(row.id);
    if (!msg) {
      let data = {};
      try { data = JSON.parse(row.message ?? "{}"); } catch {}
      msg = { ...data, id: row.id, type: "assistant", content: [] };
      byId.set(row.id, msg);
    }
    let part = null;
    try { part = JSON.parse(row.part ?? "null"); } catch {}
    if (part) msg.content.push(part);
  }
  const messages = [...byId.values()].filter((m) => m.content.length);
  if (!messages.length) return null;
  return { info: { location: { directory } }, messages };
}

// `exec` keeps at most 8 MiB of stdout, while a long OpenCode session's export can be much
// bigger. Have Node write the export to a temporary file, then read it in safe UTF-16 chunks.
const NODE_EXPORT = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process");
const out = cp.execFileSync(process.argv[1], ["session", "export", process.argv[2]], { maxBuffer: 1024 * 1024 * 1024 });
fs.mkdirSync(path.dirname(process.argv[3]), { recursive: true });
fs.writeFileSync(process.argv[3], out);
process.stdout.write(String(out.toString("utf8").length));
`;
const NODE_READ = String.raw`
const fs = require("fs");
const s = fs.readFileSync(process.argv[1], "utf8");
const a = Number(process.argv[2]), b = Number(process.argv[3]);
if (b >= s.length) { try { fs.rmSync(process.argv[1], { force: true }); } catch {} }
process.stdout.write(s.slice(a, b));
`;
const NODE_CLEAN = String.raw`try { require("fs").rmSync(process.argv[1], { force: true }); } catch {}`;
const EXPORT_CHUNK = 2_000_000; // UTF-16 code units; <= 6 MiB UTF-8, under exec's 8 MiB cap

const NODE_RECORDS = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process"), { pathToFileURL } = require("url");
(async () => {
  const out = cp.execFileSync(process.argv[1], ["session", "export", process.argv[2]], { maxBuffer: 1024 * 1024 * 1024 });
  const data = JSON.parse(out.toString("utf8"));
  const mod = await import(pathToFileURL(process.argv[3]).href);
  const records = mod.recordsFromExport(data);
  const json = JSON.stringify(records);
  fs.mkdirSync(path.dirname(process.argv[4]), { recursive: true });
  fs.writeFileSync(process.argv[4], json);
  process.stdout.write(String(json.length));
})().catch((e) => { console.error(e && e.stack || String(e)); process.exit(1); });
`;

async function readNodeFile(node, script, tmp, chars, timeout = 40000) {
  const parts = [];
  for (let at = 0; at < chars; at += EXPORT_CHUNK) {
    const end = Math.min(chars, at + EXPORT_CHUNK);
    const c = await exec(node, ["-e", NODE_READ, tmp, String(at), String(end)], { timeout: 30000 }).catch(() => null);
    if (!c || c.code !== 0) return null;
    parts.push(c.stdout);
  }
  return parts.join("");
}

/** OpenCode's exported transcript as the compact record array the timeline consumes. */
export async function exportOpencodeRecords(id, opts = {}) {
  const bin = await opencodeBin();
  if (!bin) return null;
  const node = await nodeBin();
  if (!node) return null;
  const parsePath = `${appHome().replace(/\\/g, "/")}/mods/${MOD_ID}/providers/opencode/parse.js`;
  const tmp = `${home().replace(/\\/g, "/")}/.cache/herdr-app/opencode-records-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
  const r = await exec(node, ["-e", NODE_RECORDS, bin, id, parsePath, tmp], { timeout: opts.timeout ?? 40000 }).catch(() => null);
  const chars = Number(r?.stdout?.trim());
  if (r?.code === 0 && Number.isFinite(chars) && chars > 0) {
    const out = await readNodeFile(node, NODE_RECORDS, tmp, chars, opts.timeout);
    await exec(node, ["-e", NODE_CLEAN, tmp], { timeout: 5000 }).catch(() => null);
    if (out != null) return out;
  }
  await exec(node, ["-e", NODE_CLEAN, tmp], { timeout: 5000 }).catch(() => null);
  return null;
}

export async function exportOpencode(id, opts = {}) {
  const bin = await opencodeBin();
  if (!bin) return null;
  const node = await nodeBin();
  if (node) {
    const tmp = `${home().replace(/\\/g, "/")}/.cache/herdr-app/opencode-export-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
    const r = await exec(node, ["-e", NODE_EXPORT, bin, id, tmp], { timeout: opts.timeout ?? 40000 }).catch(() => null);
    const chars = Number(r?.stdout?.trim());
    if (r?.code === 0 && Number.isFinite(chars) && chars > 0) {
      const out = await readNodeFile(node, NODE_EXPORT, tmp, chars, opts.timeout);
      await exec(node, ["-e", NODE_CLEAN, tmp], { timeout: 5000 }).catch(() => null);
      if (out != null) return out;
    }
    await exec(node, ["-e", NODE_CLEAN, tmp], { timeout: 5000 }).catch(() => null);
  }
  const r = await runOpencode(["session", "export", id], { timeout: opts.timeout ?? 30000 });
  if (!r || r.code !== 0 || !r.stdout) return null;
  return r.stdout;
}
