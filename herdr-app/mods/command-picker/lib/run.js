// Starting, finding, showing and stopping the commands a repository can run,
// plus the Recent and Last lists kept in shared state. Same shared keys as
// tmux-commands, so both surfaces see one history. A command is "running"
// while a tab in the current space holds a live terminal started with its
// argv. `tab.new` starts a login shell whose argv ends with the command
// (`[shell, -lic, script, shell, ...command]`), so a terminal is matched on
// that suffix; a terminal started directly with the command matches too.

import { focused, panes, run, setShared, shared, spaces, terminals } from "herdr";

const RECENT = "tmux-commands.recent";
const LAST = "tmux-commands.last";
const KEEP_RECENT = 40;
export const MAX_RECENT = 4;

function sameId(a, b) {
  if (!a || !b) return false;
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
}

function endsWith(argv, cmdArgv) {
  if (!Array.isArray(argv) || !Array.isArray(cmdArgv) || cmdArgv.length === 0) return false;
  if (argv.length < cmdArgv.length) return false;
  const off = argv.length - cmdArgv.length;
  for (let i = 0; i < cmdArgv.length; i++) {
    if (String(argv[off + i]) !== String(cmdArgv[i])) return false;
  }
  return true;
}

/** Every live terminal in `space`, with the tab and space it belongs to. */
export function runningTerminals(space) {
  if (!space) return [];
  const tabs = space.tabs ?? [];
  if (!tabs.length) return [];
  const paneTab = new Map();
  for (const p of panes()) {
    if (p.terminal) paneTab.set(p.terminal, p.tab);
  }
  const out = [];
  for (const t of terminals()) {
    if (!Array.isArray(t.argv) || t.argv.length === 0) continue;
    if (t.state && t.state !== "live") continue;
    let tabId = paneTab.get(t.address) ?? null;
    if (!tabId || !tabs.some((tab) => sameId(tab.id, tabId))) {
      tabId = t.labels?.["herdr.tab"] ?? null;
    }
    const tab = tabId ? tabs.find((x) => sameId(x.id, tabId)) : null;
    if (!tab) continue;
    out.push({ argv: t.argv, tab, space });
  }
  return out;
}

/** The running entry whose terminal was started with the command's argv, or null. */
export function matchTab(running, cmd) {
  const argv = cmd?.argv;
  if (!Array.isArray(argv) || argv.length === 0) return null;
  for (const entry of running ?? []) {
    if (endsWith(entry.argv, argv)) return entry;
  }
  return null;
}

/** Whether `tab` is the shown tab of `space` (the highlighted row state). */
export function isShownTab(space, tab) {
  if (!space || !tab) return false;
  const current = (space.tabs ?? []).find((x) => x.active);
  return Boolean(current && sameId(current.id, tab.id));
}

function recentList() {
  const raw = shared(RECENT);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e) =>
      e &&
      typeof e.common === "string" &&
      typeof e.rel === "string" &&
      typeof e.name === "string",
  );
}

function lastMap() {
  const raw = shared(LAST);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [common, v] of Object.entries(raw)) {
    if (v && typeof v.rel === "string" && typeof v.name === "string") {
      out[common] = { rel: v.rel, name: v.name };
    }
  }
  return out;
}

/** Recent commands of this repository that still exist in the scan. */
export function recentFor(repo, modules) {
  const common = repo?.common;
  if (!common) return [];
  const byKey = new Map();
  for (const module of modules ?? []) {
    for (const cmd of module.commands) byKey.set(`${module.rel}\u0000${cmd.name}`, { module, cmd });
  }
  const out = [];
  for (const entry of recentList()) {
    if (entry.common !== common) continue;
    const hit = byKey.get(`${entry.rel}\u0000${entry.name}`);
    if (!hit) continue;
    out.push(hit);
    if (out.length >= MAX_RECENT) break;
  }
  return out;
}

/** The command run last in this repository, if it still exists in the scan. */
export function lastFor(repo, modules) {
  if (!repo) return null;
  const last = lastMap()[repo.common];
  if (!last) return null;
  for (const module of modules ?? []) {
    if (module.rel !== last.rel) continue;
    for (const cmd of module.commands) if (cmd.name === last.name) return { module, cmd };
  }
  return null;
}

function remember(repo, module, cmd) {
  const common = repo?.common;
  if (!common) return;
  const entry = { common, rel: module.rel, name: cmd.name, at: Date.now() };
  const next = [
    entry,
    ...recentList().filter(
      (e) => !(e.common === common && e.rel === module.rel && e.name === cmd.name),
    ),
  ].slice(0, KEEP_RECENT);
  setShared(RECENT, next);
  const last = lastMap();
  last[common] = { rel: module.rel, name: cmd.name };
  setShared(LAST, last);
}

function targetSpace(on) {
  const list = spaces();
  const f = focused();
  let space = list.find((s) => s.id === f?.space) ?? list.find((s) => s.active) ?? list[0] ?? null;
  if (space && (space.machine ?? null) !== (on ?? null)) {
    space = list.find((s) => (s.machine ?? null) === (on ?? null)) ?? space;
  }
  return space;
}

/** Runs the command in a new tab of the focused (or active) space, at the end of the tab strip. */
export function runCommand(repo, module, cmd, cx) {
  const space = targetSpace(module?.on ?? null);
  const sid = space?.id ?? spaces().find((s) => s.active)?.id ?? null;
  const before = new Set(
    (sid ? spaces().find((s) => s.id === sid)?.tabs ?? [] : []).map((t) => t.id),
  );
  run("tab.new", {
    name: cmd.name,
    folder: module.root,
    argv: cmd.argv,
    ...(space ? { space: space.id } : {}),
  });
  remember(repo, module, cmd);
  if (!sid || !cx?.timer?.after) return;
  // `tab.new` inserts next to the selected tab, and the new tab shows up in
  // spaces() on the next tick; once it does, move it to the end of the strip.
  const settle = (tries) => {
    const after = spaces().find((s) => s.id === sid);
    const tabs = after?.tabs ?? [];
    const fresh = tabs.find((t) => !before.has(t.id));
    if (!fresh) {
      if (tries > 0) cx.timer.after(30, () => settle(tries - 1));
      return;
    }
    if (tabs[tabs.length - 1]?.id !== fresh.id) {
      run("tab.move", { id: fresh.id, index: tabs.length });
    }
  };
  cx.timer.after(0, () => settle(10));
}

/** Shows the space and tab that hold a running command. */
export function showTab(spaceId, tabId) {
  run("space.select", { id: spaceId });
  run("tab.select", { id: tabId });
}

/** Closes the tab a running command lives in. */
export function stopTab(tabId) {
  run("tab.close", { id: tabId, confirmed: true });
}
