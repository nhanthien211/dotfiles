// The sidebar Usage pane in the Usage Limits style.
// Collapsed: [icon] [provider + plan] ......... [percent] [reset] [chevron]
// Expanded: the header keeps only icon, provider, plan and a down chevron;
// every limit (5-hour, Weekly, Monthly) is listed below as an aligned row of
// [label] [bar + pace tick] [percent] [reset].

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, props } from "herdr";
import { MOD } from "../lib/mod.js";
import { NAMES, colorFor, elapsedPart, left, live } from "../lib/format.js";
import { detail } from "./card.js";

const ID_W = 106;
const PCT_W = 34;
const TIME_W = 46;
const CHEV_W = 8;
const ROW_LABEL_W = 78;
const GAP = 3;
const ROW_GAP = 6;

// Full-color brand marks. OpenCode's mark is black/white, so pick the one
// that shows on the current appearance.
function iconFor(id) {
  if (id === "antigravity") return "icons/antigravity.svg";
  if (id !== "opencode") return `mods/${MOD}/icons/${id}.svg`;
  return `mods/${MOD}/icons/opencode-${settings().dark === false ? "black" : "white"}.svg`;
}

function brandIcon(id) {
  return div()
    .size(14)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .child(image(iconFor(id)).size(13).flex_none());
}

// A limit's 4 px bar: track in `border`, fill in its level color, and a 1 px
// foreground tick showing how much of the window's time has passed.
function limitBar(t, l, now, fixed = null) {
  const fill = Math.min(100, Math.max(0, l.percent));
  const tick = elapsedPart(l, now);
  const base = div().relative().h(4).rounded(2).bg(t.border);
  const sized = fixed == null ? base.flex_1().min_w(24) : base.w(fixed).flex_none();
  return sized
    .child(div().absolute().left(0).top(0).h(4).rounded(2).w(`${fill}%`).bg(colorFor(t, l.percent)))
    .when(tick != null, (el) =>
      el.child(div().absolute().top(-2).left(`${Math.round(tick * 100)}%`).w(1).h(8).bg(t.foreground).opacity(0.75)),
    );
}

function resetText(l, now) {
  if (!l) return "";
  return l.resetsAt != null ? left(l.resetsAt - now) : l.limited ? "limit hit" : "—";
}

function limitName(l) {
  if (l.long) return l.long;
  if (l.label === "5h") return "5-hour";
  if (l.label === "7d") return "Weekly";
  if (l.label === "30d") return "Monthly";
  if (l.label === "Opus") return "Weekly · Opus";
  if (l.label === "Sonnet") return "Weekly · Sonnet";
  if (l.label === "$") return "Spend limit";
  return l.label;
}

function limitRow(t, l, now) {
  return h_flex()
    .h(24)
    .px(6)
    .gap(ROW_GAP)
    .items_center()
    .text_size(12)
    .child(div().w(ROW_LABEL_W).flex_none().truncate().text_color(t.muted).child(limitName(l)))
    .child(limitBar(t, l, now))
    .child(div().w(PCT_W).flex_none().flex().justify_end().pr(3).text_color(colorFor(t, l.percent)).child(`${l.percent}%`))
    .child(div().w(TIME_W).flex_none().flex().justify_end().text_size(11).text_color(t.dim).child(resetText(l, now)));
}

function chevron(t, open) {
  return div()
    .w(CHEV_W)
    .flex_none()
    .flex()
    .justify_center()
    .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(9).flex_none().text_color(t.dim));
}

function surface(t) {
  return props()?.bg && t[props().bg] ? t[props().bg] : t.chrome;
}

function refreshButton(t, refreshing, cooldown, onRefresh) {
  const can = !refreshing && cooldown <= 0;
  const icon = svg(`mods/provider-usage/icons/refresh.svg`)
    .size(12)
    .flex_none()
    .text_color(t.dim)
    .when(can, (el) => el.hover((s) => s.text_color(t.foreground)))
    .when(refreshing, (el) => el.spin(900));
  return div()
    .id("usage-refresh")
    .w(18)
    .h(16)
    .mt(-8)
    .flex_none()
    .bg(surface(t))
    .flex()
    .items_center()
    .justify_center()
    .opacity(can ? 1 : refreshing ? 0.9 : 0.45)
    .when(can, (el) => el.cursor_pointer().on_click((_e, cx) => onRefresh(cx)))
    .tooltip(refreshing ? "Refreshing usage…" : cooldown > 0 ? `Refresh available in ${cooldown}s` : "Refresh usage")
    .child(icon);
}

function planTag(t, plan) {
  if (!plan) return null;
  return div()
    .flex_shrink_0()
    .px(3)
    .py(1)
    .rounded(4)
    .bg(t.raised)
    .text_size(9.5)
    .text_color(t.accent)
    .child(String(plan));
}

function identity(t, id, d, open) {
  return h_flex().w(ID_W).flex_none().gap(3).items_center().overflow_hidden()
    .child(brandIcon(id))
    .child(div().min_w(0).truncate().text_size(13.5).text_color(t.foreground).child(NAMES[id] ?? id))
    .when(Boolean(d?.plan), (el) => el.child(planTag(t, d.plan)));
}

function providerRow(t, id, d, now, open, onToggle) {
  const limits = (d?.limits ?? []).map((l) => live(l, now));
  const top = limits.find((l) => l.label === "5h") ?? limits[0] ?? null;
  const color = top ? colorFor(t, top.percent) : d?.error ? t.ansi1 : t.dim;
  const row = h_flex()
    .id(`usage-${id}`)
    .h(28)
    .px(6)
    .gap(GAP)
    .items_center()
    .text_size(12.5)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => onToggle(id, cx))
    .child(identity(t, id, d, open));

  if (open) {
    return row
      .child(div().flex_1())
      .child(chevron(t, true));
  }

  return row
    .child(div().flex_1())
    .when(Boolean(top), (el) =>
      el
        .child(div().flex_none().text_size(12.5).text_color(color).child(`${top.percent}%`))
        .child(div().w(TIME_W).flex_none().flex().justify_end().text_size(11).text_color(t.dim).child(resetText(top, now))),
    )
    .when(!top, (el) =>
      el
        .child(div().flex_none().text_color(color).child(d?.error ? (d.short ?? "!") : "—"))
        .child(div().w(TIME_W).flex_none()),
    )
    .child(chevron(t, false));
}

function providerItem(t, id, d, now, open, onToggle, first) {
  const limits = (d?.limits ?? []).map((l) => live(l, now));
  return v_flex()
    .flex_none()
    .when(!first, (el) => el.border_t(1).border_color(t.border))
    .child(providerRow(t, id, d, now, open, onToggle))
    .when(open, (el) =>
      el
        .children(limits.map((l) => limitRow(t, l, now)))
        .when(Boolean(d?.error) || Boolean(d?.note) || Boolean(d?.info), (e) =>
          e.child(v_flex().px(6).pb(4).children(detail(t, d, now))),
        ),
    );
}

export function pane(t, active, data, now, expanded, onToggle, collapsed = false, onRefresh = null, refreshing = false, cooldown = 0) {
  const inset = collapsed ? 0 : 10;
  const slot = onRefresh ? 18 : 0;
  const radius = Math.max(0, Number(props()?.radius ?? 0) || 0);
  const rounded = radius > 0;
  const items = active.map((id, i) => providerItem(t, id, data[id], now, expanded.has(id), onToggle, i === 0));
  return v_flex()
    .size_full()
    .min_h(0)
    .pt(8)
    .text_size(12.5)
    .child(
      v_flex()
        .relative()
        .flex_1()
        .min_h(0)
        .bg(surface(t))
        .when(rounded, (el) => el.rounded(radius))
        .when(!rounded, (el) => el.border_l(1).border_r(1).border_b(1))
        .border_color(t.border)
        .when(rounded, (el) => el.child(
          div().absolute().top(0).left(0).right(0).bottom(0).rounded(radius).border_1().border_color(t.border),
        ))
        .child(
          h_flex().h(1).flex_none().items_start()
            .child(div().w(inset + slot).h(1).flex_none().when(!rounded, (el) => el.bg(t.border)))
            .child(div().flex_1().h(1).when(!rounded, (el) => el.bg(t.border)))
            .child(
              div()
                .h(16).mt(-8).px(6).bg(t.accent)
                .text_size(11).font_semibold().text_color(t.accent_foreground)
                .child(collapsed ? "U" : "Usage"),
            )
            .child(div().flex_1().h(1).when(!rounded, (el) => el.bg(t.border)))
            .when(Boolean(onRefresh), (el) => el.child(refreshButton(t, refreshing, cooldown, onRefresh)))
            .child(div().w(inset).h(1).flex_none().when(!rounded, (el) => el.bg(t.border))),
        )
        .child(div().h(16).flex_none())
        .child(
          v_flex().flex_1().min_h(0).justify_center()
            .child(
              v_flex().id("usage-list").flex_none().max_h_full().overflow_y_scrollbar().overflow_x_hidden()
                .children(items.length ? items : [div().px(10).py(4).text_size(11.5).text_color(t.dim).child("No agent is running in space")]),
            ),
        ),
    );
}
