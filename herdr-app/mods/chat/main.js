// chat — a native agent chat for Herdr. One mod serves both the launcher
// overlay (New chat) and a chat pane (`tab.new {mod:"chat", props:{chat,
// provider, folder}}`). It only draws state from the host and sends ops.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import {
  appHome, checking, closeOverlay, exec, focused, home, panes, pickFiles, pickFolder, props, run,
  setShared, shared, theme, window as appWindow,
} from "herdr";
import * as fs from "fs/promises";
import {
  alpha, baseName, copyText, duration, icon, isImagePath, message, mimeFor, monoFont,
  providerIcon, PROVIDER_NAMES, PROVIDERS, randomId, rank, shortenPath, shortModelName,
  spinner, uiScale,
} from "./util.js";
import { Connection, dataDir, readRegistry } from "./connection.js";
import { hideHost } from "./hostpane.js";
import { Composer, bindChatKeys, ACTIONS, COMPOSER_CONTEXTS } from "./composer.js";
import { blockEl } from "./cards.js";
import { detectProviders, resolveFolder } from "./connection.js";

const ALL_ACTIONS = [...ACTIONS, "chat_model", "chat_effort", "chat_mode", "chat_resume", "chat_new", "chat_tui"];
const BUILTINS = [
  { name: "new", description: "New chat with the same agent", builtin: true },
  { name: "session", description: "Switch chat session", builtin: true },
  { name: "model", description: "Choose the model", builtin: true },
  { name: "thinking", description: "Choose thinking level / effort", builtin: true },
  { name: "mode", description: "Choose permission mode", builtin: true },
  { name: "compact", description: "Compact the conversation", builtin: true },
  { name: "tui", description: "Open the agent's TUI on this session", builtin: true },
  { name: "clear", description: "Start a new session", builtin: true },
];

function iconBtn(id, name, tip, onClick, t, size = 24, iconSize = 14) {
  return h_flex().id(id).w(size).h(size).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
    .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation?.(); onClick(cx); })
    .child(icon(name, iconSize));
}

export default class Chat extends View {
  init(_props, cx) {
    this.isCheck = checking();
    if (this.isCheck) return;
    const p = props() ?? {};
    if (p.overlay) {
      this.launcher = true;
      this.overlay = p.overlay;
      this.providerList = [];
      this.installed = {};
      this.launchSel = 0;
      this.launchFolder = resolveFolder();
      this.loadingProviders = true;
      this.launchHandle = cx.focus_handle();
      this.flashText = null;
      const recent = shared("chat.recent") ?? {};
      if (recent.provider) this.lastProvider = recent.provider;
      if (recent.folder) this.launchFolder = recent.folder;
      cx.spawn(async (cx) => {
        try {
          this.installed = await detectProviders();
          this.providerList = PROVIDERS.filter((id) => this.installed[id]);
          if (!this.providerList.length) this.providerList = [];
          const last = this.providerList.indexOf(this.lastProvider);
          if (last >= 0) this.launchSel = last;
        } catch {}
        this.loadingProviders = false;
        this.launchHandle.focus();
        cx.notify();
      });
      cx.timer.after(100, () => this.launchHandle?.focus());
      return;
    }

    this.launcher = false;
    this.chatId = p.chat || randomId("c");
    this.provider = p.provider || "opencode";
    this.folder = p.folder || resolveFolder();
    this.session = p.session ?? null;
    this.homeDir = home();
    this.info = {
      id: this.chatId,
      provider: this.provider,
      providerName: PROVIDER_NAMES[this.provider] ?? this.provider,
      folder: this.folder,
      title: null,
      sessionId: this.session,
      model: null,
      thinking: null,
      permissionMode: null,
      capabilities: {},
      permissionModes: [],
      thinkingLevels: [],
      commands: [],
      usage: null,
      status: "starting",
      error: null,
    };
    this.blocks = [];
    this.queue = { steer: [], followUp: [] };
    this.fold = new Map();
    this.codeStates = new Map();
    this.answers = new Map();
    this.copied = null;
    this.flashText = null;
    this.menu = null;
    this.picker = null;
    this.pickerInput = InputState.new({ placeholder: "Search…" });
    this.pickerInput.on("change", (_e, cx) => {
      if (!this.picker) return;
      this.picker.query = this.pickerInput.value();
      this.picker.sel = 0;
      cx.notify();
    });
    this.projectFiles = [];
    this.loadingFiles = false;
    this.filesLoaded = false;
    this.width = 820;
    this.hovered = null;
    this.revertPending = null;
    this.ringPath = null;
    this.ringGen = false;
    this.imageRefreshPending = false;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.infoStartedAt = Date.now();
    this.composer = new Composer(cx, {
      placeholder: `Message ${PROVIDER_NAMES[this.provider] ?? this.provider}…`,
      onChange: (cx) => {
        this.updateMenu(cx);
        cx.notify();
      },
      onPaste: (cx) => this.pickAttachments(cx),
      onRemoveChip: (cx) => cx?.notify?.(),
    });
    bindChatKeys(cx);
    this.conn = new Connection({
      chat: this.chatId,
      provider: this.provider,
      folder: this.folder,
      session: this.session,
      onChange: (cx) => cx?.notify?.(),
      onSnapshot: (snap, cx) => this.onSnapshot(snap, cx),
      onPatch: (patch, cx) => this.onPatch(patch, cx),
      onStatus: (status, error, cx) => {
        if (status === "failed" || status === "reconnecting") this.connError = error;
        else this.connError = null;
        cx?.notify?.();
      },
    });
    this.conn.start(cx);
    this.composer.focus();
    cx.timer.after(250, () => this.composer.focus());
    // Put the background host terminal into this tab as a hidden pane and
    // label it, so the sidebar/tab bar show the chat's agent status.
    this.keepHostTimer = cx.timer.every(700, (cx2) => this.keepHost(cx2));
    cx.timer.after(900, (cx2) => this.keepHost(cx2));
    cx.timer.every(800, (cx2) => this.ensureRing(cx2));
    cx.timer.every(700, (cx2) => { if (this.imageSettleUntil > Date.now()) cx2.notify(); });
  }

  close(cx) {
    try {
      this.conn?.close(false);
    } catch {}
  }

  keepHost(cx) {
    if (this.isCheck || this.launcher || this.hidingHost) return;
    if (this.conn?.status !== "connected") return;
    if (this.hostHiddenFor === this.chatId) return;
    this.hidingHost = true;
    cx.spawn(async (cx2) => {
      try {
        const entry = await readRegistry(this.chatId);
        const terminal = entry?.terminal;
        if (terminal) {
          const placed = await hideHost(this.chatId, terminal);
          if (placed) this.hostHiddenFor = this.chatId;
        }
      } catch {}
      this.hidingHost = false;
      cx2.notify();
    });
  }

  refreshImagesSoon(_cx) {
    // New SVG/PNG diagrams decode asynchronously; keep repainting briefly so
    // the image appears as soon as decoding finishes without a pointer move.
    this.imageSettleUntil = Date.now() + 10000;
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
    if (plat === "windows") {
      const safe = defaultName.replace(/'/g, "''");
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.Title = 'Export diagram PNG'; $d.Filter = 'PNG image (*.png)|*.png'; $d.DefaultExt = 'png'; $d.FileName = '${safe}'; $d.OverwritePrompt = $true; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }`;
      const r = await exec("powershell.exe", ["-NoProfile", "-STA", "-Command", ps], { timeout: 180000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Save dialog failed").trim().slice(0, 200));
      return r.stdout.trim() || null;
    }
    if (plat === "linux") {
      try {
        const r = await exec("zenity", ["--file-selection", "--save", "--confirm-overwrite", "--title=Export diagram PNG", `--filename=${home()}/${defaultName}`], { timeout: 180000 });
        if (r.code === 0) return r.stdout.trim() || null;
        if (r.code === 1) return null;
      } catch {}
      try {
        const r = await exec("kdialog", ["--getsavefilename", `${home()}/${defaultName}`, "PNG image (*.png)"], { timeout: 180000 });
        if (r.code === 0) return r.stdout.trim() || null;
        if (r.code === 1) return null;
      } catch {}
      const folder = await pickFolder({ prompt: "Export diagram to folder" });
      return folder ? `${String(folder).replace(/[\\/]+$/, "")}/${defaultName}` : null;
    }
    const safe = defaultName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const script = `set f to choose file name with prompt "Export diagram PNG" default name "${safe}" default location (path to downloads folder)\nPOSIX path of f`;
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

  exportDiagramPng(diag, cx) {
    if (!diag?.path) { this.flash("Diagram is not ready to export yet", cx); return; }
    cx.spawn(async (cx2) => {
      try {
        const name = `${diag.kind || "diagram"}-diagram.png`;
        let dest = await this.pickSavePngPath(name);
        if (!dest) return;
        dest = String(dest).trim();
        if (!/\.png$/i.test(dest)) dest += ".png";
        if (/\.png$/i.test(diag.path)) {
          await this.copyFilePortable(diag.path, dest);
        } else {
          const w = Math.max(1, Math.round((diag.w || 600) * 2));
          const h = Math.max(1, Math.round((diag.h || 320) * 2));
          const attempts = [
            ["rsvg-convert", ["-b", "#ffffff", "-w", String(w), "-h", String(h), "-o", dest, diag.path]],
            ["magick", ["-background", "white", "-density", "144", diag.path, "-resize", `${w}x${h}`, "-alpha", "remove", "-alpha", "off", dest]],
            ["convert", ["-background", "white", "-density", "144", diag.path, "-resize", `${w}x${h}`, "-alpha", "remove", "-alpha", "off", dest]],
          ];
          let ok = false;
          for (const [cmd, args] of attempts) {
            try {
              const r = await exec(cmd, args, { timeout: 15000 });
              if (r.code === 0) { ok = true; break; }
            } catch {}
          }
          if (!ok) throw new Error("PNG conversion unavailable (install rsvg-convert or ImageMagick)");
        }
        this.flash(`Saved PNG to ${shortenPath(dest)}`, cx2);
      } catch (e) {
        this.flash(message(e), cx2);
      }
      cx2.notify();
    });
  }

  setHover(id, on, cx) {
    const next = on ? id : this.hovered === id ? null : this.hovered;
    if (next === this.hovered) return;
    this.hovered = next;
    cx?.notify?.();
  }

  replyQuote(text, cx) {
    const raw = String(text ?? "").trim();
    if (!raw) return;
    const lines = raw.split("\n").slice(0, 8);
    const quote = lines.map((l) => `> ${l}`).join("\n") + (raw.split("\n").length > 8 ? "\n> …" : "");
    const cur = (this.composer.value ?? "").trim();
    this.composer.set((cur ? cur + "\n\n" : "") + quote + "\n\n");
    this.composer.focus();
    cx?.notify?.();
  }

  revertTo(block, cx) {
    if (!block || typeof block.snapId !== "number") return;
    const now = Date.now();
    const pending = this.revertPending;
    if (!pending || pending.id !== block.id || now - pending.at > 3000) {
      this.revertPending = { id: block.id, at: now };
      cx?.notify?.();
      cx?.timer?.after?.(3000, (cx2) => {
        if (this.revertPending?.id === block.id) {
          this.revertPending = null;
          cx2?.notify?.();
        }
      });
      return;
    }
    this.revertPending = null;
    cx?.notify?.();
    cx.spawn(async (cx2) => {
      try {
        await this.conn.req("revert", { id: block.id });
      } catch (e) {
        this.flash(message(e), cx2);
      }
      cx2.notify();
    });
  }

  ensureRing(cx) {
    if (this.isCheck || this.launcher || this.ringGen) return;
    const t = this.lastTheme;
    if (!t) return;
    const pct = Math.max(0, Math.min(100, Math.round(Number(this.info?.usage?.percent ?? 0) || 0)));
    const color = pct >= 90 ? t.ansi1 : pct >= 70 ? t.ansi3 : t.ansi2;
    const track = t.border || t.input || t.dim;
    const text = t.foreground || t.muted;
    const sig = `${color}|${track}|${text}`.split("").reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(16);
    const rel = `data/chat/icons/ring-${pct}-${sig}.svg`;
    if (this.ringPath === rel) return;
    this.ringGen = true;
    const r = 10;
    const circ = 2 * Math.PI * r;
    const dash = (circ * pct) / 100;
    const arc = pct > 0
      ? `<circle cx="15" cy="15" r="${r}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 15 15)"/>`
      : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">` +
      `<circle cx="15" cy="15" r="${r}" fill="none" stroke="${track}" stroke-width="2.6"/>` +
      arc +
      `<text x="15" y="${pct >= 100 ? 17.4 : 18}" text-anchor="middle" font-family="sans-serif" font-size="${pct >= 100 ? 6.4 : 8}" font-weight="600" fill="${text}">${pct}%</text>` +
      `</svg>`;
    cx.spawn(async (cx2) => {
      try {
        const dir = `${appHome().replace(/\\/g, "/")}/data/chat/icons`;
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(`${dir}/ring-${pct}-${sig}.svg`, svg);
        this.ringPath = rel;
      } catch {}
      this.ringGen = false;
      cx2.notify();
      this.refreshImagesSoon(cx2);
    });
  }

  ringChip(t, pct) {
    const pctN = Math.max(0, Math.min(100, Math.round(Number(pct ?? 0) || 0)));
    const tip = this.info?.usage?.contextTokens
      ? `Context ${pctN}% · ${this.info.usage.contextTokens.toLocaleString()} tokens`
      : `Context ${pctN}%`;
    const child = this.ringPath
      ? image(this.ringPath).w(30).h(30).flex_none()
      : h_flex().w(30).h(30).flex_none().items_center().justify_center().rounded(15).border(2).border_color(pctN >= 90 ? t.ansi1 : pctN >= 70 ? t.ansi3 : t.ansi2).text_size(10).text_color(t.muted).child(`${pctN}%`);
    return h_flex().id("chat-context-ring").flex_none().w(30).h(30).items_center().justify_center().rounded(15).tooltip(tip).child(child);
  }

  // ---------------- state ----------------
  isOpen(id, def) {
    return this.fold.has(id) ? this.fold.get(id) : Boolean(def);
  }
  toggle(id, def, cx) {
    this.fold.set(id, !this.isOpen(id, def));
    if (String(id).startsWith("code:")) this.syncCode();
    cx?.notify?.();
  }
  syncCode() {}
  homeRel(path) {
    if (!path) return null;
    const p = String(path).replace(/\\/g, "/");
    const h = appHome().replace(/\\/g, "/").replace(/\/+$/, "");
    if (p === h) return "";
    if (p.startsWith(h + "/")) return p.slice(h.length + 1);
    return null;
  }
  nearBottom() {
    try {
      const off = this.scroll.offset();
      const c = this.scroll.content_size();
      const v = this.scroll.viewport_size();
      return c.height <= 0 || off.y + v.height >= c.height - 50;
    } catch {
      return true;
    }
  }
  autoScroll(cx) {
    if (!this.nearBottom()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(30);
      try {
        this.scroll.scroll_to_item(Math.max(0, this.blocks.length - 1));
      } catch {}
      cx.notify();
    });
  }
  onSnapshot(snap, cx) {
    this.info = { ...this.info, ...(snap.info ?? {}) };
    this.blocks = Array.isArray(snap.blocks) ? snap.blocks : [];
    this.queue = snap.queue ?? { steer: [], followUp: [] };
    this.pruneAnswers();
    this.syncCode();
    this.connError = null;
    this.autoScroll(cx);
    cx?.notify?.();
    this.refreshImagesSoon(cx);
  }
  onPatch(p, cx) {
    if (!p) return;
    if (p.reset) {
      this.blocks = Array.isArray(p.blocks) ? p.blocks : [];
    } else {
      for (const b of p.upsert ?? []) {
        const i = this.blocks.findIndex((x) => x.id === b.id);
        if (i >= 0) this.blocks[i] = b;
        else this.blocks.push(b);
      }
      if (p.remove?.length) {
        const gone = new Set(p.remove);
        this.blocks = this.blocks.filter((b) => !gone.has(b.id));
      }
    }
    if (p.info) this.info = { ...this.info, ...p.info };
    if (p.queue) this.queue = p.queue;
    this.pruneAnswers();
    this.syncCode();
    this.autoScroll(cx);
    cx?.notify?.();
    this.refreshImagesSoon(cx);
  }
  pruneAnswers() {
    const pending = new Set(this.blocks.filter((b) => b.kind === "question" && b.status === "pending").map((b) => b.askId));
    for (const id of [...this.answers.keys()]) if (!pending.has(id)) this.answers.delete(id);
  }
  flash(text, cx) {
    this.flashText = { text, at: Date.now() };
    cx?.notify?.();
    cx?.timer?.after?.(3500, (cx2) => {
      if (this.flashText?.text === text) {
        this.flashText = null;
        cx2?.notify?.();
      }
    });
  }

  // ---------------- composer / menus / pickers ----------------
  updateMenu(cx) {
    const value = this.composer.value ?? "";
    const slash = /^\/([^\s]*)$/.exec(value);
    if (slash) {
      const query = slash[1] ?? "";
      const seen = new Set();
      const items = [];
      for (const b of BUILTINS) {
        if (rank(b.name, query) > 0) {
          items.push(b);
          seen.add(b.name);
        }
      }
      for (const c of this.info.commands ?? []) {
        if (!c?.name || seen.has(c.name)) continue;
        if (rank(c.name, query) > 0) {
          items.push({ name: c.name, description: c.description ?? "", source: c.source ?? "command", builtin: false });
        }
      }
      items.sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin));
      this.menu = items.length ? { kind: "slash", query, items: items.slice(0, 30), sel: 0, start: 0, skillsOnly: false } : null;
      return;
    }
    const at = /(^|\s)@([^\s@]*)$/.exec(value);
    if (at) {
      this.ensureFiles(cx);
      const query = at[2] ?? "";
      const items = (this.projectFiles ?? [])
        .map((f) => ({ f, r: Math.max(rank(f, query), rank(baseName(f), query)) }))
        .filter((x) => x.r > 0)
        .sort((a, b) => b.r - a.r || a.f.length - b.f.length)
        .slice(0, 40)
        .map((x) => x.f);
      this.menu = { kind: "files", query, items, sel: 0, loading: this.loadingFiles };
      return;
    }
    this.menu = null;
  }
  ensureFiles(cx) {
    if (this.filesLoaded || this.loadingFiles) return;
    this.loadingFiles = true;
    cx.spawn(async (cx) => {
      try {
        let files = [];
        const r = await exec("git", ["ls-files"], { cwd: this.folder, timeout: 5000 }).catch(() => null);
        if (r?.code === 0) files = r.stdout.split(/\r?\n/).filter(Boolean);
        if (!files.length) {
          const r2 = await exec("sh", ["-c", "find . -maxdepth 3 -type f 2>/dev/null | sed 's#^\\./##' | head -400"], { cwd: this.folder, timeout: 4000 }).catch(() => null);
          files = r2?.stdout?.split(/\r?\n/).filter(Boolean) ?? [];
        }
        this.projectFiles = files.slice(0, 500);
      } catch {}
      this.filesLoaded = true;
      this.loadingFiles = false;
      this.updateMenu(cx);
      cx.notify();
    });
  }
  moveMenu(d, cx) {
    const m = this.menu;
    if (!m || !m.items?.length) return;
    m.sel = (m.sel + d + m.items.length) % m.items.length;
    cx.notify();
  }
  pickMenu(index, cx) {
    const m = this.menu;
    if (!m || !m.items.length) return;
    const i = index ?? m.sel;
    const item = m.items[i];
    if (!item) return;
    if (m.kind === "slash") {
      if (item.builtin) {
        this.composer.clear();
        this.menu = null;
        this.executeBuiltin(item.name, cx);
      } else {
        this.composer.set(`/${item.name} `);
        this.menu = null;
        this.composer.focus();
        cx.notify();
      }
      return;
    }
    if (m.kind === "files") {
      const v = this.composer.value ?? "";
      const next = v.replace(/(^|\s)@([^\s@]*)$/, (_all, pre) => `${pre}@${item} `);
      this.composer.set(next);
      this.menu = null;
      this.composer.focus();
      cx.notify();
    }
  }
  pickerItems(pk = this.picker) {
    if (!pk) return [];
    const list = pk.items ?? [];
    const q = String(pk.query ?? "").trim();
    if (!q) return list;
    const scored = [];
    list.forEach((it, i) => {
      const r = Math.max(rank(it.label ?? "", q), rank(it.value ?? "", q));
      if (r > 0) scored.push({ it, i, r });
    });
    scored.sort((a, b) => b.r - a.r || a.i - b.i);
    return scored.map((x) => x.it);
  }
  setPicker(pk, cx) {
    this.picker = { ...pk, query: "" };
    try { this.pickerInput?.set_value(""); } catch {}
    this.composer.blur();
    this.focusPicker(cx);
    cx?.notify?.();
  }
  focusPicker(cx) {
    try { this.pickerInput?.focus(); } catch {}
    try {
      cx?.timer?.after?.(60, () => {
        if (!this.picker) return;
        try { this.pickerInput?.focus(); } catch {}
      });
    } catch {}
  }
  pickerJustDismissed() {
    return Date.now() - (this.pickerDismissedAt ?? 0) < 300;
  }
  closePicker(cx) {
    this.picker = null;
    try { this.pickerInput?.set_value(""); } catch {}
    this.composer.focus();
    cx?.notify?.();
  }
  movePicker(d, cx) {
    const pk = this.picker;
    if (!pk) return;
    const items = this.pickerItems(pk);
    if (!items.length) return;
    const cur = Number.isInteger(pk.sel) && pk.sel >= 0 && pk.sel < items.length ? pk.sel : 0;
    pk.sel = (cur + d + items.length) % items.length;
    cx.notify();
  }
  choosePicker(cx) {
    const pk = this.picker;
    if (!pk) return;
    const items = this.pickerItems(pk);
    const item = items[pk.sel] ?? items[0];
    if (!item) return;
    this.picker = null;
    try { this.pickerInput?.set_value(""); } catch {}
    this.composer.focus();
    if (pk.kind === "resume") {
      cx.spawn(async (cx) => {
        try {
          await this.conn.req("resume", { session: item.value });
          this.blocks = [];
          this.flash(`Switched to ${item.label}`, cx);
        } catch (e) {
          this.flash(message(e), cx);
        }
        cx.notify();
      });
      return;
    }
    const kind = pk.kind === "thinking" ? "thinking" : pk.kind === "mode" ? "mode" : "model";
    cx.spawn(async (cx) => {
      try {
        await this.conn.req("config", { kind, value: item.value });
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  openModelPicker(cx) {
    if (this.pickerJustDismissed()) return;
    cx.spawn(async (cx) => {
      try {
        const d = await this.conn.req("models", {});
        const cur = this.info.model;
        const items = (d.models ?? []).map((m) => ({
          value: m.value,
          label: m.name || m.value,
          current: cur && (m.value === cur.id || m.value === `${cur.provider}/${cur.id}` || m.value.endsWith(`/${cur.id}`)),
        }));
        if (!items.length) return this.flash("No models reported by this agent", cx);
        this.setPicker({ kind: "model", title: "Model", items, sel: Math.max(0, items.findIndex((x) => x.current)) }, cx);
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  openThinkingPicker(cx) {
    if (this.pickerJustDismissed()) return;
    const levels = this.info.thinkingLevels ?? [];
    if (!levels.length) return this.flash(`${PROVIDER_NAMES[this.provider] ?? this.provider} has no thinking levels for this model`, cx);
    const items = levels.map((l) => ({ value: l, label: l, current: l === this.info.thinking }));
    this.setPicker({ kind: "thinking", title: "Variant", items, sel: Math.max(0, items.findIndex((x) => x.current)) }, cx);
  }
  openModePicker(cx) {
    if (this.pickerJustDismissed()) return;
    const modes = this.info.permissionModes ?? [];
    if (!modes.length) return this.flash(`${PROVIDER_NAMES[this.provider] ?? this.provider} has no permission modes`, cx);
    const items = modes.map((m) => ({ value: m.id, label: m.label ?? m.id, current: m.id === this.info.permissionMode }));
    this.setPicker({ kind: "mode", title: "Permission mode", items, sel: Math.max(0, items.findIndex((x) => x.current)) }, cx);
  }
  openSessions(cx) {
    if (this.pickerJustDismissed()) return;
    cx.spawn(async (cx) => {
      try {
        const d = await this.conn.req("sessions", {});
        const items = (d.sessions ?? []).map((s) => ({
          value: s.id,
          label: s.name || s.id,
          current: s.id === this.info.sessionId,
          meta: s.modified ? new Date(s.modified).toLocaleDateString() : "",
        }));
        if (!items.length) return this.flash("No sessions found for this folder", cx);
        this.setPicker({ kind: "resume", title: "Switch session", items, sel: Math.max(0, items.findIndex((x) => x.current)) }, cx);
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  openTui(cx) {
    cx.spawn(async (cx) => {
      try {
        const d = await this.conn.req("tui", {});
        const argv = d.argv;
        if (!argv?.length) return this.flash("This agent has no terminal UI to resume", cx);
        run("tab.new", { name: `${PROVIDER_NAMES[this.provider] ?? this.provider} TUI`, folder: this.folder, argv });
      } catch (e) {
        this.flash(message(e), cx);
      }
    });
  }
  newChat(cx) {
    run("tab.new", {
      name: PROVIDER_NAMES[this.provider] ?? this.provider,
      folder: this.folder,
      mod: "chat",
      props: { chat: randomId("c"), provider: this.provider, folder: this.folder },
    });
  }
  executeBuiltin(name, cx) {
    switch (name) {
      case "new": return this.newChat(cx);
      case "session": return this.openSessions(cx);
      case "model": return this.openModelPicker(cx);
      case "thinking": return this.openThinkingPicker(cx);
      case "mode": return this.openModePicker(cx);
      case "tui": return this.openTui(cx);
      case "compact":
        cx.spawn(async (cx) => {
          try {
            await this.conn.req("compact", {});
            this.flash("Compacting…", cx);
          } catch (e) {
            this.flash(message(e), cx);
          }
        });
        return;
      case "clear":
        cx.spawn(async (cx) => {
          try {
            await this.conn.req("new", {});
            this.fold.clear();
            this.blocks = [];
            this.flash("Started a new session", cx);
          } catch (e) {
            this.flash(message(e), cx);
          }
        });
        return;
    }
  }

  // ---------------- sends / answers ----------------
  pendingAsk() {
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i];
      if ((b.kind === "approval" || b.kind === "question") && b.status === "pending") return b;
    }
    return null;
  }
  freeformAsk() {
    const b = this.pendingAsk();
    if (!b || b.kind !== "question") return null;
    return ["input", "editor"].includes(b.formKind) ? b : null;
  }
  send(cx, modeOverride = null) {
    const askForm = this.freeformAsk();
    const text = (this.composer.value ?? "").trim();
    if (askForm && text) {
      this.composer.clear();
      this.answerAsk(askForm.askId, { value: text }, cx);
      return;
    }
    const chips = this.composer.chips.slice();
    if (!text && !chips.length) return;
    const working = this.info.status === "working";
    const mode = modeOverride ?? (working ? (this.info.capabilities?.steer ? "steer" : "followUp") : "auto");
    this.composer.clear();
    this.menu = null;
    this.composer.focus();
    const args = {
      id: randomId("m"),
      text,
      attachments: chips.map((c) => ({ path: c.path, name: c.name, mime: c.mime })),
      mode,
    };
    cx.spawn(async (cx) => {
      try {
        await this.conn.req("send", args);
      } catch (e) {
        const msg = message(e);
        if (!this.composer.value) this.composer.set(text);
        for (const ch of chips) this.composer.addChip(ch);
        this.flash(msg, cx);
      }
      cx.notify();
    });
  }
  stop(cx) {
    cx.spawn(async (cx) => {
      try {
        const d = await this.conn.req("stop", {});
        if (d.queued?.length) {
          const text = d.queued.map((q) => q.text).join("\n\n");
          if (!this.composer.value.trim()) this.composer.set(text);
        }
        this.flash("Stopped", cx);
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  approve(askId, choice, cx) {
    cx.spawn(async (cx) => {
      try {
        await this.conn.req("approve", { askId, choice });
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  answerAsk(askId, payload, cx) {
    this.answers.delete(askId);
    cx.spawn(async (cx) => {
      try {
        await this.conn.req("answer", { askId, ...payload });
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  setAnswer(askId, qid, value, cx) {
    const cur = this.answers.get(askId) ?? {};
    cur[qid] = value;
    this.answers.set(askId, cur);
    cx?.notify?.();
  }

  // ---------------- files / links / attachments ----------------
  async openPath(target, line, cx) {
    try {
      let p = String(target ?? "").trim();
      if (!p || /^(https?:|mailto:)/i.test(p)) {
        if (/^https?:/i.test(p)) await exec("open", [p]).catch(() => {});
        return;
      }
      if (p.startsWith("file://")) p = decodeURIComponent(p.slice(7));
      const isAbs = /^([A-Za-z]:[\\/]|[\\/])/.test(p);
      const abs = isAbs ? p : `${this.folder.replace(/[\\/]+$/, "")}/${p.replace(/^\.\//, "")}`;
      if (/\.(md|markdown)$/i.test(abs)) {
        const viewers = panes()?.filter?.((x) => x.mod === "herdr-md" && x.tab === focused()?.tab) ?? [];
        if (viewers.length === 1) {
          setShared("herdr-md.open", { file: abs });
          run("herdr-md.open");
        } else {
          run("pane.split", { direction: "right", mod: "herdr-md", props: { file: abs } });
        }
        return;
      }
      if (/\.(puml|plantuml)$/i.test(abs)) {
        const viewers = panes()?.filter?.((x) => x.mod === "plantuml" && x.tab === focused()?.tab) ?? [];
        if (viewers.length === 1) {
          setShared("plantuml.open", { file: abs });
          run("plantuml.open");
        } else {
          run("pane.split", { direction: "right", mod: "plantuml", props: { file: abs } });
        }
        return;
      }
      const plat = appWindow()?.platform ?? "macos";
      if (plat === "windows") await exec("explorer", [abs]);
      else if (plat === "linux") await exec("xdg-open", [abs]);
      else await exec("open", [abs]);
    } catch (e) {
      this.flash(message(e), cx);
    }
  }
  onLink(url, cx) {
    if (!url) return;
    if (url.startsWith("#")) return;
    cx.spawn(async (cx) => {
      try {
        const plat = appWindow()?.platform ?? "macos";
        if (/^(https?:|mailto:)/i.test(url)) {
          if (plat === "windows") await exec("cmd", ["/c", "start", "", url]);
          else if (plat === "linux") await exec("xdg-open", [url]);
          else await exec("open", [url]);
          return;
        }
        await this.openPath(url, null, cx);
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }
  async attachPaths(paths, cx) {
    if (!paths?.length) return;
    try {
      const dir = `${dataDir().replace(/\\/g, "/")}/attachments/${this.chatId}`;
      await fs.mkdir(dir, { recursive: true });
      for (const src of paths) {
        const safe = baseName(src).replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";
        const dest = `${dir}/${randomId("a")}-${safe}`;
        await this.copyFilePortable(src, dest);
        const image = isImagePath(src);
        this.composer.addChip({ path: dest, name: baseName(src), mime: mimeFor(src), image });
      }
    } catch (e) {
      this.flash(message(e), cx);
    }
    cx?.notify?.();
  }
  pickAttachments(cx) {
    cx.spawn(async (cx) => {
      try {
        const files = await pickFiles({ prompt: "Attach", multiple: true });
        if (files?.length) await this.attachPaths(files, cx);
      } catch (e) {
        this.flash(message(e), cx);
      }
      cx.notify();
    });
  }

  // ---------------- keys ----------------
  inputContext() {
    if (this.picker) return "HerdrChatMenu";
    if (this.menu && (this.menu.items?.length || this.menu.loading)) return "HerdrChatMenu";
    const ask = this.pendingAsk();
    if (ask && !(this.composer.value ?? "").trim()) {
      return ask.kind === "approval" ? "HerdrChatAsk" : "HerdrChatQuestions";
    }
    if (!(this.composer.value ?? "").trim()) return "HerdrChatEmpty";
    return "HerdrChatComposer";
  }
  action(a, cx) {
    if (this.picker) {
      if (a === "chat_up" || a === "chat_down") return this.movePicker(a === "chat_up" ? -1 : 1, cx);
      if (a === "chat_enter" || a === "chat_tab") return this.choosePicker(cx);
      if (a === "chat_escape") return this.closePicker(cx);
      return;
    }
    if (this.menu && (this.menu.items?.length || this.menu.loading)) {
      if (a === "chat_up" || a === "chat_down") return this.moveMenu(a === "chat_up" ? -1 : 1, cx);
      if (a === "chat_enter" || a === "chat_tab") return this.pickMenu(null, cx);
      if (a === "chat_escape") {
        this.menu = null;
        this.composer.focus();
        return cx.notify();
      }
      if (a !== "chat_send" && a !== "chat_followup") return;
    }
    const ask = this.pendingAsk();
    const empty = !(this.composer.value ?? "").trim();
    const digit = /^chat_digit_(\d)$/.exec(a);
    if (ask && empty) {
      if (digit) {
        const n = Number(digit[1]) - 1;
        if (ask.kind === "approval") {
          const ch = ask.choices?.[n];
          if (ch) return this.approve(ask.askId, ch.id, cx);
        } else if (ask.kind === "question") {
          if (ask.formKind === "confirm") {
            if (n === 0) return this.answerAsk(ask.askId, { confirmed: true }, cx);
            if (n === 1) return this.answerAsk(ask.askId, { confirmed: false }, cx);
          } else if (ask.formKind === "select") {
            const opt = ask.options?.[n];
            if (opt) return this.answerAsk(ask.askId, { value: opt.label }, cx);
          } else if (ask.questions?.length === 1 && ask.questions[0].options?.length) {
            const opt = ask.questions[0].options[n];
            if (opt) return this.answerAsk(ask.askId, { answers: { [ask.questions[0].id]: opt.label } }, cx);
          }
        }
      }
      if (a === "chat_escape") {
        if (ask.kind === "approval") {
          const deny = (ask.choices ?? []).find((c) => c.kind === "deny");
          return this.approve(ask.askId, deny?.id ?? "deny", cx);
        }
        return this.answerAsk(ask.askId, { cancelled: true }, cx);
      }
      if (a === "chat_enter") {
        if (ask.kind === "approval") {
          const allow = (ask.choices ?? []).find((c) => c.kind === "allow") ?? ask.choices?.[0];
          if (allow) return this.approve(ask.askId, allow.id, cx);
        }
        if (ask.kind === "question" && ask.formKind === "confirm") return this.answerAsk(ask.askId, { confirmed: true }, cx);
      }
    }
    switch (a) {
      case "chat_send":
      case "chat_enter":
        return this.send(cx, null);
      case "chat_followup":
        return this.send(cx, "followUp");
      case "chat_stop":
        if (this.info.status === "working" || this.conn.working) return this.stop(cx);
        return;
      case "chat_escape":
        if (this.picker) return this.closePicker(cx);
        if (this.menu) {
          this.menu = null;
          this.composer.focus();
          return cx.notify();
        }
        if (ask && empty) {
          if (ask.kind === "approval") {
            const deny = (ask.choices ?? []).find((c) => c.kind === "deny");
            return this.approve(ask.askId, deny?.id ?? "deny", cx);
          }
          return this.answerAsk(ask.askId, { cancelled: true }, cx);
        }
        if (this.info.status === "working" || this.conn.working) return this.stop(cx);
        return;
      case "chat_model": return this.openModelPicker(cx);
      case "chat_effort": return this.openThinkingPicker(cx);
      case "chat_mode": return this.openModePicker(cx);
      case "chat_resume": return this.openSessions(cx);
      case "chat_new": return this.newChat(cx);
      case "chat_tui": return this.openTui(cx);
    }
  }

  // ---------------- render ----------------
  render(cx) {
    if (this.isCheck) return div().size_full();
    const t = theme();
    this.lastTheme = t;
    if (this.launcher) return this.renderLauncher(cx, t);
    const info = this.info;
    const providerName = PROVIDER_NAMES[this.provider] ?? this.provider;
    const modelName = shortModelName(info.model);
    const colW = Math.min(820, Math.max(320, (this.width || 900) - 32));
    const c = {
      t,
      provider: this.provider,
      modelName,
      colW,
      isOpen: (id, def) => this.isOpen(id, def),
      toggle: (id, def, cx2) => this.toggle(id, def, cx2),
      copy: (id, text, cx2) => {
        this.copied = id;
        cx2.spawn(async () => {
          await copyText(text);
        });
        cx2.notify();
        cx2.timer.after(1500, (cx3) => {
          if (this.copied === id) {
            this.copied = null;
            cx3.notify();
          }
        });
      },
      copied: this.copied,
      openPath: (p, line, cx2) => { cx2.spawn(async (cx3) => { await this.openPath(p, line, cx3); }); },
      onLink: (url, cx2) => this.onLink(url, cx),
      approve: (askId, choice, cx2) => this.approve(askId, choice, cx2),
      answer: (askId, payload, cx2) => this.answerAsk(askId, payload, cx2),
      setAnswer: (askId, qid, val, cx2) => this.setAnswer(askId, qid, val, cx2),
      answers: this.answers,
      codeStates: this.codeStates,
      homeRel: (p) => this.homeRel(p),
      hovered: this.hovered,
      setHover: (id, on, cx2) => this.setHover(id, on, cx2),
      reply: (text, cx2) => this.replyQuote(text, cx2),
      revertPending: this.revertPending?.id ?? null,
      revert: (block, cx2) => this.revertTo(block, cx2),
      exportDiagram: (diag, cx2) => this.exportDiagramPng(diag, cx2),
      now: Date.now(),
    };
    const status = info.status ?? "starting";
    const working = status === "working";
    const strip = h_flex().h(34).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(providerIcon(this.provider, 16))
      .child(div().flex_none().max_w(360).truncate().text_size(13.5).font_semibold().text_color(t.foreground).child(info.title || providerName))
      .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(baseName(info.folder || this.folder)))
      .child(div().flex_1())
      .child(this.statusChip(t, status))
      .child(iconBtn("history", "history", "Switch chat session (cmd-shift-r)", (cx2) => this.openSessions(cx2), t))
      .child(iconBtn("plus", "plus", "New chat (cmd-shift-n)", (cx2) => this.newChat(cx2), t))
      .child(iconBtn("square-terminal", "square-terminal", "Open TUI (alt+cmd+t)", (cx2) => this.openTui(cx2), t));

    const banner = this.connError
      ? h_flex().w_full().justify_center().pt(8).px(14).child(
          h_flex().w_full().max_w(820).p(9).gap(8).items_center().rounded(8).bg(alpha(t.blocked, 0.1)).border(1).border_color(alpha(t.blocked, 0.4))
            .child(icon("x", 13).text_color(t.blocked))
            .child(div().flex_1().min_w(0).text_size(13).text_color(t.blocked).child(this.connError))
            .child(h_flex().id("chat-retry").h(24).px(8).items_center().rounded(6).cursor_pointer().bg(t.surface).border(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx2) => { cx2.spawn(async (cx3) => { this.connError = null; await this.conn.restart(cx3); cx3.notify(); }); })
              .child("Retry")))
      : null;

    let timeline;
    if (!this.blocks.length) {
      const emptyText = status === "starting" || status === "connecting"
        ? `Starting ${providerName}…`
        : `Message ${providerName} to start a conversation.`;
      timeline = v_flex().w_full().flex_1().min_h(0).items_center().justify_center().gap(10).px(20)
        .child(providerIcon(this.provider, 30))
        .child(div().text_size(15).text_color(t.foreground).child(providerName))
        .child(div().text_size(13).text_color(t.dim).child(emptyText))
        .when(status === "error", (e) => e.child(div().text_size(13).text_color(t.blocked).child(info.error ?? "The agent stopped.")));
    } else {
      // The scrolling area is full pane width so its scrollbar sits at the pane's
      // right edge; each row centres its own max-820 px reading column.
      timeline = v_flex().id("chat-timeline").w_full().flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).gap(14).pt(10).pb(14)
        .children(this.blocks.map((b) =>
          h_flex().w_full().justify_center().child(v_flex().w_full().max_w(820).min_w(0).px(16).child(blockEl(b, c)))));
    }

    const bottomParts = [];
    if (this.picker) bottomParts.push(this.renderPicker(t, cx));
    else if (this.menu) bottomParts.push(this.renderMenu(t, cx));
    const queueEl = this.renderQueue(t, cx);
    if (queueEl) bottomParts.push(queueEl);

    const comp = this.composer.view(t, {
      ...c,
      context: this.inputContext(),
      onAction: (a, cx2) => this.action(a, cx2),
    });
    const typed = Boolean((this.composer.value ?? "").trim() || this.composer.chips.length);
    const stopMode = (working || this.conn.working) && !typed;
    const sendBtn = h_flex().id(stopMode ? "chat-stop" : "chat-send").flex_none().w(28).h(28).rounded(8).items_center().justify_center().cursor_pointer()
      .bg(stopMode ? alpha(t.blocked, 0.14) : typed ? t.accent : t.raised)
      .text_color(stopMode ? t.blocked : typed ? t.accent_foreground : t.dim)
      .hover((s) => stopMode ? s.bg(alpha(t.blocked, 0.24)) : s.opacity(0.86))
      .tooltip(stopMode ? "Stop (Esc)" : working ? "Steer (Enter) · follow-up (Alt+Enter)" : "Send (Enter)")
      .on_click((_e, cx2) => { cx2.stop_propagation?.(); if (stopMode) this.stop(cx2); else this.send(cx2, null); })
      .child(icon(stopMode ? "square" : "arrow-up", stopMode ? 11 : 14));

    const modeLabel = (() => {
      const m = (this.info.permissionModes ?? []).find((x) => x.id === this.info.permissionMode);
      const raw = m?.label ?? this.info.permissionMode ?? "";
      return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
    })();
    const variantLabel = this.info.thinking ? String(this.info.thinking).charAt(0).toUpperCase() + String(this.info.thinking).slice(1) : "";
    const pct = this.info.usage?.percent ?? 0;
    const controlRow = h_flex().h(42).pl(8).pr(8).gap(4).items_center()
      .child(iconBtn("chat-attach", "paperclip", "Attach files or images", (cx2) => this.pickAttachments(cx2), t, 24, 14))
      .children([
        this.chip(t, "model", this.provider, modelName || "Model", (cx2) => this.openModelPicker(cx2), !info.model, null, "Model"),
        this.chip(t, "variant", "sparkles", variantLabel || "Default", (cx2) => this.openThinkingPicker(cx2), !variantLabel && !(this.info.thinkingLevels ?? []).length, null, "Variant"),
        this.chip(t, "mode", "shield", modeLabel || "Default", (cx2) => this.openModePicker(cx2), !modeLabel && !(this.info.permissionModes ?? []).length, null, "Mode"),
      ].filter(Boolean))
      .child(div().flex_1())
      .child(this.ringChip(t, pct))
      .child(sendBtn);

    const composerCard = v_flex().w_full().rounded(12).border(1).border_color(this.composer.focused ? alpha(t.accent, 0.55) : t.border).bg(t.surface)
      .when(this.composer.focused, (e) => e.shadow_sm())
      .child(comp)
      .child(controlRow);

    const flash = this.flashText?.text ?? (status === "error" && info.error ? info.error : "");
    const hint = h_flex().h(16).px(6).items_center().child(
      div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.flashText ? t.blocked : t.dim)
        .child(flash || (working ? (this.info.capabilities?.steer ? "Enter steers · Alt+Enter queues · Esc stops" : "Enter queues a follow-up · Esc stops") : "")),
    );

    const bottom = h_flex().w_full().flex_none().justify_center().child(
      v_flex().w_full().max_w(820).min_w(0).px(16).pt(8).pb(6).gap(6)
        .children(bottomParts)
        .child(composerCard)
        .child(hint),
    );

    let root = v_flex().id("herdr-chat").key_context("HerdrChat").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(15)
      .track_focus(this.handle)
      .on_size_change((s, cx2) => {
        const w = s.width / uiScale();
        if (Math.abs(w - (this.width || 0)) > 0.5) {
          this.width = w;
          cx2.notify();
        }
      })
      .on_drop((e, cx2) => { e.paths?.length && this.attachPaths(e.paths, cx2); })
      .on_mouse_up("left", (_e, cx2) => {
        if (!this.picker && Date.now() - (this.pickerDismissedAt ?? 0) < 400) this.composer.focus();
      });
    for (const a of ALL_ACTIONS) root = root.on_action(a, (_e, cx2) => this.action(a, cx2));

    root = root.child(strip);
    if (banner) root = root.child(banner);
    root = root.child(timeline);
    root = root.child(bottom);
    return root;
  }

  statusChip(t, status) {
    if (status === "working") {
      return h_flex().gap(5).items_center().text_size(12.5).text_color(t.working).child(spinner(12, t.working)).child(`Working ${duration(Date.now() - this.infoStartedAt)}`);
    }
    if (status === "blocked") return h_flex().gap(5).items_center().text_size(12.5).text_color(t.blocked).child(icon("shield", 12)).child("Needs approval");
    if (status === "error") return h_flex().gap(5).items_center().text_size(12.5).text_color(t.blocked).child(icon("x", 12)).child("Error");
    if (status === "starting" || status === "connecting") return h_flex().gap(5).items_center().text_size(12.5).text_color(t.working).child(spinner(12, t.working)).child("Starting…");
    return h_flex().gap(5).items_center().text_size(12.5).text_color(t.muted).child(icon("check", 12).text_color(t.done)).child("Idle");
  }

  chip(t, kind, iconName, text, onClick, hidden = false, percent = null, tip = null) {
    if (hidden) return null;
    const past = percent != null && percent >= 90;
    const label = String(text ?? "").trim() || tip || kind;
    return h_flex().id(`chip-${kind}`).flex_none().h(24).px(7).gap(4).items_center().rounded(6).bg(t.surface).border(1).border_color(t.border)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (e) => e.tooltip(label && label !== tip ? `${tip}: ${label}` : tip))
      .on_click((_e, cx) => { cx.stop_propagation?.(); onClick(cx); })
      .when(Boolean(iconName), (e) => e.child(
        PROVIDERS.includes(iconName)
          ? providerIcon(iconName, 12)
          : icon(iconName, 11.5).flex_none().text_color(past ? t.blocked : t.muted)
      ))
      .child(div().min_w(0).max_w(170).truncate().child(label));
  }

  renderMenu(t, cx) {
    const m = this.menu;
    if (!m) return null;
    const rows = [];
    if (m.kind === "files" && m.loading && !m.items.length) {
      rows.push(div().px(10).py(8).text_size(13).text_color(t.dim).child("Searching files…"));
    } else {
      const start = Math.max(0, Math.min(m.sel - 4, Math.max(0, m.items.length - 9)));
      const shown = m.items.slice(start, start + 9);
      shown.forEach((it, k) => {
        const i = start + k;
        const selected = i === m.sel;
        let row;
        if (m.kind === "slash") {
          row = h_flex().id(`menu-${i}`).h(28).px(9).gap(8).items_center().rounded(6).cursor_pointer()
            .hover((s) => s.bg(t.hover)).on_click((_e, cx2) => { cx2.stop_propagation?.(); this.pickMenu(i, cx2); })
            .when(selected, (e) => e.bg(t.selected))
            .child(div().flex_none().font_family(monoFont()).text_size(13.5).text_color(t.foreground).child(`/${it.name}`))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(it.description ?? ""))
            .when(Boolean(it.source), (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child(it.source)));
        } else {
          const slash = String(it).lastIndexOf("/");
          row = h_flex().id(`menu-${i}`).h(28).px(9).gap(8).items_center().rounded(6).cursor_pointer()
            .hover((s) => s.bg(t.hover)).on_click((_e, cx2) => { cx2.stop_propagation?.(); this.pickMenu(i, cx2); })
            .when(selected, (e) => e.bg(t.selected))
            .child(icon("file-text", 12).text_color(t.dim))
            .child(div().flex_none().font_family(monoFont()).text_size(13.5).text_color(t.foreground).child(slash >= 0 ? String(it).slice(slash + 1) : String(it)))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(slash >= 0 ? String(it).slice(0, slash) : ""));
        }
        rows.push(row);
      });
    }
    return v_flex().w_full().rounded(10).border(1).border_color(t.border).bg(t.popover).shadow_md().p(4).gap(1).children(rows);
  }

  renderPicker(t, cx) {
    const pk = this.picker;
    if (!pk) return null;
    const items = this.pickerItems(pk);
    const sel = items.length ? Math.max(0, Math.min(pk.sel ?? 0, items.length - 1)) : 0;
    const start = Math.max(0, Math.min(sel - 5, Math.max(0, items.length - 11)));
    const shown = items.slice(start, start + 11);
    const query = String(pk.query ?? "").trim();
    const search = h_flex().id("picker-search").h(32).flex_none().mx(2).mb(2).px(8).gap(6).items_center().rounded(6)
      .bg(t.background).border(1).border_color(t.border)
      .on_click((_e, cx2) => { cx2.stop_propagation?.(); this.pickerInput?.focus(); })
      .child(icon("search", 13).text_color(t.dim))
      .child(Input.new(this.pickerInput).flex_1().min_w(0).h_full().text_size(13.5).text_color(t.foreground));
    return v_flex().id("chat-picker").key_context("HerdrChatMenu").w_full().rounded(10).border(1).border_color(t.border).bg(t.popover).shadow_md().p(4).gap(1)
      .on_mouse_down_out((_e, cx2) => {
        if (!this.picker) return;
        this.pickerDismissedAt = Date.now();
        this.closePicker(cx2);
      })
      .child(search)
      .when(Boolean(pk.title), (e) => e.child(h_flex().h(22).px(8).items_center().text_size(11.5).font_semibold().text_color(t.dim).child(pk.title)))
      .when(!items.length, (e) => e.child(h_flex().h(42).px(9).items_center().text_size(13).text_color(t.dim)
        .child(query ? `No matches for “${query}”` : "No items")))
      .children(shown.map((it, k) => {
        const i = start + k;
        return h_flex().id(`pick-${i}`).h(30).px(9).gap(8).items_center().rounded(6).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .when(i === sel, (e) => e.bg(t.selected))
          .on_click((_e, cx2) => { cx2.stop_propagation?.(); pk.sel = i; this.choosePicker(cx2); })
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.foreground).child(it.label))
          .when(Boolean(it.meta), (e) => e.child(div().flex_none().text_size(11.5).text_color(t.dim).child(it.meta)))
          .when(Boolean(it.current), (e) => e.child(icon("check", 12).text_color(t.accent)));
      }));
  }

  renderQueue(t, cx) {
    const lanes = [];
    if (this.queue.followUp?.length) lanes.push({ label: "Queue · after this run", color: t.working, items: this.queue.followUp });
    if (this.queue.steer?.length) lanes.push({ label: "Steer · next turn", color: t.ansi4, items: this.queue.steer });
    if (!lanes.length) return null;
    return v_flex().w_full().gap(4).children(lanes.map((lane) =>
      h_flex().gap(6).items_center().flex_wrap()
        .child(div().flex_none().text_size(11.5).font_semibold().text_color(lane.color).child(lane.label))
        .children(lane.items.map((q, i) => h_flex().id(`q-${q.id}`).h(24).px(7).items_center().rounded(6).bg(t.raised).border(1).border_color(t.border).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx2) => {
            cx2.stop_propagation?.();
            if (this.composer.value.trim()) return;
            cx2.spawn(async (cx3) => {
              try {
                const d = await this.conn.req("queueRemove", { id: q.id });
                this.composer.set(d.text ?? q.text ?? "");
              } catch (e) {
                this.flash(message(e), cx3);
              }
              this.composer.focus();
              cx3.notify();
            });
          })
          .child(div().max_w(280).truncate().text_size(12.5).text_color(t.muted).child(q.text ?? ""))))));
  }

  // ---------------- launcher overlay ----------------
  launcherKey(e, cx) {
    const k = e.keystroke;
    if (k === "escape") {
      if (this.overlay) closeOverlay(this.overlay);
      return;
    }
    const list = this.providerList ?? [];
    if (k === "up") {
      if (list.length) this.launchSel = (this.launchSel + list.length - 1) % list.length;
    } else if (k === "down" || k === "tab") {
      if (list.length) this.launchSel = (this.launchSel + 1) % list.length;
    } else if (k === "enter") {
      this.launchStart(cx);
    }
    cx.notify();
  }
  launchPickFolder(cx) {
    cx.spawn(async (cx) => {
      try {
        const f = await pickFolder({ prompt: "Start chat here" });
        if (f) this.launchFolder = f;
      } catch (e) {
        this.flashText = message(e);
      }
      cx.notify();
    });
  }
  launchStart(cx) {
    const list = this.providerList ?? [];
    const provider = list[this.launchSel];
    if (!provider) {
      this.flashText = this.loadingProviders ? "Looking for installed agents…" : "No supported agent found on PATH (opencode, pi, omp, claude, codex).";
      cx.notify();
      return;
    }
    const folder = this.launchFolder || resolveFolder();
    setShared("chat.recent", { provider, folder });
    run("tab.new", { name: PROVIDER_NAMES[provider], folder, mod: "chat", props: { chat: randomId("c"), provider, folder } });
    if (this.overlay) closeOverlay(this.overlay);
  }
  renderLauncher(cx, t) {
    const list = this.providerList ?? [];
    const title = "New chat";
    const topLine = h_flex().h(1).flex_none().items_start()
      .child(div().flex_1().h(1).bg(t.border))
      .child(div().h(16).mt(-8).px(6).rounded(3).bg(t.accent).text_size(12).font_semibold().text_color(t.accent_foreground).child(title))
      .child(div().flex_1().h(1).bg(t.border));
    const rows = this.loadingProviders
      ? [div().px(9).py(8).text_size(13).text_color(t.dim).child("Looking for installed agents…")]
      : list.length
        ? list.map((id, i) => {
            const selected = i === this.launchSel;
            return h_flex().id(`launch-${id}`).h(36).mx(2).px(9).gap(9).items_center().rounded(7).cursor_pointer()
              .when(selected, (e) => e.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx2) => { cx2.stop_propagation?.(); this.launchSel = i; this.launchStart(cx2); })
              .child(providerIcon(id, 18))
              .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.foreground).child(PROVIDER_NAMES[id] ?? id));
          })
        : [div().px(9).py(8).text_size(13).text_color(t.dim).child("No supported agent found on PATH (opencode, pi, omp, claude, codex).")];
    const folderRow = h_flex().id("launch-folder").h(32).mx(2).mt(4).px(9).gap(8).items_center().rounded(7).bg(t.surface).border(1).border_color(t.border)
      .child(icon("folder", 13).text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(shortenPath(this.launchFolder ?? "", 60, home())))
      .child(h_flex().id("launch-change-folder").h(22).px(7).items_center().rounded(5).cursor_pointer().text_size(12).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx2) => { cx2.stop_propagation?.(); this.launchPickFolder(cx2); })
        .child("Change"));
    return v_flex().size_full().p(10).bg(t.popover).track_focus(this.launchHandle)
      .on_key_down((e, cx2) => this.launcherKey(e, cx2))
      .child(
        v_flex().flex_1().min_h(0).border_l(1).border_r(1).border_b(1).border_color(t.border)
          .child(topLine)
          .child(div().h(8).flex_none())
          .child(v_flex().flex_1().min_h(0).px(4).gap(1).children(rows))
          .when(Boolean(this.flashText), (e) => e.child(div().px(10).pb(4).text_size(12).text_color(t.blocked).child(this.flashText)))
          .child(div().px(4).pb(4).child(folderRow)),
      );
  }
}
