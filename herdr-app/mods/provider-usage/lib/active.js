// Which providers are running in the active space. A provider with several
// tabs or panes counts once.

import { panes, spaces } from "herdr";

export const ORDER = ["claude", "codex", "antigravity", "opencode"];

// The app reports agent programs in `app` and `program.key`; match either,
// with a suffix for variants such as claude-code.
export function providerOf(p) {
  const app = String(p.app ?? "").toLowerCase();
  const key = String(p.program?.key ?? "").toLowerCase();
  const hit = (s) => app === s || key === s || app.startsWith(`${s}-`) || key.startsWith(`${s}-`);
  if (hit("claude") || app === "claude-code") return "claude";
  if (hit("codex")) return "codex";
  if (hit("antigravity") || hit("agy")) return "antigravity";
  if (hit("opencode") || hit("open-code")) return "opencode";
  return null;
}

export function detectActive() {
  const space = spaces().find((s) => s.active);
  if (!space) return [];
  const tabs = new Set(space.tabs.map((t) => t.id));
  const found = new Set();
  for (const p of panes()) {
    if (!p.terminal || !tabs.has(p.tab)) continue;
    const id = providerOf(p);
    if (id) found.add(id);
  }
  return ORDER.filter((id) => found.has(id));
}
