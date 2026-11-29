// The top-bar strip: one segment per active provider, icon → 5h label → a
// 30×4 usage bar with a pace tick → "42% · 2h 10m".

import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings } from "herdr";
import { MOD } from "../lib/mod.js";
import { SHORT, colorFor, elapsedPart, left, live } from "../lib/format.js";

const BAR_W = 30;
const GAP = 6;

// A control in the draggable top bar: the press is its own, not the window's.
function own(el, right) {
  return el
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (e, cx) => {
      cx.stopPropagation();
      right?.(e, cx);
    });
}

// The reference's 30x4 bar: track in `border`, rounded fill, and a 1px tick
// showing how much of the window's time has passed.
function usageBar(t, used, tick) {
  const fill = Math.min(1, Math.max(0, used / 100));
  return div()
    .relative()
    .w(BAR_W)
    .h(4)
    .flex_none()
    .rounded(2)
    .bg(t.border)
    .child(div().absolute().left(0).top(0).h(4).rounded(2).w(Math.round(BAR_W * fill)).bg(colorFor(t, used)))
    .when(tick != null, (b) =>
      b.child(div().absolute().top(-2).left(Math.round(BAR_W * tick)).w(1).h(8).bg(t.foreground).opacity(0.75)));
}

// Full-color brand marks. OpenCode's mark is black/white, so pick the one
// that shows on the current appearance.
function iconFor(id) {
  if (id !== "opencode") return `mods/${MOD}/icons/${id}.svg`;
  return `mods/${MOD}/icons/opencode-${settings().dark === false ? "black" : "white"}.svg`;
}

function segment(t, id, d, now, onOpen) {
  const limits = (d?.limits ?? []).slice(0, 3).map((l) => live(l, now));
  const first = limits.find((l) => l.label === "5h") ?? limits[0] ?? null;
  const color = first ? colorFor(t, first.percent) : d?.error ? t.ansi1 : t.dim;
  const time = first?.resetsAt != null ? left(first.resetsAt - now) : null;

  return own(
    h_flex()
      .id(`usage-${id}`)
      .h_full()
      .flex_none()
      .items_center()
      .gap(GAP)
      .cursor_pointer(),
    () => onOpen(id),
  )
    .on_click(() => onOpen(id))
    .child(image(iconFor(id)).size(13).flex_none())
    .when(Boolean(first), (el) =>
      el
        .child(div().text_size(10.5).text_color(t.dim).child(SHORT[first.label] ?? first.label))
        .child(usageBar(t, first.percent, elapsedPart(first, now)))
        .child(div().whitespace_nowrap().text_color(color).child(`${first.percent}%`))
        .when(time != null, (e) =>
          e
            .child(div().text_color(color).child("·"))
            .child(div().whitespace_nowrap().text_color(color).child(time))),
    )
    .when(!first, (el) => el.child(div().text_color(color).child(d?.error ? (d.short ?? "!") : "—")));
}

export function bar(t, active, data, now, onOpen) {
  const items = [];
  active.forEach((id, i) => {
    if (i) items.push(div().w(1).h(14).flex_none().bg(t.border));
    items.push(segment(t, id, data[id], now, onOpen));
  });
  return h_flex()
    .size_full()
    .min_w(0)
    .items_center()
    .justify_end()
    .px(12)
    .gap(10)
    .overflow_hidden()
    .bg(t.background)
    .text_size(11.8)
    .text_color(t.muted)
    .children(items.length ? items : [div().text_size(10.5).text_color(t.dim).child("—")]);
}
