// The chat/CLI segmented switch for the ADE top bar. The left cell shows
// the selected conversation view (Timeline, agent-chat) and the right cell
// shows the tab's CLI (`main` in the layout's `view` stack). Its pill/cell
// radius and spring thumb come from LOOK; the selected cell uses tmux's active
// highlight colours (accent fill + accent_foreground ink).
//
// The standalone switch block sizes itself to its content (including its 8 px
// right inset), or to 0 when the shown tab has no supported agent, so the run
// command beside it can sit flush against the right edge in that case.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, theme, nextCommand, checking, openOverlay, closeOverlay, props, settings, layout } from "herdr";
import { LOOK } from "./look.js";
import {
  activeTab,
  chatAgents,
  chatOf,
  chatView,
  find,
  guardChat,
  showChat,
  showTerminal,
  toggleChat,
} from "./logic.js";

const ICON = (name) => `mods/chat-switch/icons/${name}.svg`;
const icon = (name, size, color) => {
  const el = svg(ICON(name)).size(size).flex_none();
  return color ? el.text_color(color) : el;
};
const stop = (_e, cx) => cx.stop_propagation();
const HOVER = { duration: 110, easing: "ease-out" };

const cleanTitle = (s) => (s ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
const isPath = (s) => /^[~\/]|^[A-Za-z]:[\\/]/.test(s);
function agentTitle(a) {
  const t = cleanTitle(a?.title);
  return t && !isPath(t) && t.toLowerCase() !== a?.program?.key ? t : a?.program?.name || "Agent";
}
function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function fitSwitch(view, width, cx) {
  const id = props()?.block ?? "chat-switch";
  const zoom = Number(settings()?.zoom) || 1;
  const px = Math.max(0, Math.ceil(width / zoom - 0.5));
  if (px === view.switchFitted) return;
  view.switchFitted = px;
  if (checking()) return;
  run("layout.resize", { id, px });
}

export default class ChatSwitch extends View {
  init(p, cx) {
    this.part = p?.part ?? props()?.part ?? null;
    this.hover = null;
    if (this.part === "pick") return;
    this.switchFitted = null;
    this.gapSeen = 0;
    if (checking()) return;
    cx.timer.every(300, () => { guardChat(); });
    cx.timer.every(200, (cx) => {
      const g = Number(find(layout(), "commands")?.size?.px ?? 0) > 0 ? 8 : 0;
      if (g !== this.gapSeen) { this.gapSeen = g; cx.notify(); }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "chat") { toggleChat(); cx.notify(); }
      }
    });
  }

  control(t, tab) {
    const choices = chatAgents(tab);
    if (!choices.length) return null;
    const view = chatView(tab);
    const on = chatOf(tab);
    const { radius: R, size: S, space: SP, motion: M } = LOOK;
    const seg = (id, name, tip, active, action) =>
      div().id(id).relative().w(S.cellW).h(S.cellH).flex_none().flex().items_center().justify_center()
        .rounded(R.cell).text_color(active ? t.accent_foreground : this.hover === id ? t.foreground : t.dim).tooltip(tip)
        .when(!active, (el) => el.cursor_pointer())
        .on_hover((hovered, cx) => {
          const next = hovered && !active ? id : this.hover === id ? null : this.hover;
          if (next !== this.hover) { this.hover = next; cx.notify(); }
        })
        .on_mouse_down("left", stop).on_click(action)
        .when(!active, (el) => el.child(div().absolute().top(0).left(0).right(0).bottom(0).rounded(R.cell).bg(t.hover)
          .opacity(this.hover === id ? 1 : 0).transition("opacity", HOVER)))
        .child(icon(name, 15));
    return h_flex().flex_none().gap(2).items_center()
      .child(h_flex().relative().gap(SP.cellGap).p(SP.cellGap).rounded(R.pill).bg(t.surface).border_1().border_color(t.input)
        .child(div().id("chat-switch-thumb").absolute().top(SP.cellGap).w(S.cellW).h(S.cellH).rounded(R.cell).bg(t.accent)
          .left(on ? SP.cellGap : 2 * SP.cellGap + S.cellW).spring("left", M.thumb))
        .child(seg("chat-switch-on", "bot-message-square", view.name + " (Ctrl+Shift+K)", Boolean(on), () => showChat(on, tab)))
        .child(seg("chat-switch-off", "terminal", "CLI (Ctrl+Shift+K)", !on, () => showTerminal(tab))))
      .when(choices.length > 1 && Boolean(on), (el) => el.child(div().id("chat-switch-pick").relative().size(22).flex_none().flex().items_center().justify_center().rounded(6)
        .text_color(this.hover === "pick" ? t.foreground : t.dim).tooltip("Choose an agent for " + view.name)
        .on_hover((hovered, cx) => {
          const next = hovered ? "pick" : this.hover === "pick" ? null : this.hover;
          if (next !== this.hover) { this.hover = next; cx.notify(); }
        })
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "chat-switch", kind: "popup", width: 240, height: 8 + 32 * choices.length, props: { part: "pick", tab } }))
        .child(div().absolute().top(0).left(0).right(0).bottom(0).rounded(6).bg(t.hover)
          .opacity(this.hover === "pick" ? 1 : 0).transition("opacity", HOVER))
        .child(icon("chevron-down", 14))));
  }

  picker() {
    const t = theme();
    const tab = props()?.tab ?? activeTab();
    const on = chatOf(tab);
    const list = chatAgents(tab);
    return div().size_full().flex().flex_col().p(4).gap(2).bg(t.popover).rounded(8).border_1().border_color(t.border)
      .children(list.map((a) => h_flex().id(`chat-switch-pick-${a.address}`).h(30).px(8).gap(8).items_center().rounded(6).text_size(13)
        .text_color(on === a.address ? t.foreground : t.muted).when(on === a.address, (h) => h.bg(t.selected))
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => {
          showChat(a.address, tab);
          closeOverlay(props()?.overlay);
        })
        .child(programIcon(a.program, 14, t.muted) ?? div()).child(div().min_w(0).flex_1().truncate().child(agentTitle(a)))
        .child(div().size(6).flex_none().rounded(3).bg(t[a.status] ?? t.idle))));
  }

  render() {
    if (this.part === "pick") return this.picker();
    const t = theme();
    const tab = activeTab();
    const sw = tab ? this.control(t, tab) : null;
    const gapLeft = Number(find(layout(), "commands")?.size?.px ?? 0) > 0 ? 8 : 0;
    return h_flex().size_full().items_center().justify_end().child(
      h_flex().id("chat-switch-fit").flex_none().h_full().items_center().justify_end()
        .when(Boolean(sw), (el) => el
          .when(gapLeft > 0, (s) => s.pl(gapLeft))
          .when(!props()?.noInset, (s) => s.pr(8))
          .child(sw))
        .on_size_change((size, cx) => fitSwitch(this, size.width, cx)),
    );
  }
}
