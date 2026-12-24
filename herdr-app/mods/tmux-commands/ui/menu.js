// The Commands menu popup: search, the Recent commands the repository still
// has, then every module with its commands. Rows show the tool mark, the
// command name and a play triangle, or a stop square and a working dot while
// a tab in the current space holds a terminal started with the command's argv.
// The bar opens it under the chevron; `mod.open:tmux-commands` opens the same
// popup at the pointer.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { checking, closeOverlay, props, setShared, shared, spaces, theme } from "herdr";
import { cachedScan, commandLine, findRepo, isFresh, scanShared, where } from "../lib/scan.js";
import {
  MAX_RECENT,
  isShownTab,
  recentFor,
  runCommand,
  runningTerminals,
  showTab,
  stopTab,
  matchTab,
} from "../lib/run.js";

export const MENU_WIDTH = 380;
export const MENU_MAX_HEIGHT = 520;
const FOLDED = "tmux-commands.folded";

/**
 * The module rels folded in the dropdown for this repository. A repository
 * with no stored fold state starts with every module collapsed.
 */
export function foldedFor(common, modules = []) {
  const raw = shared(FOLDED);
  const map = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  if (common && Array.isArray(map[common])) {
    return new Set(map[common].filter((x) => typeof x === "string"));
  }
  return new Set((modules ?? []).map((m) => m.rel));
}

function toggleFold(view, module) {
  const common = view.repo?.common;
  if (!common || !module) return;
  const folded = foldedFor(common, view.modules ?? []);
  if (folded.has(module.rel)) folded.delete(module.rel);
  else folded.add(module.rel);
  const raw = shared(FOLDED);
  const map = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  map[common] = [...folded];
  setShared(FOLDED, map);
}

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

/** Height of one menu item, without the root padding or search row. */
export function itemHeight(it) {
  if (it.kind === "head") return 26;
  if (it.kind === "row") return 28;
  if (it.kind === "rule") return 9;
  return 30;
}

/** The popup height for a model: root padding 8 + search 32 + items, capped. */
export function modelHeight(items) {
  const content = 8 + 32 + (items ?? []).reduce((n, it) => n + itemHeight(it), 0);
  return Math.min(MENU_MAX_HEIGHT, content);
}

/** The popup height for a state; used by the bar when it opens the menu. */
export function menuHeightFor(opts) {
  return modelHeight(buildModel(opts).items);
}

/**
 * Builds the menu's flat item list and its pickable rows from the scan,
 * the recent list and the search text. Headings and the rule are items but
 * not pickable.
 */
export function buildModel({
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
  // A module heading carries its module when it can fold it; Recent and search
  // headings pass none and stay plain.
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

function currentModel(view) {
  const repo = view.repo;
  const modules = view.modules ?? [];
  const ready = view.status === "ready";
  const recent = ready && repo ? recentFor(repo, modules) : [];
  const active = spaces().find((s) => s.active) ?? null;
  const running = active ? runningTerminals(active) : [];
  return buildModel({
    modules,
    recent,
    filter: view.filter,
    focusedDir: where().cwd,
    running,
    folded: foldedFor(repo?.common, modules),
    status: view.status,
    error: view.error,
  });
}

function activate(view, it, cx) {
  if (!it || it.kind !== "row") return;
  closeOverlay(props().overlay);
  if (it.running) {
    showTab(it.running.space.id, it.running.tab.id);
    return;
  }
  if (view.repo) runCommand(view.repo, it.module, it.cmd, cx);
}

function stopRunning(view, it) {
  if (!it?.running) return;
  stopTab(it.running.tab.id);
  view.input.focus();
}

function move(view, delta, cx) {
  const model = currentModel(view);
  const n = model.pickable.length;
  if (!n) return;
  view.at = ((view.at + delta) % n + n) % n;
  cx.notify();
}

export function initMenu(view, cx) {
  view.filter = "";
  view.at = 0;
  view.revealed = null;
  view.scroll = ScrollHandle.new();
  view.handle = cx.focus_handle();
  view.input = InputState.new({});
  view.input.on("change", (_e, cx) => {
    view.filter = view.input.value();
    view.at = 0;
    view.revealed = null;
    cx.notify();
  });
  view.input.on("submit", (_e, cx) => {
    const model = currentModel(view);
    const n = model.pickable.length;
    if (!n) return;
    const row = model.pickable[Math.max(0, Math.min(view.at, n - 1))];
    activate(view, row, cx);
  });
  view.repo = null;
  view.modules = [];
  view.status = "idle";
  view.error = null;
  view.loadToken = 0;
  if (checking()) return;
  view.input.focus();
  cx.timer.after(100, () => view.input.focus());
  setShared("tmux-commands.opened", Date.now());
  loadMenu(view, cx);
}

function loadMenu(view, cx) {
  const { cwd, on } = where();
  view.loadToken += 1;
  const token = view.loadToken;
  cx.spawn(async (cx) => {
    let repo = null;
    try {
      repo = await findRepo(cwd, on);
    } catch {
      repo = null;
    }
    if (token !== view.loadToken) return;
    if (!repo) {
      view.repo = null;
      view.status = "idle";
      view.modules = [];
      view.error = null;
      cx.notify();
      return;
    }
    view.repo = repo;
    const entry = cachedScan(repo.root, on);
    if (isFresh(entry)) {
      view.status = entry.error ? "error" : "ready";
      view.modules = entry.modules;
      view.error = entry.error;
      cx.notify();
      return;
    }
    view.status = "scanning";
    view.modules = [];
    view.error = null;
    cx.notify();
    const fresh = await scanShared(repo.root, on, cwd);
    if (token !== view.loadToken) return;
    view.status = fresh.error ? "error" : "ready";
    view.modules = fresh.modules;
    view.error = fresh.error;
    cx.notify();
  });
}

export function closeMenu(view) {
  setShared("tmux-commands.closed", Date.now());
}

export function renderMenu(view, cx) {
  const t = theme();
  const model = currentModel(view);
  const n = model.pickable.length;
  view.at = n ? Math.max(0, Math.min(view.at, n - 1)) : 0;
  const selected = model.pickable[view.at] ?? null;

  const flat = selected ? model.items.indexOf(selected) : -1;
  if (flat >= 0 && view.revealed !== view.at) {
    view.revealed = view.at;
    view.scroll.scroll_to_item(flat);
  }

  const search = h_flex()
    .id("tmux-cmd-search")
    .h(32)
    .flex_none()
    .px(8)
    .gap(6)
    .items_center()
    .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
    .child(Input.new(view.input).flex_1().h_full().text_size(12.5).text_color(t.foreground));

  const renderItem = (it, i) => {
    if (it.kind === "head") {
      const clickable = Boolean(it.module);
      return h_flex()
        .id(`tmux-cmd-head-${i}`)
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
              toggleFold(view, it.module);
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
              `mods/tmux-commands/icons/${it.folded ? "chevron-right" : "chevron-down"}.svg`,
            )
              .size(11)
              .flex_none()
              .text_color(t.dim),
          ),
        );
    }
    if (it.kind === "rule") {
      return div().id(`tmux-cmd-rule-${i}`).h(1).mx(8).my(4).flex_none().bg(t.border);
    }
    if (it.kind === "empty") {
      return div()
        .id(`tmux-cmd-empty-${i}`)
        .px(9)
        .py(6)
        .text_size(12)
        .text_color(it.blocked ? t.blocked : t.dim)
        .child(it.text);
    }

    const hit = it.running;
    const on = it === selected;
    const mark = it.cmd.tool === "dotnet" ? "icons/dotnet.svg" : `icons/${it.cmd.tool}.svg`;
    const icon = svg(`mods/tmux-commands/icons/${hit ? "stop-fill" : "play-fill"}.svg`)
      .size(12)
      .flex_none()
      .text_color(hit ? t.blocked : t.done);
    const action = div()
      .id(`tmux-cmd-act-${i}`)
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
            stopRunning(view, it);
          }),
      )
      .child(icon);

    return h_flex()
      .id(`tmux-cmd-row-${i}`)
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
      .when(!on && !it.shown, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        activate(view, it, cx);
      })
      .child(div().flex_none().child(svg(mark).size(16).text_color(t.muted)))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(it.cmd.name))
      .child(action);
  };

  return v_flex()
    .id("tmux-cmd-menu")
    .size_full()
    .min_h(0)
    .p(4)
    .bg(t.popover)
    .text_size(13)
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        closeOverlay(props().overlay);
        return;
      }
      if (e.key === "down") {
        cx.stop_propagation();
        move(view, 1, cx);
      } else if (e.key === "up") {
        cx.stop_propagation();
        move(view, -1, cx);
      }
    })
    .child(search)
    .child(
      v_flex()
        .id("tmux-cmd-list")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .track_scroll(view.scroll)
        .children(model.items.map(renderItem)),
    );
}
