// Reading OpenCode's current session list and exporting one session to the chat.
// OpenCode's own CLI is the supported interface: `session list --format json` names the
// sessions for a folder and `session export <id>` returns the transcript JSON. The TUI's
// terminal title ("OC | <session title>") picks the session shown in that terminal.
import { runOpencode, exportOpencode, exportOpencodeRecords, sessionVersion, liveOpencodeExport } from "./proc.js";
import { recordsFromExport } from "./parse.js";

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const listCache = new Map(); // cwd -> { at, list }

function titleOf(title) {
  return String(title ?? "").replace(/^\s*OC\s*\|\s*/i, "").trim();
}

export async function sessions(cwd) {
  const key = norm(cwd);
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < 1500) return hit.list;
  const r = await runOpencode(["session", "list", "--format", "json"], { cwd, timeout: 8000 });
  let list = null;
  if (r?.code === 0) {
    try { list = JSON.parse(r.stdout); } catch { list = null; }
  }
  if (!Array.isArray(list)) list = [];
  listCache.set(key, { at: Date.now(), list });
  return list;
}

/** The OpenCode session shown by a terminal, matching its title inside the folder, else
 *  keeping the known one, else the folder's newest session. Local terminals only. */
export async function findSession(pid, known = null, cwd = null, machine = null, terminal = null) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || machine != null) return null;
  const dir = cwd ?? terminal?.foreground?.cwd ?? terminal?.cwd ?? null;
  if (!dir) return null;
  const list = await sessions(dir);
  if (!list.length) return null;
  const here = list.filter((s) => !s.directory || norm(s.directory) === norm(dir));
  if (!here.length) return null;
  const title = titleOf(terminal?.title);
  let pick = title ? here.find((s) => s.title === title) : null;
  if (!pick && known?.id) pick = here.find((s) => s.id === known.id);
  if (!pick) pick = here[0];
  if (!pick?.id) return null;
  return {
    id: pick.id,
    pid,
    cwd: pick.directory ?? dir,
    title: pick.title ?? null,
    name: pick.title ?? null,
    path: pick.id,
    dir: null,
    updated: pick.updated ?? null,
  };
}

/** One session's exported transcript, cached by its export text so unchanged polls are cheap. */
export class Log {
  constructor(id, machine = null) {
    this.path = id;
    this.machine = machine;
    this.records = [];
    this.start = null;
    this.end = null;
    this.size = 0;
    this.prepended = 0;
    this.raw = null;
  }

  get lastRecordId() { return this.records.at(-1)?.uuid; }
  indexOfRecord(id) { return this.records.findLastIndex(r => r.uuid === id); }

  async load() {
    let raw = null, records = null;
    const json = await exportOpencodeRecords(this.path);
    if (json) {
      try { records = JSON.parse(json); } catch { throw new Error("Couldn't parse the OpenCode session"); }
      if (!Array.isArray(records)) throw new Error("OpenCode session has no messages");
      raw = json;
    } else {
      raw = await exportOpencode(this.path);
      if (!raw) throw new Error("Couldn't read the OpenCode session");
      let data;
      try { data = JSON.parse(raw); } catch { throw new Error("Couldn't parse the OpenCode session"); }
      if (!Array.isArray(data?.messages)) throw new Error("OpenCode session has no messages");
      records = recordsFromExport(data);
    }
    // `session export` omits the assistant message still being generated. Read its
    // streaming reasoning/text/tool parts from OpenCode's database so it shows live.
    const live = await liveOpencodeExport(this.path).catch(() => null);
    if (live?.messages?.length) {
      const seen = new Set(records.map((r) => r.uuid));
      for (const r of recordsFromExport(live)) if (!seen.has(r.uuid)) records.push(r);
      raw += `\n${JSON.stringify(live)}`;
    }
    return { raw, records };
  }

  async open() {
    const stamp = await sessionVersion(this.path);
    const { raw, records } = await this.load();
    this.stamp = stamp;
    Object.assign(this, { raw, records, start: 0, end: 1, size: 1, prepended: 0 });
    return true;
  }

  async more() {
    if (this.end == null) return this.open();
    const stamp = await sessionVersion(this.path);
    if (stamp && this.stamp && stamp === this.stamp) return false;
    const { raw, records } = await this.load();
    this.stamp = stamp ?? this.stamp;
    if (raw === this.raw) return false;
    const changed = true;
    Object.assign(this, { raw, records, end: 1, size: 1 });
    return changed;
  }

  async older() { return 0; }
}
