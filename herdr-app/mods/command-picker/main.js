// Commands picker: a single-column telescope dialog with the title Commands,
// a search row on top, then the dropdown's list (Recent, then every module
// expanded by default). Opened from the tmux prefix with Ctrl+Space then c, or
// with `herdr-app do mod.open --name command-picker`. Scanning, the Recent and
// Last lists and running-command detection are shared with tmux-commands
// through the same shared keys and scan cache.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { checking, closeOverlay, props, spaces, theme } from "herdr";
import { cachedScan, commandLine, findRepo, isFresh, scanShared, where } from "./lib/scan.js";
import {
  MAX_RECENT,
  isShownTab,
  matchTab,
  recentFor,
  runCommand,
  runningTerminals,
  showTab,
  stopTab,
} from "./lib/run.js";

const norm = (p) => String(p ?? "").replace(/\\/g, "/");
const strip = (p) => {
  const n = norm(p);
  return n === "/" ? n : n.replace(/\/+$/, "");
};

function currentModule(cwd, modules) {
  if (!cwd) return null;
  const c = strip(cwd).toLowerCase();
  let best = null;
  for (const module of modules ?? []) {
    const r = strip(module.root).toLowerCase();
    const inside = c === r || (r === "/" ? c.startsWith("/") : c.startsWith(`${r}/`));
    if (!inside) continue;
    if (!best || r.length > strip(best.root).length) best = module;
  }
  return best;
}

function orderedModules(modules, cwd) {
  const sorted = [...(modules ?? [])].sort((a, b) => String(a.rel).localeCompare(String(b.rel)));
  const current = currentModule(cwd, sorted);
  if (!current) return sorted;
  return [current, ...sorted.filter((m) => m !== current)];
}

/**
 * Flat item list and pickable rows for the picker. Same shape as the dropdown
 * menu, with folds local to this view and expanded by default.
 */
function buildModel({
  modules = [],
  recent = [],
  filter = "",
  focusedDir = null,
  running = [],
  folded = new Set(),
  status = "ready",
  error = null,
} = {}) {
  const items = [];
  const pickable = [];
  const addHead = (text, count = null, focused = false, module = null, isFolded = false) =>
    items.push({ kind: "head", text, count, focused, module, folded: isFolded });
  const addRow = (module, cmd) => {
    const hit = matchTab(running, cmd);
    const it = {
      kind: "row",
      module,
      cmd,
      running: hit,
      shown: Boolean(hit && isShownTab(hit.space, hit.tab)),
    };
    items.push(it);
    pickable.push(it);
  };

  if (status === "scanning") {
    items.push({ kind: "empty", text: "Scanning…" });
    return { items, pickable };
  }
  if (status === "error") {
    items.push({ kind: "empty", text: error || "Scan failed.", blocked: true });
    return { items, pickable };
  }

  const ordered = orderedModules(modules, focusedDir);
  const current = currentModule(focusedDir, ordered);
  const q = String(filter ?? "").trim().toLowerCase();

  if (q) {
    let any = false;
    for (const module of ordered) {
      const path = `${module.label ?? ""} ${module.rel ?? ""}`.toLowerCase();
      const shown = module.commands.filter(
        (cmd) => cmd.name.toLowerCase().includes(q) || path.includes(q),
      );
      if (!shown.length) continue;
      any = true;
      addHead(module.label, shown.length, module === current);
      for (const cmd of shown) addRow(module, cmd);
    }
    if (!any) items.push({ kind: "empty", text: "No matching command." });
    return { items, pickable };
  }

  const seen = new Set();
  const recentRows = [];
  for (const entry of recent) {
    const key = `${entry.module.rel}\u0000${entry.cmd.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    recentRows.push(entry);
    if (recentRows.length >= MAX_RECENT) break;
  }
  if (recentRows.length) {
    addHead("Recent");
    for (const entry of recentRows) addRow(entry.module, entry.cmd);
    items.push({ kind: "rule" });
  }
  for (const module of ordered) {
    if (!module.commands.length) continue;
    const isFolded = folded.has(module.rel);
    addHead(module.label, module.commands.length, module === current, module, isFolded);
    if (isFolded) continue;
    for (const cmd of module.commands) addRow(module, cmd);
  }
  if (ordered.every((m) => !m.commands.length)) {
    items.push({ kind: "empty", text: "No runnable commands found." });
  }
  return { items, pickable };
}

// A telescope top border: a 1 px line split around the title badge, which
// straddles the border (16 px, half above it).
function topLine(t, title) {
  const line = (el) => el.h(1).bg(t.border);
  return h_flex()
    .h(1)
    .flex_none()
    .items_start()
    .child(line(div().flex_1()))
    .when(Boolean(title), (el) =>
      el.child(
        div()
          .h(16)
          .mt(-8)
          .px(6)
          .bg(t.accent)
          .text_size(11)
          .font_semibold()
          .text_color(t.accent_foreground)
          .child(title),
      ),
    )
    .child(line(div().flex_1()));
}

// A bordered picker box: left, right and bottom borders plus its own top line.
function box(t, title, body, grow) {
  return v_flex()
    .min_h(0)
    .when(grow, (el) => el.flex_1())
    .when(!grow, (el) => el.flex_none())
    .border_l(1)
    .border_r(1)
    .border_b(1)
    .border_color(t.border)
    .child(topLine(t, title))
    .child(div().h(8).flex_none())
    .child(body);
}

export default class CommandPicker extends View {
  init(_props, cx) {
    this.filter = "";
    this.at = 0;
    this.revealed = null;
    this.folded = new Set(); // local to this dialog, so every open starts expanded
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({});
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      this.revealed = null;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => {
      const model = this.model();
      const n = model.pickable.length;
      if (!n) return;
      this.activate(model.pickable[Math.max(0, Math.min(this.at, n - 1))], cx);
    });
    this.repo = null;
    this.modules = [];
    this.status = "idle";
    this.error = null;
    this.loadToken = 0;
    if (checking()) return;
    this.input.focus();
    cx.timer.after(100, () => this.input.focus());
    this.load(cx);
  }

  load(cx) {
    const { cwd, on } = where();
    this.loadToken += 1;
    const token = this.loadToken;
    cx.spawn(async (cx) => {
      let repo = null;
      try {
        repo = await findRepo(cwd, on);
      } catch {
        repo = null;
      }
      if (token !== this.loadToken) return;
      if (!repo) {
        this.repo = null;
        this.status = "idle";
        this.modules = [];
        this.error = null;
        cx.notify();
        return;
      }
      this.repo = repo;
      const entry = cachedScan(repo.root, on);
      if (isFresh(entry)) {
        this.status = entry.error ? "error" : "ready";
        this.modules = entry.modules;
        this.error = entry.error;
        cx.notify();
        return;
      }
      this.status = "scanning";
      this.modules = [];
      this.error = null;
      cx.notify();
      const fresh = await scanShared(repo.root, on, cwd);
      if (token !== this.loadToken) return;
      this.status = fresh.error ? "error" : "ready";
      this.modules = fresh.modules;
      this.error = fresh.error;
      cx.notify();
    });
  }

  model() {
    const repo = this.repo;
    const modules = this.modules ?? [];
    const ready = this.status === "ready";
    const recent = ready && repo ? recentFor(repo, modules) : [];
    const active = spaces().find((s) => s.active) ?? null;
    const running = active ? runningTerminals(active) : [];
    return buildModel({
      modules,
      recent,
      filter: this.filter,
      focusedDir: where().cwd,
      running,
      folded: this.folded,
      status: this.status,
      error: this.error,
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  activate(it, cx) {
    if (!it || it.kind !== "row") return;
    this.close();
    if (it.running) {
      showTab(it.running.space.id, it.running.tab.id);
      return;
    }
    if (this.repo) runCommand(this.repo, it.module, it.cmd, cx);
  }

  stop(it) {
    if (!it?.running) return;
    stopTab(it.running.tab.id);
    this.input.focus();
  }

  move(delta, cx) {
    const model = this.model();
    const n = model.pickable.length;
    if (!n) return;
    this.at = ((this.at + delta) % n + n) % n;
    cx.notify();
  }

  toggle(module) {
    if (!module) return;
    if (this.folded.has(module.rel)) this.folded.delete(module.rel);
    else this.folded.add(module.rel);
  }

  render(cx) {
    const t = theme();
    const model = this.model();
    const n = model.pickable.length;
    this.at = n ? Math.max(0, Math.min(this.at, n - 1)) : 0;
    const selected = model.pickable[this.at] ?? null;

    const flat = selected ? model.items.indexOf(selected) : -1;
    if (flat >= 0 && this.revealed !== this.at) {
      this.revealed = this.at;
      this.scroll.scroll_to_item(flat);
    }

    const search = h_flex()
      .id("cmd-picker-search")
      .h(32)
      .flex_none()
      .px(8)
      .gap(6)
      .items_center()
      .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground));

    const renderItem = (it, i) => {
      if (it.kind === "head") {
        const clickable = Boolean(it.module);
        return h_flex()
          .id(`cmd-picker-head-${i}`)
          .h(26)
          .flex_none()
          .px(9)
          .gap(6)
          .rounded(6)
          .items_center()
          .when(clickable, (el) =>
            el
              .cursor_pointer()
              .hover((st) => st.bg(t.hover))
              .tooltip(it.folded ? "Show commands" : "Hide commands")
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.toggle(it.module);
                cx.notify();
              }),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_ellipsis_start()
              .text_size(10.5)
              .font_semibold()
              .text_color(it.focused ? t.muted : t.dim)
              .child(it.text),
          )
          .when(it.count != null, (el) =>
            el.child(div().flex_none().text_size(10).text_color(t.dim).child(String(it.count))),
          )
          .when(clickable, (el) =>
            el.child(
              svg(
                `mods/command-picker/icons/${it.folded ? "chevron-right" : "chevron-down"}.svg`,
              )
                .size(11)
                .flex_none()
                .text_color(t.dim),
            ),
          );
      }
      if (it.kind === "rule") {
        return div().id(`cmd-picker-rule-${i}`).h(1).mx(8).my(4).flex_none().bg(t.border);
      }
      if (it.kind === "empty") {
        return div()
          .id(`cmd-picker-empty-${i}`)
          .px(9)
          .py(6)
          .text_size(12)
          .text_color(it.blocked ? t.blocked : t.dim)
          .child(it.text);
      }

      const idx = model.pickable.indexOf(it);
      const hit = it.running;
      const on = it === selected;
      const mark = it.cmd.tool === "dotnet" ? "icons/dotnet.svg" : `icons/${it.cmd.tool}.svg`;
      const icon = svg(`mods/command-picker/icons/${hit ? "stop-fill" : "play-fill"}.svg`)
        .size(12)
        .flex_none()
        .text_color(hit ? t.blocked : t.done);
      const action = div()
        .id(`cmd-picker-act-${i}`)
        .flex_none()
        .p(3)
        .rounded(4)
        .flex()
        .items_center()
        .justify_center()
        .when(Boolean(hit), (el) =>
          el
            .role("button")
            .accessibility_label(`Stop ${it.cmd.name}`)
            .cursor_pointer()
            .hover((st) => st.bg(t.hover))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.stop(it);
            }),
        )
        .child(icon);

      return h_flex()
        .id(`cmd-picker-row-${i}`)
        .h(28)
        .flex_none()
        .px(8)
        .gap(8)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .role("button")
        .accessibility_label(it.cmd.name)
        .tooltip(commandLine(it.cmd))
        .when(on || it.shown, (el) => el.bg(t.selected))
        .hover((st) => st.bg(t.hover))
        .on_hover((hovered, cx) => {
          if (hovered && idx >= 0 && this.at !== idx) {
            this.at = idx;
            cx.notify();
          }
        })
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (idx >= 0) this.at = idx;
          this.activate(it, cx);
        })
        .child(div().flex_none().child(svg(mark).size(16).text_color(t.muted)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(it.cmd.name))
        .child(action);
    };

    return v_flex()
      .id("command-picker")
      .size_full()
      .p(10)
      .bg(t.popover)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          this.close();
          return;
        }
        if (e.key === "down") {
          cx.stop_propagation();
          this.move(1, cx);
        } else if (e.key === "up") {
          cx.stop_propagation();
          this.move(-1, cx);
        }
      })
      .child(
        box(
          t,
          "Commands",
          v_flex().flex_none().child(search).child(div().h(8).flex_none()),
          false,
        ),
      )
      .child(div().h(8).flex_none())
      .child(
        box(
          t,
          null,
          v_flex()
            .flex_1()
            .min_h(0)
            .child(
              v_flex()
                .id("cmd-picker-list")
                .flex_1()
                .min_h(0)
                .px(4)
                .overflow_y_scrollbar()
                .track_scroll(this.scroll)
                .children(model.items.map(renderItem)),
            )
            .child(div().h(8).flex_none()),
          true,
        ),
      );
  }
}
