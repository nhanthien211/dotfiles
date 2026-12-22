// The tmux layout's top bar: only the shown space's tabs, centred in the bar
// like tmux's `status-justify absolute-centre` window list. A tab follows its
// program the way Herdr's own tab bar does (the program's icon and name, and an
// agent's live title while it runs); a name the person set with tab.rename
// stays. An agent's spinner leads the name, and a blocked or done agent's dot
// follows it. Click a tab to switch, right-click for the tab menu. The bar is a
// window-drag region, so tab presses stop propagation.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, theme, openOverlay, props, settings, layout, shared } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The usage block's live width, reported by provider-usage's on_size_change.
// layout() carries the file's px here, not a resize, so shared state is the
// reliable source; the layout node is the fallback.
const usageWidth = () => {
  const sharedWidth = shared("tmux.usageWidth");
  if (typeof sharedWidth === "number" && sharedWidth >= 0) return sharedWidth;
  const fallback = find(layout(), "usage")?.size?.px ?? (Number(props()?.reserveLeft ?? 0) || 0);
  return Math.max(0, fallback);
};

// A control in the draggable bar: the press is its own, not the window's.
function own(el) {
  return el
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (_e, cx) => cx.stop_propagation());
}

// Same as Herdr's own tab bar (sheet-tabs/tabs): drops a status glyph, keeps a
// leading bracket or quote.
const clean = (s) =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title; a name the person gave (`tab.rename`, `tab.new {name}`) stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its
  // status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test(
    (lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""),
  );
  const telling =
    live &&
    live !== lead.terminal &&
    live !== prog &&
    !path &&
    !live.includes("@") &&
    live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class TmuxBar extends View {
  init(_props, _cx) {
    this.width = 0;
    this.tabsNeeded = 0;
  }

  // The tab group is the priority: shrink the usage block until the centred
  // tabs fit (the group needs the usage width on both sides of the window's
  // centre), and only then let the tab labels themselves shrink.
  fit(cx) {
    if (!this.width || !this.tabsNeeded) return;
    const usage = usageWidth();
    const requested = Math.max(0, Number(props()?.reserveLeft ?? 0) || 0);
    const cap = requested || usage;
    const windowWidth = this.width + usage;
    const target = Math.max(0, Math.min(cap, (windowWidth - this.tabsNeeded) / 2));
    if (Math.abs(target - usage) > 1) run("layout.resize", { id: "usage", px: Math.round(target) });
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    if (!space) return div();

    // The pane that speaks for a tab: an agent first (its live title is the
    // useful one), else whichever pane is first. Same choice as Herdr's tabs.
    const allPanes = panes();
    const leadFor = (tab) =>
      allPanes.find((p) => p.tab === tab.id && p.program?.agent) ??
      allPanes.find((p) => p.tab === tab.id);

    // The natural width the tab strip needs: 8 px a character at 13 px, the
    // item's 20 px of margins and padding, its icon, its status mark, and 1 px
    // dividers. The extra 8 px is a safety margin so the estimate never
    // truncates a label.
    this.tabsNeeded = 8 + space.tabs.reduce((sum, c, i) => {
      const lead = leadFor(c);
      const name = label(c, lead);
      const icon = lead?.program?.icon ? 20 : 0;
      const mark = c.status === "working" ? 20 : c.status === "blocked" || c.status === "done" ? 12 : 0;
      // The name is capped at 170 px (about 21 characters at 8 px), like
      // Herdr's own tab bar, so a long agent title never swallows the strip.
      const chars = Math.min([...String(name)].length, 21);
      return sum + chars * 8 + 20 + icon + mark + (i ? 1 : 0);
    }, 0);

    const item = (c) => {
      const lead = leadFor(c);
      const program = lead?.program;
      const name = label(c, lead);
      // Tint a one-color program icon with the tab's own text color, so it
      // follows this bar's theme (accent_foreground on the active accent tab,
      // foreground otherwise). A picture icon keeps its colors and just dims
      // a little on inactive tabs.
      const ink = c.active ? t.accent_foreground : t.foreground;
      const icon = program?.icon
        ? program.tint
          ? svg(program.icon).size(13).flex_none().text_color(ink)
          : image(program.icon).size(13).flex_none().opacity(c.active ? 1 : 0.75)
        : null;
      // The spinner goes before the label, like tmux's activity flag, so a busy
      // tab is visible at a glance; the dot for blocked/done stays after it.
      const spinner =
        c.status === "working"
          ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)
          : null;
      const dot =
        c.status === "blocked" || c.status === "done"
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
        .when(Boolean(icon), (el) => el.child(icon))
        .when(Boolean(spinner), (el) => el.child(spinner))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(Boolean(dot), (el) => el.child(dot));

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

    // Room kept on the left for a right-hand usage block, so the tab group
    // stays centred on the whole window. Clamp it so a narrow bar still shows
    // tabs (this.mod measures itself; sizes are window px at the app's zoom).
    const zoom = Number(settings().zoom ?? 1) || 1;
    // Reserve the usage block's real width, so the tab group stays centred on the
    // whole window even as that block shrinks.
    const reserve = usageWidth();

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
          this.fit(cx);
        })
        .child(div().w(reserve).flex_none())
        .child(div().flex_1().min_w(0))
        .child(h_flex().flex_shrink(1).min_w(0).h_full().items_center()
          .on_size_change((_size, cx) => this.fit(cx))
          .children(items))
        .child(div().flex_1().min_w(0))
    );
  }
}
