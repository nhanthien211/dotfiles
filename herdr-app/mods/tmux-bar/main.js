// The tmux layout's top bar: only the shown space's tabs, centred in the bar
// like tmux's `status-justify absolute-centre` window list. Labels are names
// only (an unnamed tab shows its number), with a dot for an agent that is
// working, blocked or done. Click a tab to switch, right-click for the tab
// menu. The bar is a window-drag region, so tab presses stop propagation.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, run, theme, window as win, openOverlay, props, settings } from "herdr";

// A control in the draggable bar: the press is its own, not the window's.
function own(el) {
  return el
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (_e, cx) => cx.stop_propagation());
}

// Width of the macOS window buttons (traffic_lights at x 16), so tabs never
// slide under them while the bar itself stays centred.
const LIGHTS_WIDTH = 70;

export default class TmuxBar extends View {
  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    if (!space) return div();
    const w = win() ?? {};

    const item = (c) => {
      const mark =
        c.status === "working"
          ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)
          : c.status === "blocked" || c.status === "done"
            ? div().size(6).flex_none().rounded(3).bg(t[c.status])
            : null;

      const content = h_flex()
        .flex_shrink(1)
        .min_w(0)
        .mx(4)
        .px(6)
        .py(2)
        .gap(6)
        .items_center()
        .when(c.active, (el) => el.bg(t.accent).text_color(t.accent_foreground).font_bold())
        .when(!c.active, (el) => el.text_color(t.foreground).hover((s) => s.bg(t.hover)))
        .child(div().min_w(0).truncate().child(c.name))
        .when(Boolean(mark), (el) => el.child(mark));

      return own(
        h_flex()
          .id(`tmux-tab-${c.id}`)
          .flex_shrink(1)
          .min_w(0)
          .h_full()
          .items_center()
          .text_size(13)
          .cursor_pointer(),
      )
        .on_click(() => run("tab.select", { id: c.id }))
        .on_mouse_down("right", () =>
          openOverlay({
            mod: "menu",
            kind: "popup",
            width: 200,
            props: { tab: "tab", target: { id: c.id, space: space.id } },
          }),
        )
        .child(content);
    };

    const items = [];
    space.tabs.forEach((c, i) => {
      if (i) items.push(div().w(1).h(14).flex_none().bg(t.dim));
      items.push(item(c));
    });

    const lights = w.platform === "macos" && w.titlebar === "none" && !w.fullscreen;

    // Room kept on the left for a right-hand usage block, so the tab group
    // stays centred on the whole window. Clamp it so a narrow bar still shows
    // tabs (this.mod measures itself; sizes are window px at the app's zoom).
    const requested = Math.max(0, Number(props()?.reserveLeft ?? 0) || 0);
    const zoom = Number(settings().zoom ?? 1) || 1;
    const reserve = requested && this.width ? Math.max(0, Math.min(requested, this.width - 200)) : requested;

    return (
      h_flex()
        .id("tmux-bar-root")
        .size_full()
        .items_center()
        .bg(t.background)
        .on_size_change((size, cx) => {
          const width = size.width / zoom;
          if (Math.abs(width - this.width) > 0.5) {
            this.width = width;
            cx.notify();
          }
        })
        .child(div().w(reserve).flex_none())
        .child(div().flex_1().min_w(lights ? LIGHTS_WIDTH : 0))
        .child(h_flex().flex_shrink(1).min_w(0).h_full().items_center().children(items))
        .child(div().flex_1().min_w(0))
    );
  }
}
