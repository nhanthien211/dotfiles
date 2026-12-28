#!/usr/bin/env node
// Chat host: runs one provider CLI for one chat, owns its timeline and serves
// it to the Herdr mod over a token-protected loopback HTTP API. Started by
// the mod with `hc run --bg` in herdr-core; survives app quits, writes its
// registry entry under the app home, and reports status via OSC 7501.

import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, writeSync } from "node:fs";
import { join, dirname } from "node:path";
import { Chat } from "./chat.js";
import { PROVIDER_IDS, PROVIDERS } from "./providers/index.js";

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || i + 1 >= process.argv.length) return fallback;
  return process.argv[i + 1];
}
function jsonArg(name, fallback) {
  try {
    const v = arg(name);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

const chatId = arg("chat") || arg("id") || "c-" + randomBytes(4).toString("hex");
const provider = arg("provider") || "";
const folder = arg("cwd") || arg("folder") || process.cwd();
const appHome = arg("app-home") || join(process.env.HOME || process.env.USERPROFILE || process.cwd(), ".config", "herdr-app");
const stateDir = arg("state-dir") || join(appHome, "data", "chat");
const sessionsDir = join(stateDir, "sessions");
const session = arg("session") || null;
const command = arg("command") || null;
const extraArgs = jsonArg("args", []);
const envExtra = jsonArg("env", {});
const token = randomBytes(32).toString("hex");
const tokenBuf = Buffer.from(token);

if (!PROVIDER_IDS.includes(provider)) {
  process.stderr.write(`chat host: unknown provider "${provider}"\n`);
  process.exit(2);
}
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(stateDir, "attachments"), { recursive: true });

// ---- one host per chat (lock) ----
const lockPath = join(sessionsDir, `${chatId}.lock`);
function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
try {
  const old = JSON.parse(readFileSync(lockPath, "utf8"));
  if (old?.pid && old.pid !== process.pid && pidAlive(old.pid)) {
    process.stderr.write(`chat host: chat ${chatId} already has a host (pid ${old.pid})\n`);
    process.exit(3);
  }
} catch {}
try {
  writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: Date.now(), chat: chatId }), { mode: 0o600 });
} catch {}

const registryPath = join(sessionsDir, `${chatId}.json`);
// The title of the session this chat last showed, so reopening a chat brings
// its agent title back before the provider replays the session.
let savedTitle = null;
try {
  const prev = JSON.parse(readFileSync(registryPath, "utf8"));
  if (session && prev?.sessionId === session && typeof prev.title === "string" && prev.title) savedTitle = prev.title;
} catch {}
let port = null;
let server = null;
let chat = null;
let exiting = false;
let lastSeen = Date.now();

function writeRegistry(extra = {}) {
  const info = chat?.info ?? {};
  const entry = {
    v: 1,
    chat: chatId,
    provider,
    folder,
    pid: port ? process.pid : null,
    port: port,
    token,
    sessionId: info.sessionId ?? session ?? null,
    title: info.title ?? null,
    status: info.status ?? "starting",
    terminal: process.env.HC_TERMINAL_ID || null,
    startedAt: startedAt,
    updatedAt: Date.now(),
    ...extra,
  };
  try {
    const tmp = `${registryPath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(entry, null, 2), { mode: 0o600 });
    renameSync(tmp, registryPath);
  } catch {}
}
const startedAt = Date.now();
writeRegistry();

// ---- terminal integration ----
let lastStatus = "";
let lastTitle = "";
function osc7501(state) {
  const map = { working: "working", blocked: "blocked", idle: "done", error: "error", starting: "idle" };
  const s = `\u001b]7501;state=${map[state] ?? "idle"}:app=${provider}\u001b\\`;
  if (s === lastStatus) return;
  lastStatus = s;
  try {
    process.stdout.write(s);
  } catch {}
}
function osc0(title) {
  const clean = String(title ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 120);
  if (!clean || clean === lastTitle) return;
  lastTitle = clean;
  try {
    process.stdout.write(`\u001b]0;${clean}\u0007`);
  } catch {}
}
// What the agent row shows until the provider reports a session title.
function displayTitle(title) {
  const s = String(title ?? "").trim();
  return s || PROVIDERS[provider]?.name || provider;
}
function line(text) {
  try {
    process.stdout.write(String(text).replace(/\r?\n/g, "\r\n"));
  } catch {}
}

// Input parser for `hc send` / terminal (bracketed paste + Enter + Ctrl+C).
let inBuf = "";
let inPaste = false;
function feedInput(chunk) {
  let s = inBuf + chunk;
  inBuf = "";
  let i = 0;
  while (i < s.length) {
    if (inPaste) {
      const end = s.indexOf("\u001b[201~", i);
      if (end < 0) {
        inBuf = s.slice(i);
        return;
      }
      inBuf += s.slice(i, end);
      inPaste = false;
      i = end + 6;
      continue;
    }
    const ch = s[i];
    if (ch === "\u001b") {
      if (s.startsWith("\u001b[200~", i)) {
        inPaste = true;
        i += 6;
        continue;
      }
      // Skip CSI/SS3 escape sequences; a lone ESC aborts.
      if (s[i + 1] === "[" || s[i + 1] === "O") {
        let j = i + 2;
        while (j < s.length && !/[@-~]/.test(s[j])) j++;
        i = Math.min(s.length, j + 1);
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      const text = inBuf;
      inBuf = "";
      if (text.trim()) handleStdinSend(text);
      i++;
      if (ch === "\r" && s[i] === "\n") i++;
      continue;
    }
    if (ch === "\u0003") {
      inBuf = "";
      chat?.op("stop").catch(() => {});
      i++;
      continue;
    }
    if (ch === "\u007f" || ch === "\b") {
      inBuf = [...inBuf].slice(0, -1).join("");
      i++;
      continue;
    }
    if (ch >= " " || ch === "\t") inBuf += ch;
    i++;
  }
}
function handleStdinSend(text) {
  if (!chat) return;
  // `hc send` wraps messages from a parent agent in <hc from="…">…</hc>.
  const m = /^<hc(?:\s[^>]*)?>([\s\S]*?)<\/hc>\s*$/.exec(String(text).trim());
  const clean = (m ? m[1] : text).trim();
  if (!clean) return;
  const id = "hc-" + Date.now().toString(36) + "-" + randomBytes(3).toString("hex");
  chat.op("send", { id, text: clean, attachments: [], mode: "auto" }).catch((e) => line(`chat: ${e?.message ?? e}\n`));
}
try {
  if (process.stdin.isTTY) process.stdin.setRawMode?.(true);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => feedInput(d));
  process.stdin.on("error", () => {});
  process.stdin.resume();
} catch {}

// ---- HTTP ----
function auth(req) {
  try {
    const u = new URL(req.url, "http://127.0.0.1");
    const t = u.searchParams.get("token") || req.headers["x-chat-token"];
    if (typeof t !== "string") return null;
    const b = Buffer.from(t);
    if (b.length !== tokenBuf.length) return null;
    if (!timingSafeEqual(b, tokenBuf)) return null;
    // Reject browser origins: only local tools (no Origin) may talk to the host.
    const origin = req.headers.origin;
    if (origin && origin !== "null") return null;
    return u;
  } catch {
    return null;
  }
}
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(body);
}
function readBody(req, limit = 4 << 20) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch (e) {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

server = createServer(async (req, res) => {
  const u = auth(req);
  if (!u) {
    res.writeHead(401, { "content-type": "text/plain" });
    res.end("unauthorized");
    return;
  }
  try {
    lastSeen = Date.now();
    if (req.method === "GET" && u.pathname === "/state") {
      const since = Number(u.searchParams.get("since"));
      if (!chat) return sendJson(res, 200, { seq: 0, needSnapshot: true });
      return sendJson(res, 200, chat.stateSince(Number.isFinite(since) && u.searchParams.has("since") ? since : -1));
    }
    if (req.method === "GET" && u.pathname === "/snapshot") {
      if (!chat) {
        return sendJson(res, 200, { sid: "none", seq: 0, info: {}, queue: { steer: [], followUp: [] }, total: 0, offset: 0, next: null, blocks: [] });
      }
      const sid = u.searchParams.get("sid") || null;
      const offset = Number(u.searchParams.get("offset"));
      return sendJson(res, 200, chat.snapshotPage(sid, Number.isFinite(offset) ? offset : 0));
    }
    if (req.method === "POST" && u.pathname === "/op") {
      const body = await readBody(req);
      if (!chat) throw new Error("host is starting");
      if (!body || typeof body.op !== "string") throw new Error("missing op");
      if (body.op === "close") {
        sendJson(res, 200, { ok: true, data: {} });
        shutdown(0);
        return;
      }
      const data = await chat.op(body.op, body.args && typeof body.args === "object" ? body.args : {});
      sendJson(res, 200, { ok: true, data: data ?? {} });
      return;
    }
    sendJson(res, 404, { error: "not found" });
  } catch (e) {
    sendJson(res, 200, { ok: false, error: e?.message ?? String(e) });
  }
});

server.listen(0, "127.0.0.1", async () => {
  port = server.address().port;
  writeRegistry();
  chat = new Chat({
    id: chatId,
    provider,
    folder,
    session,
    title: savedTitle,
    dataDir: stateDir,
    figureDir: join(stateDir, "figures"),
    command,
    args: extraArgs,
    env: envExtra,
    log: (m) => log(`[${new Date().toISOString()}] ${m}\n`),
    hooks: {
      status: (s) => {
        osc7501(s);
        writeRegistry();
      },
      title: (t) => {
        osc0(displayTitle(t));
        writeRegistry();
      },
      transcript: (t) => line(t),
      registry: () => writeRegistry(),
    },
  });
  chat.hooks = {
    status: (s) => {
      osc7501(s);
      writeRegistry();
    },
    title: (t) => {
      osc0(displayTitle(t));
      writeRegistry();
    },
    transcript: (t) => line(t),
    registry: () => writeRegistry(),
    onPatch: () => {},
  };
  osc0(displayTitle(chat.info.title));
  writeRegistry();
  try {
    await chat.start();
  } catch (e) {
    log(`start failed: ${e?.message ?? e}\n`);
  }
});

let logFd = null;
try {
  logFd = openSync(join(stateDir, "host.log"), "a", 0o600);
} catch {}
function log(text) {
  const clean = String(text ?? "").replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
  if (logFd !== null) {
    try {
      writeSync(logFd, clean);
    } catch {}
  }
}

async function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  try {
    if (chat) await chat.dispose();
  } catch {}
  writeRegistry({ pid: null, port: null, status: "closed" });
  try {
    server?.close();
  } catch {}
  try {
    if (logFd !== null) closeSync(logFd);
  } catch {}
  try {
    unlinkSync(lockPath);
  } catch {}
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode?.(false);
  } catch {}
  setTimeout(() => process.exit(code), 50);
}
// A host nobody is watching (the chat tab was closed, or the app stayed shut)
// exits on its own; a reconnecting mod within the grace window reattaches.
setInterval(() => {
  if (exiting || !chat) return;
  const idle = Date.now() - lastSeen;
  const limit = chat.running ? 300_000 : 30_000;
  if (idle > limit) shutdown(0);
}, 5000).unref?.();

process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
process.on("uncaughtException", (e) => {
  log(`uncaught: ${e?.stack ?? e}\n`);
  try {
    line(`\nchat host error: ${e?.message ?? e}\n`);
  } catch {}
});
process.on("unhandledRejection", (e) => {
  log(`unhandled: ${e?.stack ?? e}\n`);
});
