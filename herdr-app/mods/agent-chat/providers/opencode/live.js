// What OpenCode's TUI screen tells: its prompt box, status line and permission/question dialogs.
// OpenCode draws the composer as a left-ruled box ending in a `╹▀▀▀` line:
//   ┃
//   ┃  (typed text)
//   ┃  Build · <model> · <effort>
//   ╹▀▀▀▀▀▀▀▀...
//   ~/folder:branch ... 13% ...
import { parseDialog as claudeParseDialog, rawDialog as claudeRawDialog, dialogKind as claudeDialogKind, optionLabel as claudeOptionLabel } from "../claude/live.js";

const cleanScreen = (screen) => String(screen ?? "").replace(/\r/g, "");
const linesOf = (screen) => cleanScreen(screen).split("\n");

const BOTTOM = /^\s*╹▀{4,}/;
const LEFT = /^\s*┃/;
const CHIP = /^(Build|Plan)\s+·\s+.*$/i;
const FOOTER = /(?:^|\s)(\d+(?:\.\d+)?[KkMm]?)\s+\((\d+)%\)/;

function composer(screen) {
  const ls = linesOf(screen);
  let bottom = -1;
  for (let i = ls.length - 1; i >= Math.max(0, ls.length - 40); i--) if (BOTTOM.test(ls[i])) { bottom = i; break; }
  if (bottom < 0) return null;
  const rows = [];
  for (let i = bottom - 1; i >= 0 && LEFT.test(ls[i]); i--) rows.unshift(ls[i]);
  if (!rows.length) return null;
  const text = rows.map((l) => l.replace(/^\s*┃\s*/, "").replace(/\s+$/, ""));
  let chip = null;
  if (text.length && CHIP.test(text.at(-1).trim())) chip = text.pop().trim();
  return { text, chip, footer: ls[bottom + 1] ?? "", below: ls.slice(bottom + 1).join("\n") };
}

export function promptBody(screen) {
  const c = composer(screen);
  if (!c) return null;
  const lines = c.text.filter((l) => !/^(?:Ask anything(?:\.\.\.|…)|Type a message|Message OpenCode)/i.test(l.trim()));
  const body = lines.join("\n").trim();
  return { text: body, lines };
}

export const stashHeld = () => false;

export function parseDialog(screen) {
  // OpenCode's permission dialogs are not Claude's ruled numbered list; try the generic
  // raw-dialog reader first, then fall back to Claude's parser for any numbered UI.
  return claudeParseDialog(screen) ?? null;
}

export function rawDialog(screen) {
  return claudeRawDialog(screen);
}

export function dialogOn(screen, blocked) {
  // OpenCode's permission/question footer advertises its keys ("enter", "esc", "allow",
  // "reject"). Only treat a dialog as actionable while Herdr says the agent is blocked.
  return blocked ? (parseDialog(screen) ?? rawDialog(screen)) : null;
}

/** OpenCode shows its working spinner above the composer; a light parser is enough. */
export function spinner(screen) {
  const ls = linesOf(screen);
  for (let i = ls.length - 1; i >= Math.max(0, ls.length - 20); i--) {
    const s = ls[i].trim();
    if (!s || LEFT.test(ls[i]) || BOTTOM.test(ls[i])) continue;
    if (/(?:^|\s)(?:working|thinking|generating|planning|running tools?)\b/i.test(s) || /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/.test(s)) {
      const m = /(\d+)s\b/.exec(s);
      return { verb: "Working…", seconds: m ? Number(m[1]) : null, tokens: null };
    }
  }
  return null;
}

export const background = () => null;
export const backgroundActivity = () => null;

export function livePreview(screen, count = 4) {
  const ls = linesOf(screen);
  const c = composer(screen);
  const stop = c ? Math.max(0, ls.length - (c.text.length + 2)) : ls.length;
  const out = [];
  for (let i = stop - 1; i >= 0 && out.length < count; i--) {
    const s = ls[i].trim();
    if (!s) continue;
    out.unshift(s.length > 200 ? s.slice(0, 199) + "…" : s);
  }
  return out;
}

export function statusLine(screen) {
  const c = composer(screen);
  let model = null, effort = null, mode = null, context = null;
  if (c?.chip) {
    // "Plan · DeepSeek V4.1 Flash 1214 OpenCode Go · high"
    const parts = c.chip.split(" · ").map((s) => s.trim()).filter(Boolean);
    const agent = (parts[0] ?? "").toLowerCase();
    mode = agent === "plan" ? "plan" : agent === "build" ? "default" : null;
    if (parts.length >= 2) model = parts[1];
    if (parts.length >= 3) effort = parts.at(-1).toLowerCase();
  }
  const m = FOOTER.exec(c?.footer ?? c?.below ?? "");
  if (m) context = Number(m[2]);
  return { model, effort, context, mode };
}

export function dialogKind(d, pending) {
  if (!d) return null;
  if (pending?.name === "AskUserQuestion" || d.tabs) return "ask";
  if (pending?.name === "ExitPlanMode") return "plan";
  return claudeDialogKind(d, pending) ?? "other";
}

export function optionLabel(o) {
  return claudeOptionLabel(o);
}
