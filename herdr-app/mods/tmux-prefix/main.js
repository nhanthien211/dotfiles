// Ctrl+Space prefix: a which-key style panel of the keys that can follow, drawn
// as a strip at the bottom centre, half the window wide. Only repeatable
// actions start a timer; the first key after the prefix can take as long as you
// like. `?` swaps the short list for every binding (arrows and digits too),
// Esc cancels, Ctrl+Space sends a literal prefix to the terminal.
//
// Edit REPEAT_MS and BINDINGS to make it yours: each binding is
// [key, label, command, args, repeatable].

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, focused, hc, nextCommand, openOverlay, props, run, theme } from "herdr";

const REPEAT_MS = 500;
const COLUMNS = 4;
const BINDINGS = [
  ["c", "New tab", "tab.new"],
  ["r", "Rename tab", "tab.rename"],
  ["%", "Split right", "pane.split", { direction: "right" }],
  [":", "Split down", "pane.split", { direction: "down" }],
  ["x", "Close pane", "pane.close"],
  ["n", "Next tab", "tab.next"],
  ["p", "Previous tab", "tab.prev"],
  ["h", "Focus left", "pane.go", { direction: "left" }, true],
  ["j", "Focus down", "pane.go", { direction: "down" }, true],
  ["k", "Focus up", "pane.go", { direction: "up" }, true],
  ["l", "Focus right", "pane.go", { direction: "right" }, true],
  ["left", "Focus left", "pane.go", { direction: "left" }, true],
  ["down", "Focus down", "pane.go", { direction: "down" }, true],
  ["up", "Focus up", "pane.go", { direction: "up" }, true],
  ["right", "Focus right", "pane.go", { direction: "right" }, true],
  ["J", "Next space", "space.next", {}, true],
  ["K", "Previous space", "space.prev", {}, true],
  ["s", "Spaces picker", "mod.open", { name: "spaces-picker" }],
  ["w", "Worktree flow", "mod.open", { name: "worktree-flow" }],
  ["e", "Toggle sidebar", "layout.toggle", { id: "sidebar" }],
  ["z", "Zoom pane", "pane.zoom"],
  ["d", "Minimize window", "window.minimize"],
  ...Array.from({ length: 10 }, (_, i) => [String(i), `Tab ${i === 0 ? 10 : i}`, "tab.select", { index: i === 0 ? 10 : i }]),
];

// Arrows read better as arrows in a one-row-per-key panel.
const GLYPH = { left: "←", right: "→", up: "↑", down: "↓" };

// The window's drawable size, for a panel half as wide as the screen. The overlay
// itself is a transparent full-window layer (frame "none"), so the panel sits
// where a which-key box does: bottom centre, 16 px in.
function viewport() {
  try {
    const size = window?.viewport_size?.();
    if (size && size.width > 0 && size.height > 0) return size;
  } catch {}
  return null;
}

// The short list: everything but the arrows and the digit tabs.
const short = () => BINDINGS.filter(([key]) => !["left", "right", "up", "down"].includes(key) && !/^\d$/.test(key));

// Columns filled top to bottom, each as tall as the tallest (like a which-key box).
function columns(items) {
  const rows = Math.ceil(items.length / COLUMNS);
  return Array.from({ length: COLUMNS }, (_, c) => items.slice(c * rows, (c + 1) * rows)).filter((col) => col.length);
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
    this.handle.focus();
    this.repeat = false;
    this.generation = 0;
    this.all = props()?.all === true;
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

  // Where the panel goes: bottom centre of the window, half as wide as it.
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
    // 100 px up from the window's bottom edge: ~34 px of gap above the status
    // bar. A popup cannot anchor itself to the bottom, so this is where it goes.
    const y = Math.max(0, Math.round(vp.height - height - 100));
    // Close the measuring copy first: its close would take the keyboard with it
    // after the new one focused, leaving a panel that needs a click.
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

  render() {
    const t = theme();
    const rows = this.all ? BINDINGS : short();
    return v_flex()
      .id("tmux-prefix")
      .w_full()
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => this.measured(size, cx))
      .opacity(!this.placed && viewport() ? 0 : 1)
      .p(12)
      .gap(6)
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .text_color(t.foreground)
      .text_size(11.5)
      .child(
        h_flex().items_center().gap(8)
          .child(div().text_size(12).font_bold().text_color(t.accent).child("Ctrl+Space"))
          .child(
            div().text_size(11).text_color(this.repeat ? t.foreground : t.muted)
              .child(this.repeat ? `Repeat · ${REPEAT_MS} ms` : "waiting for a key"),
          )
          .child(div().flex_1())
          .child(div().text_size(10.5).text_color(t.dim).child("Esc cancel · ^Space literal · ↻ repeats")),
      )
      .child(
        h_flex().items_start().gap(14).children(
          columns(rows).map((col) =>
            v_flex().flex_1().min_w(0).gap(1).children(
              col.map(([key, label, , , repeatable]) =>
                h_flex().w_full().h(17).items_center().gap(6)
                  .child(div().w(18).flex_none().font_bold().text_color(t.accent).child(GLYPH[key] ?? key))
                  .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label))
                  .when(Boolean(repeatable), (el) => el.child(div().w(8).flex_none().text_size(9.5).text_color(t.dim).child("↻"))),
              ),
            ),
          ),
        ),
      )
      .child(
        div().text_size(10).text_color(t.dim)
          .child(`0–9 tabs (0 = 10) · arrows focus · ? ${this.all ? "fewer bindings" : "all bindings"}`),
      );
  }

}
