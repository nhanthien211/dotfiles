// Typing into OpenCode's TUI terminal. A message is sent with `hc send` (paste + Enter);
// a key is pressed with `hc keys`. OpenCode keeps its own prompt box and queued input, so
// the provider checks the prompt is free before sending and never types into a blocked
// permission/question dialog.
import { promptBody, parseDialog, rawDialog, statusLine } from "./live.js";
import { isOpencode } from "./proc.js";
export { contentToMessage, messageToContent, imageParts } from "../../content.js";

export const NOTES = {
  empty: "Nothing to send",
  gone: "OpenCode isn't running",
  blocked: "OpenCode is waiting for an answer",
  working: "OpenCode is busy",
  draft: "The terminal's prompt has text typed in it: finish it there first",
  failed: "Didn't send",
  changed: "The question changed: look again",
  nomode: "This session doesn't have that mode",
  cancelled: "Not sent: it's back in the box",
};
const refuse = (reason) => ({ ok: false, reason, note: NOTES[reason] });
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
export const cleanText = (text) => String(text ?? "").replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
const dash = (text) => (text.startsWith("-") ? ["--"] : []);
const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

export const startsNewSession = (text) => /^\/new(?:\s|$)/.test(text);

export function returnedPrompt(job, prompt) {
  const typed = cleanText(job.text), received = cleanText(prompt);
  if (!received) return false;
  return received === typed || received.includes(typed) || typed.includes(received);
}

/** Timeline receipt helpers. OpenCode records user prompts as plain text, so a receipt is
 *  matched by the same normalized text (and picture count when present). */
export function receiptText(text, count) {
  const value = cleanText(text);
  if (!count) return value;
  return value;
}

export function matchesReceipt(job, row) {
  if (!row || row.kind !== "user") return false;
  const text = cleanText(job.text);
  const actual = cleanText(row.text);
  const count = job.images?.length ?? 0;
  if ((row.images?.length ?? 0) !== count) return false;
  if (actual === text) return true;
  return Boolean(count && receiptText(actual, count) === receiptText(text, count));
}

export function matchesStamp(job, row, stamp) {
  if (!row || row.kind !== "user") return false;
  if (job.imageCount !== (row.images?.length ?? 0)) return false;
  const text = cleanText(row.text);
  return stamp(text) === job.stamp || (job.imageCount > 0 && stamp(receiptText(row.text, job.imageCount)) === job.stamp);
}

/** What a message pastes as: each picture's path on its own line, then the text. */
export function messageText(text, images = []) {
  const paths = (images ?? []).map((p) => String(p).replace(CONTROL, "").trim()).filter(Boolean);
  const t = cleanText(text);
  if (paths.length === 1 && t === paths[0]) return t;
  return [...paths, t].filter(Boolean).join("\n");
}

export async function stateOf(io, terminal) {
  if (!/^[\w][\w:./-]*$/.test(terminal ?? "")) return { live: false };
  const r = await io.hc(["get", "--json", terminal]).catch(() => null);
  const k = r?.code === 0 ? parseJson(r.stdout) : null;
  if (k?.state !== "live" || !isOpencode(k)) return { live: false };
  return { live: true, status: k.status?.state ?? k.report?.state ?? k.status ?? null };
}

export const readScreen = async (io, terminal) => (await io.hc(["read", terminal, "--lines", "0"]).catch(() => null))?.stdout ?? "";

export async function sendText(io, terminal, raw, { images = [], steer = false } = {}) {
  const text = messageText(raw, images);
  if (!text) return refuse("empty");
  const now = await stateOf(io, terminal);
  if (io.cancelled?.()) return refuse("cancelled");
  if (!now.live) return refuse("gone");
  if (now.status === "blocked") return refuse("blocked");
  if (now.status === "working" && !steer) return refuse("working");
  const screen = await readScreen(io, terminal);
  const body = promptBody(screen);
  if (io.cancelled?.()) return refuse("cancelled");
  if (!body) return { ...refuse("blocked"), promptMissing: true };
  if (body.text) return refuse("draft");
  io.expectedPrompt = body.text;
  if ((io.verify && !await io.verify()) || io.cancelled?.() || io.typing?.() === false) return refuse("cancelled");
  io.typing?.();
  const submitted = io.hc(["send", terminal, ...dash(text), text]).catch(() => null);
  io.dispatched?.();
  const sent = await submitted;
  if (sent?.code !== 0) return refuse(/blocked/i.test(sent?.stderr ?? "") ? "blocked" : "failed");
  return { ok: true };
}

export async function sendCommand(io, terminal, command) {
  const name = String(command).slice(1).split(/\s/)[0];
  const r = await sendText(io, terminal, command);
  if (!r.ok) return r;
  return r;
}

export async function interrupt(io, terminal, { pending = false } = {}) {
  const now = await stateOf(io, terminal);
  if (!now.live) return refuse("gone");
  if (now.status === "blocked") return refuse("blocked");
  if (now.status !== "working" && !pending) return { ok: true, waiting: true };
  if (now.status !== "working" && !promptBody(await readScreen(io, terminal))) return refuse("blocked");
  if (io.cancelled?.()) return refuse("cancelled");
  if (now.status === "working") io.working?.();
  const args = now.status === "working" ? ["interrupt", "--json", "--timeout", "2", terminal] : ["keys", terminal, "esc"];
  const r = await io.hc(args).catch(() => null);
  const outcome = parseJson(r?.stdout)?.outcome;
  if (r?.code !== 0 || (outcome && outcome !== "stopped")) return { ok: false, note: "Couldn't confirm the stop. Check the terminal." };
  return { ok: true, stopped: outcome === "stopped" };
}

export async function settled(io, terminal, ms = 6000) {
  for (let waited = 0; waited <= ms; waited += 300) {
    const s = await stateOf(io, terminal);
    if (!s.live) return false;
    if (s.status !== "working") return true;
    await io.pause(300);
  }
  return false;
}

async function unblocked(io, terminal, ms = 4000) {
  for (let waited = 0; waited <= ms; waited += 250) {
    const s = await stateOf(io, terminal);
    if (!s.live) return false;
    if (s.status !== "blocked") return true;
    await io.pause(250);
  }
  return false;
}

export async function switchMode(io, terminal, target) {
  const modeOf = async () => statusLine(await readScreen(io, terminal)).mode ?? null;
  const want = target === "plan" ? "plan" : target === "default" ? "default" : null;
  if (!want) return refuse("nomode");
  const start = await modeOf();
  if (start === want) return { ok: true };
  if (start == null) return refuse("nomode");
  for (let i = 0; i < 4; i++) {
    const r = await io.hc(["keys", terminal, "tab"]).catch(() => null);
    if (r?.code !== 0) return refuse("failed");
    let now = start;
    for (let w = 0; w < 6 && now === start; w++) { await io.pause(200); now = await modeOf(); }
    if (now === want) return { ok: true };
    if (now === start) return refuse("nomode");
  }
  return refuse("nomode");
}

export async function answer(io, terminal, sig, n) {
  const now = await stateOf(io, terminal);
  if (!now.live) return refuse("gone");
  const d = parseDialog(await readScreen(io, terminal));
  if (!d || d.sig !== sig) return refuse("changed");
  if (d.options?.length && !d.options.some((o) => o.n === n)) return refuse("changed");
  io.dialogSig = sig;
  const r = await io.hc(["keys", terminal, String(n)]).catch(() => null);
  return r?.code === 0 ? { ok: true } : refuse("failed");
}

export async function cancelDialog(io, terminal, sig) {
  if (!(await stateOf(io, terminal)).live) return refuse("gone");
  const screen = await readScreen(io, terminal);
  const d = parseDialog(screen) ?? rawDialog(screen);
  if (!d || d.sig !== sig) return refuse("changed");
  io.dialogSig = sig;
  const r = await io.hc(["keys", terminal, "esc"]).catch(() => null);
  return r?.code === 0 ? { ok: true } : refuse("failed");
}

export async function declineWith(io, terminal, sig, text) {
  const d = parseDialog(await readScreen(io, terminal));
  if (!d || d.sig !== sig) return refuse("changed");
  const r = await io.hc(["keys", terminal, "esc"]).catch(() => null);
  if (r?.code !== 0) return refuse("failed");
  if (!cleanText(text)) return { ok: true };
  await unblocked(io, terminal);
  await settled(io, terminal, 4000);
  return sendText(io, terminal, text);
}

export async function answerAsk(io, terminal, sig, questions, answers) {
  // Best-effort keyboard translation for OpenCode's question prompt. Single choices are
  // picked by moving to the chosen row and confirming; free text is typed and confirmed.
  io.dialogSig = sig;
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i], a = answers[i] ?? {};
    const picks = a.picks ?? [];
    const other = String(a.other ?? "").trim();
    if (picks.length) {
      for (let k = 0; k < picks[0]; k++) {
        const r = await io.hc(["keys", terminal, "down"]).catch(() => null);
        if (r?.code !== 0) return refuse("failed");
        await io.pause(120);
      }
      const r = await io.hc(["keys", terminal, q.multiSelect && !other ? "space" : "enter"]).catch(() => null);
      if (r?.code !== 0) return refuse("failed");
      await io.pause(250);
    }
    if (other) {
      const r = await io.hc(["send", "--force", terminal, ...dash(other), other]).catch(() => null);
      if (r?.code !== 0) return refuse("failed");
      await io.pause(250);
    }
  }
  const last = await io.hc(["keys", terminal, "enter"]).catch(() => null);
  return last?.code === 0 ? { ok: true } : refuse("failed");
}

export async function pressKey(io, terminal, key) {
  const now = await stateOf(io, terminal);
  if (!now.live) return refuse("gone");
  if (now.status === "blocked") return refuse("blocked");
  // OpenCode cycles Build/Plan with Tab; accept Shift+Tab from the chat's shortcut too.
  const k = key === "shift+tab" ? "tab" : key;
  const r = await io.hc(["keys", terminal, k]).catch(() => null);
  return r?.code === 0 ? { ok: true } : refuse("failed");
}
