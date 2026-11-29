// Themes: a telescope-style picker in a centered dialog, like the layout picker.
// The left column holds a Themes search box over a Results list; the right column
// previews the selected theme in its own colors. Opened from the tmux prefix
// (Ctrl+Space, then t) or `herdr-app do mod.open --name theme-picker`.
// Type to filter, ↑/↓ move, Enter applies, Esc closes, a click applies.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { checking, closeOverlay, props, run, theme, themes } from "herdr";

// The colors that name a theme: if these match, the theme is the shown one.
const ID = ["background", "foreground", "accent", "chrome", "canvas", "border", "selection"];

export default class ThemePicker extends View {
  init(_props, cx) {
    this.all = themes();
    this.current = this.currentName();
    this.at = Math.max(0, this.all.findIndex((x) => x.name === this.current));
    this.query = "";
    this.revealed = null;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({});
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      this.revealed = null;
      cx.notify();
    });
    // `herdr-app check` runs init for real: no focus timer there.
    if (checking()) return;
    this.input.focus();
    cx.timer.after(100, () => this.input.focus());
  }

  currentName() {
    const now = theme();
    return this.all.find((x) =>
      ID.every((k) => (x.colors?.[k] ?? "").toLowerCase() === (now[k] ?? "").toLowerCase()),
    )?.name ?? null;
  }

  close() {
    closeOverlay(props().overlay);
  }

  apply(name) {
    if (!name) return;
    this.close();
    run("app.theme", { name });
  }

  // The themes that match the search bar, in the app's order.
  filtered() {
    const q = this.query.trim().toLowerCase();
    return q ? this.all.filter((x) => x.name.toLowerCase().includes(q)) : this.all;
  }

  move(delta, cx) {
    const count = this.filtered().length;
    if (!count) return;
    this.at = ((this.at ?? 0) + delta + count) % count;
    cx.notify();
  }

  // A small window painted in the selected theme's own colors: chrome bar, a pane
  // with text and status bars, an agents rail, and the 16 ANSI colors along the bottom.
  preview(t, entry) {
    if (!entry) return div().text_size(12).text_color(t.dim).child("No theme");
    const c = entry.colors ?? {};
    const bg = c.canvas ?? c.background ?? t.canvas;
    const pane = c.background ?? t.background;
    const rail = c.chrome ?? t.chrome;
    const border = c.border ?? t.border;
    const line = (w, color) => div().h(6).w(w).rounded(2).bg(color);
    const status = (label, color) => h_flex().gap(5).items_center()
      .child(div().size(6).flex_none().rounded(3).bg(color))
      .child(div().text_size(9).text_color(c.muted ?? c.foreground ?? t.muted).child(label));
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(bg)
      .p(10)
      .gap(7)
      .child(
        h_flex().h(20).w_full().flex_none().items_center().gap(6).px(7).bg(rail).border_1().border_color(border)
          .child(div().size(6).flex_none().rounded(3).bg(c.accent ?? t.accent))
          .child(div().text_size(9.5).text_color(c.dim ?? t.dim).child("herdr")),
      )
      .child(
        h_flex().flex_1().min_h(0).gap(7)
          .child(
            v_flex().flex_1().min_w(0).min_h(0).bg(pane).border_1().border_color(border).p(8).gap(5)
              .child(div().text_size(11).text_color(c.foreground ?? t.foreground).child("The quick brown fox"))
              .child(div().text_size(9.5).text_color(c.muted ?? t.muted).child("jumps over the lazy dog"))
              .child(div().text_size(9.5).text_color(c.dim ?? t.dim).child("~/project · main · 12:34"))
              .child(div().flex_1())
              .child(
                h_flex().gap(5).items_center()
                  .child(line(52, c.accent ?? t.accent))
                  .child(line(30, c.working ?? t.working))
                  .child(line(30, c.blocked ?? t.blocked))
                  .child(line(30, c.done ?? t.done)),
              ),
          )
          .child(
            v_flex().w(104).flex_none().min_h(0).bg(rail).border_1().border_color(border).p(7).gap(5)
              .child(div().text_size(9).font_semibold().text_color(c.dim ?? t.dim).child("agents"))
              .child(status("working", c.working ?? t.working))
              .child(status("blocked", c.blocked ?? t.blocked))
              .child(status("done", c.done ?? t.done))
              .child(
                h_flex().gap(5).items_center()
                  .child(div().size(6).flex_none().rounded(3).border_1().border_color(c.idle ?? c.dim ?? t.idle))
                  .child(div().text_size(9).text_color(c.muted ?? t.muted).child("idle")),
              ),
          ),
      )
      .child(
        h_flex().w_full().h(10).flex_none().gap(2).children(
          Array.from({ length: 16 }, (_, i) =>
            div().flex_1().h_full().rounded(2).bg(c[`ansi${i}`] ?? bg)),
        ),
      );
  }

  render(cx) {
    const t = theme();
    const list = this.filtered();
    const selected = list[this.at];
    if (this.at !== this.revealed) {
      this.revealed = this.at;
      this.scroll.scroll_to_item(this.at);
    }

    // A telescope-style pane: side and bottom borders, and a filled title badge
    // centered over a gap in the top border, in the theme's accent color.
    const pane = (title, body, height = null) => v_flex()
      .min_h(0)
      .border_l(1).border_r(1).border_b(1)
      .border_color(t.border)
      .when(height != null, (el) => el.h(height))
      .when(height == null, (el) => el.flex_1())
      .child(
        h_flex().h(1).flex_none().items_start()
          .child(div().flex_1().h(1).bg(t.border))
          .child(div().h(16).mt(-8).px(6).rounded(3).bg(t.accent).text_size(11).font_semibold().text_color(t.accent_foreground).child(title))
          .child(div().flex_1().h(1).bg(t.border)),
      )
      .child(div().h(8).flex_none())
      .child(body);

    const row = (entry, i) => {
      const on = i === this.at;
      const here = entry.name === this.current;
      const c = entry.colors ?? {};
      return h_flex()
        .id(`theme-${entry.name}`)
        .h(34)
        .flex_none()
        .mx(2)
        .px(9)
        .gap(9)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .hover((el) => el.bg(t.hover))
        .on_hover((hovered, cx) => {
          if (hovered && this.at !== i) {
            this.at = i;
            cx.notify();
          }
        })
        .on_click(() => this.apply(entry.name))
        .child(
          div().w(18).h(14).flex_none().rounded(3).bg(c.background ?? c.canvas ?? t.background)
            .border_1().border_color(c.border ?? t.border)
            .flex().items_center().justify_center()
            .child(div().w(8).h(4).rounded(1).bg(c.accent ?? t.accent)),
        )
        .child(div().flex_1().min_w(0).truncate().when(here, (d) => d.font_semibold()).child(entry.name))
        .when(here, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(t.foreground)));
    };

    const search = h_flex()
      .h(32)
      .flex_none()
      .px(8)
      .gap(6)
      .items_center()
      .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground));

    const results = v_flex()
      .flex_1()
      .min_h(0)
      .px(4)
      .overflow_y_scrollbar()
      .track_scroll(this.scroll)
      .children(
        list.length
          ? list.map(row)
          : [div().px(9).py(4).text_size(12).text_color(t.dim).child("No matching theme")],
      );

    return v_flex()
      .id("theme-picker")
      .size_full()
      .p(10)
      .bg(t.popover)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down") this.move(1, cx);
        else if (e.key === "up") this.move(-1, cx);
        else if (e.key === "enter") this.apply(list[this.at]?.name);
        else return;
        cx.stop_propagation();
      })
      .child(
        h_flex().flex_1().min_h(0).gap(8)
          // Left side: the search box and the results box, one above the other.
          .child(
            v_flex().w(280).flex_none().h_full().min_h(0).gap(12)
              .child(pane("Themes", search, 48))
              .child(pane("Results", results)),
          )
          .child(
            pane(
              "Preview",
              v_flex().flex_1().min_h(0).p(6).overflow_hidden()
                .child(this.preview(t, selected)),
            ).flex_1().h_full().min_w(0),
          ),
      );
  }
}
