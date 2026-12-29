// The top bar's run control: an outlined split button after the tabs. The run
// half shows the command run last in the focused repository (a play triangle
// alone until one runs); the chevron half opens the menu popup. The block sizes
// itself to the control with layout.resize, or to 0 when the focused folder is
// not a repository or the repository has nothing to run.
//
// The bar copy scans the focused terminal's repository, keeps the watch on
// its root, and shares the scan cache and in-flight scans with the menu copy
// through lib/scan.js.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  checking,
  openOverlay,
  props,
  run,
  setShared,
  settings,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
} from "herdr";
import {
  cachedScan,
  commandLine,
  findRepo,
  isFresh,
  projectFileChange,
  scanShared,
  where,
} from "../lib/scan.js";
import {
  lastFor,
  matchTab,
  recentFor,
  runCommand,
  runningTerminals,
  showTab,
} from "../lib/run.js";
import { MENU_WIDTH, foldedFor, menuHeightFor } from "./menu.js";

const BLOCK_ID = "commands";
const MENU_OPENED = "tmux-commands.opened";
const MENU_CLOSED = "tmux-commands.closed";
const HOVER = { duration: 110, easing: "ease-out" };

function currentKey() {
  const { cwd, on } = where();
  return { key: `${on ?? ""}\u0000${cwd ?? ""}`, cwd, on };
}

export function initBar(view, cx) {
  view.state = { repo: null, on: null, status: "idle", modules: [], error: null, at: 0 };
  view.key = null;
  view.pendingKey = null;
  view.token = 0;
  view.hot = null;
  view.pressAt = null;
  view.openFrom = null;
  view.fitted = null;
  view.watch = null;
  view.watchRoot = null;
  view.watchGen = 0;
  view.rescanQueued = false;
  if (checking()) return;
  scan(view, cx);
  cx.timer.every(2000, (cx) => {
    if (window()?.visible === false) return;
    const { key } = currentKey();
    if (key === view.key) return;
    scan(view, cx);
  });
}

function stopWatch(view) {
  view.watchGen += 1;
  try {
    view.watch?.cancel?.();
  } catch {}
  view.watch = null;
  view.watchRoot = null;
}

export function closeBar(view) {
  stopWatch(view);
}

// Render sees a new folder first, but cx.notify() is not allowed during render;
// remember the key and start the scan once the frame is done. The 2 s timer
// also checks so a focus change that never repaints this block is still found.
function autoScan(view, cx) {
  const { key } = currentKey();
  if (key === view.key || key === view.pendingKey) return;
  view.pendingKey = key;
  cx.timer.after(0, (cx) => {
    view.pendingKey = null;
    scan(view, cx);
  });
}

function scan(view, cx) {
  if (checking()) return;
  const { key, cwd, on } = currentKey();
  if (key === view.key) return;
  view.key = key;
  // A pending watch belongs to the folder we are leaving.
  stopWatch(view);
  const token = ++view.token;
  cx.spawn(async (cx) => {
    let next;
    try {
      const repo = await findRepo(cwd, on);
      if (!repo) {
        next = { repo: null, on, status: "idle", modules: [], error: null, at: 0 };
      } else {
        let entry = cachedScan(repo.root, on);
        if (!isFresh(entry)) entry = await scanShared(repo.root, on, cwd);
        next = {
          repo,
          on,
          status: entry.error ? "error" : "ready",
          modules: entry.modules,
          error: entry.error,
          at: entry.at,
        };
      }
    } catch (e) {
      next = { repo: null, on: null, status: "error", modules: [], error: String(e?.message ?? e), at: 0 };
    }
    if (token !== view.token) return;
    view.state = next;
    watchRepo(view, cx);
    cx.notify();
  });
}

function rescan(view, cx) {
  if (checking()) return;
  const { repo, on } = view.state;
  if (!repo) return;
  const token = ++view.token;
  const prefer = where().cwd;
  cx.spawn(async (cx) => {
    let entry;
    try {
      entry = await scanShared(repo.root, on, prefer);
    } catch {
      return;
    }
    if (token !== view.token) return;
    if (view.state.repo?.root !== repo.root) return;
    view.state = {
      repo,
      on,
      status: entry.error ? "error" : "ready",
      modules: entry.modules,
      error: entry.error,
      at: entry.at,
    };
    cx.notify();
  });
}

function queueRescan(view, cx) {
  if (view.rescanQueued) return;
  view.rescanQueued = true;
  cx.timer.after(200, (cx) => {
    view.rescanQueued = false;
    rescan(view, cx);
  });
}

function watchRepo(view, cx) {
  const root = view.state.repo?.root ?? null;
  if (root === view.watchRoot) return;
  view.watchRoot = root;
  const gen = ++view.watchGen;
  if (view.watch) {
    try {
      view.watch.cancel?.();
    } catch {}
    view.watch = null;
  }
  if (!root || checking()) return;
  const first = watchFolder(root);
  view.watch = first;
  cx.spawn(async (cx) => {
    let current = first;
    try {
      for (;;) {
        const paths = await current;
        if (gen !== view.watchGen) return;
        if (!Array.isArray(paths)) return;
        if (projectFileChange(paths)) queueRescan(view, cx);
        const next = watchFolder(root);
        if (gen !== view.watchGen) {
          next.cancel?.();
          return;
        }
        current = next;
        view.watch = next;
      }
    } catch {}
  });
}

function setHot(view, which, hovered, cx) {
  const next = hovered ? which : view.hot === which ? null : view.hot;
  if (next !== view.hot) {
    view.hot = next;
    cx.notify();
  }
}

function fitWidth(view, width) {
  const id = props()?.block ?? BLOCK_ID;
  const zoom = Number(settings()?.zoom) || 1;
  const px = Math.max(0, Math.ceil(width / zoom - 0.5));
  if (px === view.fitted) return;
  view.fitted = px;
  run("layout.resize", { id, px });
}

// Where a popup `width` wide hangs under the chevron: 4 px under the control,
// right edges together (1 px past the chevron for the control's outline).
function hang(b) {
  const zoom = Number(settings()?.zoom) || 1;
  if (!b) return {};
  return {
    at: {
      x: b.x + b.width + (1 - MENU_WIDTH) * zoom,
      y: b.y + b.height + 5 * zoom,
    },
  };
}

function menuOpen() {
  const opened = Number(shared(MENU_OPENED) ?? 0);
  const closed = Number(shared(MENU_CLOSED) ?? 0);
  return opened > closed;
}

function justClosed(view) {
  const closing =
    view.pressAt != null && Number(shared(MENU_CLOSED) ?? 0) >= view.pressAt - 50;
  view.pressAt = null;
  return closing;
}

function openMenu(view, bounds) {
  const st = view.state;
  const repo = st?.repo;
  if (!repo) return false;
  const height = menuHeightFor({
    modules: st.modules,
    recent: recentFor(repo, st.modules),
    filter: "",
    focusedDir: where().cwd,
    running: [],
    folded: foldedFor(repo.common, st.modules),
    status: st.status,
    error: st.error,
  });
  const at = bounds ? hang(bounds) : {};
  setShared(MENU_OPENED, Date.now());
  openOverlay({
    mod: "tmux-commands",
    kind: "popup",
    width: MENU_WIDTH,
    height,
    ...at,
    props: { menu: true },
  });
  return true;
}

function clickRun(view, cx) {
  const st = view.state;
  const last = lastFor(st.repo, st.modules);
  if (!last) {
    if (!menuOpen()) openMenu(view, view.openFrom);
    view.openFrom = null;
    return;
  }
  const active = spaces().find((s) => s.active) ?? null;
  const running = active ? runningTerminals(active) : [];
  const hit = matchTab(running, last.cmd);
  if (hit) {
    showTab(hit.space.id, hit.tab.id);
    cx.notify();
    return;
  }
  runCommand(st.repo, last.module, last.cmd, cx);
  cx.notify();
}

export function renderBar(view, cx) {
  if (!checking()) autoScan(view, cx);
  const t = theme();
  let st = view.state ?? { status: "idle", modules: [], at: 0 };
  // The menu copy may have rescanned while this copy did not; take its newer
  // result so the last-command label and the button see the same list.
  if (!checking() && st.repo) {
    const entry = cachedScan(st.repo.root, st.on);
    if (entry && entry.at > (st.at ?? 0)) {
      st = {
        ...st,
        status: entry.error ? "error" : "ready",
        modules: entry.modules,
        error: entry.error,
        at: entry.at,
      };
      view.state = st;
    }
  }
  const repo = st.repo ?? null;
  const modules = st.modules ?? [];
  const has =
    Boolean(repo) && st.status !== "error" && modules.some((m) => m.commands.length > 0);

  const bottom = Boolean(props()?.alignBottom);
  const root = h_flex().id("tmux-cmd-bar").size_full().min_h(0).items_center().justify_end()
    .when(bottom, (el) => el.items_end());

  if (!has) {
    // Nothing to run: size the block to 0 so the bar holds only the tabs. The
    // measuring element stays so the layout still hears a 0 width.
    if (!checking() && view.fitted !== 0) cx.timer.after(0, () => fitWidth(view, 0));
    return root.child(
      h_flex()
        .id("tmux-cmd-fit")
        .flex_none()
        .on_size_change((size) => fitWidth(view, size.width)),
    );
  }

  const active = spaces().find((s) => s.active) ?? null;
  const running = active ? runningTerminals(active) : [];
  const last = lastFor(repo, modules);
  const lastRunning = last ? matchTab(running, last.cmd) : null;
  const open = menuOpen();
  const label = last ? last.cmd.name : null;
  const runTip = !last
    ? `Commands in ${repo.name}`
    : lastRunning
      ? `Show ${last.cmd.name}`
      : `Run ${commandLine(last.cmd)}`;

  const runHalf = h_flex()
    .id("tmux-cmd-run")
    .relative()
    .h(22)
    .flex_none()
    .items_center()
    .rounded_l(6)
    .cursor_pointer()
    .role("button")
    .accessibility_label(runTip)
    .when(Boolean(label), (el) => el.pl(5).pr(7).gap(4))
    .when(!label, (el) => el.w(24).justify_center())
    .on_hover((hovered, cx) => setHot(view, "run", hovered, cx))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      clickRun(view, cx);
    })
    .tooltip(runTip)
    .child(div().absolute().top(0).left(0).right(0).bottom(0).rounded_l(6).bg(t.hover)
      .opacity(view.hot === "run" ? 1 : 0).transition("opacity", HOVER))
    .when(Boolean(lastRunning), (el) =>
      el.child(div().w(6).h(6).rounded(3).flex_none().bg(t.working).mr(1)),
    )
    .child(svg("mods/tmux-commands/icons/play-fill.svg").size(14).flex_none().text_color(t.done))
    .when(Boolean(label), (el) =>
      el.child(
        div()
          .max_w(96)
          .truncate()
          .text_size(12)
          .font_medium()
          .text_color(t.foreground)
          .child(label),
      ),
    );

  const chevronHalf = h_flex()
    .id("tmux-cmd-more")
    .relative()
    .w(23)
    .h(22)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded_r(6)
    .cursor_pointer()
    .role("button")
    .accessibility_label(`Commands in ${repo.name}`)
    .when(open, (el) => el.bg(t.selected))
    .on_hover((hovered, cx) => setHot(view, "more", hovered, cx))
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      view.pressAt = Date.now();
      view.openFrom = e.bounds ?? null;
    })
    .on_click((_e, cx) => {
      cx.stop_propagation();
      const closing = justClosed(view);
      const bounds = view.openFrom;
      view.openFrom = null;
      if (closing) {
        cx.notify();
        return;
      }
      openMenu(view, bounds);
    })
    .tooltip(`Commands in ${repo.name}`)
    .child(div().absolute().top(0).left(0).right(0).bottom(0).rounded_r(6).bg(t.hover)
      .opacity(!open && view.hot === "more" ? 1 : 0).transition("opacity", HOVER))
    .child(
      svg("mods/tmux-commands/icons/chevron-down.svg")
        .size(16)
        .flex_none()
        .text_color(open || view.hot === "more" ? t.foreground : t.dim),
    );

  const control = h_flex()
    .id("tmux-cmd-ctl")
    .h(24)
    .flex_none()
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(t.input)
    .child(runHalf)
    .child(div().w(1).h(22).flex_none().bg(t.input))
    .child(chevronHalf);

  return root.child(
    h_flex()
      .id("tmux-cmd-fit")
      .flex_none()
      .h_full()
      .items_center()
      .when(bottom, (el) => el.items_end())
      .when(!props()?.noInset, (el) => el.pr(8))
      .on_size_change((size) => fitWidth(view, size.width))
      .child(control),
  );
}
