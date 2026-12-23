// Provider usage in the sidebar: Claude, Codex, Antigravity and OpenCode,
// scoped to the active space (any tab or pane, counted once per provider).
// Clicking a provider row toggles its limits inline; the refresh button on the
// pane's top-right border refreshes all active providers immediately.
//
// Sources, all read-only:
//   Claude      helpers/claude-usage.sh (CLI get_usage); status-line cache fallback.
//   Codex       helpers/codex-limits.sh (app-server rate limits); session-log fallback.
//   Antigravity helpers/agy-limits.sh (agy /usage + plan tier).
//   OpenCode    Go usage endpoint using the stored credential; server/stat fallback.
//
// The view reads those files and runs sqlite3/sh/opencode; it never writes files.

import { View } from "gpui-kit";
import { checking, layout, theme, window as win } from "herdr";
import { detectActive } from "./lib/active.js";
import { readAll } from "./lib/data.js";
import { pane } from "./ui/bar.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class ProviderUsage extends View {
  init(_props, cx) {
    this.data = {};
    this.active = [];
    this.loading = false;
    this.queued = false;
    this.queuedDeep = false;
    this.expanded = new Set();
    this.cooldownUntil = 0;
    if (checking()) return;

    this.active = detectActive();
    this.load(cx);
    cx.timer.every(30000, (cx) => {
      if (win()?.visible === false) return;
      const ids = detectActive();
      if (ids.join() !== this.active.join()) this.active = ids;
      this.load(cx);
      cx.notify();
    });
  }

  load(cx, deep = false) {
    if (checking()) return;
    if (this.loading) {
      this.queued = true;
      this.queuedDeep = this.queuedDeep || deep;
      return;
    }
    this.loading = true;
    const ids = this.active.slice();
    cx.spawn(async (cx) => {
      if (ids.length) {
        const data = await readAll(ids, cx, deep);
        this.data = { ...this.data, ...data };
      }
      this.loading = false;
      if (this.queued) {
        this.queued = false;
        const nextDeep = this.queuedDeep;
        this.queuedDeep = false;
        this.load(cx, nextDeep);
      }
      cx.notify();
    });
  }

  refresh(cx) {
    const now = Date.now();
    if (this.loading || now < this.cooldownUntil) return;
    const ids = detectActive();
    if (ids.join() !== this.active.join()) this.active = ids;
    this.cooldownUntil = now + 30000;
    this.load(cx, true);
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const ids = detectActive();
    if (ids.join() !== this.active.join()) {
      this.active = ids;
      this.load(cx);
    }
    const sidebar = find(layout(), "sidebar");
    const collapsed = Number(sidebar?.size?.px ?? Infinity) < 160;
    const toggle = (id, eventCx) => {
      if (this.expanded.has(id)) this.expanded.delete(id);
      else this.expanded.add(id);
      eventCx.notify();
    };
    const cooldownLeft = Math.max(0, Math.ceil((this.cooldownUntil - now) / 1000));
    return pane(
      t, this.active, this.data, now, this.expanded, toggle, collapsed,
      (eventCx) => this.refresh(eventCx), this.loading, cooldownLeft,
    );
  }
}
