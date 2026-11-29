// Provider usage for the top bar: Claude, Codex and OpenCode, one segment each,
// scoped to the active space (any tab or pane, counted once per provider).
// The bar shows the icon, 5h label, a usage bar and "42% · 2h 10m"; clicking
// opens the card with all three windows.
//
// Sources, all read-only:
//   Claude   ~/.cache/herdr-provider-usage/claude.json, written by
//            helpers/claude-statusline.sh (Claude Code's status line receives
//            rate_limits on stdin). ~/.cache/over9k/usage/claude.json is read
//            too when it exists.
//   Codex    the last rate_limits in its newest session rollout.
//   OpenCode https://opencode.ai/inference/go/v1/usage with the v2 Console key
//            from ~/.local/share/opencode/opencode.db; falls back to
//            `opencode api credential.list`, v1 auth.json, OPENCODE_API_KEY,
//            the local usage route, then local stats.
//
// The view reads those files and runs sqlite3/sh/opencode; it never writes files.

import { View } from "gpui-kit";
import { checking, openOverlay, props, setShared, settings, theme, window as win } from "herdr";
import { detectActive } from "./lib/active.js";
import { readAll } from "./lib/data.js";
import { MOD } from "./lib/mod.js";
import { bar } from "./ui/bar.js";
import { card, popupHeight } from "./ui/card.js";

export default class ProviderUsage extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.popup = Boolean(p.popup) || (Boolean(p.overlay) && !p.snapshot);
    this.data = p.snapshot ?? {};
    this.snapshotAt = p.at ?? null;
    this.active = p.active ?? [];
    this.loading = false;
    this.queued = false;

    if (this.popup) {
      if (!p.popup) this.active = detectActive();
      if (!checking()) this.refresh(cx);
      return;
    }
    if (checking()) return;

    this.active = detectActive();
    this.load(cx);
    cx.timer.every(30000, (cx) => {
      if (win()?.visible === false) return;
      const ids = detectActive();
      if (ids.join() !== this.active.join()) {
        this.active = ids;
        cx.notify();
      }
      this.load(cx);
    });
  }

  load(cx) {
    if (checking()) return;
    if (this.loading) {
      this.queued = true;
      return;
    }
    this.loading = true;
    const ids = this.active.slice();
    cx.spawn(async (cx) => {
      if (ids.length) {
        const data = await readAll(ids, cx, false);
        this.data = { ...this.data, ...data };
        this.snapshotAt = Date.now();
      }
      this.loading = false;
      if (this.queued) {
        this.queued = false;
        this.load(cx);
      }
      cx.notify();
    });
  }

  refresh(cx) {
    if (checking()) return;
    if (this.loading) {
      this.queued = true;
      return;
    }
    this.loading = true;
    const ids = this.active.slice();
    cx.spawn(async (cx) => {
      const data = await readAll(ids, cx, true);
      this.data = { ...this.data, ...data };
      this.snapshotAt = Date.now();
      this.loading = false;
      if (this.queued) {
        this.queued = false;
        this.refresh(cx);
      }
      cx.notify();
    });
  }

  openDetail(focus) {
    const active = [focus, ...this.active.filter((id) => id !== focus)].filter((id) => this.active.includes(id));
    const snapshot = {};
    for (const id of active) if (this.data[id]) snapshot[id] = this.data[id];
    openOverlay({
      mod: MOD,
      kind: "popup",
      width: 340,
      height: popupHeight(active, snapshot),
      props: { popup: true, active, snapshot, at: this.snapshotAt ?? Date.now() },
    });
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    if (this.popup) return card(t, this.active, this.data, this.snapshotAt, now, (cx) => this.refresh(cx));

    const ids = detectActive();
    if (ids.join() !== this.active.join()) {
      this.active = ids;
      this.load(cx);
    }
    return bar(t, this.active, this.data, now, (id) => this.openDetail(id))
      // The tmux tab bar reserves this block's real width to keep the tabs centred
      // on the window while the usage shrinks to give them room.
      .on_size_change((size, cx) => {
        const zoom = Number(settings().zoom ?? 1) || 1;
        const width = Math.round(size.width / zoom);
        if (width !== this.usageWidth) {
          this.usageWidth = width;
          setShared("tmux.usageWidth", width);
        }
      });
  }
}
