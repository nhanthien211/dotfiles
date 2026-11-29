// Layouts: a two-column popup like the spaces picker. The search bar filters the
// left column; the right column shows the selected layout's `preview` image from
// its layouts/<name>.json as you move. Opened from the tmux prefix (Ctrl+Space,
// then l) or `herdr-app do mod.open --name layout-picker`. Type to filter,
// ↑/↓ move, Enter switches, Esc closes, and a click switches to that layout.
// There are no jump letters.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import * as fs from "fs/promises";
import { appHome, checking, closeOverlay, layouts, props, readTextFile, run, shared, theme } from "herdr";

// Herdr titles its shipped layouts; layouts() only gives the file names.
const TITLES = { main: "Herdr", terminals: "Terminals", win98: "Herdr 98" };
const title = (name) => TITLES[name] ?? name;

export default class LayoutPicker extends View {
  init(_props, cx) {
    this.names = layouts();
    const index = this.names.indexOf(shared("layout"));
    this.at = index >= 0 ? index : 0;
    this.query = "";
    this.previews = {};
    this.loaded = false;
    this.handle = cx.focus_handle();
    this.input = InputState.new({});
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      cx.notify();
    });
    // `herdr-app check` runs init for real: no focus timer or preview reads there.
    if (checking()) {
      this.loaded = true;
      return;
    }
    this.input.focus();
    cx.timer.after(100, () => this.input.focus());
    // The preview path lives in each layout file; read them once when the popup opens.
    cx.spawn(async (cx) => {
      const found = {};
      const home = appHome().replace(/[\\/]+$/, "");
      // Shipped layouts (main, terminals) are rewritten by Herdr, so their
      // previews live apart from the layout files: layouts/previews/<name>.png.
      let files = [];
      try { files = await fs.readdir(`${home}/layouts/previews`); } catch {}
      const present = new Set(files);
      await Promise.all(this.names.map(async (name) => {
        try {
          const raw = await readTextFile(`${home}/layouts/${name}.json`);
          let preview = raw ? JSON.parse(raw).preview : null;
          if (!preview && present.has(`${name}.png`)) preview = `layouts/previews/${name}.png`;
          if (preview) found[name] = preview;
        } catch {}
      }));
      this.previews = found;
      this.loaded = true;
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  open(name) {
    if (!name) return;
    this.close();
    run("layout.switch", { name });
  }

  // The layouts that match the search bar (file name or Herdr title), in the app's order.
  filtered() {
    const q = this.query.trim().toLowerCase();
    return q
      ? this.names.filter((name) => name.toLowerCase().includes(q) || title(name).toLowerCase().includes(q))
      : this.names;
  }

  move(delta, cx) {
    const count = this.filtered().length;
    if (!count) return;
    this.at = ((this.at ?? 0) + delta + count) % count;
    cx.notify();
  }

  // The selected layout's picture, or what there is instead of one.
  preview(t, name) {
    if (!name) return div().text_size(12).text_color(t.dim).child("No layout");
    if (!this.loaded) return div().text_size(12).text_color(t.dim).child("Loading…");
    const path = this.previews[name];
    if (!path) return div().text_size(12).text_color(t.dim).child("No preview");
    return image(path).size_full();
  }

  render(cx) {
    const t = theme();
    const current = shared("layout");
    const list = this.filtered();
    const selected = list[this.at];

    // A telescope-style pane: side and bottom borders, and a filled title badge
    // centered over a gap in the top border, in the theme's accent color.
    // `height` fixes it (the search box); omitted, it shares the dialog's height.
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

    const row = (name, i) => {
      const on = i === this.at;
      const here = name === current;
      return h_flex()
        .id(`layout-${name}`)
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
        .on_click(() => this.open(name))
        .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(here ? "●" : ""))
        .child(div().flex_1().min_w(0).truncate().when(here, (d) => d.font_semibold()).child(title(name)))
        .when(title(name) !== name, (el) => el.child(div().text_size(10).flex_none().text_color(t.dim).child(name)));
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
      .children(
        list.length
          ? list.map(row)
          : [div().px(9).py(4).text_size(12).text_color(t.dim).child("No matching layout")],
      );

    return v_flex()
      .id("layout-picker")
      .size_full()
      .p(10)
      .bg(t.popover)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down") this.move(1, cx);
        else if (e.key === "up") this.move(-1, cx);
        else if (e.key === "enter") this.open(list[this.at]);
        else return;
        cx.stop_propagation();
      })
      .child(
        h_flex().flex_1().min_h(0).gap(8)
          // Left side: the search box and the results box, one above the other.
          .child(
            v_flex().w(280).flex_none().h_full().min_h(0).gap(12)
              .child(pane("Layouts", search, 48))
              .child(pane("Results", results)),
          )
          .child(
            pane(
              "Preview",
              v_flex().flex_1().min_h(0).items_center().justify_center().p(6).overflow_hidden()
                .child(this.preview(t, selected)),
            ).flex_1().h_full().min_w(0),
          ),
      );
  }
}
