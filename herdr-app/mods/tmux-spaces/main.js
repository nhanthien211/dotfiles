// Spaces in the tmux sidebar: stable colored avatars, worktrees nested under
// their main checkout, and machine names for remote spaces. Styled as the same
// telescope pane as the agents list, with the Spaces title on the top-left
// border. Click a space to switch to it, right-click for its menu, drag to
// reorder — the same mouse actions as Herdr's own spaces sidebar.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, checking, exec, panes, run, theme, shared, setShared, layout, openOverlay, window } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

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

// Adobe-style monogram: two uppercase letters for the space tile.
function spaceAbbr(name) {
  const chars = [...(name ?? "").trim()].filter((c) => c.trim());
  if (chars.length === 0) return "?";
  if (chars.length === 1) return chars[0].toUpperCase();
  return (chars[0] + chars[1]).toUpperCase();
}

// Where a space is now: its first terminal's live folder, else where it was made.
function spaceFolder(s) {
  const tabs = new Set((s.tabs ?? []).map((t) => t.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd ?? s.folder;
}

// Worktree facts last for the app session, keyed by machine and live folder.
const GIT = {};
const gitKey = (s) => `${s.machine ?? ""}|${spaceFolder(s)}`;

export default class TmuxSpaces extends View {
  init(_props, cx) {
    this.loading = false;
    // Drag state for reordering: the space picked up and the space under the pointer.
    this.pressed = null;
    this.over = null;
    // `herdr-app check` runs init for real: no git calls or timers there.
    if (checking()) return;
    this.load(cx);
    // New spaces and a terminal's cd change the key; load only the missing ones.
    cx.timer.every(2000, (cx) => this.sync(cx));
  }

  sync(cx) {
    const now = spaces();
    const live = new Set(now.map(gitKey));
    let changed = false;
    for (const key of Object.keys(GIT)) {
      if (!live.has(key)) {
        delete GIT[key];
        changed = true;
      }
    }
    if (now.some((s) => !(gitKey(s) in GIT))) this.load(cx);
    else if (changed) cx.notify();
  }

  // Which spaces are linked worktrees, and of which repo: the sidebar's view,
  // so a worktree can sit under its main checkout here too.
  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const now = spaces();
        const live = new Set(now.map(gitKey));
        for (const key of Object.keys(GIT)) if (!live.has(key)) delete GIT[key];
        for (const space of now) {
          const key = gitKey(space);
          if (key in GIT) continue;
          try {
            const options = { cwd: spaceFolder(space), timeout: 5000, ...(space.machine ? { on: space.machine } : {}) };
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
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // Spaces in order, each worktree moved under the first space of its repo.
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

  // The shipped space menu: rename, close, move and the rest.
  menu(p) {
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: p.id } } });
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const rows = this.rows();

    const avatar = (p) =>
      div().size(18).flex_none().rounded(4).bg(t.canvas).border_1().border_color(t.border)
        .flex().items_center().justify_center()
        .text_size(8.5).font_bold().text_color(spaceColor(t, p)).child(spaceAbbr(p.name));

    const row = (r, i) => {
      const p = r.space;
      const on = p.active;
      if (collapsed) {
        return h_flex()
          .relative()
          .id(`sp-${p.id}`)
          .h(26)
          .flex_none()
          .px(8)
          .gap(4)
          .items_center()
          .cursor_pointer()
          .when(on, (el) => el.child(div().absolute().left(8).top(4).bottom(4).w(2).bg(t.accent)))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("space.select", { id: p.id }))
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.menu(p);
          })
          .when(r.tree, (el) => el.pl(16))
          .when(r.tree, (el) =>
            el.child(svg("mods/workspace-chrome/branch.svg").size(12).flex_none().text_color(t.dim)),
          )
          .when(!r.tree, (el) => el.child(avatar(p)));
      }
      // Where the dragged space started among the real spaces: the insert line
      // goes on the side it is moving towards, as in Herdr's spaces sidebar.
      const fromIndex = this.pressed === null ? -1 : spaces().findIndex((s) => s.id === this.pressed);
      return h_flex()
        .relative()
        .id(`sp-${p.id}`)
        .h(28)
        .flex_none()
        .px(8)
        .gap(8)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.child(div().absolute().left(0).top(4).bottom(4).w(3).bg(t.accent)))
        .hover((s) => s.bg(t.hover))
        .when(this.pressed === p.id && this.over !== p.id, (el) => el.opacity(0.5))
        .when(this.pressed !== null && this.over === p.id && this.pressed !== p.id, (el) =>
          el.child(
            div().absolute().left(0).right(0).h(2).bg(t.accent)
              .when(fromIndex < i, (line) => line.bottom(0))
              .when(fromIndex > i, (line) => line.top(0)),
          ),
        )
        .on_mouse_down("left", (e, cx) => {
          // macOS secondary click can arrive as Control+left; open the menu too.
          if (window()?.platform === "macos" && e.modifiers.control) {
            cx.stop_propagation();
            this.menu(p);
            return;
          }
          this.pressed = p.id;
          this.over = p.id;
        })
        .on_mouse_move((_e, cx) => {
          const source = spaces().find((s) => s.id === this.pressed);
          const over = source && (source.machine ?? null) === (p.machine ?? null) ? p.id : null;
          if (this.pressed !== null && this.over !== over) {
            this.over = over;
            cx.notify();
          }
        })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.pressed;
          const over = this.over;
          this.pressed = null;
          this.over = null;
          // Dropped on another space: reorder. Dropped where it started: select.
          if (from !== null && over === p.id && from !== p.id) {
            const index = spaces().findIndex((s) => s.id === p.id);
            if (index !== -1) run("space.move", { id: from, index: index + 1 });
          } else if (from === p.id) {
            run("space.select", { id: p.id });
          }
          cx.notify();
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.menu(p);
        })
        // A worktree is a sub-row: the branch icon stands in for the avatar.
        .when(r.tree, (el) => el.pl(30))
        .when(r.tree, (el) =>
          el.child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)),
        )
        .when(!r.tree, (el) => el.child(avatar(p)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).when(on, (d) => d.font_semibold()).child(p.name))
        .when(p.machine, (el) => el.child(div().text_size(10.5).text_color(t.dim).child(p.machine)));
    };

    const body = v_flex()
      .flex_1()
      .min_h(0)
      .when(rows.length === 0 && !collapsed, (el) =>
        el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("No spaces")),
      )
      .child(
        v_flex().id("sp-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always")
          // Releasing outside a row still ends the drag.
          .on_mouse_up("left", (_e, cx) => {
            this.pressed = null;
            this.over = null;
            cx.notify();
          })
          .children(rows.map(row)),
      );

    // The same telescope pane as the agents list; no right-hand control.
    const inset = collapsed ? 0 : 10;
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .border_l(1).border_r(1).border_b(1)
          .border_color(t.border)
          .child(
            h_flex().h(1).flex_none().items_start()
              .child(div().w(inset).h(1).flex_none().bg(t.border))
              .child(div().flex_1().h(1).bg(t.border))
              .child(
                div()
                  .h(16).mt(-8).px(6).bg(t.accent)
                  .text_size(11).font_semibold().text_color(t.accent_foreground)
                  .child(collapsed ? "S" : "Spaces"),
              )
              .child(div().flex_1().h(1).bg(t.border))
              .child(div().w(inset).h(1).flex_none().bg(t.border)),
          )
          .child(div().h(16).flex_none())
          .child(body),
      );
  }
}
