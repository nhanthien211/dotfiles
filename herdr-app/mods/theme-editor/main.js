// Theme editor: create or edit a theme in a dialog. Starts from the shown
// theme; pick another base on the right. Save writes themes/<slug>.json and
// switches to it. Cancel/Esc changes nothing: edits show only in the preview
// until saved, so the previous theme stays. Opened from the tmux prefix
// (Ctrl+Space, then T) or `herdr-app do mod.open --name theme-editor`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import {
  appHome,
  checking,
  closeOverlay,
  props,
  readTextFile,
  run,
  settings,
  theme,
  themes,
  window as appWindow,
  writeTextFile,
} from "herdr";
import { GROUPS, KEYS, validHex, normHex, slugify, invalidKeys, themeJson, fromThemeJson } from "./theme-file.js";

// The TUI look uses the terminal's own font; fall back to the shipped mono face.
function mono() {
  try {
    return settings()?.font_family ?? "MesloLGS NF";
  } catch {
    return "MesloLGS NF";
  }
}

// Join under the app home with the separator of the platform the app runs on.
// appHome() may use either slash on Windows, so normalize before joining.
function appPath(...parts) {
  const home = appHome().replace(/[\\/]+$/, "");
  const win =
    appWindow()?.platform === "windows" ||
    /^[A-Za-z]:[\\/]/.test(home) ||
    (home.includes("\\") && !home.includes("/"));
  const sep = win ? "\\" : "/";
  const joined = [home, ...parts].join(sep);
  return win ? joined.replace(/\//g, "\\") : joined.replace(/\\/g, "/");
}

function themePath(name) {
  return appPath("themes", `${name}.json`);
}

const swatch = (value, fallback) => (validHex(value) ? normHex(value) : fallback);

export default class ThemeEditor extends View {
  init(_props, cx) {
    this.vals = {};
    this.inputs = {};
    for (const k of KEYS) {
      const s = InputState.new({ placeholder: "#rrggbb" });
      s.on("change", (_e, cx) => {
        this.vals[k] = s.value();
        this.error = null;
        cx.notify();
      });
      this.inputs[k] = s;
    }
    this.name = InputState.new({ placeholder: "e.g. Aurora" });
    this.name.on("change", (_e, cx) => {
      this.error = null;
      cx.notify();
    });
    this.paste = TextareaState.new({ placeholder: "Paste a theme JSON file", rows: 5 });
    this.paste.on("change", (_e, cx) => {
      this.error = null;
      cx.notify();
    });
    this.importing = false;
    this.error = null;
    this.saving = false;
    this.handle = cx.focus_handle();
    this.load(this.currentName() ?? themes()[0]?.name, cx);
    // `herdr-app check` runs init for real: no focus timer there.
    if (checking()) return;
    this.name.focus();
    cx.timer.after(100, () => this.name.focus());
  }

  // Name of the theme the app is showing, found by comparing the live palette.
  currentName() {
    const now = theme();
    return (
      themes().find((th) =>
        KEYS.every((k) => (th.colors?.[k] ?? "").toLowerCase() === (now[k] ?? "").toLowerCase()),
      )?.name ?? null
    );
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Start from a theme: its resolved colors, and its file if it has one.
  load(name, cx) {
    const base = themes().find((th) => th.name === name);
    if (!base) return;
    this.base = name;
    this.file = null;
    for (const k of KEYS) this.set(k, base.colors[k] ?? "");
    this.name.set_value(name);
    this.error = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      let text = null;
      try {
        text = await readTextFile(themePath(name));
      } catch {}
      if (this.base !== name) return;
      this.file = text === null ? null : { slug: name, text };
      if (!this.file) this.name.set_value(`${name}-custom`);
      cx.notify();
    });
  }

  set(k, v) {
    this.vals[k] = v;
    this.inputs[k].set_value(v);
  }

  importJson(cx) {
    try {
      const vals = fromThemeJson(JSON.parse(this.paste.value()));
      for (const [k, v] of Object.entries(vals)) this.set(k, v);
      this.importing = false;
      this.error = null;
    } catch (e) {
      this.error = `Import failed: ${e.message}`;
    }
    cx.notify();
  }

  async save(cx) {
    if (this.saving) return;
    const slug = slugify(this.name.value());
    const bad = invalidKeys(this.vals);
    if (!slug) this.error = "Name the theme first.";
    else if (bad.length) this.error = `${bad.length} invalid color${bad.length === 1 ? "" : "s"}: use #rgb, #rrggbb or #rrggbbaa.`;
    if (this.error) return cx.notify();
    this.saving = true;
    cx.notify();
    const editing = this.file?.slug === slug;
    const path = themePath(slug);
    try {
      if (!editing) {
        // Never replace a file this editor didn't open (a null snapshot also makes writeTextFile refuse one).
        if ((await readTextFile(path)) !== null) throw new Error(`"${slug}" already exists. Pick it under Start from to edit it.`);
        if (themes().some((th) => th.name === slug)) throw new Error(`"${slug}" is a built-in theme. Pick another name.`);
      }
      await writeTextFile(path, `${JSON.stringify(themeJson(this.vals), null, 2)}\n`, editing ? this.file.text : null);
      run("app.theme", { name: slug });
      this.close();
    } catch (e) {
      this.error = e.message ?? String(e);
      this.saving = false;
      cx.notify();
    }
  }

  // A small sidebar / tabs / pane picture in the edited colors.
  preview(t) {
    const c = (k) => swatch(this.vals[k], t[k] ?? t.foreground);
    const bar = (w, k) => div().w(w).h(5).bg(c(k));
    const dot = (k) => div().size(7).bg(c(k));
    const agent = (status, sel) =>
      h_flex()
        .h(18)
        .px(5)
        .gap(5)
        .items_center()
        .when(sel, (el) => el.bg(c("selected")))
        .child(dot(status))
        .child(bar(sel ? 44 : 34, sel ? "foreground" : "muted"));
    const tab = (on) =>
      h_flex()
        .h(18)
        .px(6)
        .items_center()
        .when(on, (el) => el.bg(c("surface")).border_1().border_color(c("border")))
        .child(bar(on ? 30 : 22, on ? "foreground" : "dim"));
    const line = (parts) => h_flex().gap(4).children(parts.map(([w, k]) => bar(w, k)));
    return h_flex()
      .id("te-preview")
      .h(160)
      .flex_none()
      .overflow_hidden()
      .border_1()
      .border_color(c("border"))
      .bg(c("canvas"))
      .child(
        v_flex()
          .w(82)
          .h_full()
          .p(5)
          .gap(3)
          .bg(c("chrome"))
          .border_r_1()
          .border_color(c("border"))
          .child(div().h(10).child(bar(34, "dim")))
          .child(agent("working", true))
          .child(agent("blocked", false))
          .child(agent("done", false))
          .child(agent("idle", false))
          .child(div().flex_1())
          .child(h_flex().h(16).justify_center().items_center().bg(c("solid")).child(bar(24, "solid_foreground"))),
      )
      .child(
        v_flex()
          .flex_1()
          .h_full()
          .min_w(0)
          .child(
            h_flex()
              .h(26)
              .px(5)
              .gap(4)
              .items_center()
              .child(tab(true))
              .child(tab(false))
              .child(div().flex_1())
              .child(dot("accent")),
          )
          .child(
            v_flex()
              .flex_1()
              .mx(5)
              .mb(5)
              .overflow_hidden()
              .bg(c("background"))
              .child(
                h_flex()
                  .h(14)
                  .px(5)
                  .gap(4)
                  .items_center()
                  .border_b_1()
                  .border_color(c("border"))
                  .child(dot("working"))
                  .child(bar(34, "muted")),
              )
              .child(
                v_flex()
                  .p(6)
                  .gap(5)
                  .child(line([[8, "ansi2"], [34, "terminal_foreground"]]))
                  .child(line([[20, "ansi4"], [15, "ansi5"], [18, "ansi3"]]))
                  .child(
                    h_flex().gap(4)
                      .child(h_flex().px(2).h(8).items_center().bg(c("selection")).child(bar(26, "terminal_foreground")))
                      .child(bar(16, "ansi1")),
                  )
                  .child(line([[14, "ansi6"], [24, "ansi8"]]))
                  .child(
                    h_flex().gap(4).items_center()
                      .child(bar(8, "ansi2"))
                      .child(div().w(4).h(8).bg(c("cursor"))),
                  ),
              ),
          ),
      );
  }

  row(t, k, label) {
    const ok = validHex(this.vals[k]);
    return h_flex()
      .id(`te-row-${k}`)
      .h(24)
      .gap(6)
      .items_center()
      .min_w(0)
      .child(div().size(14).flex_none().border_1().border_color(t.input).bg(ok ? normHex(this.vals[k]) : t.background))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(10.5)
          .text_color(ok ? t.muted : t.blocked)
          .child(ok ? label : `${label} · invalid`),
      )
      .child(
        h_flex()
          .id(`te-hex-${k}`)
          .w(80)
          .h(22)
          .flex_none()
          .px(5)
          .items_center()
          .border_1()
          .border_color(ok ? t.input : t.blocked)
          .bg(t.background)
          .child(Input.new(this.inputs[k]).flex_1().h_full().text_size(11).text_color(ok ? t.foreground : t.blocked)),
      );
  }

  group(t, g) {
    const half = Math.ceil(g.fields.length / 2);
    const col = (fs) => v_flex().flex_1().min_w(0).gap(2).children(fs.map(([k, l]) => this.row(t, k, l)));
    return v_flex()
      .gap(5)
      .child(div().text_size(10).font_semibold().text_color(t.dim).child(g.title.toUpperCase()))
      .child(h_flex().gap(12).items_start().child(col(g.fields.slice(0, half))).child(col(g.fields.slice(half))));
  }

  button(t, id, label, primary, action, enabled = true) {
    return h_flex()
      .id(id)
      .h(20)
      .px(8)
      .items_center()
      .justify_center()
      .bg(primary ? t.accent : t.raised)
      .text_color(primary ? t.accent_foreground : enabled ? t.foreground : t.dim)
      .text_size(11)
      .font_medium()
      .cursor_pointer()
      .when(enabled, (el) => el.hover((s) => s.opacity(0.85)).on_click((_e, cx) => action(cx)))
      .child(label);
  }

  render(cx) {
    const t = theme();
    const slug = slugify(this.name.value());
    const editing = !!slug && this.file?.slug === slug;
    const bad = invalidKeys(this.vals).length;

    const chip = (th) => {
      const on = th.name === this.base;
      return h_flex()
        .id(`te-base-${th.name}`)
        .h(22)
        .px(6)
        .gap(5)
        .items_center()
        .border_1()
        .border_color(on ? t.accent : t.border)
        .bg(on ? t.selected : t.popover)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.load(th.name, cx);
          cx.notify();
        })
        .child(
          h_flex().gap(2).children(
            ["background", "accent", "foreground"].map((k) =>
              div().size(7).border_1().border_color(t.border).bg(th.colors[k] ?? t[k] ?? t.foreground),
            ),
          ),
        )
        .child(div().text_size(10.5).text_color(on ? t.foreground : t.muted).child(th.name));
    };

    const importBlock = this.importing
      ? v_flex()
          .gap(4)
          .child(
            div()
              .border_1()
              .border_color(t.input)
              .bg(t.background)
              .p(4)
              .child(Textarea.new(this.paste).h(72).text_size(10.8).text_color(t.foreground)),
          )
          .child(
            h_flex()
              .gap(4)
              .justify_end()
              .child(this.button(t, "te-import-cancel", "Close", false, (cx) => {
                this.importing = false;
                cx.notify();
              }))
              .child(this.button(t, "te-import-apply", "Apply JSON", false, (cx) => this.importJson(cx))),
          )
      : h_flex()
          .id("te-import")
          .gap(5)
          .items_center()
          .text_size(10.8)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => {
            this.importing = true;
            this.paste.focus();
            cx.notify();
          })
          .child("Import from JSON…");

    return v_flex()
      .id("theme-editor")
      .size_full()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.close();
          cx.stop_propagation();
        }
      })
      .on_mouse_down("left", (_e, cx) => this.handle.focus())
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .p(16)
      .font_family(mono())
      .text_color(t.foreground)
      .text_size(12.5)
      .child(
        h_flex().h(1).flex_none().items_start()
          .child(div().flex_1().h(1).bg(t.border))
          .child(
            div().h(16).mt(-8).px(8).flex().items_center().bg(t.accent)
              .text_size(11).font_semibold().text_color(t.accent_foreground)
              .child("Theme editor"),
          )
          .child(div().flex_1().h(1).bg(t.border)),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .px(12)
          .pt(10)
          .pb(10)
          .gap(8)
          .border_l(1)
          .border_r(1)
          .border_color(t.border)
          .child(
            h_flex().flex_1().min_h(0).gap(12)
              .child(
                v_flex()
                  .id("te-colors")
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .overflow_y_scrollbar()
                  .pr(6)
                  .gap(12)
                  .children(GROUPS.map((g) => this.group(t, g))),
              )
              .child(
                v_flex()
                  .w(260)
                  .flex_none()
                  .h_full()
                  .min_h(0)
                  .pl(12)
                  .gap(10)
                  .border_l_1()
                  .border_color(t.border)
                  .overflow_y_scrollbar()
                  .child(
                    v_flex()
                      .gap(4)
                      .child(div().text_size(10).font_semibold().text_color(t.dim).child("NAME"))
                      .child(
                        h_flex()
                          .h(26)
                          .px(6)
                          .items_center()
                          .border_1()
                          .border_color(t.input)
                          .bg(t.background)
                          .child(Input.new(this.name).flex_1().h_full().text_size(11.5).text_color(t.foreground)),
                      )
                      .child(
                        div()
                          .text_size(10)
                          .text_color(t.dim)
                          .child(slug ? (editing ? `Editing themes/${slug}.json` : `New file themes/${slug}.json`) : "Name the theme"),
                      ),
                  )
                  .child(
                    v_flex()
                      .gap(4)
                      .child(div().text_size(10).font_semibold().text_color(t.dim).child("START FROM"))
                      .child(h_flex().flex_wrap().gap(4).children(themes().map(chip))),
                  )
                  .child(
                    v_flex()
                      .gap(4)
                      .child(div().text_size(10).font_semibold().text_color(t.dim).child("PREVIEW"))
                      .child(this.preview(t)),
                  )
                  .child(importBlock),
              ),
          )
          .when(Boolean(this.error || bad), (el) =>
            el.child(
              h_flex().gap(6).items_center()
                .child(div().text_size(10).font_semibold().text_color(t.blocked).child("!"))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(11)
                    .text_color(t.blocked)
                    .child(this.error ?? `${bad} invalid color${bad === 1 ? "" : "s"}`),
                ),
            ),
          ),
      )
      .child(
        h_flex().h(1).flex_none().items_start()
          .child(div().flex_1().h(1).bg(t.border))
          .child(
            h_flex().gap(6).mt(-10).items_center()
              .child(this.button(t, "te-cancel", "Cancel", false, () => this.close()))
              .child(
                this.button(
                  t,
                  "te-save",
                  this.saving ? "Saving…" : editing ? "Save changes" : "Create theme",
                  true,
                  (cx) => cx.spawn((cx) => this.save(cx)),
                  !this.saving,
                ),
              ),
          )
          .child(div().flex_1().h(1).bg(t.border)),
      );
  }
}
