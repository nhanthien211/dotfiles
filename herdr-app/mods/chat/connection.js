// Mod side of the chat host: starts it in herdr-core with `hc run --bg`,
// polls its token-protected loopback HTTP API, and sends operations.
// Only localhost is contacted; no provider endpoints are called by the mod.

import { appHome, exec, focused, hc, readTextFile, spaces, window as appWindow } from "herdr";
import { message } from "./util.js";

export const dataDir = () => `${appHome()}/data/chat`;
export const registryPath = (chat) => `${dataDir()}/sessions/${chat}.json`;

export async function readRegistry(chat) {
  try {
    const text = await readTextFile(registryPath(chat));
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

export async function resolveNode() {
  try {
    if ((appWindow()?.platform ?? "") === "windows" || (typeof process !== "undefined" && process.platform === "win32")) {
      const r = await exec("where", ["node"], { timeout: 4000 }).catch(() => null);
      const p = r?.code === 0 ? r.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) : null;
      if (p) return p;
    } else {
      const r = await exec("/bin/sh", ["-lc", "command -v node 2>/dev/null || true"], { timeout: 4000 }).catch(() => null);
      const p = r?.stdout?.trim().split(/\r?\n/).find(Boolean);
      if (p) return p;
    }
  } catch {}
  return "node";
}

export async function detectProviders() {
  const ids = ["opencode", "pi", "omp", "claude", "codex"];
  const out = {};
  try {
    const win = (appWindow()?.platform ?? "") === "windows";
    if (win) {
      for (const id of ids) {
        const r = await exec("where", [id], { timeout: 3000 }).catch(() => null);
        if (r?.code === 0 && r.stdout.trim()) out[id] = r.stdout.split(/\r?\n/)[0].trim();
      }
    } else {
      const dirs = [
        '"$HOME/.opencode/bin"', '"$HOME/.local/bin"', '"$HOME/.bun/bin"', '"$HOME/.claude/local"',
        '"/opt/homebrew/bin"', '"/usr/local/bin"', '"$HOME"/.nvm/versions/node/*/bin',
      ].join(" ");
      const scan = ids.map((id) => `p=$(command -v ${id} 2>/dev/null); [ -n "$p" ] && printf '%s=%s\\n' ${id} "$p"`).join("; ");
      const script = `for d in ${dirs}; do [ -d "$d" ] && PATH="$d:$PATH"; done; ${scan}; true`;
      for (const shell of ["/bin/sh", "/bin/zsh"]) {
        const r = await exec(shell, ["-lc", script], { timeout: 7000 }).catch(() => null);
        if (r?.stdout) {
          for (const line of r.stdout.split(/\r?\n/)) {
            const m = /^([a-z]+)=(.+)$/.exec(line.trim());
            if (m && ids.includes(m[1]) && !out[m[1]]) out[m[1]] = m[2];
          }
        }
        if (Object.keys(out).length === ids.length) break;
      }
    }
  } catch {}
  return out;
}

export function resolveFolder() {
  try {
    const f = focused?.();
    if (f?.cwd) return f.cwd;
    if (f?.space) {
      const sp = spaces?.()?.find((s) => s.id === f.space);
      if (sp?.folder) return sp.folder;
    }
    const active = spaces?.()?.find((s) => s.active);
    if (active?.folder) return active.folder;
  } catch {}
  return appHome();
}

export class Connection {
  // opts: { chat, provider, folder, session, onSnapshot(snap), onPatch(patch), onStatus(status, error), onInfo(info) }
  constructor(opts) {
    this.o = opts;
    this.chat = opts.chat;
    this.provider = opts.provider;
    this.folder = opts.folder;
    this.session = opts.session ?? null;
    this.entry = null;
    this.port = null;
    this.token = null;
    this.terminal = null;
    this.seq = -1;
    this.status = "connecting";
    this.error = null;
    this.closed = false;
    this.starting = false;
    this.started = false;
    this.allowStart = true;
    this.hadConnection = false;
    this.pollDelay = 150;
    this.failures = 0;
    this.lastRegistryCheck = 0;
    this.onChange = opts.onChange ?? (() => {});
  }

  setStatus(status, error = null, cx = null) {
    if (this.status === status && this.error === error) return;
    this.status = status;
    this.error = error;
    this.o.onStatus?.(status, error, cx);
    if (cx) this.onChange(cx);
  }

  start(cx) {
    cx.spawn(async (cx) => {
      while (!this.closed) {
        try {
          const visible = appWindow()?.visible !== false;
          if (!this.port || !this.token) {
            await this.ensureHost(cx);
            if (!this.port || !this.token) {
              await cx.sleep(350);
              continue;
            }
          }
          if (this.seq < 0) {
            const snap = await this.fetchSnapshot(cx);
            this.failures = 0;
            this.hadConnection = true;
            if (this.status !== "connected") this.setStatus("connected", null, cx);
            this.seq = snap.seq ?? 0;
            this.o.onSnapshot?.(snap, cx);
            this.working = snap.info?.status === "working";
          } else {
            const url = `http://127.0.0.1:${this.port}/state?token=${encodeURIComponent(this.token)}&since=${this.seq}`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`host returned ${res.status}`);
            const data = await res.json();
            this.failures = 0;
            this.hadConnection = true;
            if (this.status !== "connected") this.setStatus("connected", null, cx);
            if (data.needSnapshot) {
              const snap = await this.fetchSnapshot(cx);
              this.seq = snap.seq ?? 0;
              this.o.onSnapshot?.(snap, cx);
              this.working = snap.info?.status === "working";
            } else if (data.snapshot) {
              this.seq = data.snapshot.seq ?? 0;
              this.o.onSnapshot?.(data.snapshot, cx);
              this.working = data.snapshot.info?.status === "working";
            } else if (data.patches) {
              for (const p of data.patches) this.o.onPatch?.(p, cx);
              this.seq = data.seq;
              const last = data.patches[data.patches.length - 1];
              if (last?.info) this.working = last.info.status === "working";
            } else if (data.same) {
              // nothing changed
            }
          }
          this.o.onChange?.(cx);
          this.pollDelay = this.working ? 140 : (visible ? 500 : 1500);
          this.step = `sleep ${this.pollDelay}`;
          await cx.sleep(this.pollDelay);
        } catch (e) {
          this.failures++;
          this.lastError = String(e?.stack ?? e?.message ?? e).slice(0, 300);
          if (this.hadConnection && this.failures >= 2) {
            // A host that was connected and is gone now needs an explicit Restart.
            this.allowStart = false;
            this.port = null;
            this.token = null;
            this.setStatus("failed", "The chat host stopped", cx);
            await cx.sleep(1200);
          } else {
            this.o.onStatus?.("reconnecting", message(e), cx);
            this.port = null;
            this.token = null;
            await cx.sleep(Math.min(5000, 300 + this.failures * 400));
          }
        }
      }
    });
  }

  // Full state is fetched in bounded pages: Herdr's mod fetch rejects a
  // response over 8 MiB, and a long resumed session can exceed that.
  async fetchSnapshot(cx) {
    let sid = null;
    let offset = 0;
    let blocks = [];
    let info = null;
    let queue = null;
    let seq = 0;
    for (let n = 0; n < 4000; n++) {
      const url = `http://127.0.0.1:${this.port}/snapshot?token=${encodeURIComponent(this.token)}${sid ? `&sid=${encodeURIComponent(sid)}&offset=${offset}` : ""}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`host snapshot returned ${res.status}`);
      const page = await res.json();
      if (sid && page.sid !== sid) {
        // The frozen snapshot expired; this page starts over at offset 0.
        blocks = [];
        offset = 0;
      }
      sid = page.sid ?? sid;
      seq = page.seq ?? seq;
      info = page.info ?? info;
      queue = page.queue ?? queue;
      const list = Array.isArray(page.blocks) ? page.blocks : [];
      blocks.push(...list);
      if (page.next == null) {
        return { seq, info: info ?? {}, queue: queue ?? { steer: [], followUp: [] }, blocks };
      }
      if (!list.length && page.next === offset) throw new Error("snapshot did not advance");
      offset = page.next;
      if (cx?.sleep) await cx.sleep(5);
    }
    throw new Error("snapshot was too large");
  }

  async ensureHost(cx) {
    if (this.starting) return;
    if (!this.allowStart) return;
    const entry = await readRegistry(this.chat);
    this.entry = entry;
    if (entry?.port && entry?.token && entry?.pid) {
      this.port = entry.port;
      this.token = entry.token;
      this.terminal = entry.terminal ?? this.terminal;
      // Probe once; if the port is stale we fall through to restart logic.
      try {
        const r = await fetch(`http://127.0.0.1:${entry.port}/state?token=${encodeURIComponent(entry.token)}&since=-1`);
        if (r.ok) return;
      } catch {}
      // A registry entry with a pid that is alive may still be starting: wait a little.
      if (entry.startedAt && Date.now() - entry.startedAt < 12_000) return;
      // Stale: clear local view and start/resume a new host.
      this.port = null;
      this.token = null;
      if (this.session == null && entry.sessionId) this.session = entry.sessionId;
    } else if (entry?.sessionId && this.session == null) {
      this.session = entry.sessionId;
    }
    if (this.folder && !this.folderExists) {
      // Let host report bad folder; don't block here.
    }
    await this.startHost(cx);
  }

  async startHost(cx) {
    this.starting = true;
    this.setStatus("starting", null, cx);
    try {
      const node = await resolveNode();
      const host = `${appHome().replace(/\\/g, "/")}/mods/chat/host/main.js`;
      const args = [
        "run", "--bg", "--json", "--keep", "--no-parent",
        "--cwd", this.folder,
        "--label", `chat.chat=${this.chat}`,
        "--",
        node, host,
        "--chat", this.chat,
        "--provider", this.provider,
        "--cwd", this.folder,
        "--state-dir", dataDir(),
        "--app-home", appHome(),
        ...(this.session ? ["--session", String(this.session)] : []),
      ];
      const r = await hc(args);
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || `hc run failed`).trim());
      try {
        const out = JSON.parse(r.stdout);
        this.terminal = out?.address ?? this.terminal;
      } catch {}
      // Wait for the host to write its registry and answer.
      for (let i = 0; i < 80 && !this.closed; i++) {
        const e = await readRegistry(this.chat);
        if (e?.port && e?.token && e?.pid) {
          this.entry = e;
          this.port = e.port;
          this.token = e.token;
          this.terminal = e.terminal ?? this.terminal;
          return;
        }
        await cx.sleep(200);
      }
      throw new Error("the chat host did not start in time");
    } catch (e) {
      this.allowStart = false;
      this.setStatus("failed", message(e), cx);
      this.port = null;
      this.token = null;
    } finally {
      this.starting = false;
    }
  }

  async req(op, args = {}, cx = null) {
    if (!this.port || !this.token) throw new Error("not connected to the chat host");
    const res = await fetch(`http://127.0.0.1:${this.port}/op?token=${encodeURIComponent(this.token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, args }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || `${op} failed`);
    return data.data ?? {};
  }

  async restart(cx) {
    this.port = null;
    this.token = null;
    this.seq = -1;
    this.failures = 0;
    this.allowStart = true;
    this.hadConnection = false;
    this.setStatus("starting", null, cx);
    const e = await readRegistry(this.chat);
    if (e?.sessionId) this.session = e.sessionId;
    await this.ensureHost(cx);
  }

  async close(graceful = true) {
    this.closed = true;
    if (graceful && this.port && this.token) {
      try {
        await fetch(`http://127.0.0.1:${this.port}/op?token=${encodeURIComponent(this.token)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "close" }),
        });
      } catch {}
    }
  }
}
