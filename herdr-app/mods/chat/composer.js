// The composer: a growing Textarea with inline attachment chips. Menus,
// pickers, queue lanes and the control row are composed in main.js.

import { div, image } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { alpha, icon, baseName, isImagePath } from "./util.js";

export const ACTIONS = [
  "chat_send", "chat_followup", "chat_enter", "chat_tab", "chat_up", "chat_down", "chat_space", "chat_escape", "chat_stop",
  "chat_digit_1", "chat_digit_2", "chat_digit_3", "chat_digit_4", "chat_digit_5",
];

export const COMPOSER_CONTEXTS = ["HerdrChatMenu", "HerdrChatEmpty", "HerdrChatComposer", "HerdrChatAsk", "HerdrChatQuestions"];

export function bindChatKeys(cx) {
  const b = [];
  // Enter/Escape in each context; inside a Textarea the context around it must
  // also include "> Input" for the binding to win over the field's own keys.
  for (const ctx of COMPOSER_CONTEXTS) {
    if (ctx === "HerdrChatMenu" || ctx === "HerdrChatAsk" || ctx === "HerdrChatQuestions") {
      b.push({ keystroke: "enter", action: ctx === "HerdrChatMenu" ? "chat_enter" : "chat_enter", context: `${ctx} > Input` });
    }
    b.push({ keystroke: "escape", action: "chat_escape", context: ctx });
    b.push({ keystroke: "escape", action: "chat_escape", context: `${ctx} > Input` });
  }
  b.push({ keystroke: "enter", action: "chat_send", context: "HerdrChatComposer > Input" });
  b.push({ keystroke: "alt-enter", action: "chat_followup", context: "HerdrChatComposer > Input" });
  b.push({ keystroke: "tab", action: "chat_tab", context: "HerdrChatMenu > Input" });
  for (const ctx of ["HerdrChatMenu", "HerdrChatAsk", "HerdrChatQuestions"]) {
    b.push({ keystroke: "up", action: "chat_up", context: `${ctx} > Input` });
    b.push({ keystroke: "down", action: "chat_down", context: `${ctx} > Input` });
  }
  b.push({ keystroke: "space", action: "chat_space", context: "HerdrChatQuestions > Input" });
  for (const ctx of ["HerdrChatAsk", "HerdrChatQuestions"]) {
    for (let i = 1; i <= 5; i++) b.push({ keystroke: String(i), action: `chat_digit_${i}`, context: `${ctx} > Input` });
  }
  for (const ctx of ["HerdrChat", ...COMPOSER_CONTEXTS.map((c) => `${c} > Input`), ...COMPOSER_CONTEXTS]) {
    b.push({ keystroke: "cmd-shift-m", action: "chat_model", context: ctx });
    b.push({ keystroke: "cmd-shift-t", action: "chat_effort", context: ctx });
    b.push({ keystroke: "cmd-shift-a", action: "chat_mode", context: ctx });
    b.push({ keystroke: "cmd-shift-r", action: "chat_resume", context: ctx });
    b.push({ keystroke: "cmd-shift-n", action: "chat_new", context: ctx });
    b.push({ keystroke: "cmd-alt-t", action: "chat_tui", context: ctx });
  }
  try {
    cx.bind_keys(b);
  } catch {}
}

export class Composer {
  constructor(cx, { placeholder, onChange, onRemoveChip, onPaste }) {
    this.ta = TextareaState.new({ placeholder: placeholder ?? "Message…" });
    this.ta.set_auto_grow(3, 12);
    this.value = "";
    this.chips = [];
    this.focused = false;
    this.onRemoveChip = onRemoveChip;
    this.onPaste = onPaste;
    this.ta.on("change", (_e, cx) => {
      this.value = this.ta.value();
      onChange?.(cx);
    });
    this.ta.on("focus", (_e, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.ta.on("blur", (_e, cx) => {
      this.focused = false;
      cx.notify();
    });
    this.ta.on("paste_other", (_e, cx) => this.onPaste?.(cx));
  }
  focus() {
    this.ta.focus();
  }
  blur() {
    this.ta.blur();
  }
  valueOf() {
    return this.value;
  }
  set(text) {
    const s = String(text ?? "");
    this.ta.set_value(s);
    this.value = s;
    this.ta.set_selected_range({ start: s.length, end: s.length });
  }
  append(text) {
    this.set(this.value + text);
  }
  clear() {
    this.set("");
    this.chips = [];
  }
  addChip(chip) {
    this.chips.push(chip);
    return chip;
  }
  removeChip(i) {
    const [ch] = this.chips.splice(i, 1);
    if (ch) this.onRemoveChip?.(ch);
  }
  view(t, c) {
    const chips = this.chips.map((ch, i) => {
      const rel = c.homeRel?.(ch.path);
      const thumb = ch.image && rel
        ? div().rounded(6).overflow_hidden().border(1).border_color(t.border).child(image(rel).w(56).h(44))
        : h_flex().gap(5).items_center().px(7).py(4).rounded(6).bg(t.raised).border(1).border_color(t.border)
            .child(icon("file-text", 12).text_color(t.dim)).child(div().text_size(12.5).text_color(t.muted).child(ch.name || baseName(ch.path)));
      return div().id(`chip-${i}`).relative().flex_none().child(thumb.tooltip(ch.name || ch.path))
        .child(h_flex().id(`chip-x-${i}`).absolute().top(2).right(2).w(16).h(16).items_center().justify_center().rounded(4)
          .bg(t.surface).border(1).border_color(t.border).cursor_pointer().text_color(t.muted)
          .hover((s) => s.text_color(t.foreground).bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); this.removeChip(i); cx.notify(); })
          .child(icon("x", 9)));
    });
    let wrap = div().id("composer-box").w_full().min_w(0).key_context(c.context ?? "HerdrChatComposer");
    for (const a of ACTIONS) wrap = wrap.on_action(a, (_e, cx) => c.onAction?.(a, cx));
    wrap = wrap.child(
      Textarea.new(this.ta).w_full().px(12).pt(10).pb(4).text_size(15).line_height("22.5px").text_color(t.foreground).bg(alpha(t.background, 0)),
    );
    return v_flex().w_full().min_w(0)
      .when(chips.length > 0, (e) => e.child(h_flex().px(10).pt(8).gap(6).flex_wrap().children(chips)))
      .child(wrap);
  }
}
