// Read-only provider adapters. Claude comes from a cached status-line reading,
// Codex from its newest session log, OpenCode from the Go usage endpoint. Every
// external step is capped by `race` so a wedged CLI cannot leave the bar blank.

import { exec, home, readTextFile } from "herdr";
import { NAMES, count, errorText, ms, pct, planName, windowLabel } from "./format.js";

export const USAGE = "https://opencode.ai/inference/go/v1/usage";

// A promise that cannot outlive the mod.
async function race(promise, cx, limit, what) {
  const result = await Promise.race([
    Promise.resolve(promise).then((value) => ({ value }), (error) => ({ error })),
    cx.sleep(limit).then(() => ({ timeout: true })),
  ]);
  if (result.timeout) throw new Error(`${what} timed out`);
  if (result.error) throw result.error;
  return result.value;
}

export async function readClaude() {
  const paths = [
    `${home()}/.cache/herdr-provider-usage/claude.json`,
    `${home()}/.cache/over9k/usage/claude.json`,
  ];
  let raw = null;
  let from = null;
  for (const path of paths) {
    try {
      raw = JSON.parse(await readTextFile(path));
      from = path;
      break;
    } catch {
      // try the next cache
    }
  }
  if (!raw) {
    return { limits: [], note: "No Claude data. Set up helpers/claude-statusline.sh.", source: "Claude status line" };
  }
  const at = ms(raw.at);
  if (raw.api || raw.bedrock || raw.billed) {
    return { at, limits: [], note: `Billed by ${raw.api ?? raw.bedrock ?? "use"}; no plan limits.`, source: "Claude" };
  }

  const limits = [];
  const add = (label, w) => {
    if (!w) return;
    const used = w.used_percentage ?? w.used_percent;
    if (!Number.isFinite(Number(used))) return;
    limits.push({ label, percent: pct(used), resetsAt: ms(w.resets_at) });
  };
  add("5h", raw.five_hour);
  add("7d", raw.seven_day);

  // Claude can also report a model week or a spend limit. Keep the fullest
  // one as the third window; the card never grows past three rows.
  const extras = [
    ["Opus", raw.seven_day_opus],
    ["Sonnet", raw.seven_day_sonnet],
    ["$", raw.spend_limit],
  ]
    .filter(([, w]) => w && Number.isFinite(Number(w.used_percentage ?? w.used_percent)))
    .sort((a, b) => Number(b[1].used_percentage ?? b[1].used_percent) - Number(a[1].used_percentage ?? a[1].used_percent));
  for (const [label, w] of extras) {
    if (limits.length >= 3) break;
    add(label, w);
  }

  if (!limits.length) {
    return { at, limits: [], note: "Claude has not reported limits yet.", source: "Claude status line" };
  }
  return {
    at,
    plan: raw.plan ?? null,
    limits,
    source: from.includes("over9k") ? "Over9k status line" : "Claude status line",
  };
}

// The newest Codex rollout, its mtime, and the last rate_limits line. No jq:
// the last line is parsed in JS so the mod has no JSON dependency.
const CODEX = `f=$(ls -t "\${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/*.jsonl 2>/dev/null | head -n 1)
[ -n "$f" ] || exit 3
m=$(stat -f %m "$f" 2>/dev/null || stat -c %Y "$f" 2>/dev/null || echo 0)
printf '%s\\n' "$m"
grep '"rate_limits"' "$f" | tail -n 1`;

export async function readCodex() {
  const r = await exec("sh", ["-c", CODEX], { timeout: 15000 }).catch(() => null);
  if (!r || r.code === 3) {
    return { limits: [], note: "No Codex session yet.", source: "Codex session" };
  }
  if (r.code !== 0) {
    return { limits: [], note: "Could not read the Codex session.", source: "Codex session" };
  }
  const lines = r.stdout.split("\n");
  const at = Number(lines[0]) * 1000 || null;
  const line = lines.slice(1).join("\n").trim();
  if (!line) return { at, limits: [], note: "No rate limits in the last Codex turn.", source: "Codex session" };

  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return { at, limits: [], note: "Codex wrote a limit line this mod cannot read.", source: "Codex session" };
  }
  const rl = event.payload?.rate_limits ?? event.rate_limits ?? null;
  if (!rl) return { at, limits: [], note: "No rate limits in the last Codex turn.", source: "Codex session" };

  // Classify by window length, not primary/secondary: on some plans primary
  // is the weekly window. Keep one row per length.
  const seen = new Set();
  const limits = [];
  for (const w of [rl.primary, rl.secondary]) {
    if (!w) continue;
    const label = windowLabel(w.window_minutes);
    if (seen.has(label)) continue;
    seen.add(label);
    const resetsAt = w.resets_at != null
      ? ms(w.resets_at)
      : w.resets_in_seconds != null
        ? Date.now() + Number(w.resets_in_seconds) * 1000
        : null;
    limits.push({ label, percent: pct(w.used_percent), resetsAt, minutes: Number(w.window_minutes) || null });
  }
  limits.sort((a, b) => (a.minutes ?? 1e9) - (b.minutes ?? 1e9));

  const note = rl.rate_limit_reached_type ? `Limit reached: ${rl.rate_limit_reached_type}.` : null;
  if (!limits.length) return { at, limits: [], note: note ?? "No rate limits in the last Codex turn.", source: "Codex session" };
  return { at, plan: planName(rl.plan_type), limits, note, source: "Codex session" };
}

let keyCache = null;
let keyCacheAt = 0;
function rememberKey(key) {
  keyCache = key;
  keyCacheAt = Date.now();
  return key;
}

async function opencodeKey(cx) {
  if (keyCache && Date.now() - keyCacheAt < 5 * 60 * 1000) return keyCache;

  // OpenCode v2 keeps credentials in its SQLite database. Read the table
  // directly: a short query beats a cold `opencode api` start.
  try {
    const r = await race(
      exec("sqlite3", ["-json", `${home()}/.local/share/opencode/opencode.db`, "select integration_id, active, value from credential;"], { timeout: 3000 }),
      cx,
      4000,
      "OpenCode credentials",
    );
    if (r.code === 0) {
      const rows = JSON.parse(r.stdout || "[]");
      for (const id of ["opencode", "opencode-go"]) {
        const row = rows.find((x) => x.integration_id === id && x.active !== 0);
        if (!row) continue;
        const value = JSON.parse(row.value);
        const key = value?.key ?? value?.access;
        if (typeof key === "string" && key) return rememberKey(key);
      }
    }
  } catch {
    // no v2 database, or sqlite3 unavailable
  }

  // A v2 server whose database is elsewhere still answers its CLI.
  const bin = await findOpencode(cx);
  if (bin) {
    try {
      const r = await race(exec(bin, ["api", "credential.list"], { timeout: 4000 }), cx, 5000, "OpenCode credentials");
      if (r.code === 0) {
        const data = JSON.parse(r.stdout)?.data ?? [];
        for (const id of ["opencode", "opencode-go"]) {
          const c = data.find((x) => x.integrationID === id && x.active !== false);
          const key = c?.value?.key ?? c?.value?.access;
          if (typeof key === "string" && key) return rememberKey(key);
        }
      }
    } catch {
      // an older CLI without the credential route
    }
  }

  // OpenCode v1 (and v2 when it still wrote this file).
  try {
    const auth = JSON.parse(await readTextFile(`${home()}/.local/share/opencode/auth.json`));
    const entry = auth["opencode-go"] ?? auth.opencode;
    const key = entry?.key ?? entry?.access ?? entry?.token;
    if (typeof key === "string" && key) return rememberKey(key);
  } catch {
    // no stored login
  }
  try {
    const r = await exec("sh", ["-c", 'printf %s "${OPENCODE_API_KEY:-}"'], { timeout: 5000 });
    const key = r.stdout.trim();
    if (key) return rememberKey(key);
  } catch {
    // no environment key
  }
  return null;
}

// The app's exec environment may not carry the shell's PATH, and OpenCode's
// installer puts its binary under the home folder. Find it once.
let opencodeBin;
async function findOpencode(cx) {
  if (opencodeBin !== undefined) return opencodeBin;
  for (const bin of [`${home()}/.opencode/bin/opencode`, "opencode"]) {
    try {
      const r = await race(exec(bin, ["--version"], { timeout: 3000 }), cx, 4000, "opencode");
      if (r.code === 0) {
        opencodeBin = bin;
        return bin;
      }
    } catch {
      // try the next location
    }
  }
  opencodeBin = null;
  return null;
}

// A fetch that gives up, without leaving a rejecting loser behind.
async function fetchWithin(promise, cx, limit) {
  const result = await Promise.race([
    Promise.resolve(promise).then((value) => ({ value }), (error) => ({ error })),
    cx.sleep(limit).then(() => ({ timeout: true })),
  ]);
  if (result.timeout) throw new Error("request timed out");
  if (result.error) throw result.error;
  return result.value;
}

// Three OpenCode meters from either shape: the Go endpoint (ISO reset) or the
// running server's usage route (epoch ms).
function opencodeLimits(meters, iso) {
  return [
    ["5h", meters.rolling ?? meters.rolling5h],
    ["7d", meters.weekly],
    ["30d", meters.monthly],
  ]
    .map(([label, m]) => m && {
      label,
      percent: pct(m.percent),
      resetsAt: iso ? ms(Date.parse(m.resetsAt)) : ms(m.resetsAt),
      limited: m.status === "rate-limited" || Boolean(m.limited),
    })
    .filter(Boolean);
}

export async function readOpenCode(cx, deep) {
  let firstError = null;
  let key = null;
  try {
    key = await race(opencodeKey(cx), cx, 9000, "OpenCode key");
  } catch (e) {
    firstError = errorText(e);
  }

  if (key) {
    try {
      const res = await fetchWithin(
        fetch(USAGE, {
          headers: {
            Authorization: `Bearer ${key}`,
            "User-Agent": "herdr-provider-usage/1.0",
          },
        }),
        cx,
        10000,
      );
      if (!res.ok) {
        if (res.status === 401) {
          keyCache = null;
          keyCacheAt = 0;
        }
        throw new Error(res.status === 401 ? "key expired" : res.status === 403 ? "Go subscription required" : `HTTP ${res.status}`);
      }
      const body = await res.json();
      const limits = opencodeLimits(body.usage ?? body, true);
      if (limits.length) return { at: Date.now(), limits, source: "Go usage API" };
      throw new Error("no limits in response");
    } catch (e) {
      firstError = errorText(e);
    }
  } else {
    firstError = firstError ?? "no key";
  }

  // No usable key: ask the running OpenCode server, which owns its login.
  const bin = await findOpencode(cx);
  if (bin) {
    try {
      const r = await race(exec(bin, ["api", "experimental.usage.limits"], { timeout: 8000 }), cx, 9000, "OpenCode server");
      if (r.code === 0) {
        const body = JSON.parse(r.stdout);
        const go = body.data?.go;
        if (go) {
          const limits = opencodeLimits(go, false);
          if (limits.length) return { at: Date.now(), plan: "Go", limits, source: "OpenCode server" };
        }
      }
    } catch {
      // server not running, or not signed in to Console
    }
  }

  // Last resort: local token/cost stats, only when the card asks for detail.
  if (deep && bin) {
    try {
      const r = await race(exec(bin, ["stats", "--json", "--days", "7"], { timeout: 15000 }), cx, 16000, "OpenCode stats");
      if (r.code === 0) {
        const s = JSON.parse(r.stdout);
        const tokens = s.tokens ?? {};
        const cost = Number(s.cost) ? `$${Number(s.cost).toFixed(2)}` : "included";
        return {
          at: Date.now(),
          limits: [],
          error: firstError ? `Limits unavailable (${firstError})` : "Limits unavailable",
          short: firstError ?? "unavailable",
          info: `Local 7d: ${count(tokens.input)} in · ${count(tokens.output)} out · ${cost}`,
          source: "local stats",
        };
      }
    } catch {
      // stats unavailable too
    }
  }

  return {
    limits: [],
    error: firstError ?? "OpenCode data unavailable",
    short: firstError ?? "unavailable",
    source: "Go usage API",
  };
}

export async function readAll(ids, cx, deep) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const read = id === "claude" ? readClaude() : id === "codex" ? readCodex() : readOpenCode(cx, deep);
      out[id] = await race(read, cx, 25000, `${NAMES[id]} data`);
    } catch (e) {
      out[id] = { limits: [], error: errorText(e), source: NAMES[id] };
    }
  }));
  return out;
}
