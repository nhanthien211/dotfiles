// The shared conversation/CLI state for the chat-switch control. The tmux-new
// layout's view stack has `main` (the tab's CLI) and `timeline` (agent-chat);
// agent-chat follows `threads.chat` keyed by tab id, the same shared map the
// Threads layout uses. This module is self-contained (no imports from another
// mod) so chat-switch can live on its own.
import { spaces, panes, terminals, agents, machines, layout, run, shared, setShared } from "herdr";
import { allowsClaude, allowsOpencode } from "./claude-process.js";

const CHAT = "threads.chat";
let viewAsked = { child: null, at: 0 };

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export const activeTab = () => spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;

export const chatOf = (tab) => (tab ? (shared(CHAT) ?? {})[tab] ?? null : null);

// Agent Chat's Timeline view, for local Claude Code / OpenCode and remote Claude Code.
const TIMELINE = { child: "timeline", name: "Timeline", local: ["claude-code", "opencode"], remote: ["claude-code"] };
export const conversationView = () => TIMELINE;

// Mirrors threads-header's chatRoute: a capability belongs to a particular view
// and connection, never silently another view just because it can handle it.
function chatRoute(tab) {
  const space = spaces().find((s) => s.active && s.tabs.some((t) => t.active && t.id === tab));
  if (!space || !tab) return null;
  const machine = space.machine ?? null;
  if (machine !== null && (typeof machine !== "string" || !/^\w[\w.-]*$/.test(machine))) return null;
  const prefix = machine ? machine + "/" : "";
  const owns = (id) => typeof id === "string" && id.startsWith(prefix) && id.length > prefix.length && !id.slice(prefix.length).includes("/");
  const addressOnMachine = (id) => owns(id) && /^t[\w-]+$/.test(id.slice(prefix.length));
  if (!owns(space.id) || !owns(tab)) return null;
  if (machine && !machines().some((m) => m.name === machine && m.layout === "ready")) {
    return { choices: [], waiting: addressOnMachine, view: TIMELINE };
  }

  const terms = new Map(terminals().filter((k) => addressOnMachine(k.address)).map((k) => [k.address, k]));
  const all = agents();
  const ps = panes();
  const appOf = (a, k) => {
    const app = a?.app || (a?.program?.key === "claude" ? "claude-code" : a?.program?.key === "opencode" ? "opencode" : k?.report?.app ?? null);
    if (app === "claude-code" || app === "claude") return "claude-code";
    if (app === "opencode") return "opencode";
    return app ?? null;
  };
  const liveFor = (kind, k) => k?.state === "live" && (k.machine == null || k.machine === machine) &&
    (kind === "opencode" ? allowsOpencode(k) : allowsClaude(k));
  const paneMatches = (kind, app) => !app || app === kind;
  const choices = [];
  const available = TIMELINE[machine ? "remote" : "local"];
  if (available.length) {
    for (const a of all) {
      if (a.tab !== tab || a.space !== space.id) continue;
      const k = terms.get(a.address);
      const kind = appOf(a, k);
      if (!kind || !available.includes(kind) || !liveFor(kind, k)) continue;
      const p = ps.find((x) => x.terminal === a.address);
      // With no pane yet, the agent's explicit space and tab still establish ownership.
      if (p && (p.tab !== tab || !owns(p.pane) || !paneMatches(kind, p.app))) continue;
      if (a.pane && a.pane !== p?.pane) continue;
      choices.push({ ...a, pane: p?.pane, focused: a.focused || p?.focused });
    }
  }
  const focused = all.find((a) => a.tab === tab && a.space === space.id &&
    (a.focused || ps.some((p) => p.tab === tab && p.focused && p.terminal === a.address)));
  // Do not silently redirect a focused unsupported agent to a sibling agent.
  if (choices.length && focused && !choices.some((a) => a.address === focused.address)) return null;
  // On startup, another machine may already have terminals while this one is loading.
  const liveAny = (k) => k?.state === "live" && (k.machine == null || k.machine === machine) && (allowsClaude(k) || allowsOpencode(k));
  const waiting = (address) => addressOnMachine(address) && (!terms.size ||
    (liveAny(terms.get(address)) && !all.some((a) => a.address === address)));
  return { choices, waiting, view: TIMELINE };
}

export const chatAgents = (tab) => chatRoute(tab)?.choices ?? [];
export const chatView = (tab = activeTab()) => chatRoute(tab)?.view ?? TIMELINE;

function selectView(child, v = find(layout(), "view")) {
  if (!v) return;
  if (v.active === child) { viewAsked.child = null; return; }
  // The layout shows a select a moment later: don't ask twice meanwhile.
  if (viewAsked.child === child && Date.now() - viewAsked.at < 1000) return;
  viewAsked = { child, at: Date.now() };
  run("layout.select", { stack: "view", child });
}

/** Pick an agent for this tab and show Timeline; null picks the focused/first agent. */
export function showChat(address, tab = activeTab()) {
  const route = chatRoute(tab);
  const choices = route?.choices ?? [];
  const pick = address == null ? choices.find((a) => a.focused) ?? choices[0] : choices.find((a) => a.address === address);
  if (!pick) return;
  if (chatOf(tab) !== pick.address) setShared(CHAT, { ...(shared(CHAT) ?? {}), [tab]: pick.address });
  selectView("timeline");
}

/** Back to the tab's CLI, focusing its agent pane when it had one. */
export function showTerminal(tab = activeTab(), restoreFocus = true) {
  if (!tab || tab !== activeTab()) return;
  const map = { ...(shared(CHAT) ?? {}) };
  const was = map[tab];
  if (was) { delete map[tab]; setShared(CHAT, map); }
  selectView("main");
  const pane = restoreFocus && was && chatAgents(tab).find((a) => a.address === was)?.pane;
  if (pane) run("pane.focus", { pane });
}

/** The switch and Ctrl+Shift+K prefer the focused supported agent. */
export function toggleChat() {
  const tab = activeTab();
  if (chatOf(tab)) showTerminal(tab);
  else showChat(null, tab);
}

/** Every 300 ms: keep the stack on the active tab's verified target (or CLI). */
export function guardChat() {
  const v = find(layout(), "view");
  if (!v) return;
  const tab = activeTab();
  const want = chatOf(tab);
  const route = want ? chatRoute(tab) : null;
  const show = route?.choices.some((a) => a.address === want);
  if (want && !show && !route?.waiting(want)) {
    const map = { ...(shared(CHAT) ?? {}) };
    delete map[tab];
    setShared(CHAT, map);
  }
  selectView(show ? (route?.view ?? TIMELINE).child : "main", v);
}
