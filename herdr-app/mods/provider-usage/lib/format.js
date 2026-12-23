// Pure formatting and small model helpers shared by the bar, the card and the
// data adapters. No Herdr or GPUI imports here.

export const NAMES = { claude: "Claude", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };

// The short labels the reference bar uses.
export const SHORT = { "5h": "5h", "7d": "wk", "30d": "mo" };

// Windows with a known length, for the pace tick.
export const WINDOW_MS = { "5h": 5 * 3600e3, "7d": 7 * 86400e3, "wk": 7 * 86400e3 };

// Seconds or milliseconds to milliseconds; null when not a number.
export function ms(v) {
  if (v == null) return null;
  if (typeof v !== "number") {
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (!Number.isFinite(v)) return null;
  return v < 1e12 ? v * 1000 : v;
}

export function pct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

export function colorFor(t, used) {
  return used >= 90 ? t.ansi1 : used >= 70 ? t.ansi3 : t.ansi2;
}

// "3h 54m", "6d 23h", "12m" — the reference mod's spacing.
export function left(msLeft) {
  const s = Math.max(0, Math.floor(msLeft / 1000));
  if (s < 60) return "<1m";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function ago(msAgo) {
  const s = Math.max(0, Math.round(msAgo / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function count(n) {
  const x = Number(n) || 0;
  if (x >= 1e9) return `${(x / 1e9).toFixed(1)}B`;
  if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `${Math.round(x / 1e3)}K`;
  return String(x);
}

// A window's length in words: 300 minutes is "5h", 10080 "7d".
export function windowLabel(min) {
  const n = Number(min);
  if (!Number.isFinite(n) || n <= 0) return "limit";
  if (n === 300) return "5h";
  if (n === 10080) return "7d";
  if (n === 43200) return "30d";
  if (n % 1440 === 0) return `${n / 1440}d`;
  if (n % 60 === 0) return `${n / 60}h`;
  return `${n}m`;
}

export function planName(s) {
  if (!s) return null;
  return String(s).replace(/^\w/, (c) => c.toUpperCase());
}

// A limit whose reset has passed is empty; keep the reading but show 0.
export function live(l, now) {
  const over = l.resetsAt != null && l.resetsAt <= now;
  return { ...l, percent: over ? 0 : l.percent, resetsAt: over ? null : l.resetsAt, limited: over ? false : l.limited };
}

export function sourceLine(d) {
  if (!d) return "no data";
  const when = d.at ? `${ago(Date.now() - d.at)} ago` : "no timestamp";
  return `${d.source ?? "unknown source"} · ${when}`;
}

export function errorText(e) {
  const s = String(e?.message ?? e ?? "failed");
  if (/401|expired/i.test(s)) return "key expired";
  if (/403|subscription/i.test(s)) return "Go subscription required";
  if (/timed out|timeout/i.test(s)) return "request timed out";
  return s.length > 76 ? `${s.slice(0, 73)}…` : s;
}

// How much of a known-length window has elapsed; used for the bar's tick.
export function elapsedPart(top, now) {
  const duration = top.durationMs ?? WINDOW_MS[top.label];
  if (!duration || top.resetsAt == null) return null;
  return Math.min(1, Math.max(0, 1 - (top.resetsAt - now) / duration));
}
