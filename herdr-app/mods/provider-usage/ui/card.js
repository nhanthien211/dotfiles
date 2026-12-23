// Error/note/info lines shown under an expanded Usage row when the provider
// has something to explain (missing data, setup note, etc).

import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export function detail(t, d, now) {
  return v_flex()
    .gap(2)
    .when(Boolean(d?.error), (el) => el.child(div().text_size(10).text_color(t.ansi1).child(d.error)))
    .when(Boolean(d?.note), (el) => el.child(div().text_size(10).text_color(t.dim).child(d.note)))
    .when(Boolean(d?.info), (el) => el.child(div().text_size(10).text_color(t.dim).child(d.info)));
}
