// Commands as a top-bar button and the menu popup it opens. The layout block
// copy draws the split control; the overlay copy is the popup menu. Both are
// this view, told apart by props().overlay.

import { View } from "gpui-kit";
import { props } from "herdr";
import { closeBar, initBar, renderBar } from "./ui/bar.js";
import { closeMenu, initMenu, renderMenu } from "./ui/menu.js";

export default class TmuxCommands extends View {
  init(_props, cx) {
    this.menu = Boolean(props()?.overlay);
    if (this.menu) initMenu(this, cx);
    else initBar(this, cx);
  }

  render(cx) {
    return this.menu ? renderMenu(this, cx) : renderBar(this, cx);
  }

  close() {
    if (this.menu) closeMenu(this);
    else closeBar(this);
  }
}
