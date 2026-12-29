// The traffic-light row at the top of the tmux-new sidebar: leave room for the
// macOS window buttons, show the app logo and name, and keep one button on the
// right that toggles the sidebar (collapsing it to the same rail tmux uses).
import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, shared, setShared, layout, window } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", {
    id: "sidebar",
    px: narrow() ? (shared("sidebar.width") ?? 247) : window()?.platform === "macos" ? 76 : 44,
  });
}

export default class TmuxNewBrand extends View {
  render() {
    const t = theme();
    const collapsed = narrow();
    const w = window();
    const mac = w?.platform === "macos" && !w?.fullscreen;
    const button = div()
      .id("sidebar-toggle")
      .size(26)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(toggleSidebar)
      .tooltip(collapsed ? "Show sidebar" : "Hide sidebar")
      .child(svg("mods/tmux-new-brand/icons/sidebar.svg").size(15).flex_none());
    return h_flex()
      .size_full()
      .pl(mac ? (collapsed ? 6 : 76) : collapsed ? 6 : 12)
      .pr(10)
      .gap(8)
      .items_center()
      .text_size(13.5)
      .when(!collapsed, (el) =>
        el.child(
          h_flex().flex_1().min_w(0).gap(8).items_center()
            .child(image("frame/welcome/herdr.png").size(20).rounded(5))
            .child(div().font_semibold().text_color(t.foreground).child("Herdr")),
        ),
      )
      .when(collapsed, (el) => el.child(div().flex_1()))
      .when(!(collapsed && mac), (el) => el.child(button));
  }
}
