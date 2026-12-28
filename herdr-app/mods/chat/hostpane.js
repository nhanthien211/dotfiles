// Put the chat host terminal into the chat's tab as a hidden pane and label it
// with its space/tab so Herdr and the agents sidebar list it as the tab's
// agent (status via OSC 7501, title via OSC 0). No Herdr command can hide a
// pane or adopt a background terminal into a tab, so the layout document is
// edited over `hc connect`; adapted from ChmaraX/herdr-chat (MIT).

import { exec, hc, panes, spaces } from "herdr";

const HELLO = '{"jsonrpc":"2.0","id":1,"method":"hello","params":{"generation":1}}';
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const hex = (n) => {
  let out = "";
  const chars = "0123456789abcdef";
  for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * 16)];
  return out;
};

async function rpc(method, params) {
  const req = JSON.stringify({ jsonrpc: "2.0", id: 2, method, params });
  const r = await exec("/bin/sh", ["-c", `{ printf '%s\\n' ${q(HELLO)}; printf '%s\\n' ${q(req)}; } | hc connect`], { timeout: 10_000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `hc connect: exit ${r.code}`);
  const res = r.stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .find((x) => x?.id === 2);
  if (!res) throw new Error(`${method}: no answer`);
  if (res.error) throw Object.assign(new Error(res.error.message ?? `${method} failed`), { kind: res.error.data?.kind ?? null });
  return res.result;
}

export async function getDoc() {
  const r = await rpc("doc.get", { name: "herdr-app" });
  return { value: r?.value ?? null, version: r?.version ?? 0 };
}

export async function setDoc(value, version) {
  const r = await rpc("doc.set", { name: "herdr-app", value, version });
  return r?.version ?? null;
}

function walk(node, f, parent = null) {
  if (!node) return;
  f(node, parent);
  for (const child of node.children ?? []) walk(child, f, node);
}

function findChat(doc, chat) {
  for (const space of doc?.spaces ?? []) {
    for (const tab of space.tabs ?? []) {
      let found = null;
      walk(tab.root, (n) => {
        const c = n?.content;
        if (!found && c?.mod === "chat" && c.props?.chat === chat) found = { pane: n.id, tab: tab.id, space: space.id, tabName: tab.name };
      });
      if (found) return found;
    }
  }
  return null;
}

// Whether the layout document holds what the app shows right now. The app
// writes its own tab/pane changes a moment after making them; writing our edit
// first would make it drop that change ("Layout changed elsewhere"). Wait for
// the document to catch up instead.
function inStep(doc) {
  const docTabs = new Set();
  const docPanes = new Set();
  for (const s of doc?.spaces ?? []) {
    for (const t of s.tabs ?? []) {
      docTabs.add(t.id);
      walk(t.root, (n) => {
        if (!n.children?.length) docPanes.add(n.id);
      });
    }
  }
  const local = (id) => !String(id).includes("/");
  const appTabs = spaces().flatMap((s) => s.tabs.map((t) => t.id)).filter(local);
  const appPanes = panes().map((p) => p.pane).filter(local);
  return (
    appTabs.length === docTabs.size &&
    appTabs.every((id) => docTabs.has(id)) &&
    appPanes.length === docPanes.size &&
    appPanes.every((id) => docPanes.has(id))
  );
}

function ensureHiddenHost(doc, chat, terminal) {
  const place = findChat(doc, chat);
  if (!place) return null;
  let tabObj = null;
  for (const s of doc.spaces ?? []) for (const t of s.tabs ?? []) if (t.id === place.tab) tabObj = t;
  if (!tabObj?.root) return null;
  let hostNode = null;
  walk(tabObj.root, (n) => {
    if (n?.content?.terminal === terminal) hostNode = n;
  });
  if (hostNode) {
    if (!hostNode.hidden) {
      hostNode.hidden = true;
      return { place, changed: true };
    }
    return { place, changed: false };
  }
  const block = { id: `p${hex(32)}`, type: "block", hidden: true, content: { terminal } };
  if (!tabObj.root.children) {
    tabObj.root = { id: `s${hex(32)}`, type: "row", children: [tabObj.root] };
  }
  tabObj.root.children.push(block);
  return { place, changed: true };
}

// Make `terminal` a hidden pane of the chat's tab and label it with its
// space/tab. Idempotent; safe to call repeatedly. Returns {tab, space, pane}
// or null while the chat's tab is not in the layout document yet.
export async function hideHost(chat, terminal) {
  for (let i = 0; i < 5; i++) {
    const { value, version } = await getDoc();
    if (!value?.spaces) throw new Error("no layout document");
    if (!inStep(value)) return null;
    const result = ensureHiddenHost(value, chat, terminal);
    if (!result) return null;
    if (result.changed) {
      try {
        await setDoc(value, version);
      } catch (e) {
        if (e?.kind !== "conflict") throw e;
        continue;
      }
    }
    // Label the terminal after the layout node exists, so Herdr accepts it
    // into the tab (and the agents list shows its status/title).
    const labels = [`herdr.space=${result.place.space}`, `herdr.tab=${result.place.tab}`];
    try {
      await hc(["label", terminal, ...labels]);
    } catch {}
    return result.place;
  }
  return null;
}
