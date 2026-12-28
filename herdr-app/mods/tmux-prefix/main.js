// Ctrl+Space prefix: a which-key style panel of the keys that can follow,
// drawn near the bottom with a side inset. Only repeatable actions start a
// timer; the first key after the prefix can take as long as you like. `?`
// swaps the short list for every binding (arrows and digits too), Esc cancels,
// Ctrl+Space sends a literal prefix to the terminal.
//
// The popup is half the window wide, centered, with a 100 px inset above the
// bottom. The visible pane is capped so a wide window still keeps side padding.
//
// Edit REPEAT_MS and BINDINGS to make it yours: each binding is
// [key, label, command, args, repeatable].

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, closeOverlay, focused, hc, nextCommand, openOverlay, props, run, theme } from "herdr";

const REPEAT_MS = 500;
const MAX_COLUMNS = 4;
const MIN_COLUMN = 180;
const COLUMN_WIDTH = 260;
const BOTTOM_INSET = 100;
// BINDINGS are kept in group order: spaces, tabs, panes, tools. The panel
// renders each relation column with its rows sorted by key.
const BINDINGS = [
  ["J", "Next space", "space.next", {}, true],
  ["K", "Previous space", "space.prev", {}, true],
  ["s", "Spaces picker", "mod.open", { name: "spaces-picker" }],
  ["w", "Worktree flow", "mod.open", { name: "worktree-flow" }],
  ["c", "Commands", "mod.open", { name: "command-picker" }],
  ["r", "Rename tab", "tab.rename"],
  ["n", "Next tab", "tab.next"],
  ["p", "Previous tab", "tab.prev"],
  ["%", "Split right", "pane.split", { direction: "right" }],
  [":", "Split down", "pane.split", { direction: "down" }],
  ["x", "Close pane", "pane.close"],
  ["z", "Zoom pane", "pane.zoom"],
  ["left", "Focus left", "pane.go", { direction: "left" }, true],
  ["down", "Focus down", "pane.go", { direction: "down" }, true],
  ["up", "Focus up", "pane.go", { direction: "up" }, true],
  ["right", "Focus right", "pane.go", { direction: "right" }, true],
  ["o", "Open with", "mod.open", { name: "open-with" }],
  ["t", "Themes", "mod.open", { name: "theme-picker" }],
  ["T", "Theme editor", "mod.open", { name: "theme-editor" }],
  ["l", "Layouts", "mod.open", { name: "layout-picker" }],
  ["e", "Toggle sidebar", "layout.toggle", { id: "sidebar" }],
  ...Array.from({ length: 10 }, (_, i) => [String(i), `Tab ${i === 0 ? 10 : i}`, "tab.select", { index: i === 0 ? 10 : i }]),
];

const DIGITS = Array.from({ length: 10 }, (_, i) => String(i));

// Four relation columns, in reading order. Rows inside each column are sorted
// by key in `grouped()`.
const GROUPS = [
  { label: "Spaces", keys: ["J", "K", "s", "w"] },
  { label: "Tabs", keys: ["r", "n", "p", ...DIGITS] },
  { label: "Panes", keys: ["%", ":", "x", "z", "left", "down", "up", "right"] },
  { label: "Tools", keys: ["c", "e", "l", "o", "t", "T"] },
];

// Arrows read better as arrows in a one-row-per-key panel.
const GLYPH = { left: "←", right: "→", up: "↑", down: "↓" };

// The window's drawable size. The overlay is a transparent full-window layer
// (frame "none"); the measured copy uses it to center the half-width panel.
function viewport() {
  try {
    const size = window?.viewport_size?.();
    if (size && size.width > 0 && size.height > 0) return size;
  } catch {}
  return null;
}

// The short list: everything but the arrows and the digit tabs.
const short = () => BINDINGS.filter(([key]) => !["left", "right", "up", "down"].includes(key) && !/^\d$/.test(key));

// Keep a group's rows together, then pack whole groups into the shortest
// column. This reads like a which-key box but never splits, say, Spaces across
// two columns.
function grouped(rows) {
  const byKey = new Map(rows.map((row) => [row[0], row]));
  const used = new Set();
  const groups = GROUPS.map(({ label, keys }) => {
    const items = keys.map((key) => byKey.get(key)).filter(Boolean)
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true, sensitivity: "base" }));
    for (const row of items) used.add(row[0]);
    return { label, items };
  }).filter((group) => group.items.length);
  const rest = rows.filter((row) => !used.has(row[0]));
  if (rest.length) groups.push({ label: "More", items: rest });
  return groups;
}

function groupColumns(groups, count) {
  const columns = Array.from({ length: count }, () => []);
  const heights = Array(count).fill(0);
  for (const group of groups) {
    let at = 0;
    for (let i = 1; i < count; i++) if (heights[i] < heights[at]) at = i;
    columns[at].push(group);
    heights[at] += group.items.length + 2;
  }
  return columns.filter((column) => column.length);
}

// Use all four columns on a wide window; stack groups only when the available
// width cannot give each column a readable minimum.
function columnCount(width) {
  if (!width) return MAX_COLUMNS;
  return Math.max(1, Math.min(MAX_COLUMNS, Math.floor(width / MIN_COLUMN)));
}

// The visible pane is capped by the column count; the popup box is half the
// window, so a wide screen still has generous side padding.
function panelWidth() {
  const vp = viewport();
  if (!vp) return COLUMN_WIDTH * MAX_COLUMNS;
  return Math.min(vp.width * 0.5, COLUMN_WIDTH * MAX_COLUMNS);
}

function forwardKey(e, key) {
  if (["enter", "tab", "backspace", "left", "right", "up", "down", "space"].includes(e.key)) return e.key;
  if (key === " ") return "space";
  if (/^[A-Z]$/.test(key)) return `shift+${key.toLowerCase()}`;
  if (key.length === 1 && "abcdefghijklmnopqrstuvwxyz0123456789`\\[],=-.';/".includes(key)) return key === "\\" ? "backslash" : key;
  return null;
}

export default class TmuxPrefix extends View {
  init(_props, cx) {
    // The panel is placed after it has been measured once: a popup is as tall as
    // its content, so the bottom edge is only known from the drawn size. props
    // carry where and which list the re-opened copy shows.
    this.placed = props()?.placed === true;
    this.opening = false;
    this.closed = false;
    this.handle = cx.focus_handle();
    this.repeat = false;
    this.generation = 0;
    this.all = props()?.all === true;
    // `herdr-app check` runs init for real: no focus or command loop there.
    if (checking()) return;
    this.handle.focus();
    // The mod-specific key binding beats the global opener while we're open.
    cx.spawn(async (cx) => {
      for (;;) {
        await nextCommand();
        this.sendPrefix(cx);
      }
    });
  }

  dismiss() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  send(key, cx) {
    this.generation++;
    const terminal = focused()?.terminal;
    if (!terminal) return this.dismiss();
    // hc starts its subprocess at the call, before closing cancels this view's tasks.
    const pending = hc(["keys", terminal, key]);
    cx.spawn(async () => {
      const result = await pending;
      if (result.code !== 0) console.log(`tmux-prefix: ${result.stderr}`);
    });
    this.dismiss();
  }

  sendPrefix(cx) {
    this.send("ctrl+space", cx);
  }

  key(e, cx) {
    cx.stop_propagation();
    const m = e.modifiers;
    if (e.key === "escape") return this.dismiss();
    if (e.keystroke === "ctrl-space" || (m.control && [" ", "space"].includes(e.key))) return this.sendPrefix(cx);
    const plain = !m.control && !m.alt && !m.platform;
    const key = plain ? (e.key_char ?? (m.shift && e.key.length === 1 ? e.key.toUpperCase() : e.key)) : e.key;
    if (plain && key === "?") {
      this.all = !this.all;
      this.repeat = false;
      this.generation++;
      cx.notify();
      return;
    }
    const binding = plain && BINDINGS.find((b) => b[0] === key);
    if (!binding) {
      const forwarded = this.repeat && plain && forwardKey(e, key);
      if (forwarded) return this.send(forwarded, cx);
      return this.dismiss();
    }
    const [, , command, args = {}, repeatable = false] = binding;
    if (!repeatable) this.dismiss();
    run(command, args);
    if (repeatable) {
      this.repeat = true;
      const generation = ++this.generation;
      cx.timer.after(REPEAT_MS, () => {
        if (this.generation === generation) this.dismiss();
      });
      cx.notify();
    }
  }

  // Where the panel goes: half width, centered, 100 px above the bottom.
  measured(size, cx) {
    // A dismissed copy must not place itself over whatever opened next.
    if (this.opening || this.closed) return;
    const vp = viewport();
    if (!vp) return;
    // Only the first copy places itself; a re-opened one moves again when `?`
    // changed the list it shows.
    if (this.placed && props()?.all === this.all) return;
    this.opening = true;
    const width = Math.round(size.width);
    const height = Math.round(size.height);
    const x = Math.max(0, Math.round((vp.width - width) / 2));
    const y = Math.max(0, Math.round(vp.height - height - BOTTOM_INSET));
    this.dismiss();
    openOverlay({
      mod: "tmux-prefix",
      kind: "popup",
      frame: "none",
      width: 0.5,
      props: { placed: true, all: this.all },
      at: { x, y },
    });
  }

  // The same telescope pane the pickers use: title badge on the top border,
  // no separate title row or hint line. The panel is drawn by the mod
  // (`frame: "none"`), so the pane carries the background and side/bottom edges.
  pane(t, title, body) {
    return v_flex()
      .w_full()
      .max_w(COLUMN_WIDTH * MAX_COLUMNS)
      .min_h(0)
      .bg(t.popover)
      .border_l(1).border_r(1).border_b(1)
      .border_color(t.border)
      .rounded_b(10)
      .child(
        h_flex().h(1).flex_none().items_start()
          .child(div().flex_1().h(1).bg(t.border))
          .child(
            div().h(16).mt(-8).px(6).bg(t.accent)
              .text_size(11).font_semibold().text_color(t.accent_foreground)
              .child(title),
          )
          .child(div().flex_1().h(1).bg(t.border)),
      )
      .child(div().h(8).flex_none())
      .child(body);
  }

  render() {
    const t = theme();
    const rows = this.all ? BINDINGS : short();
    const row = ([key, label, , , repeatable]) =>
      h_flex().w_full().h(20).items_center().gap(5)
        .child(div().w(18).flex_none().text_size(12.5).font_bold().text_color(t.accent).child(GLYPH[key] ?? key))
        .child(svg("mods/workspace-chrome/chevron-right.svg").size(10).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(label))
        .when(Boolean(repeatable), (el) => el.child(div().w(8).flex_none().text_size(9.5).text_color(t.dim).child("↻")));
    const columns = groupColumns(grouped(rows), columnCount(panelWidth()));
    const body = v_flex()
      .p(12)
      .gap(6)
      .child(
        h_flex().items_start().gap(14).children(
          columns.map((column) =>
            v_flex().flex_1().min_w(0).gap(2).children(
              column.map((group) =>
                v_flex().gap(1)
                  .child(
                    h_flex().w_full().justify_center().px(2).pt(3)
                      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(group.label)),
                  )
                  .children(group.items.map(row)),
              ),
            ),
          ),
        ),
      );
    return v_flex()
      .id("tmux-prefix")
      .w_full()
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => this.measured(size, cx))
      .opacity(!this.placed && viewport() ? 0 : 1)
      .pt(10)
      .text_color(t.foreground)
      .text_size(11.5)
      .child(
        h_flex().w_full().justify_center()
          .child(this.pane(t, "Actions", body)),
      );
  }

}
