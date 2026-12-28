// Small shared UI helpers for the chat mod.

import { div, image, svg } from "gpui-kit";
import { exec, settings } from "herdr";

export const MOD = "chat";
export const icon = (name, size = 14) => svg(`mods/${MOD}/icons/${name}.svg`).size(size).flex_none();

export const spinner = (size = 12, color) => {
  const s = svg(`mods/${MOD}/icons/spinner.svg`).size(size).flex_none().spin(900).loop("opacity", { from: 0.97, to: 1, period: 1000 });
  return color ? s.text_color(color) : s;
};

export const PROVIDERS = ["opencode", "pi", "omp", "claude", "codex"];
export const PROVIDER_NAMES = { opencode: "OpenCode", pi: "Pi", omp: "omp", claude: "Claude Code", codex: "Codex" };
export const PROVIDER_COMMANDS = { opencode: "opencode", pi: "pi", omp: "omp", claude: "claude", codex: "codex" };

export function providerIcon(provider, size = 14) {
  if (!PROVIDERS.includes(provider)) return icon("terminal", size).flex_none();
  const path = `mods/${MOD}/icons/providers/${provider}.svg`;
  if (provider === "claude" || provider === "codex") return image(path).size(size).flex_none();
  return svg(path).size(size).flex_none();
}

export function monoFont() {
  const s = settings() ?? {};
  return s.font_family ?? s.font ?? "FiraCode Nerd Font";
}

export function uiScale() {
  const z = Number(settings()?.zoom);
  return z > 0 && Number.isFinite(z) ? z : 1;
}

export function alpha(color, a) {
  if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}/.test(color)) return color;
  const base = color.length >= 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
  return color.slice(0, 7) + Math.round(Math.max(0, Math.min(1, a * base)) * 255).toString(16).padStart(2, "0");
}

export function baseName(p) {
  const s = String(p ?? "").replace(/[\\/]+$/, "");
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return i >= 0 ? s.slice(i + 1) : s;
}
export function dirName(p) {
  const s = String(p ?? "").replace(/[\\/]+$/, "");
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return i > 0 ? s.slice(0, i) : "";
}
export function tildePath(p, homeDir) {
  if (!p || !homeDir) return String(p ?? "");
  if (p === homeDir) return "~";
  if (p.startsWith(homeDir + "/") || p.startsWith(homeDir + "\\")) return "~" + p.slice(homeDir.length);
  return p;
}
export function shortenPath(p, max = 48, homeDir = "") {
  const s = tildePath(p, homeDir);
  return s.length > max ? "…" + s.slice(s.length - max + 1) : s;
}
export function duration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "";
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}
export function relTime(ts, now = Date.now()) {
  if (!ts) return "";
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
export function count(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k`;
  return String(v);
}
export function money(cost) {
  if (cost === null || cost === undefined || !Number.isFinite(Number(cost))) return "";
  const n = Number(cost);
  return n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
}
export function plural(n, word, pluralWord = word + "s") {
  return `${n} ${n === 1 ? word : pluralWord}`;
}
export function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export function randomId(prefix = "c") {
  let out = "";
  const chars = "0123456789abcdef";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * 16)];
  return `${prefix}-${out}`;
}
export function rank(name, q) {
  if (!q) return 1;
  const n = String(name).toLowerCase();
  q = String(q).toLowerCase();
  if (n.startsWith(q)) return 4 - n.length / 1000;
  if (n.split(/[-:_/ ]/).some((w) => w.startsWith(q))) return 3 - n.length / 1000;
  if (n.includes(q)) return 2 - n.length / 1000;
  let i = 0;
  for (const ch of n) if (ch === q[i]) i++;
  return i === q.length ? 1 - n.length / 1000 : 0;
}
export function message(e) {
  return e?.message ?? String(e);
}
export async function copyText(text) {
  const s = String(text ?? "");
  try {
    const plat = (typeof process !== "undefined" && process.platform) || "darwin";
    if (plat === "darwin") {
      await exec("sh", ["-c", 'printf %s "$1" | LANG=en_US.UTF-8 pbcopy', "copy", s]);
    } else if (plat === "win32") {
      await exec("powershell", ["-NoProfile", "-Command", "[Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::Out.Write($input)"], { timeout: 4000 }).catch(() => {});
      await exec("clip", [], { timeout: 4000 }).catch(() => {});
    } else {
      await exec("sh", ["-c", "wl-copy \"$1\" 2>/dev/null || xclip -selection clipboard <<EOF\n$1\nEOF", "copy", s], { timeout: 4000 }).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}
export function fileExt(path) {
  const b = baseName(path).toLowerCase();
  const i = b.lastIndexOf(".");
  return i > 0 ? b.slice(i) : "";
}
export function isImagePath(path) {
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(String(path ?? ""));
}
export function mimeFor(path) {
  switch (fileExt(path)) {
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".gif": return "image/gif";
    case ".webp": return "image/webp";
    case ".md":
    case ".markdown": return "text/markdown";
    case ".json": return "application/json";
    default: return "application/octet-stream";
  }
}
export function shortModelName(model) {
  if (!model) return "";
  let name = String(model.name || model.id || "");
  // Providers often prefix the account: "OpenCode Go / DeepSeek V4.1" → model only.
  const slash = name.lastIndexOf("/");
  if (slash >= 0) name = name.slice(slash + 1).trim();
  return name.length > 30 ? name.slice(0, 29) + "…" : name;
}
// Split markdown into prose and fenced code blocks, for native prose + Editor code cards.
export function splitMarkdown(text) {
  const src = String(text ?? "");
  const out = [];
  const lines = src.split("\n");
  let prose = [];
  let i = 0;
  const flush = () => {
    const s = prose.join("\n");
    if (s.trim()) out.push({ type: "markdown", text: s });
    prose = [];
  };
  while (i < lines.length) {
    const m = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)?.*$/.exec(lines[i]);
    if (m) {
      flush();
      const fence = m[1];
      const lang = (m[2] || "").toLowerCase();
      i++;
      const body = [];
      while (i < lines.length && !new RegExp("^ {0,3}" + (fence[0] === "`" ? "`" : "~") + "{" + fence.length + ",}\\s*$").test(lines[i])) {
        body.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push({ type: "code", lang, code: body.join("\n") });
    } else {
      prose.push(lines[i]);
      i++;
    }
  }
  flush();
  return out.length ? out : [{ type: "markdown", text: " " }];
}
