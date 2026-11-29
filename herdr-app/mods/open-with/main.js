// Open with: pick a tool and open the current space's folder there. The folder
// can be a worktree checkout; the focused terminal's live folder wins, then the
// space's folder. A telescope-style dialog puts the search bar above the tools
// found on this computer. Opened from the tmux prefix (Ctrl+Space, then o) or
// `herdr-app do mod.open --name open-with`.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import {
  appHome,
  checking,
  closeOverlay,
  exec,
  focused,
  home,
  notify,
  panes,
  props,
  run,
  setShared,
  shared,
  spaces,
  theme,
  window as win,
} from "herdr";

const MOD = "open-with";
const FOUND = `${MOD}.found`;
const RECENT = `${MOD}.recent`;
const ICONS = `data/${MOD}/icons`;

// The CLI inside a macOS VS Code-family app, for opening another machine's folder.
const VSC = "Contents/Resources/app/bin/";

// Catalog order is the order shown before anything was used. This is a fixed
// list of tools the mod knows how to open a folder with; the list you see is
// that catalog filtered by what is actually installed. `group` decides where a
// tool sits; `tui` opens in a split instead of a window; `family` says how a
// folder on another machine opens; `system` is always offered on its platform.
// `macApp` are app bundles, `winApp` are Start Menu shortcut names (a `*` is
// allowed), and `cli` is looked up on PATH on every platform.
const TOOLS = [
  { id: "vscode", name: "VS Code", group: "editor", macApp: ["Visual Studio Code.app"], winApp: ["Visual Studio Code"], cli: ["code"], family: "vscode", bin: VSC + "code" },
  { id: "cursor", name: "Cursor", group: "editor", macApp: ["Cursor.app"], winApp: ["Cursor"], cli: ["cursor"], family: "vscode", bin: VSC + "cursor" },
  { id: "zed", name: "Zed", group: "editor", macApp: ["Zed.app", "Zed Preview.app"], winApp: ["Zed"], cli: ["zed", "zeditor"], family: "zed", bin: "Contents/MacOS/cli" },
  { id: "webstorm", name: "WebStorm", group: "editor", macApp: ["WebStorm.app"], winApp: ["WebStorm*"], cli: ["webstorm"] },
  { id: "intellij", name: "IntelliJ IDEA", group: "editor", macApp: ["IntelliJ IDEA.app", "IntelliJ IDEA Ultimate.app", "IntelliJ IDEA CE.app"], winApp: ["IntelliJ IDEA*"], cli: ["idea"] },
  { id: "datagrip", name: "DataGrip", group: "editor", macApp: ["DataGrip.app"], winApp: ["DataGrip*"], cli: ["datagrip"] },
  { id: "rider", name: "Rider", group: "editor", macApp: ["Rider.app"], winApp: ["Rider*"], cli: ["rider"] },
  { id: "android-studio", name: "Android Studio", group: "editor", macApp: ["Android Studio.app"], winApp: ["Android Studio"], cli: ["studio", "studio64"] },
  { id: "xcode", name: "Xcode", group: "editor", macApp: ["Xcode.app"], platforms: ["macos"] },
  { id: "sublime", name: "Sublime Text", group: "editor", macApp: ["Sublime Text.app"], winApp: ["Sublime Text"], cli: ["subl"] },
  { id: "pycharm", name: "PyCharm", group: "editor", macApp: ["PyCharm.app", "PyCharm Professional Edition.app", "PyCharm CE.app"], winApp: ["PyCharm*"], cli: ["pycharm"] },
  { id: "goland", name: "GoLand", group: "editor", macApp: ["GoLand.app"], winApp: ["GoLand*"], cli: ["goland"] },
  { id: "phpstorm", name: "PhpStorm", group: "editor", macApp: ["PhpStorm.app"], winApp: ["PhpStorm*"], cli: ["phpstorm"] },
  { id: "clion", name: "CLion", group: "editor", macApp: ["CLion.app"], winApp: ["CLion*"], cli: ["clion"] },
  { id: "rubymine", name: "RubyMine", group: "editor", macApp: ["RubyMine.app"], winApp: ["RubyMine*"], cli: ["rubymine"] },
  { id: "nvim", name: "Neovim", group: "terminal", cli: ["nvim"], tui: true, icon: "icons/nvim.svg" },
  { id: "hx", name: "Helix", group: "terminal", cli: ["hx", "helix"], tui: true, icon: "icons/hx.svg" },
  { id: "finder", name: "Finder", group: "app", kind: "finder", system: true, platforms: ["macos"], icon: "mods/workspace-chrome/folder.svg" },
  { id: "explorer", name: "Explorer", group: "app", kind: "explorer", system: true, platforms: ["windows"], icon: "mods/workspace-chrome/folder.svg" },
  { id: "iterm", name: "iTerm", group: "app", kind: "app", macApp: ["iTerm.app"], platforms: ["macos"] },
  { id: "wezterm", name: "WezTerm", group: "app", kind: "wezterm", macApp: ["WezTerm.app"], winApp: ["WezTerm"], cli: ["wezterm"] },
  { id: "terminal", name: "Terminal", group: "app", kind: "app", macApp: ["Terminal.app"], platforms: ["macos"] },
  { id: "windows-terminal", name: "Windows Terminal", group: "app", kind: "wt", cli: ["wt"], platforms: ["windows"] },
];

const GROUPS = [
  ["editor", "Editors"],
  ["terminal", "Terminal"],
  ["app", "Apps"],
];

const TILE_TONES = ["ansi4", "ansi6", "ansi5", "ansi3", "ansi2", "ansi1"];

// One shell pass: prints app<TAB>name<TAB>path or cli<TAB>name<TAB>path per hit.
const DETECT = `
for a in "$@"; do
  case "$a" in
    app:*) n=\${a#app:}
      for d in /Applications "$HOME/Applications" /Applications/Setapp "$HOME/Applications/JetBrains Toolbox" /System/Applications/Utilities; do
        if [ -d "$d/$n" ]; then printf 'app\\t%s\\t%s\\n' "$n" "$d/$n"; break; fi
      done;;
    cli:*) n=\${a#cli:}
      p=$(command -v "$n" 2>/dev/null) && case "$p" in /*) printf 'cli\\t%s\\t%s\\n' "$n" "$p";; esac;;
  esac
done`;

// App icons: once per tool, a 64 px PNG from the app's .icns under data/open-with/icons.
const ICON = `
out=$1; shift; mkdir -p "$out"
while [ $# -gt 1 ]; do
  id=$1; app=$2; shift 2
  [ -f "$out/$id.png" ] && continue
  f=$(plutil -extract CFBundleIconFile raw "$app/Contents/Info.plist" 2>/dev/null) || continue
  case "$f" in *.icns) ;; *) f="$f.icns";; esac
  [ -f "$app/Contents/Resources/$f" ] && sips -s format png -Z 64 "$app/Contents/Resources/$f" --out "$out/$id.png" >/dev/null 2>&1
done
exit 0`;

// PowerShell single-quoted literal: apostrophes double.
function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

// One Windows command line argument, quoted only when it needs it. Start-Process
// joins the ArgumentList array with spaces, so spaces must be quoted here.
function winArg(value) {
  const text = String(value);
  if (!/[\s"]/.test(text)) return text;
  const body = text.replace(/"/g, '\\"') + (/\\$/.test(text) ? "\\" : "");
  return `"${body}"`;
}

// Detect CLIs on PATH and GUI apps by their Start Menu shortcuts. A shortcut's
// target is the exe to start with the folder as its argument.
function windowsDetect(apps, clis) {
  const list = (values) => values.map(psQuote).join(", ");
  return `
$ErrorActionPreference = "SilentlyContinue"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
$OutputEncoding = [Console]::OutputEncoding
$apps = @(${list(apps)})
$clis = @(${list(clis)})
$dirs = @("$env:ProgramData/Microsoft/Windows/Start Menu/Programs", "$env:APPDATA/Microsoft/Windows/Start Menu/Programs")
foreach ($n in $clis) {
  $c = Get-Command $n -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) {
    $p = $c.Path
    if (-not $p) { $p = $c.Source }
    if ($p) { Write-Output (("cli", $n, $p) -join [char]9) }
  }
}
$wsh = New-Object -ComObject WScript.Shell
$links = Get-ChildItem -Path $dirs -Recurse -Filter *.lnk -ErrorAction SilentlyContinue
foreach ($n in $apps) {
  $s = $links | Where-Object { $_.BaseName -like $n } | Select-Object -First 1
  if ($s) {
    $t = $wsh.CreateShortcut($s.FullName).TargetPath
    if ($t) { Write-Output (("app", $n, $t) -join [char]9) }
  }
}
`;
}

// Launch on Windows without keeping a console around. .cmd/.bat files go
// through cmd.exe so Start-Process can run them.
function winStart(program, args) {
  const script = /\.(cmd|bat)$/i.test(program)
    ? `Start-Process -FilePath 'cmd.exe' -ArgumentList @(${["/c", program, ...args].map(winArg).map(psQuote).join(", ")}) -WindowStyle Hidden -ErrorAction Stop`
    : `Start-Process -FilePath ${psQuote(program)} -ArgumentList @(${args.map(winArg).map(psQuote).join(", ")}) -ErrorAction Stop`;
  return exec("powershell", ["-NoProfile", "-Command", script]);
}

// Where the folder comes from: the focused terminal's live folder (so a
// worktree checkout wins), else the shown space's folder.
function resolveTarget() {
  const given = props() ?? {};
  const f = focused();
  const space = spaces().find((s) => s.id === f?.space) ?? spaces().find((s) => s.active);
  const pane = panes().find((p) => p.focused);
  const folder = given.folder ?? f?.cwd ?? pane?.cwd ?? space?.folder ?? home();
  return {
    folder,
    machine: given.machine ?? space?.machine ?? null,
  };
}

function shorten(folder) {
  const h = home().replace(/[\\/]+$/, "");
  if (folder === h) return "~";
  if (folder.startsWith(h) && ["/", "\\"].includes(folder[h.length])) return "~" + folder.slice(h.length);
  return folder;
}

function cachedFound(platform) {
  const saved = shared(FOUND);
  if (!saved || typeof saved !== "object") return null;
  const found = { ...saved };
  if (platform === "macos") found.finder = found.finder ?? {};
  if (platform === "windows") found.explorer = found.explorer ?? {};
  return found;
}

// Start a GUI CLI detached, so quitting Herdr does not close the editor.
function detach(program, args) {
  return exec("sh", [
    "-c",
    'if command -v setsid >/dev/null 2>&1; then setsid -f "$@" >/dev/null 2>&1; else nohup "$@" >/dev/null 2>&1 & fi',
    "sh",
    program,
    ...args,
  ]);
}

function checkResult(result, tool) {
  if (result && result.code !== 0) {
    throw new Error((result.stderr || result.stdout || `${tool.name} exited ${result.code}`).trim());
  }
}

export default class OpenWith extends View {
  init(_props, cx) {
    this.platform = win()?.platform ?? "macos";
    this.target = resolveTarget();
    this.found = cachedFound(this.platform);
    this.looking = false;
    this.error = "";
    this.icons = {};
    this.query = "";
    this.at = 0;
    this.revealed = null;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({});
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      this.revealed = null;
      cx.notify();
    });
    // `herdr-app check` runs init for real: no exec or file writes there.
    if (checking()) {
      this.found = this.found ?? {};
      return;
    }
    this.input.focus();
    cx.timer.after(100, () => this.input.focus());
    this.detect(cx);
  }

  detect(cx) {
    if (this.looking) return;
    this.looking = true;
    this.error = "";
    cx.spawn(async (cx) => {
      try {
        this.found = await this.findTools();
        setShared(FOUND, this.found);
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
      this.looking = false;
      cx.notify();
      if (this.found) await this.loadIcons();
      cx.notify();
    });
  }

  // Ask the platform once which apps and CLIs exist here.
  async findTools() {
    const tools = TOOLS.filter((tool) => !tool.platforms || tool.platforms.includes(this.platform));
    return this.platform === "windows" ? this.findWindows(tools) : this.findUnix(tools);
  }

  // macOS and Linux: one shell pass for app bundles (macOS) and PATH commands.
  async findUnix(tools) {
    const args = tools.flatMap((tool) => [
      ...(this.platform === "macos" ? (tool.macApp ?? []).map((name) => `app:${name}`) : []),
      ...(tool.cli ?? []).map((name) => `cli:${name}`),
    ]);
    const result = await exec("sh", ["-c", DETECT, "sh", ...args]);
    const hits = result.stdout.split("\n").filter(Boolean).map((line) => line.split("\t"));
    const found = {};
    for (const tool of tools) {
      if (tool.system) {
        found[tool.id] = {};
        continue;
      }
      const app = hits.find(([kind, name]) => kind === "app" && tool.macApp?.includes(name));
      const cli = hits.find(([kind, name]) => kind === "cli" && tool.cli?.includes(name));
      if (app || cli) found[tool.id] = { app: app?.[2], cli: cli?.[2] };
    }
    return found;
  }

  // Windows: Get-Command for CLIs, Start Menu shortcuts for GUI apps.
  async findWindows(tools) {
    const apps = tools.flatMap((tool) => tool.winApp ?? []);
    const clis = tools.flatMap((tool) => tool.cli ?? []);
    const result = await exec("powershell", ["-NoProfile", "-Command", windowsDetect(apps, clis)]);
    const hits = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => line.split("\t"));
    const found = {};
    for (const tool of tools) {
      if (tool.system) {
        found[tool.id] = {};
        continue;
      }
      const app = hits.find(([kind, name]) => kind === "app" && tool.winApp?.includes(name));
      const cli = hits.find(([kind, name]) => kind === "cli" && tool.cli?.includes(name));
      if (app || cli) found[tool.id] = { app: app?.[2], cli: cli?.[2] };
    }
    return found;
  }

  // Native app pictures for the rows. The script skips icons made earlier.
  async loadIcons() {
    if (this.platform !== "macos" || !this.found) return;
    const pairs = Object.entries(this.found).flatMap(([id, how]) => (how?.app ? [id, how.app] : []));
    if (!pairs.length) return;
    const dir = `${appHome().replace(/\/+$/, "")}/${ICONS}`;
    try {
      await exec("sh", ["-c", ICON, "sh", dir, ...pairs]);
      const ids = Object.keys(this.found);
      const listed = await exec("sh", [
        "-c",
        'out="$1"; shift; for id in "$@"; do [ -f "$out/$id.png" ] && printf "%s\\n" "$id"; done; true',
        "sh",
        dir,
        ...ids,
      ]);
      this.icons = Object.fromEntries(
        listed.stdout.split("\n").filter(Boolean).map((id) => [id, `${ICONS}/${id}.png`]),
      );
    } catch {
      // No icons is fine; the letter tile is the fallback.
    }
  }

  close() {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  // Every installed tool, last used first inside each group.
  tools() {
    if (!this.found) return [];
    const recent = Array.isArray(shared(RECENT)) ? shared(RECENT) : [];
    const rank = (tool) => {
      const i = recent.indexOf(tool.id);
      return i < 0 ? 1000 + TOOLS.indexOf(tool) : i;
    };
    return GROUPS.flatMap(([group]) =>
      TOOLS.filter((tool) => tool.group === group && this.found[tool.id]
        && (!tool.platforms || tool.platforms.includes(this.platform)))
        .slice()
        .sort((a, b) => rank(a) - rank(b)),
    );
  }

  filtered() {
    const q = this.query.trim().toLowerCase();
    return q ? this.tools().filter((tool) => `${tool.name} ${tool.id}`.toLowerCase().includes(q)) : this.tools();
  }

  canOpen(tool) {
    if (!tool || !this.found?.[tool.id]) return false;
    if (!this.target.machine) return true;
    return Boolean(tool.tui) || tool.family === "vscode" || tool.family === "zed";
  }

  emptyText() {
    if (this.looking && !this.tools().length) return "Looking for tools…";
    if (this.error) return `Could not look for tools: ${this.error}`;
    if (this.query.trim()) return "No matching tool";
    return "No tool found on this computer";
  }

  open(tool) {
    if (!tool || !this.canOpen(tool)) return;
    const target = this.target;
    const how = this.found[tool.id] ?? {};
    this.close();
    setShared(RECENT, [tool.id, ...(Array.isArray(shared(RECENT)) ? shared(RECENT) : []).filter((id) => id !== tool.id)].slice(0, 12));
    if (tool.tui) {
      const cli = target.machine ? tool.cli[0] : (how.cli ?? tool.cli[0]);
      run("terminal.open", { argv: [cli, "."], folder: target.folder, place: "right" });
      return;
    }
    this.launch(tool, how, target).catch((error) => {
      notify({
        title: `Could not open ${tool.name}`,
        body: String(error?.message ?? error).slice(0, 300),
        level: "error",
      });
    });
  }

  async launch(tool, how, target) {
    const { folder, machine } = target;
    if (tool.kind === "finder" || tool.kind === "explorer") {
      if (machine) throw new Error(`${tool.name} opens folders on this computer only.`);
      if (this.platform === "windows") checkResult(await winStart("explorer.exe", [folder]), tool);
      else checkResult(await exec("open", [folder]), tool);
      return;
    }
    if (tool.kind === "wt") {
      if (machine) throw new Error("Windows Terminal opens folders on this computer only.");
      checkResult(await winStart(how.cli ?? "wt.exe", ["-d", folder]), tool);
      return;
    }
    if (tool.kind === "wezterm") {
      if (machine) throw new Error("WezTerm opens folders on this computer only.");
      if (this.platform === "windows") {
        checkResult(await winStart(how.cli ?? how.app ?? "wezterm.exe", ["start", "--cwd", folder]), tool);
      } else if (this.platform === "macos" && how.app) {
        checkResult(await exec("open", ["-n", "-a", how.app, "--args", "start", "--cwd", folder]), tool);
      } else {
        checkResult(await detach(how.cli ?? "wezterm", ["start", "--cwd", folder]), tool);
      }
      return;
    }
    if (machine) {
      if (tool.family !== "vscode" && tool.family !== "zed") {
        throw new Error(`${tool.name} opens folders on this computer only.`);
      }
      const cli = how.cli ?? (how.app && tool.bin ? `${how.app}/${tool.bin}` : null);
      if (!cli) throw new Error(`${tool.name} has no command line to open a folder on ${machine}.`);
      const args = tool.family === "zed"
        ? [`ssh://${machine}${folder.startsWith("/") ? "" : "/"}${folder}`]
        : ["--remote", `ssh-remote+${machine}`, folder];
      if (this.platform === "windows") checkResult(await winStart(cli, args), tool);
      else checkResult(await detach(cli, args), tool);
      return;
    }
    if (this.platform === "windows") {
      const file = how.app ?? how.cli;
      if (!file) throw new Error(`${tool.name} is not installed.`);
      checkResult(await winStart(file, [folder]), tool);
      return;
    }
    if (how.app) {
      checkResult(await exec("open", ["-a", how.app, folder]), tool);
      return;
    }
    if (how.cli) {
      checkResult(await detach(how.cli, [folder]), tool);
      return;
    }
    throw new Error(`${tool.name} is not installed.`);
  }

  move(delta, cx) {
    const list = this.filtered();
    if (!list.length) return;
    let at = this.at;
    for (let step = 0; step < list.length; step++) {
      at = (at + delta + list.length) % list.length;
      if (this.canOpen(list[at])) break;
    }
    this.at = at;
    cx.notify();
  }

  key(e, cx) {
    if (e.key === "escape") return this.close();
    if (e.key === "down") this.move(1, cx);
    else if (e.key === "up") this.move(-1, cx);
    else if (e.key === "enter") {
      const tool = this.filtered()[this.at];
      if (tool) this.open(tool);
    } else {
      return;
    }
    cx.stop_propagation();
  }

  // Telescope-style pane: side and bottom borders, a filled title badge in a gap
  // in the top border. `height` fixes a pane (the search box); otherwise it
  // shares the dialog's height.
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
          .child(div().h(16).mt(-8).px(6).rounded(3).bg(t.accent).text_size(11).font_semibold().text_color(t.accent_foreground).child(title))
          .child(div().flex_1().h(1).bg(t.border)),
      )
      .child(div().h(8).flex_none())
      .child(body);
  }

  icon(t, tool, i) {
    const picture = this.icons[tool.id];
    if (picture) return div().size(20).flex_none().child(image(picture).size(18));
    if (tool.icon) {
      return div().size(20).flex_none().flex().items_center().justify_center()
        .child(svg(tool.icon).size(15).text_color(t.foreground));
    }
    return div().size(18).flex_none().rounded(5).bg(t[TILE_TONES[i % TILE_TONES.length]] ?? t.accent)
      .flex().items_center().justify_center()
      .text_size(10.5).font_bold().text_color("#ffffff")
      .child([...tool.name][0]?.toUpperCase() ?? "?");
  }

  row(t, tool, i) {
    const selected = i === this.at;
    const ok = this.canOpen(tool);
    return h_flex()
      .id(`ow-${tool.id}`)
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
        if (hovered && ok && this.at !== i) {
          this.at = i;
          cx.notify();
        }
      })
      .when(ok, (el) => el.on_click(() => this.open(tool)))
      .child(this.icon(t, tool, i))
      .child(
        div().flex_1().min_w(0).truncate().text_size(12.5)
          .text_color(ok ? t.foreground : t.dim)
          .child(tool.name),
      );
  }

  // Headings at the start of a group, and the tool rows with their index in the
  // filtered list (the scroll handle counts headings as children too).
  entries(list) {
    const out = [];
    let i = 0;
    for (const [group, label] of GROUPS) {
      const rows = list.filter((tool) => tool.group === group);
      if (!rows.length) continue;
      out.push({ heading: label });
      for (const tool of rows) out.push({ tool, i: i++ });
    }
    return out;
  }

  render() {
    const t = theme();
    const list = this.filtered();
    if (!list.length) {
      this.at = 0;
    } else {
      if (this.at >= list.length) this.at = list.length - 1;
      if (!this.canOpen(list[this.at])) {
        const first = list.findIndex((tool) => this.canOpen(tool));
        if (first >= 0) this.at = first;
      }
    }

    const entries = this.entries(list);
    const childAt = entries.findIndex((entry) => entry.tool && entry.i === this.at);
    if (this.at !== this.revealed) {
      this.revealed = this.at;
      if (childAt >= 0) this.scroll.scroll_to_item(childAt);
    }

    const target = this.target;
    const where = target.machine ? `${target.machine}: ${target.folder}` : shorten(target.folder);

    const search = h_flex()
      .h(32)
      .flex_none()
      .px(8)
      .gap(6)
      .items_center()
      .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground));

    const folder = h_flex()
      .flex_none()
      .h(26)
      .px(9)
      .gap(6)
      .items_center()
      .child(svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(10.8).text_color(t.dim).child(where));

    const results = v_flex()
      .flex_1()
      .min_h(0)
      .gap(2)
      .child(folder)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .px(4)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .children(
            entries.length
              ? entries.map((entry) =>
                  entry.heading
                    ? div().px(9).pt(6).pb(2).text_size(10.5).font_semibold().text_color(t.dim).child(entry.heading)
                    : this.row(t, entry.tool, entry.i),
                )
              : [div().px(9).py(6).text_size(12).text_color(this.error ? t.blocked : t.dim).child(this.emptyText())],
          ),
      );

    return v_flex()
      .id("open-with")
      .size_full()
      .p(10)
      .bg(t.popover)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(
        v_flex().flex_1().min_h(0).gap(12)
          .child(this.pane(t, "Open with", search, 48))
          .child(this.pane(t, "Tools", results)),
      );
  }
}
