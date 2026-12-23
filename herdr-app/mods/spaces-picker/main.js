// Spaces picker: jump to a space by its letter. Every space gets a random
// unique letter (a–z, then A–Z) shown in a boxed chip; pressing it switches
// there at once. ↑↓ moves the selection, Enter switches to it, and the right
// column follows the hovered or selected space with its tabs, agent status and
// program, like cmd+p; worktrees sit under their main checkout with a branch
// icon, as in the spaces sidebar. Clicking a tab goes straight to it. Opened from the tmux
// prefix (Ctrl+Space, then s) or with
// `herdr-app do mod.open --name spaces-picker`.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, checking, exec, panes, spaces, run, theme, props, closeOverlay, shared, setShared } from "herdr";

// Space colors, kept by space id in shared "space.colors": the same rule the
// shipped picker and spaces mods use, so a space keeps one color everywhere.
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const stored = shared("space.colors") ?? {};
  const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(stored).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}
function spaceColor(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (t[c] ?? t.dim);
}

// Adobe-style monogram: two uppercase letters for the space tile, as in the
// tmux spaces sidebar.
function spaceAbbr(name) {
  const chars = [...(name ?? "").trim()].filter((c) => c.trim());
  if (chars.length === 0) return "?";
  if (chars.length === 1) return chars[0].toUpperCase();
  return (chars[0] + chars[1]).toUpperCase();
}

// Jump letters: all of a–z first, then A–Z only once lowercase runs out;
// case-sensitive, 52 spaces at most. Past that a space simply gets no letter
// (and is still reachable with ↑↓ and Enter).
const LOWER = [..."abcdefghijklmnopqrstuvwxyz"];
const UPPER = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

// Letters last for the app session: reopening the picker shows the same ones,
// a closed space gives its letter back, and only a mod reload reshuffles.
const HINTS = {};

// Where a space is now: its first terminal's folder, else where it was made.
function spaceFolder(s) {
  const tabs = new Set((s.tabs ?? []).map((t) => t.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd ?? s.folder;
}

// Worktree facts last for the app session: reopening the picker draws the final
// order on its first frame instead of re-arranging rows once git answers.
const GIT = {};
const gitKey = (s) => `${s.machine ?? ""}|${spaceFolder(s)}`;

// cmd+p's status glyphs: a spinner while working, ○ idle, ● done or blocked
// (in that status's theme color), · for a tab with no agent.
function glyph(t, st) {
  if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
  return div().w(12).flex_none().text_color(t[st] ?? t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
}

export default class SpacesPicker extends View {
  init(_props, cx) {
    this.at = null;
    this.hover = null;
    this.revealed = null;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    // Show nothing until every space's worktree fact is known, so the panel
    // never animates from a flat list into the nested one.
    this.ready = spaces().every((s) => gitKey(s) in GIT);
    // `herdr-app check` runs init for real: no focus timer or git calls there.
    if (checking()) {
      this.ready = true;
      return;
    }
    this.handle.focus();
    cx.timer.after(100, () => this.handle.focus());
    if (!this.ready) cx.spawn(async (cx) => this.loadGit(cx));
  }

  // Which spaces are linked worktrees, and of which repo: the sidebar's view,
  // so a worktree can sit under its main checkout here too.
  async loadGit(cx) {
    const now = spaces();
    const live = new Set(now.map(gitKey));
    for (const key of Object.keys(GIT)) if (!live.has(key)) delete GIT[key];
    for (const space of now) {
      const key = gitKey(space);
      if (key in GIT) continue;
      try {
        const options = { cwd: spaceFolder(space), ...(space.machine ? { on: space.machine } : {}) };
        const [top, common] = await Promise.all([
          exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], options),
          exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], options),
        ]);
        if (top.code !== 0 || common.code !== 0) {
          GIT[key] = null;
        } else {
          const root = top.stdout.trim();
          const repo = common.stdout.trim();
          GIT[key] = { linked: repo !== `${root}/.git`, repo: `${space.machine ?? ""}|${repo}` };
        }
      } catch {
        GIT[key] = null;
      }
    }
    this.ready = true;
    cx.notify();
  }

  // Spaces in order, each worktree moved under the first space of its repo —
  // the same arrangement the spaces sidebar shows.
  rows() {
    const entries = spaces().map((space) => ({
      space,
      git: GIT[gitKey(space)] ?? null,
      tree: false,
    }));
    const mains = new Set(entries.filter((e) => e.git && !e.git.linked).map((e) => e.git.repo));
    const nested = (e) => Boolean(e.git?.linked && mains.has(e.git.repo));
    const out = [];
    const placed = new Set();
    for (const entry of entries) {
      if (nested(entry)) continue;
      out.push(entry);
      if (!entry.git || entry.git.linked || placed.has(entry.git.repo)) continue;
      placed.add(entry.git.repo);
      for (const kid of entries.filter((x) => nested(x) && x.git.repo === entry.git.repo)) out.push({ ...kid, tree: true });
    }
    return out;
  }

  close() {
    closeOverlay(props().overlay);
  }

  // One random, unused letter per space, kept for the session (a space that
  // goes away gives its letter back). Lowercase is used up before any
  // uppercase appears.
  assign(list) {
    const ids = new Set(list.map((p) => p.id));
    for (const id of Object.keys(HINTS)) if (!ids.has(id)) delete HINTS[id];
    const used = new Set(Object.values(HINTS));
    const lower = LOWER.filter((c) => !used.has(c));
    const upper = UPPER.filter((c) => !used.has(c));
    for (const p of list) {
      if (HINTS[p.id]) continue;
      const pool = lower.length ? lower : upper;
      if (!pool.length) break;
      HINTS[p.id] = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    }
  }

  // tab id -> the programs of the agents in it.
  agentsByTab() {
    const out = {};
    for (const a of agents()) {
      const tab = a.tab;
      if (!out[tab]) out[tab] = [];
      out[tab].push(a.program?.name ?? "agent");
    }
    return out;
  }

  open(space) {
    if (!space) return;
    this.close();
    run("space.select", { id: space.id });
  }

  move(delta, cx) {
    const count = this.rows().length;
    if (!count) return;
    this.at = ((this.at ?? 0) + delta + count) % count;
    this.hover = null;
    cx.notify();
  }

  // The character a keypress would type, or null for a chord (so ctrl/alt/cmd
  // combinations never jump).
  typed(e) {
    const m = e.modifiers;
    if (m.control || m.alt || m.platform) return null;
    const ch = e.key_char ?? (m.shift && e.key.length === 1 ? e.key.toUpperCase() : e.key);
    return ch && ch.length === 1 ? ch : null;
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const list = rows.map((r) => r.space);
    this.assign(list);
    if (this.at === null || this.at >= rows.length) {
      const i = rows.findIndex((r) => r.space.active);
      this.at = i >= 0 ? i : 0;
    }
    const sel = rows[this.at]?.space;
    if (this.at !== this.revealed) {
      this.revealed = this.at;
      this.scroll.scroll_to_item(this.at);
    }
    // Hovering a space previews its tabs without moving the selection.
    const focus = rows.find((r) => r.space.id === this.hover)?.space ?? sel;
    const tabs = focus?.tabs ?? [];
    const byTab = this.agentsByTab();

    // A telescope-style pane: side and bottom borders, and a filled title badge
    // centered over a gap in the top border, in the theme's accent color.
    const pane = (title, body, width = null) => v_flex()
      .min_h(0)
      .when(width != null, (el) => el.w(width).flex_none())
      .when(width == null, (el) => el.flex_1())
      .border_l(1).border_r(1).border_b(1)
      .border_color(t.border)
      .child(
        h_flex().h(1).flex_none().items_start()
          .child(div().flex_1().h(1).bg(t.border))
          .child(div().h(16).mt(-8).px(6).rounded(3).bg(t.accent).text_size(11).font_semibold().text_color(t.accent_foreground).child(title))
          .child(div().flex_1().h(1).bg(t.border)),
      )
      .child(div().h(8).flex_none())
      .child(body);

    // The jump letter: outlined in the same accent the focused pane's border
    // uses, so a theme or layout changes it in one place.
    const hint = (p) => {
      const ch = HINTS[p.id];
      if (!ch) return null;
      return div().size(20).flex_none().rounded(5).border_1().border_color(t.accent)
        .flex().items_center().justify_center().text_size(11.5).font_semibold().text_color(t.accent)
        .child(ch);
    };

    const spaceRow = (row) => {
      const p = row.space;
      const on = p === sel;
      const hot = p.id === this.hover;
      return h_flex()
        .id(`spk-space-${p.id}`)
        .h(34)
        .flex_none()
        .mx(2)
        .px(9)
        .gap(9)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on && hot, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_hover((hovered, cx) => {
          const next = hovered ? p.id : this.hover === p.id ? null : this.hover;
          if (next !== this.hover) {
            this.hover = next;
            cx.notify();
          }
        })
        .on_click(() => this.open(p))
        // A worktree is a sub-row: the whole row (letter included) indents, then
        // the branch icon stands in for the avatar, like the spaces sidebar.
        .when(row.tree, (el) => el.pl(39))
        .when(Boolean(HINTS[p.id]), (el) => el.child(hint(p)))
        .when(row.tree, (el) =>
          el.child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)),
        )
        .when(!row.tree, (el) =>
          el.child(
            div().size(18).flex_none().rounded(4).bg(t.canvas).border_1().border_color(t.border).flex().items_center().justify_center()
              .text_size(8.5).font_bold().text_color(spaceColor(t, p)).child(spaceAbbr(p.name)),
          ),
        )
        .child(div().flex_1().truncate().text_size(12.5).when(p.active, (d) => d.font_semibold()).child(p.name))
        .when(p.machine, (el) => el.child(div().text_size(10.5).text_color(t.dim).child(p.machine)));
    };

    const tabRow = (c) => {
      const who = [...new Set(byTab[c.id] ?? [])].join(" · ");
      const here = focus?.active && c.active;
      return h_flex()
        .id(`spk-tab-${c.id}`)
        .h(30)
        .flex_none()
        .mx(2)
        .px(9)
        .gap(8)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .when(here, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .on_click(() => {
          this.close();
          run("tab.select", { id: c.id });
        })
        .child(glyph(t, c.status))
        .child(div().flex_1().truncate().text_size(12).when(here, (d) => d.font_semibold()).child(c.name))
        .when(c.settled, (el) => el.child(div().text_size(10.5).text_color(t.dim).child("settled")))
        .child(div().text_size(10.5).text_color(t.dim).child(who));
    };

    return v_flex()
      .id("spaces-picker")
      .track_focus(this.handle)
      .opacity(this.ready ? 1 : 0)
      .size_full()
      .p(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down") this.move(1, cx);
        else if (e.key === "up") this.move(-1, cx);
        else if (e.key === "enter") this.open(sel);
        else {
          const ch = this.typed(e);
          const space = ch && list.find((p) => HINTS[p.id] === ch);
          if (!space) return;
          this.open(space);
        }
        cx.stop_propagation();
      })
      .child(
        h_flex().flex_1().min_h(0).gap(8)
          .child(
            pane(
              "Spaces",
              v_flex().flex_1().min_h(0).px(4).overflow_y_scrollbar().track_scroll(this.scroll).children(
                rows.length
                  ? rows.map(spaceRow)
                  : [div().px(9).py(4).text_size(12).text_color(t.dim).child("No spaces")],
              ),
              300,
            ).h_full(),
          )
          .child(
            pane(
              "Tabs",
              v_flex().flex_1().min_h(0).px(4).overflow_y_scrollbar().children(
                tabs.length
                  ? tabs.map(tabRow)
                  : [div().px(9).py(4).text_size(12).text_color(t.dim).child("No tabs")],
              ),
            ).flex_1().h_full().min_w(0),
          ),
      );
  }
}
