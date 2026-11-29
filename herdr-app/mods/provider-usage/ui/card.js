// The click card: caption, one block per provider, all three windows with
// bars, then the source and a Refresh action. The layout is intentionally
// unchanged from the earlier version.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { NAMES, ago, colorFor, left, live, sourceLine } from "../lib/format.js";

export function popupHeight(ids, data) {
  // Root padding, caption, footer and the gaps between them; then each
  // provider's name, limit rows (or the "no limits" row), notes and source.
  // The line heights are the 10-12px text's, not the font size.
  let h = 24 + 16 + 16 + 6 * (ids.length + 2);
  for (const id of ids) {
    const d = data[id] ?? {};
    const limits = Math.max(1, Math.min(3, d.limits?.length ?? 0));
    const extra = (d.error ? 1 : 0) + (d.note ? 1 : 0) + (d.info ? 1 : 0);
    h += 18 + limits * 19 + extra * 15 + 15 + 3 * (limits + extra + 1);
  }
  return Math.max(150, Math.min(560, Math.round(h + 24)));
}

function detail(t, id, d, now, divided) {
  const limits = (d?.limits ?? []).slice(0, 3).map((l) => live(l, now));
  return v_flex()
    .gap(3)
    .when(divided, (el) => el.pt(6).border_t(1).border_color(t.border))
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .items_center()
            .gap(6)
            .child(div().text_color(t.foreground).child(NAMES[id]))
            .when(Boolean(d?.plan), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(d.plan))),
        )
        .when(Boolean(d?.error), (el) => el.child(div().text_size(10).text_color(t.ansi1).child("!"))),
    )
    .when(!limits.length, (el) => el.child(div().h(19).flex().items_center().text_color(t.dim).child("no limits")))
    .children(
      limits.map((l) =>
        h_flex()
          .h(19)
          .items_center()
          .gap(8)
          .child(div().w(34).flex_none().text_size(11).text_color(t.muted).child(l.label))
          .child(
            div()
              .flex_1()
              .h(4)
              .rounded(2)
              .bg(t.raised)
              .child(div().h(4).rounded(2).bg(colorFor(t, l.percent)).w(`${Math.max(l.percent > 0 ? 2 : 0, l.percent)}%`)),
          )
          .child(div().w(36).flex_none().flex().justify_end().text_size(11).text_color(colorFor(t, l.percent)).child(`${l.percent}%`))
          .child(
            div()
              .w(64)
              .flex_none()
              .flex()
              .justify_end()
              .text_size(10)
              .text_color(t.dim)
              .child(l.resetsAt != null ? `↻ ${left(l.resetsAt - now)}` : l.limited ? "limit hit" : "—"),
          ),
      ),
    )
    .when(Boolean(d?.error), (el) => el.child(div().text_size(10).text_color(t.ansi1).child(d.error)))
    .when(Boolean(d?.note), (el) => el.child(div().text_size(10).text_color(t.dim).child(d.note)))
    .when(Boolean(d?.info), (el) => el.child(div().text_size(10).text_color(t.dim).child(d.info)))
    .child(div().text_size(9.5).text_color(t.dim).child(sourceLine(d)));
}

export function card(t, active, data, snapshotAt, now, onRefresh) {
  const blocks = active.map((id, i) => detail(t, id, data[id], now, i > 0));
  return v_flex()
    .size_full()
    .p(12)
    .gap(6)
    .text_size(12)
    .overflow_y_scrollbar()
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .child(div().text_size(10).font_semibold().text_color(t.dim).child("PROVIDER USAGE"))
        .child(div().text_size(10).text_color(t.dim).child(snapshotAt ? `${ago(now - snapshotAt)} ago` : "not loaded")),
    )
    .children(blocks.length ? blocks : [div().text_color(t.dim).child("No Claude, Codex or OpenCode in this space.")])
    .child(div().flex_1())
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .child(div().text_size(10).text_color(t.dim).child("Click outside or Esc to close"))
        .child(
          div()
            .id("usage-refresh")
            .text_size(10.5)
            .text_color(t.accent)
            .cursor_pointer()
            .hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => onRefresh(cx))
            .child("Refresh"),
        ),
    );
}
