# Herdr mods: layout and interaction conventions

This is the repo's own guide for the personal Herdr mods in `herdr-app/mods/`.
It is deliberately **not** symlinked into `~/.config/herdr-app/` and is separate
from the app's generated `AGENTS.md`. The app manual and the generated
`gpui-kit.d.ts` / `herdr.d.ts` are still the source of truth for the API; this
file records the house style these mods already follow, so a new mod does not
have to rediscover it.

When a mod needs a new pattern, copy the closest existing mod before inventing
one. The pickers, bars and sidebar are the reference.

Cross-platform is a hard requirement, not a later pass: every mod must work on
macOS and Windows, with Linux best-effort where the tool has a CLI. The detailed
rules are in **Cross-platform is required** below.

## Mod inventory and surfaces

| Mod | Surface | Position / size |
|---|---|---|
| `spaces-picker` | Telescope dialog, two panes: `Spaces`, `Tabs` | centered dialog, `820 × 0.7` |
| `layout-picker` | Telescope dialog: search + `Results` left, `Preview` right | centered dialog, `820 × 0.7` |
| `theme-picker` | Telescope dialog: search + `Results` left, `Preview` right | centered dialog, `820 × 0.7` |
| `open-with` | Telescope dialog: search + tool list | centered dialog, `560 × 0.55` |
| `worktree-flow` | Form / wizard dialog | centered dialog, `720 × 560` |
| `theme-editor` | Form dialog: color fields + name/base/preview | centered dialog, `720 × 560` |
| `tmux-prefix` | Which-key panel, one telescope pane | half-width popup, `frame: "none"`, centered, 100 px above the bottom |
| `provider-usage` | Usage pane in the sidebar + detail card | pane fills its sidebar block (`bg` prop, default `chrome`); card is a popup, `340` wide, height `150–560` |
| `tmux-bar` | Top bar: tabs | full width, height comes from the layout |
| `tmux-new-brand` | Traffic-light/brand row for `tmux-new` | top of the sidebar: Herdr logo + name, sidebar toggle; height comes from the layout |
| `tmux-new-bar` | Top-bar card: tabs for `tmux-new` | compact left-aligned, animated accent selection; resizes `lights-gap` when the sidebar hides/collapses |
| `chat-switch` | Top-bar card: Timeline ↔ CLI switch | tmux-new right block; self-sizes to 0 when no supported agent |
| `tmux-spaces` | Spaces sidebar, above `tmux-agents` | full width; optional `insetTop` and `bg` props |
| `tmux-agents` | Agents sidebar, between spaces and usage | full width; optional `bg` prop |
| `tmux-commands` | Run command button/menu | top-bar block in `tmux-new`; optional `alignBottom` |

The pickers are the default. A new list-of-things mod should look like
`layout-picker` / `theme-picker` first, and like `open-with` when it is a single
column. `worktree-flow` is the form/wizard exception. `provider-usage` is the
top-bar/detail-card exception.

Each mod is a folder like this:

```
mods/<name>/
  main.js        the view
  mod.json       title, first placement, overlay size
  RECIPE.md      how the mod is built, for a future rebuild
  preview.png    one screenshot of the real thing
  jsconfig.json  written by Herdr; commit it
  gpui-kit.d.ts  written by Herdr; ignored by git
```

Keep the `RECIPE.md` and `preview.png` in step with the code. `preview.png` is a
crop of a real `herdr-app shot`, not a mockup.

## The picker shell

A picker is a centered dialog made of telescope panes. The app draws the dialog
frame and dims the window; the mod draws only the panes inside it.

### `mod.json`

```json
{
  "place": "none",
  "title": "Thing picker",
  "overlay": { "kind": "dialog", "width": 820, "height": 0.7 }
}
```

- `place: "none"` unless the layout owns the surface.
- `title` is the human name, sentence case: `Spaces picker`, `Layouts`,
  `Themes`, `Open with`.
- Pickers use `kind: "dialog"`. Dialogs center themselves; never position them
  with `at`.
- Use a **fraction** for picker height: `0.7` for two-pane pickers, `0.55` for a
  compact single-column picker.
- Use fixed `px` only when the content is fixed, as in `worktree-flow`
  (`720 × 560`).
- A transient menu may use `kind: "popup"` with `width` 220–380 and a fixed or
  content height. A which-key panel may use a half-window popup (`width: 0.5`),
  centered and 100 px above the bottom; see **Transient panels**. Use
  `frame: "none"` only when the mod draws its own chrome, as `tmux-prefix`
  does.

### Canonical root

```js
v_flex()
  .id("<mod>")
  .size_full()
  .p(10)
  .bg(t.popover)
  .text_size(13)
  .track_focus(this.handle)
  .on_key_down((e, cx) => this.key(e, cx))
  .child(
    v_flex().flex_1().min_h(0).gap(12)
      .child(this.pane(t, "<Title>", search, 48))
      .child(this.pane(t, "<Results>", results)),
  );
```

- One root, `size_full()`.
- `p(10)` and `bg(t.popover)` are the picker frame.
- Body spacing is `gap(12)` for stacked search/results; `gap(8)` is used when
  panes sit side by side (`spaces-picker`).
- No separate header row, title bar, eyebrow, footer or hint line. The pane
  badge is the title.

### The telescope pane

Copy this helper rather than recreating the frame:

```js
pane(t, title, body, height = null) {
  return v_flex()
    .min_h(0)
    .border_l(1).border_r(1).border_b(1)
    .border_color(t.border)
    .when(height != null, (el) => el.h(height))
    .when(height == null, (el) => el.flex_1())
    .child(
      h_flex().h(1).flex_none().items_start()
        .child(div().flex_1().h(1).bg(t.border))
        .child(
          div().h(16).mt(-8).px(6).rounded(3).bg(t.accent)
            .text_size(11).font_semibold().text_color(t.accent_foreground)
            .child(title),
        )
        .child(div().flex_1().h(1).bg(t.border)),
    )
    .child(div().h(8).flex_none())
    .child(body);
}
```

- Pane title is short and noun-like: `Spaces`, `Tabs`, `Layouts`, `Results`,
  `Preview`, `Open with`, `Tools`.
- The badge straddles the top border: `h(16)`, `mt(-8)`, `px(6)`, `rounded(3)`,
  `bg(t.accent)`, `text_size(11)`, semibold, `t.accent_foreground`.
- An 8 px spacer goes below the title, then the body.
- The search pane is fixed at `48`; the results pane is `flex_1()`.

### Search

The search row is part of the first pane, not a header:

```js
const search = h_flex()
  .h(32)
  .flex_none()
  .px(8)
  .gap(6)
  .items_center()
  .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
  .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground));
```

- Create the state with `InputState.new({})`; do **not** add a placeholder by
  default. `open-with` deliberately has an empty search field.
- Focus it in `init` and nudge it once with
  `cx.timer.after(100, () => this.input.focus())`.
- `input.on("change", ...)` updates the query, resets the selection and calls
  `cx.notify()`.
- A picker with selectable, named rows gets a search bar. `spaces-picker` is
  the deliberate exception: its plain letters are jump keys, not a filter.

### Results list

- `v_flex().flex_1().min_h(0).px(4).overflow_y_scrollbar()`.
- Attach a `ScrollHandle` with `track_scroll` when selection can move; call
  `scroll_to_item` with the child index, including group headings.
- Empty state: `px(9)`, `py(4)` or `py(6)`, `text_size(12)`, `t.dim`; errors
  use `t.blocked`.
- Group headings, when used: `px(9)`, `pt(6)`, `pb(2)`, `text_size(10.5)`,
  semibold, `t.dim`.

Rows:

```js
h_flex()
  .id(`<mod>-${item.id}`)
  .h(34)
  .flex_none()
  .mx(2)
  .px(9)
  .gap(9)
  .rounded(7)
  .items_center()
  .cursor_pointer()
  .when(selected, (el) => el.bg(t.selected))
  .hover((el) => el.bg(t.hover))
  .on_hover((hovered, cx) => {
    if (hovered && enabled && this.at !== i) {
      this.at = i;
      cx.notify();
    }
  })
  .when(enabled, (el) => el.on_click(() => this.open(item)))
  .child(icon)
  .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(item.name));
```

- Exactly one primary label per row. **No decorative subtitle or hint column**:
  no `split`, `folder`, `new window`, `local only`, branch or "last used" text.
  Row metadata that is real data is fine (a machine name, a layout file name,
  the agents in a tab).
- Disabled rows are `t.dim` and do not take the click; do not add a hint just
  to explain them.
- Row icons are 20 px boxes: an 18 px picture, a 15 px tinted SVG, or an 18 px
  rounded tile (`rounded(5)`) with the first letter. A white letter on a
  colored tile is the only normal hardcoded text color.
- Headings, separators and row density stay the same across pickers.

### Keyboard and mouse

- `Esc` closes; `Up`/`Down` wrap and skip disabled rows; `Enter` activates the
  selected row.
- Call `cx.stop_propagation()` for keys the picker handles.
- With a search field, do not bind plain `1`–`9` jump keys: they would type into
  the query.
- Hovering an enabled row moves the selection; clicking activates it.
- Keep the focus handle on the root and the text cursor in the search field.

### No header, no footer

This is a rule, not a preference:

- No row above the search titled "Pick something".
- No `Esc` chip, no "↑↓ move · Enter open · Esc close" footer, no branding.
- No footer actions in a picker; the result of `Enter`/click is the action.
- The only title is the pane badge.
- Loading, empty and error text belongs inside the results pane.
- **This applies to every mod-drawn panel, not only pickers.** A
  `frame: "none"` popup (`tmux-prefix`) uses the same telescope pane: title
  badge on the top border, content in the body, and no separate title row or
  key-usage note. Do not give a transient panel its own layout.

`worktree-flow` is the form/wizard exception: it needs step navigation and
confirmation, so it has a title and a bottom action row. Do not copy that into a
picker. `provider-usage` keeps a legacy close/refresh line in its detail card;
new cards should avoid it unless the action cannot live inline.

## Other surfaces

### Top bars

- Full width, `size_full()`, `bg(t.background)`, text around 11.8–13 px.
- The bar is a layout block, not an overlay.
- Controls in a draggable bar stop their own left/right press with
  `cx.stop_propagation()`.
- No footer, no hint row. Tabs are the content (`tmux-bar`).

### Sidebars

- Full height, `bg(t.chrome)`, `size_full()`, `min_h(0)`.
- The tmux sidebar panes (`tmux-spaces`, `tmux-agents`, `provider-usage`) take
  an optional `bg` prop (default `chrome`; `tmux-new` passes `background`) and
  paint it on the inner bordered pane, keeping the top padding above borders
  transparent so the surrounding canvas/gap shows rather than a colour strip.
- Small dim heading (around 11.5 px) is allowed when it names the list.
- Rows are the content; no footer hints, chips or activity bar. `tmux-agents`
  deliberately has none.
- Use `overflow_y_scrollbar().mode("always")` for lists that must feel stable.

### Transient panels

- `tmux-prefix` is the reference for a mod-drawn transient panel: one telescope
  pane, a short `Actions` badge on the top border, and the content columns.
- It is half the window wide, centered, and sits 100 px above the bottom. The
  visible pane is capped (`max_w(1040)`); a wide screen keeps generous side
  padding. The root has only top padding for the badge.
- No separate title row, no status line, no header note, no footer note, no
  key-usage hint line. If a key needs an explanation, it belongs in the mod's
  recipe, not the panel.
- Group keys by relation — `Spaces`, `Tabs`, `Panes`, `Tools` — in that order.
  Center the column headings, keep them icon-free, and sort each group's rows
  by key alphabetically. Put a small chevron between the key and the label and
  use 12.5 px row text.
- Keep whole groups together. Only drop to fewer columns when the window is too
  narrow for four readable columns; stack whole groups rather than splitting
  one.
- Keep the measured placement (`on_size_change` then reopen, centered and
  100 px above the bottom) for a `frame: "none"` popup. Do not bind a window
  action in this panel.

### Popup detail cards

- `p(12)`, `gap(6)`, `text_size(12)`, scrollable if the content can grow.
- A small dim caption is allowed; keep actions inline with the content.
- Size by content where possible; `provider-usage` computes
  `popupHeight()` and clamps to `150–560`.

### Forms and wizards

Copy `worktree-flow`:

- Fixed dialog `720 × 560`.
- Body is `flex_1().min_h(0)`.
- Step actions live at the bottom of the body, not in a decorative footer.
- A top title and `Esc` are acceptable here because the user is committing an
  action, not picking a row.
- Inputs use `TextareaState`/`InputState` + `Input`; no runtime `setTimeout`.

## Visual language

- Use `theme()` names only: `popover`, `background`, `chrome`, `surface`,
  `raised`, `hover`, `selected`, `border`, `input`, `foreground`, `muted`,
  `dim`, `accent`, `accent_foreground`, `solid`, `solid_foreground`,
  `selection`, status colors and `ansi0..15`.
- No hardcoded hex except the white letter on a colored avatar/tile. If a color
  must be literal, explain why.
- Type scale in pickers:
  - root `13`
  - search input `12.5`
  - row `12.5`
  - pane badge `11`
  - group heading `10.5`
  - empty state `12`
  - small meta `10–10.8`
- Spacing in pickers:
  - root `p(10)`
  - pane gap `gap(8)` side by side, `gap(12)` stacked
  - search `h(32)`, `px(8)`, `gap(6)`
  - search pane `h(48)`
  - row `h(34)`, `mx(2)`, `px(9)`, `gap(9)`, `rounded(7)`
  - list `px(4)`
- The same selection states everywhere: `t.selected` for the chosen row,
  `t.hover` for the pointer.

## Cross-platform is required

Every mod must work on **macOS and Windows**; Linux should work where the tool
has a CLI. Do not write a macOS-only implementation and call it done.

- Read the platform from `window()?.platform` (`"macos"`, `"windows"`,
  `"linux"`); `window()` is null during `herdr-app check`, so use `?.` and a
  safe default.
- Never make `/Applications` or `open -a` the only path.
- Detection and launch should be split by platform:
  - macOS: app bundles under `/Applications`, `~/Applications`,
    `/Applications/Setapp`, `~/Applications/JetBrains Toolbox`,
    `/System/Applications/Utilities`; launch with `open -a` (or `open` for a
    folder/open).
  - Windows: CLIs with PowerShell `Get-Command -CommandType Application`;
    GUI apps from Start Menu `.lnk` targets; launch with `Start-Process`.
    `.cmd` / `.bat` launchers go through `cmd.exe /c`. Explorer is
    `explorer.exe <folder>`; Windows Terminal is `wt -d <folder>`.
  - Linux: PATH tools and `xdg-open`/detached CLIs.
- Keep a catalog-style table per mod: app bundle names, Windows Start Menu
  names, CLI names, and platform restrictions. `open-with` is the reference.
- Handle both separators. Shorten the home folder only when the next character
  is `/` or `\`. Do not assume POSIX paths or `/` joining.
- Pass arguments as arrays, not shell strings. On Windows, quote PowerShell
  values with doubled single quotes and quote command-line arguments that
  contain spaces before `Start-Process` joins them.
- macOS app icons are optional; always provide a letter-tile/SVG fallback so
  Windows and Linux look intentional.
- Use `exec(..., { on: space.machine })` for remote spaces, but remember a
  remote folder may be a POSIX path even when the local app is on Windows.
- Verify on the platform you can. If a platform path is written but not run,
  say so in the handoff.

## Async, commands and state

- `herdr-app check` runs `init` for real: guard detection, `exec`, icon writes
  and other side effects with `if (checking()) return;`.
- Use `cx.spawn` for async work and `cx.timer.after/every` for timers. No
  `setTimeout` / `setInterval`; never keep a `cx` for later.
- `close()` should close its overlay with `closeOverlay(props().overlay)` when
  there is one.
- Shared state keys are `<mod>.<thing>`: `open-with.found`,
  `open-with.recent`, `space.colors`, `agents.sort`. Persist only what another
  open needs; do not store live data.
- Use `run(command, args)` with required arguments. A mod never waits for a
  dialog from Herdr.
- Write mod assets under `data/<mod>/`; icons and generated files are not
  committed. Do not write outside the app home.

## New-mod checklist

Before a mod is done:

1. `herdr-app check <mod>` passes, and every other mod you touched passes.
2. `herdr-app status` reports `errors: []` with the mod open.
3. `herdr-app shot` was inspected for spacing, title badges, selection and
   empty states.
4. The picker has one root, telescope panes, a pane-badge title, a 32 px search
   row, a scrollable row list, and **no header, footer, subtitle or hint line**.
5. The overlay uses the right surface: dialog `820 × 0.7`,
   single-column dialog `560 × 0.55`, form `720 × 560`, or a transient popup
   with an explicit width and position.
6. macOS and Windows paths were both considered; platform detection and launch
   are not macOS-only.
7. No new colors outside `theme()`, and no new spacing/type values unless the
   existing scale genuinely does not fit.
8. If the mod ships a `RECIPE.md` / `preview.png`, update both.
9. The repo's `link.sh` is the only linking step; never edit the generated
   `~/.config/herdr-app/AGENTS.md` or the `.d.ts` files.
