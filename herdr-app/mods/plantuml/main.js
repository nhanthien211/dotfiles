// plantuml — a small standalone viewer pane for .puml files.
// It renders with the local `plantuml` CLI or a local plantuml.jar (no
// downloads), using a white-background, light, monochrome PlantUML theme.
// Open with pane.split/tab.new {mod:"plantuml", props:{file:"/abs/a.puml"}},
// from the palette ("Open PlantUML file"), or a .puml link in Chat.
// Adapted in spirit from herdr-md's file-viewer pane; independent of Chat.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  appHome, checking, exec, home, nextCommand, pickFiles, props, readTextFile, shared, theme,
  window as appWindow,
} from "herdr";
import * as fs from "fs/promises";

const MOD = "plantuml";
const CACHE = "data/plantuml/cache";

function baseName(p) {
  return String(p ?? "").replace(/\\/g, "/").split("/").pop() || "";
}
function dirName(p) {
  const s = String(p ?? "").replace(/\\/g, "/");
  const i = s.lastIndexOf("/");
  return i > 0 ? s.slice(0, i) : i === 0 ? "/" : ".";
}
function fnv(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
function withLightTheme(source) {
  const src = String(source ?? "").replace(/^\s*!theme\b.*$/gm, "");
  const prelude = [
    "skinparam backgroundColor #FFFFFF",
    "skinparam shadowing false",
    "skinparam monochrome true",
    "skinparam defaultFontName sans-serif",
    "skinparam defaultFontColor #24292F",
  ].join("\n");
  if (/@startuml/.test(src)) return src.replace(/(@startuml[^\n]*\n?)/, `$1${prelude}\n`);
  return `@startuml\n${prelude}\n${src}\n@enduml\n`;
}
function svgSize(svg) {
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { w: Math.round(vb[2]), h: Math.round(vb[3]) };
  const w = /width="([\d.]+)(?:px)?"/.exec(svg);
  const h = /height="([\d.]+)(?:px)?"/.exec(svg);
  return { w: Math.max(1, Math.round(w ? parseFloat(w[1]) : 600)), h: Math.max(1, Math.round(h ? parseFloat(h[1]) : 320)) };
}
function shorten(p) {
  const h = appHome();
  const s = String(p ?? "").replace(h, "~/.config/herdr-app");
  return s.length > 64 ? "…" + s.slice(-63) : s;
}
function monoFont() {
  const s = theme() ?? {};
  return "monospace";
}

function toolButton(id, label, tip, onClick, t, primary = false) {
  return h_flex().id(id).h(24).px(8).gap(5).items_center().rounded(6).cursor_pointer().text_size(11.5)
    .bg(primary ? t.accent : t.surface).border(1).border_color(primary ? t.accent : t.border)
    .text_color(primary ? t.accent_foreground : t.muted)
    .hover((s) => primary ? s.opacity(0.88) : s.bg(t.hover).text_color(t.foreground))
    .tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation?.(); onClick(cx); })
    .child(label);
}

export default class PlantumlViewer extends View {
  init(_props, cx) {
    this.isCheck = checking();
    this.handle = cx.focus_handle();
    this.file = props()?.file ?? null;
    this.raw = null;
    this.source = "";
    this.diag = null;
    this.error = null;
    this.loading = false;
    this.showSource = false;
    this.width = 0;
    this.height = 0;
    this.flashMsg = null;
    this.gen = 0;
    this.busy = false;
    if (this.isCheck) return;
    this.refreshSoon = false;
    this.load(cx);
    cx.timer.every(1500, (cx2) => this.poll(cx2));
    cx.timer.every(700, (cx2) => { if (this.imageSettleUntil > Date.now()) cx2.notify(); });
    if (!this.file && props()?.pick) cx.timer.after(120, (cx2) => this.openFile(cx2));
    cx.spawn(async (cx2) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "open") {
          const req = shared(`${MOD}.open`);
          if (req?.file) {
            this.file = req.file;
            this.raw = null;
            this.diag = null;
            this.error = null;
            this.load(cx2);
            cx2.notify();
          }
        }
      }
    });
    cx.timer.after(80, (cx2) => { try { this.handle.focus(); } catch {} });
  }

  notify(cx) { cx?.notify?.(); }

  flash(text, cx) {
    this.flashMsg = text;
    cx?.notify?.();
    cx?.timer?.after?.(3500, (cx2) => {
      if (this.flashMsg === text) { this.flashMsg = null; cx2?.notify?.(); }
    });
  }

  refreshImagesSoon(_cx) {
    this.imageSettleUntil = Date.now() + 10000;
  }

  async jars() {
    const candidates = [
      `${appHome().replace(/\\/g, "/")}/data/chat/render/plantuml.jar`,
      `${appHome().replace(/\\/g, "/")}/data/${MOD}/plantuml.jar`,
      "/opt/homebrew/share/plantuml/plantuml.jar",
      "/usr/local/share/plantuml/plantuml.jar",
    ];
    for (const p of candidates) {
      try { if (await fs.exists(p)) return p; } catch {}
    }
    return null;
  }

  async convertPng(svgPath, pngPath, w, h) {
    const pw = Math.max(1, Math.round(w * 2));
    const ph = Math.max(1, Math.round(h * 2));
    const attempts = [
      ["rsvg-convert", ["-b", "#ffffff", "-w", String(pw), "-h", String(ph), "-o", pngPath, svgPath]],
      ["magick", ["-background", "white", "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
      ["convert", ["-background", "white", "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
    ];
    for (const [cmd, args] of attempts) {
      try {
        await exec(cmd, args, { timeout: 15000 });
        try { if (await fs.exists(pngPath)) return true; } catch {}
      } catch {}
    }
    return false;
  }

  load(cx) {
    if (this.isCheck || !this.file) { cx?.notify?.(); return; }
    const gen = ++this.gen;
    this.loading = true;
    this.error = null;
    cx?.notify?.();
    cx.spawn(async (cx2) => {
      try {
        const raw = await readTextFile(this.file);
        if (gen !== this.gen) return;
        if (raw == null) throw new Error(`File not found: ${this.file}`);
        if (raw === this.raw && this.diag) { this.loading = false; cx2.notify(); return; }
        this.raw = raw;
        this.source = raw;
        const themed = withLightTheme(raw);
        const key = fnv(themed);
        const dir = `${appHome().replace(/\\/g, "/")}/${CACHE}`;
        await fs.mkdir(dir, { recursive: true });
        const pumlPath = `${dir}/${key}.puml`;
        const svgPath = `${dir}/${key}.svg`;
        const pngPath = `${dir}/${key}.png`;
        await fs.writeFile(pumlPath, themed);
        const jar = await this.jars();
        let res;
        if (jar) {
          res = await exec("java", ["-jar", jar, "-tsvg", "-charset", "UTF-8", pumlPath], { timeout: 30000 });
        } else {
          try {
            res = await exec("plantuml", ["-tsvg", "-charset", "UTF-8", pumlPath], { timeout: 30000 });
          } catch (e) {
            throw new Error("PlantUML needs plantuml on PATH or plantuml.jar in data/chat/render/ or data/plantuml/");
          }
        }
        if (gen !== this.gen) return;
        if (res.code !== 0 || !(await fs.exists(svgPath))) {
          throw new Error(((res.stderr || res.stdout || "PlantUML failed").trim()).slice(0, 300));
        }
        const svg = await fs.readFile(svgPath, "utf8");
        const size = svgSize(svg);
        await this.convertPng(svgPath, pngPath, size.w, size.h);
        const hasPng = await fs.exists(pngPath);
        const rel = hasPng ? `${CACHE}/${key}.png` : `${CACHE}/${key}.svg`;
        if (gen !== this.gen) return;
        this.diag = { path: rel, absSvg: svgPath, absPng: hasPng ? pngPath : null, w: size.w, h: size.h, kind: "plantuml" };
        this.error = null;
      } catch (e) {
        if (gen !== this.gen) return;
        this.error = String(e?.message ?? e).slice(0, 500);
        this.diag = null;
      }
      if (gen !== this.gen) return;
      this.loading = false;
      cx2.notify();
      this.refreshImagesSoon(cx2);
    });
  }

  poll(cx) {
    if (this.isCheck || !this.file || this.busy || this.loading) return;
    const f = this.file;
    this.busy = true;
    cx.spawn(async (cx2) => {
      try {
        const raw = await readTextFile(f);
        if (raw != null && raw !== this.raw) this.load(cx2);
      } catch {}
      this.busy = false;
    });
  }

  openFile(cx) {
    cx.spawn(async (cx2) => {
      try {
        const files = await pickFiles({ prompt: "Open PlantUML file", multiple: false });
        if (files?.[0]) {
          this.file = files[0];
          this.raw = null;
          this.diag = null;
          this.error = null;
          this.showSource = false;
          this.load(cx2);
        }
      } catch (e) {
        this.flash(String(e?.message ?? e), cx2);
      }
      cx2.notify();
    });
  }

  async copyFilePortable(src, dest) {
    const plat = appWindow()?.platform ?? "macos";
    if (plat === "windows") {
      const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
      const r = await exec("powershell.exe", ["-NoProfile", "-Command", `Copy-Item -LiteralPath ${q(src)} -Destination ${q(dest)} -Force`], { timeout: 20000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Copy failed").trim().slice(0, 200));
      return;
    }
    const r = await exec("cp", [src, dest], { timeout: 20000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Copy failed").trim().slice(0, 200));
  }

  async pickSavePngPath(defaultName) {
    const plat = appWindow()?.platform ?? "macos";
    const homeDir = home();
    if (plat === "windows") {
      const safe = defaultName.replace(/'/g, "''");
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.Title = 'Export diagram PNG'; $d.Filter = 'PNG image (*.png)|*.png'; $d.DefaultExt = 'png'; $d.FileName = '${safe}'; $d.OverwritePrompt = $true; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }`;
      const r = await exec("powershell.exe", ["-NoProfile", "-STA", "-Command", ps], { timeout: 180000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Save dialog failed").trim().slice(0, 200));
      return r.stdout.trim() || null;
    }
    if (plat === "linux") {
      try {
        const r = await exec("zenity", ["--file-selection", "--save", "--confirm-overwrite", "--title=Export diagram PNG", `--filename=${homeDir}/${defaultName}`], { timeout: 180000 });
        if (r.code === 0) return r.stdout.trim() || null;
        if (r.code === 1) return null;
      } catch {}
      try {
        const r = await exec("kdialog", ["--getsavefilename", `${homeDir}/${defaultName}`, "PNG image (*.png)"], { timeout: 180000 });
        if (r.code === 0) return r.stdout.trim() || null;
        if (r.code === 1) return null;
      } catch {}
      return null;
    }
    const safe = defaultName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const script = `set f to choose file name with prompt "Export diagram PNG" default name "${safe}" default location (path to home folder)\nPOSIX path of f`;
    let r;
    try {
      r = await exec("osascript", ["-e", script], { timeout: 180000 });
    } catch (e) {
      const msg = String(e?.message ?? e);
      if (/-128|cancel/i.test(msg)) return null;
      throw e;
    }
    if (r.code !== 0) {
      const err = `${r.stderr || ""}${r.stdout || ""}`.trim();
      if (/-128|cancel/i.test(err)) return null;
      throw new Error(err || "Save dialog failed");
    }
    return r.stdout.trim() || null;
  }

  exportPng(cx) {
    if (!this.diag) { this.flash("Diagram is not rendered yet", cx); return; }
    cx.spawn(async (cx2) => {
      try {
        const stem = baseName(this.file).replace(/\.(puml|plantuml)$/i, "") || "diagram";
        let dest = await this.pickSavePngPath(`${stem}.png`);
        if (!dest) return;
        dest = String(dest).trim();
        if (!/\.png$/i.test(dest)) dest += ".png";
        if (this.diag.absPng) {
          await this.copyFilePortable(this.diag.absPng, dest);
        } else {
          const w = Math.max(1, Math.round((this.diag.w || 600) * 2));
          const h = Math.max(1, Math.round((this.diag.h || 320) * 2));
          const attempts = [
            ["rsvg-convert", ["-b", "#ffffff", "-w", String(w), "-h", String(h), "-o", dest, this.diag.absSvg]],
            ["magick", ["-background", "white", "-density", "144", this.diag.absSvg, "-resize", `${w}x${h}`, "-alpha", "remove", "-alpha", "off", dest]],
            ["convert", ["-background", "white", "-density", "144", this.diag.absSvg, "-resize", `${w}x${h}`, "-alpha", "remove", "-alpha", "off", dest]],
          ];
          let ok = false;
          for (const [cmd, args] of attempts) {
            try { const r = await exec(cmd, args, { timeout: 15000 }); if (r.code === 0) { ok = true; break; } } catch {}
          }
          if (!ok) throw new Error("PNG conversion unavailable (install rsvg-convert or ImageMagick)");
        }
        this.flash(`Saved PNG to ${shorten(dest)}`, cx2);
      } catch (e) {
        this.flash(String(e?.message ?? e), cx2);
      }
      cx2.notify();
    });
  }

  render(cx) {
    const t = theme();
    if (this.isCheck) return v_flex().size_full().bg(t.background);
    const name = this.file ? baseName(this.file) : "PlantUML";
    const btn = (id, label, tip, fn, primary = false) => toolButton(id, label, tip, fn, t, primary);
    const toolbar = h_flex().id("puml-toolbar").h(36).flex_none().px(10).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(12).font_semibold().text_color(t.foreground).child("PlantUML"))
      .child(div().min_w(0).flex_1().truncate().text_size(11).text_color(t.dim).tooltip(this.file ?? "No file").child(this.file ?? "No file"))
      .child(btn("puml-toggle", this.showSource ? "Rendered" : "Source", this.showSource ? "Show rendered diagram" : "Show PlantUML source", (cx2) => { this.showSource = !this.showSource; cx2.notify(); }))
      .child(btn("puml-export", "Export PNG", "Export diagram as PNG", (cx2) => this.exportPng(cx2), true))
      .child(btn("puml-reload", "Reload", "Render the file again", (cx2) => { this.raw = null; this.diag = null; this.load(cx2); }))
      .child(btn("puml-open", "Open…", "Open another .puml file", (cx2) => this.openFile(cx2)));

    let body;
    if (!this.file) {
      body = v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(20)
        .child(div().text_size(14).text_color(t.foreground).child("No PlantUML file open"))
        .child(div().text_size(12).text_color(t.dim).child("Open a .puml file to render it here."))
        .child(btn("puml-empty-open", "Open .puml file…", "Choose a PlantUML file", (cx2) => this.openFile(cx2), true));
    } else if (this.showSource) {
      body = v_flex().id("puml-source").flex_1().min_h(0).overflow_y_scrollbar().p(14).bg(t.background)
        .child(div().font_family(monoFont()).text_size(12.5).line_height("19px").text_color(t.foreground).child(this.raw ?? ""));
    } else if (this.error) {
      body = v_flex().flex_1().min_h(0).items_center().justify_center().px(24)
        .child(v_flex().w_full().max_w(700).rounded(8).border(1).border_color(t.blocked).bg(t.surface).p(12).gap(6)
          .child(div().text_size(12.5).font_semibold().text_color(t.blocked).child("PlantUML error"))
          .child(div().text_size(12).text_color(t.foreground).child(this.error))
          .child(div().text_size(11).text_color(t.dim).child("Use Source above to inspect or edit the file.")));
    } else if (this.diag) {
      const maxW = Math.max(120, (this.width || 900) - 56);
      const maxH = Math.max(120, (this.height || 600) - 92);
      const k = Math.min(maxW / Math.max(1, this.diag.w), maxH / Math.max(1, this.diag.h), 2);
      const w = Math.max(60, Math.round(this.diag.w * k));
      const h = Math.max(40, Math.round(this.diag.h * k));
      const card = h_flex().rounded(8).border(1).border_color(t.border).bg("#ffffff").p(10)
        .child(image(this.diag.path).w(w).h(h).flex_none());
      body = v_flex().flex_1().min_h(0).w_full().overflow_y_scrollbar().items_center().justify_center().p(12).bg(t.background)
        .child(card);
    } else {
      body = v_flex().flex_1().min_h(0).items_center().justify_center().child(div().text_size(12).text_color(t.dim).child(this.loading ? "Rendering PlantUML…" : "Waiting to render…"));
    }

    const hint = h_flex().h(18).flex_none().px(10).items_center().child(
      div().min_w(0).flex_1().truncate().text_size(10.5).text_color(this.flashMsg ? t.ansi2 : t.dim).child(this.flashMsg ?? ""),
    );
    return v_flex().id("plantuml-viewer").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_size_change((s, cx2) => {
        const w = s.width, h = s.height;
        if (Math.abs(w - this.width) > 0.5 || Math.abs(h - this.height) > 0.5) {
          this.width = w;
          this.height = h;
          cx2.notify();
        }
      })
      .child(toolbar).child(body).child(hint);
  }
}
