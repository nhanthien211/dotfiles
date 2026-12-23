// Commands in the tmux sidebar: a telescope pane with the Commands title on the
// top-left border and a scan control on the top-right. In a Git repository it
// finds every package.json and C# project under the repository root, follows
// folder order, and puts the module that contains the focused terminal first.
// The last runs for that repository stay pinned above the list. Outside a
// repository it stays quiet until the scan control is pressed, so opening a
// home or drive root never walks the whole tree on its own. Choosing a command
// opens a new terminal tab in the module's folder and runs it there.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, focused, layout, pickFolder, run, setShared, shared, spaces, theme, window } from "herdr";
import { commandLine, findRepo, isBroadFolder, scanProjects, where } from "./lib/scan.js";

const MOD = "tmux-commands";
const RECENT = `${MOD}.recent`;
const ICON = (name) => `mods/${MOD}/icons/${name}.svg`;
const MAX_RECENT = 4;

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

const norm = (p) => String(p ?? "").replace(/\\/g, "/");
const strip = (p) => {
  const n = norm(p);
  return n === "/" ? n : n.replace(/\/+$/, "");
};
const scopeOf = (on, root) => `${on ?? ""}\u0000${strip(root)}`;

const idleState = () => ({
  status: "idle",
  root: null,
  on: null,
  scope: null,
  modules: [],
  error: null,
});

const readyState = (root, on, modules) => ({
  status: "ready",
  root,
  on: on ?? null,
  scope: scopeOf(on, root),
  modules,
  error: null,
});

export default class TmuxCommands extends View {
  init(_props, cx) {
    this.key = null;
    this.pendingKey = null;
    this.token = 0;
    this.loading = false;
    this.folded = new Set();
    this.state = idleState();
    // `herdr-app check` runs init for real: no Git or file reads there.
    if (checking()) return;
    this.scan(cx, false);
    // A gentle cwd check: render normally catches a new focus or cd, and this
    // covers the cases where it does not. The key comparison means no Git or
    // file work happens unless the folder actually changed.
    cx.timer.every(2000, (cx) => {
      if (window()?.visible === false) return;
      this.pendingKey = null;
      this.scan(cx, false);
    });
  }

  // Render sees a new folder first, but cx.notify() is not allowed inside
  // render. Remember the key, then start the scan once the frame is done.
  autoScan(cx) {
    const { cwd, on } = where();
    const key = `${on ?? ""}\u0000${cwd ?? ""}`;
    if (key === this.key || key === this.pendingKey) return;
    this.pendingKey = key;
    cx.timer.after(0, (cx) => {
      this.pendingKey = null;
      this.scan(cx, false);
    });
  }

  // In a repository, scan it automatically. Everywhere else this only records
  // the key and leaves the list empty until the person presses scan, so a home
  // or drive root is never walked just because the pane is visible.
  scan(cx, manual = false) {
    if (checking()) return;
    const { cwd, on } = where();
    const key = `${on ?? ""}\u0000${cwd ?? ""}`;
    if (!manual && key === this.key) return;
    this.key = key;
    const token = ++this.token;
    this.loading = true;
    this.state = { ...this.state, status: "loading", error: null };
    cx.notify();

    cx.spawn(async (cx) => {
      let next;
      try {
        if (!cwd) {
          next = idleState();
        } else {
          const repo = await findRepo(cwd, on);
          if (repo) {
            const modules = await scanProjects(repo, on, "repo", 8, cwd);
            next = readyState(repo, on, modules);
          } else if (manual) {
            const chosen = await this.manualRoot(cwd, on);
            if (!chosen) {
              next = idleState();
            } else {
              // A broad folder picked by hand (home, an ancestor of home, a
              // drive root) gets a shallower walk; a real project folder can be
              // a little deeper. Remote folder scans also stay shallow: the
              // remote machine may be large and there is no folder picker for it.
              const broad = Boolean(on) || isBroadFolder(chosen);
              const modules = await scanProjects(chosen, on, "folder", broad ? 3 : 5, chosen);
              next = readyState(chosen, on, modules);
            }
          } else {
            next = idleState();
          }
        }
      } catch (e) {
        next = {
          status: "error",
          root: null,
          on: null,
          scope: null,
          modules: [],
          error: String(e?.message ?? e),
        };
      }
      if (token !== this.token) return;
      this.loading = false;
      this.state = next;
      cx.notify();
    });
  }

  async manualRoot(cwd, on) {
    if (on || !isBroadFolder(cwd)) return cwd;
    try {
      return (await pickFolder({ prompt: "Choose a folder to scan for commands" })) || null;
    } catch {
      return null;
    }
  }

  runCmd(module, cmd, cx) {
    const f = focused();
    let space = spaces().find((s) => s.id === f?.space) ?? spaces().find((s) => s.active);
    if (module.on && space?.machine !== module.on) {
      space = spaces().find((s) => s.machine === module.on) ?? space;
    }
    run("tab.new", {
      name: cmd.name,
      folder: module.root,
      argv: cmd.argv,
      ...(space ? { space: space.id } : {}),
    });
    this.remember(module, cmd);
    cx.notify();
  }

  remember(module, cmd) {
    const scope = this.state.scope;
    if (!scope) return;
    const stored = Array.isArray(shared(RECENT)) ? shared(RECENT) : [];
    const entry = { scope, rel: module.rel, name: cmd.name, at: Date.now() };
    const next = [
      entry,
      ...stored.filter(
        (e) => !(e && e.scope === entry.scope && e.rel === entry.rel && e.name === entry.name),
      ),
    ]
      .filter(
        (e) =>
          e &&
          typeof e.scope === "string" &&
          typeof e.rel === "string" &&
          typeof e.name === "string",
      )
      .slice(0, 40);
    setShared(RECENT, next);
  }

  currentModule(cwd, modules) {
    if (!cwd) return null;
    const c = strip(cwd).toLowerCase();
    let best = null;
    for (const module of modules) {
      const r = strip(module.root).toLowerCase();
      const inside = c === r || (r === "/" ? c.startsWith("/") : c.startsWith(`${r}/`));
      if (!inside) continue;
      if (!best || r.length > strip(best.root).length) best = module;
    }
    return best;
  }

  orderModules(modules, cwd) {
    if (!modules?.length) return [];
    const sorted = [...modules].sort((a, b) => String(a.rel).localeCompare(String(b.rel)));
    const current = this.currentModule(cwd, sorted);
    if (!current) return sorted;
    return [current, ...sorted.filter((m) => m !== current)];
  }

  recents(modules) {
    const scope = this.state.scope;
    if (!scope || modules.length === 0) return [];
    const stored = Array.isArray(shared(RECENT)) ? shared(RECENT) : [];
    const byKey = new Map();
    for (const module of modules) {
      for (const cmd of module.commands) {
        byKey.set(`${module.rel}\u0000${cmd.name}`, { module, cmd });
      }
    }
    const seen = new Set();
    const out = [];
    for (const entry of stored) {
      if (!entry || entry.scope !== scope) continue;
      const key = `${entry.rel}\u0000${entry.name}`;
      if (seen.has(key)) continue;
      const hit = byKey.get(key);
      if (!hit) continue;
      seen.add(key);
      out.push(hit);
      if (out.length >= MAX_RECENT) break;
    }
    return out;
  }

  // One fold per module per scanned root, kept for the session.
  foldKey(module) {
    return `${this.state.scope ?? ""}\u0000${module.rel}`;
  }

  render(cx) {
    if (!checking()) this.autoScan(cx);

    const t = theme();
    const collapsed = narrow();
    const state = this.state;
    const { cwd } = where();
    const modules = this.orderModules(state.modules, cwd);
    const current = this.currentModule(cwd, modules);
    const recent = state.status === "ready" ? this.recents(modules) : [];
    let seq = 0;

    const message = (text, color = t.dim) =>
      div().px(8).py(6).text_size(12).text_color(color).child(text);

    const scanAction = (label) =>
      h_flex()
        .id("cmd-empty-scan")
        .h(28)
        .mx(2)
        .px(8)
        .gap(8)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.scan(cx, true))
        .child(svg(ICON("scan")).size(13).flex_none().text_color(t.dim))
        .child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(label));

    const emptyRows = () => {
      if (state.status === "loading") return [message("Scanning…")];
      if (state.status === "error") return [message(state.error || "Scan failed.", t.blocked)];
      if (state.status === "idle") {
        return cwd
          ? [message("Not in a Git repository."), scanAction("Scan this folder")]
          : [message("No focused folder.")];
      }
      if (modules.length === 0) return [message("No runnable commands found.")];
      return [];
    };

    const row = (module, cmd, recentRow) => {
      const id = `cmd-row-${seq++}`;
      if (collapsed) {
        return h_flex()
          .id(id)
          .h(26)
          .flex_none()
          .px(8)
          .items_center()
          .justify_center()
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.runCmd(module, cmd, cx))
          .tooltip(`${module.label} · ${cmd.name}`)
          .child(svg(ICON("play")).size(12).flex_none().text_color(t.dim));
      }
      return h_flex()
        .id(id)
        .h(28)
        .flex_none()
        .mx(2)
        .px(8)
        .gap(8)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.runCmd(module, cmd, cx))
        .tooltip(commandLine(cmd))
        .child(svg(ICON("play")).size(12).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(cmd.name))
        .when(recentRow, (el) =>
          el.child(div().flex_none().max_w(90).truncate().text_size(10).text_color(t.dim).child(module.label)),
        );
    };

    const heading = (module) => {
      const open = !this.folded.has(this.foldKey(module));
      return h_flex()
        .id(`cmd-head-${seq++}`)
        .flex_none()
        .mx(2)
        .px(8)
        .pt(6)
        .pb(2)
        .gap(6)
        .rounded(5)
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(module.rel || module.label)
        .on_click((_e, cx) => {
          const key = this.foldKey(module);
          if (this.folded.has(key)) this.folded.delete(key);
          else this.folded.add(key);
          cx.notify();
        })
        .child(
          div()
            .flex_1()
            .min_w(0)
            .text_ellipsis_start()
            .text_size(10.5)
            .font_semibold()
            .text_color(module === current ? t.muted : t.dim)
            .child(module.label),
        )
        .child(div().flex_none().text_size(10).text_color(t.dim).child(String(module.commands.length)))
        .child(
          svg(ICON(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(t.dim),
        );
    };

    const recentSection =
      recent.length && !collapsed
        ? v_flex()
            .flex_none()
            .px(8)
            .pt(2)
            .child(
              h_flex()
                .pt(6)
                .pb(2)
                .gap(5)
                .items_center()
                .child(svg(ICON("pin")).size(11).flex_none().text_color(t.dim))
                .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("Recent")),
            )
            .children(recent.map((r) => row(r.module, r.cmd, true)))
        : null;

    const empty = emptyRows();
    const rows = [];
    if (empty.length) {
      rows.push(...empty);
    } else if (collapsed) {
      for (const module of modules) for (const cmd of module.commands) rows.push(row(module, cmd, false));
    } else {
      for (const module of modules) {
        rows.push(heading(module));
        if (this.folded.has(this.foldKey(module))) continue;
        for (const cmd of module.commands) rows.push(row(module, cmd, false));
      }
    }

    const list = v_flex()
      .flex_1()
      .min_h(0)
      .px(collapsed ? 0 : 8)
      .overflow_y_scrollbar()
      .mode("always")
      .children(rows);

    const body = v_flex()
      .flex_1()
      .min_h(0)
      .when(Boolean(recentSection), (el) => el.child(recentSection))
      .child(list);

    const scanButton = div()
      .id("cmd-scan")
      .h(16)
      .mt(-8)
      .px(6)
      .flex()
      .items_center()
      .justify_center()
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => this.scan(cx, true))
      .tooltip(this.loading ? "Scanning…" : state.root ? "Rescan commands" : "Scan for commands")
      .child(
        this.loading
          ? svg(ICON("spinner")).size(13).flex_none().text_color(t.dim).spin(900)
          : svg(ICON("scan")).size(13).flex_none(),
      );

    // The same telescope pane as the spaces and agents sidebars: the title
    // straddles the top-left border and the scan control the top-right.
    const inset = collapsed ? 0 : 10;
    return v_flex()
      .size_full()
      .min_h(0)
      .pt(8)
      .bg(t.chrome)
      .text_size(13)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .border_l(1)
          .border_r(1)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .h(1)
              .flex_none()
              .items_start()
              .child(div().w(inset).h(1).flex_none().bg(t.border))
              .child(div().w(25).h(1).flex_none().bg(t.border))
              .child(div().flex_1().h(1).bg(t.border))
              .child(
                div()
                  .h(16)
                  .mt(-8)
                  .px(6)
                  .bg(t.accent)
                  .text_size(11)
                  .font_semibold()
                  .text_color(t.accent_foreground)
                  .child(collapsed ? "C" : "Commands"),
              )
              .child(div().flex_1().h(1).bg(t.border))
              .child(scanButton)
              .child(div().w(inset).h(1).flex_none().bg(t.border)),
          )
          .child(div().h(8).flex_none())
          .child(body),
      );
  }
}
