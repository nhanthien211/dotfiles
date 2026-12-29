// The tmux-new layout's top-left tab strip. Like tmux-bar, a tab follows its
// program (the program's icon and name, and an agent's live title while it
// runs); a name the person set with tab.rename stays. An agent's spinner leads
// the name, and a blocked or done agent's dot follows it. Unlike tmux-bar, the
// tabs sit compact at the left of the work column's own top bar (below the
// blank window header, like Huntaway's tabs), so the right side of the bar is
// free for the run command and the chat/CLI switch. The accent selection is a
// separate layer that slides and resizes to the active tab when you switch,
// keeping tmux's accent fill and type styling.
//
// Click a tab to switch, drag it to move it in the strip, right-click for the
// tab menu. The bar is a window-drag region, so tab presses stop propagation.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, theme, openOverlay, settings, layout, window, checking } from "herdr";

const SLIDE = { duration: 200, easing: "ease-out" };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as Herdr's own tab bar (sheet-tabs/tabs): drops a status glyph, keeps a
// leading bracket or quote.
const clean = (s) =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

// Agent CLIs tag their terminal title with the program name ("OC | …",
// "codex | … | project") or append the folder. The tab already shows the
// program's icon, so keep only the title part: drop program tags and context
// segments (space or cwd folder) when the title is split on "|".
const tagWords = new Set([
  "oc", "opencode", "claude", "claudecode", "codex", "openai", "openaicodex",
  "chatgpt", "gemini", "cursor", "cursoragent", "aider", "copilot", "githubcopilot",
]);
function baseName(p) {
  const s = String(p ?? "").replace(/[\\/]+$/, "");
  return s.split(/[\\/]/).pop() ?? "";
}
function isProgramTag(seg, lead) {
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const n = norm(seg);
  if (!n) return false;
  if (tagWords.has(n)) return true;
  const names = [lead?.program?.name, lead?.program?.key, lead?.app].filter(Boolean).map(String);
  for (const name of names) {
    if (norm(name) === n) return true;
    const words = name.split(/[\s_-]+/).filter(Boolean);
    if (norm(words[0]) === n) return true;
    if (words.length > 1 && norm(words.map((w) => w[0]).join("")) === n) return true;
    const caps = name.match(/\p{Lu}/gu)?.join("");
    if (caps && caps.length > 1 && norm(caps) === n) return true;
  }
  return false;
}
function untag(raw, lead, spaceName) {
  const s = (raw ?? "").trim();
  if (!s) return s;
  const context = new Set([spaceName, baseName(lead?.cwd)].map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean));
  const segs = s.split(/\s*\|\s*/).map((v) => v.trim()).filter(Boolean);
  const kept = segs.filter((seg) => !context.has(seg.toLowerCase()) && !isProgramTag(seg, lead));
  if (kept.length === segs.length) return s;
  return kept.join(" | ");
}

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title; a name the person gave (`tab.rename`, `tab.new {name}`) stays.
function label(tab, lead, spaceName) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = untag(clean(lead.title), lead, spaceName);
  // clean() would strip a path's leading ~ or /: test the title with only its
  // status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test(
    (lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""),
  );
  const telling =
    live &&
    live !== lead.terminal &&
    live !== prog &&
    !path &&
    !live.includes("@") &&
    live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class TmuxNewBar extends View {
  init(_props, _cx) {
    this.tabWidths = new Map();
    this.drag = null;
    this.lightsFitted = null;
  }

  // On macOS with the sidebar hidden or collapsed to its rail, keep the top
  // bar clear of the native traffic lights by resizing the transparent gap
  // node in front of the top-bar card (same idea as Huntaway's lightsPadding).
  fitLights(zoom, cx) {
    const root = layout();
    const sidebar = find(root, "sidebar");
    const w = window();
    const sb = sidebar && sidebar.hidden !== true ? Number(sidebar.size?.px ?? 0) : 0;
    const reserve = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen && root?.traffic_lights
      ? Math.max(0, (Number(root.traffic_lights[0]) + 64) / zoom - sb)
      : 0;
    const px = Math.ceil(reserve);
    if (px === this.lightsFitted) return;
    this.lightsFitted = px;
    if (checking()) return;
    run("layout.resize", { id: "lights-gap", px });
  }

  // The strip's geometry in window px while a tab is held: every tab is placed
  // from the pressed tab's own bounds (the drag anchor) and the widths reported
  // by on_size_change, so the drop target still works once the pointer leaves
  // the tab or the strip. Returns null when the held tab is gone.
  dragRects(tabs) {
    const d = this.drag;
    if (!d?.bounds) return null;
    const from = tabs.findIndex((tab) => tab.id === d.id);
    if (from < 0) return null;
    const zoom = Number(settings().zoom ?? 1) || 1;
    const divider = zoom;
    const widths = tabs.map((tab, i) => {
      if (i === from) return d.bounds.width;
      const width = this.tabWidths.get(tab.id);
      return typeof width === "number" && width > 0 ? width : d.bounds.width;
    });
    let first = d.bounds.x;
    for (let i = 0; i < from; i++) first -= widths[i] + divider;
    const rects = [];
    let x = first;
    tabs.forEach((tab, i) => {
      rects.push({ id: tab.id, x, width: widths[i] });
      x += widths[i] + divider;
    });
    return { rects, from, stripX: first, stripWidth: x - divider - first };
  }

  // Insertion slot 0..tabs.length: the number of tab centres left of x. A slot
  // next to the held tab itself is its current place (no move).
  dragSlot(x, tabs) {
    const geom = this.dragRects(tabs);
    if (!geom) return null;
    let slot = 0;
    for (const rect of geom.rects) {
      if (x > rect.x + rect.width / 2) slot++;
    }
    return { slot, geom };
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    if (!space) return div();

    // The pane that speaks for a tab: an agent first (its live title is the
    // useful one), else whichever pane is first. Same choice as Herdr's tabs.
    const allPanes = panes();
    const leadFor = (tab) =>
      allPanes.find((p) => p.tab === tab.id && p.program?.agent) ??
      allPanes.find((p) => p.tab === tab.id);

    // Fallback width before a tab reports its measured width: the same rough
    // estimate tmux-bar uses (8 px a character at 13 px, the item's 20 px of
    // margins and padding, its icon and its status mark).
    const estimate = (c) => {
      const lead = leadFor(c);
      const name = label(c, lead, space.name);
      const icon = lead?.program?.icon ? 20 : 0;
      const mark = c.status === "working" ? 20 : c.status === "blocked" || c.status === "done" ? 12 : 0;
      const chars = Math.min([...String(name)].length, 21);
      return chars * 8 + 20 + icon + mark;
    };

    const zoom = Number(settings().zoom ?? 1) || 1;
    const draggingId = this.drag?.started ? this.drag.id : null;

    const item = (c) => {
      const lead = leadFor(c);
      const program = lead?.program;
      const name = label(c, lead, space.name);
      // Tint a one-color program icon with the tab's own text color, so it
      // follows this bar's theme (accent_foreground on the active accent tab,
      // foreground otherwise). A picture icon keeps its colors and just dims
      // a little on inactive tabs.
      const ink = c.active ? t.accent_foreground : t.foreground;
      const icon = program?.icon
        ? program.tint
          ? svg(program.icon).size(13).flex_none().text_color(ink)
          : image(program.icon).size(13).flex_none().opacity(c.active ? 1 : 0.75)
        : null;
      // The spinner goes before the label, like tmux's activity flag, so a busy
      // tab is visible at a glance; the dot for blocked/done stays after it.
      const spinner =
        c.status === "working"
          ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)
          : null;
      const dot =
        c.status === "blocked" || c.status === "done"
          ? div().size(6).flex_none().rounded(3).bg(t[c.status])
          : null;

      const content = h_flex()
        .flex_shrink(1)
        .min_w(0)
        .mx(4)
        .px(6)
        .py(1)
        .gap(6)
        .items_center()
        .when(c.active, (el) => el.text_color(t.accent_foreground).font_bold())
        .when(!c.active, (el) => el.text_color(t.foreground).hover((s) => s.bg(t.hover)))
        .when(Boolean(icon), (el) => el.child(icon))
        .when(Boolean(spinner), (el) => el.child(spinner))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(Boolean(dot), (el) => el.child(dot));

      const dragging = draggingId === c.id;
      return h_flex()
        .id(`tmux-tab-${c.id}`)
        .flex_shrink(1)
        .min_w(0)
        .h_full()
        .items_center()
        .text_size(13)
        .cursor_pointer()
        .when(dragging, (el) => el.opacity(0.55))
        .on_size_change((size, cx) => {
          if (Number.isFinite(size.width) && Math.abs((this.tabWidths.get(c.id) ?? -1) - size.width) > 0.5) {
            this.tabWidths.set(c.id, size.width);
            cx.notify();
          }
        })
        // A press is the tab's own, not the window drag region's. A release
        // decides between a click (select), a drag (move) and a double-click
        // (rename); the window-level handlers on the root finish it even when
        // the pointer leaves the tab or the strip.
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) {
            this.drag = null;
            cx.notify();
            run("tab.rename", { id: c.id });
            return;
          }
          this.drag = {
            id: c.id,
            startX: e.position.x,
            bounds: e.bounds,
            started: false,
            slot: null,
          };
          if (e.bounds?.width) this.tabWidths.set(c.id, e.bounds.width);
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.drag = null;
          cx.notify();
          openOverlay({
            mod: "menu",
            kind: "popup",
            width: 200,
            props: { tab: "tab", target: { id: c.id, space: space.id } },
          });
        })
        .child(content);
    };

    // The accent selection sits behind the tabs, positioned from the measured
    // widths (in layout px) and slides to the new tab when the active one
    // changes. The active tab's own content has no fill, so the selection can
    // travel across the dividers between tabs.
    const widths = space.tabs.map((c) => {
      const raw = this.tabWidths.get(c.id);
      return typeof raw === "number" && raw > 0 ? raw / zoom : estimate(c);
    });
    const activeIndex = space.tabs.findIndex((c) => c.active);
    let selX = 0;
    for (let i = 0; i < activeIndex; i++) selX += widths[i] + 1;
    const sel = activeIndex >= 0
      ? div()
          .id("tmux-new-tab-selection")
          .absolute()
          .top(6)
          .bottom(6)
          .left(selX + 4)
          .w(Math.max(0, widths[activeIndex] - 8))
          .bg(t.accent)
          .transition("left", SLIDE)
          .transition("width", SLIDE)
      : null;

    const items = [];
    space.tabs.forEach((c, i) => {
      if (i) items.push(div().w(1).h(14).flex_none().bg(t.dim));
      items.push(item(c));
    });

    // While a tab is held, draw a vertical accent line where it would land.
    // The line is positioned by layout geometry rather than inserted as a flex
    // child, so the strip does not shift under the pointer.
    const dragGeom = this.drag?.started ? this.dragRects(space.tabs) : null;
    const dragSlot = this.drag?.started ? this.drag.slot : null;
    let marker = null;
    if (dragGeom && dragSlot != null && dragSlot !== dragGeom.from && dragSlot !== dragGeom.from + 1) {
      const n = dragGeom.rects.length;
      const rawLeft =
        dragSlot <= 0
          ? 0
          : dragSlot >= n
            ? Math.max(0, dragGeom.stripWidth - 2 * zoom)
            : dragGeom.rects[dragSlot].x - zoom / 2 - dragGeom.stripX - zoom;
      const left = rawLeft / zoom;
      marker = div().id("tmux-tab-marker").absolute().left(left).top(0).w(2).h_full().rounded(1).bg(t.accent).flex_none();
    }

    return (
      h_flex()
        .id("tmux-bar-root")
        .size_full()
        .items_center()
        .bg(t.background)
        .on_size_change((_size, cx) => this.fitLights(zoom, cx))
        .on_window_mouse_move((e, cx) => {
          const d = this.drag;
          if (!d) return;
          if (e.pressed_button !== "left") {
            this.drag = null;
            cx.notify();
            return;
          }
          let started = false;
          if (!d.started) {
            if (Math.abs(e.position.x - d.startX) < 4 * zoom) return;
            d.started = true;
            started = true;
          }
          const tabs = spaces().find((s) => s.active)?.tabs ?? [];
          const slot = this.dragSlot(e.position.x, tabs)?.slot ?? null;
          if (started || slot !== d.slot) {
            d.slot = slot;
            cx.notify();
          }
        })
        .on_window_mouse_up("left", (e, cx) => {
          const d = this.drag;
          if (!d) return;
          const tabs = spaces().find((s) => s.active)?.tabs ?? [];
          const from = tabs.findIndex((tab) => tab.id === d.id);
          const slot = d.started ? this.dragSlot(e.position.x, tabs)?.slot ?? null : null;
          this.drag = null;
          if (!d.started) {
            if (from >= 0) run("tab.select", { id: d.id });
          } else if (from >= 0 && slot != null && slot !== from && slot !== from + 1) {
            run("tab.move", { id: d.id, index: (slot > from ? slot - 1 : slot) + 1 });
          }
          cx.notify();
        })
        // The top bar lives in the right-hand work column now, so the tab group
        // starts at its left edge and leaves the rest for the run command and
        // the chat/CLI switch.
        .child(h_flex().relative().flex_shrink(1).min_w(0).h_full().items_center()
          .when(Boolean(sel), (el) => el.child(sel))
          .children(items)
          .when(Boolean(marker), (el) => el.child(marker)))
        .child(div().flex_1().min_w(0))
    );
  }
}
