# Spaces picker

`Ctrl+Space` then `s` opens a compact two-column picker: spaces on the left with a random jump letter each, and the tabs of the hovered or selected space on the right, with agent status and program. Press a space's letter to switch to it at once; arrows move, Enter switches, clicking a tab goes straight there. Worktrees sit under their main checkout with a branch icon, like the spaces sidebar.

![Spaces picker](preview.png)

## What you see

A centred popup, 780×420, 56 px below the top edge (`mods/spaces-picker/mod.json`, `frame: "none"` so the mod draws its own 12 px radius and 1 px `t.border`): `p(16)`, `gap(10)`, `t.popover` background, 13 px text.

- **Header**, 15 px semibold `Switch spaces`, with an `Esc` chip (6×2 padding, 5 radius, 11 px `t.dim`) on the right.
- **Two bordered columns**, 332 px high, 12 px apart, each `p(8)`, `rounded(9)`, 1 px `t.border`, 294 px scroll area:
  - **Left**, 300 px wide: heading `Spaces · n` (11 px semibold `t.dim`). Each row is 34 px (`mx(2)`, `px(9)`, `gap(9)`, `rounded(7)`): jump chip, avatar, name, and the machine name when the space is on another machine. The selected row is `t.hover`, a hovered one `t.raised`.
    - **Jump chip**: 20×20, `rounded(5)`, 1 px `t.accent` border, the letter in 11.5 px semibold `t.accent`. For worktrees the whole row indents 30 px extra (`pl(39)`), the chip comes with it, and a 13 px `mods/workspace-chrome/branch.svg` in `t.dim` replaces the avatar.
    - **Avatar**: 18×18, `rounded(5)`, initial in 10.5 px bold white, background from `shared("space.colors")` (same rule as the sidebar: `PROJECT_COLORS` `ansi6 ansi3 ansi4 ansi5 ansi2 ansi1`, a stored `#rrggbb` allowed; `~` uses `t.dim`).
    - **Name**: 12.5 px, semibold while it is the shown space. Machine: 10.5 px `t.dim`.
  - **Right**, the remaining width: heading `Tabs` (11 px semibold `t.dim`). Each tab row is 30 px (`px(9)`, `gap(8)`, `rounded(6)`): status glyph, 12 px name (semibold when it is that space's shown tab; `t.raised` background), an optional `settled` tag, and the programs of the tab's agents joined with ` · ` (10.5 px `t.dim`).
    - Status glyphs, as in cmd+p: spinner `mods/workspace-chrome/spinner.svg` 12 px in `t.working`; `○` idle; `●` done; `●` in `t.blocked`; `·` when no agent.
- **Footer**, 11 px `t.dim`: `↑↓ move · Enter switch space · press a space's letter to jump · hover shows tabs · click a tab to open it`.

## How it behaves

- **Letters**: every space gets one random unused character, lowercase `a`–`z` first, then `A`–`Z` (52 max; beyond that a space gets none and is still reachable with ↑↓/Enter). Case-sensitive, chord-proof (Ctrl/Alt/Cmd presses never jump). The map lives at module scope (`HINTS`) so it survives closing/reopening the picker for the session; a space that disappears gives its letter back, and only a mod reload reshuffles.
- **Keyboard**: ↑/↓ wrap over the display order; Enter switches to the selection (`space.select {id}`); a letter switches immediately to that space; Escape closes. The root owns the keyboard from init (`track_focus` + `focus()`), so no click is needed.
- **Hover** previews a space's tabs in the right column without moving the selection; leaving restores the selected space. Clicking a space switches to it; clicking a tab closes the picker and runs `tab.select {id}`.
- **Worktrees**: on open the mod reads each space's git once (`exec`): `rev-parse --show-toplevel` and `rev-parse --git-common-dir` with `cwd` = the space's first live terminal folder (else its folder) and `on` = the space's machine. `linked` is when the common dir is not `<top>/.git`; the common dir is the repo key. Rows are reordered like the sidebar: walk spaces in order, skip linked worktrees, and after the first space of a repo emit its worktrees as indented sub-rows (only when that main space is present; otherwise they stay normal rows).
- Selection starts on the shown space; it is clamped when rows change. The left list scrolls to keep the selection in view.
- **First frame is final**: worktree facts are cached in memory for the session. On a cold read (first open after a space was added, moved or the mod reloaded) the panel stays fully transparent until every space has its answer, then appears in one frame already nested — never flat-then-reordered. Reopening is instant.

## Built from

- `mods/spaces-picker/mod.json`: `{ "place": "none", "title": "Spaces picker", "overlay": { "kind": "popup", "at": "top", "offset": 56, "width": 780, "height": 420 } }`.
- `mods/spaces-picker/main.js`:
  - `herdr`: `agents`, `exec`, `panes`, `spaces`, `run`, `theme`, `props`, `closeOverlay`, `shared`, `setShared`; `gpui-kit`: `View`, `div`, `svg`; `gpui-base`: `v_flex`, `h_flex`, `ScrollHandle`.
  - Commands: `space.select {id}`, `tab.select {id}`.
  - Data: `spaces()` (`name`, `active`, `machine`, `tabs[]`), `TabInfo` (`name`, `status`, `active`, `settled`), `agents()` (`tab`, `program.name`); `shared("space.colors")` is written with `setShared` on first sight, exactly like the shipped `picker`/`spaces` mods so avatars agree everywhere.
  - Shipped art: `mods/workspace-chrome/spinner.svg`, `mods/workspace-chrome/branch.svg` (and no other assets).
- Opened with `mod.open:spaces-picker`; in this dotfiles setup the tmux-prefix panel binds it to `s` (`Ctrl+Space`, `s`). No `keys.json` of its own.

## Watch out

- The popup has a fixed 780×420 size; a longer space list scrolls inside its 294 px area, but a narrower window clips the panel.
- **Worktree nesting is asynchronous underneath**, but hidden: a cold read keeps the panel invisible until done, so there is no visible reorder. Remote spaces need `exec(on)` to succeed; failures leave that space flat.
- The 52-letter ceiling is real: past it rows have no chip. Letters are session-stable, not permanent — a mod reload reshuffles them.
- The right column follows hover preferentially; if hover feels sticky, the pointer is still over a row.
- `.when(p.active)` styling marks the *shown space*, not the highlighted row; both can differ while hovering.
- `shared("space.colors")` is shared with Herdr's own mods: don't rename the keys or the avatars diverge.

## Done when

- `herdr-app check mods/spaces-picker` passes.
- `Ctrl+Space`, `s` opens it with the branch panel focused; typing a letter switches spaces without clicking.
- ↑↓ moves the highlight and the right column follows; Enter switches; Escape closes.
- A worktree appears indented with the branch icon and its letter to the left of that icon, under its main space.
- Hovering another space previews its tabs; clicking one of those tabs opens it.
- Reopening the picker shows the same letters (until a mod reload).
