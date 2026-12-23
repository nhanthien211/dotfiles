// Read-only provider adapters. Claude, Codex and Antigravity use the
// read-only helper scripts from herdr-usage-limits (MIT); the cached Claude
// status-line reading and the Codex session-log snapshot remain as fallbacks.
// OpenCode uses its Go usage endpoint with the stored v2 credential.

import { appHome, exec, home, readTextFile } from "herdr";
import { NAMES, count, errorText, ms, pct, planName, windowLabel } from "./format.js";

export const USAGE = "https://opencode.ai/inference/go/v1/usage";
const HOUR_MS = 3600 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;

function jsonLines(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const s = line.trim();
    if (!s.startsWith("{")) continue;
    try { out.push(JSON.parse(s)); } catch { /* not a JSON line */ }
  }
  return out;
}

async function race(promise, cx, limit, what) {
  const result = await Promise.race([
    Promise.resolve(promise).then((value) => ({ value }), (error) => ({ error })),
    cx.sleep(limit).then(() => ({ timeout: true })),
  ]);
  if (result.timeout) throw new Error(`${what} timed out`);
  if (result.error) throw result.error;
  return result.value;
}

function helperPath(name) {
  return `${appHome().replace(/\\/g, "/")}/mods/provider-usage/helpers/${name}`;
}

async function runHelper(name, args, cx, timeout, what) {
  try {
    return await race(exec("sh", [helperPath(name), ...args], { timeout }), cx, timeout + 5000, what);
  } catch {
    return null;
  }
}

function addOrKeep(target, source) {
  return source?.limits?.length ? source : target;
}

// ---------------------------------------------------------------------------
// Claude: CLI get_usage helper first; cached status-line JSON as fallback.

async function readClaudeCache() {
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
  const add = (label, w, long) => {
    if (!w) return;
    const used = w.used_percentage ?? w.used_percent ?? w.utilization;
    if (!Number.isFinite(Number(used))) return;
    limits.push({ label, ...(long ? { long } : {}), percent: pct(used), resetsAt: ms(w.resets_at) ?? ms(w.resetsAt), durationMs: label === "5h" ? 5 * HOUR_MS : WEEK_MS });
  };
  add("5h", raw.five_hour);
  add("7d", raw.seven_day);

  const extras = [
    ["Opus", raw.seven_day_opus, "Weekly · Opus"],
    ["Sonnet", raw.seven_day_sonnet, "Weekly · Sonnet"],
    ["$", raw.spend_limit, "Spend limit"],
  ]
    .filter(([, w]) => w && Number.isFinite(Number(w.used_percentage ?? w.used_percent ?? w.utilization)))
    .sort((a, b) => Number(b[1].used_percentage ?? b[1].used_percent ?? b[1].utilization) - Number(a[1].used_percentage ?? a[1].used_percent ?? a[1].utilization));
  for (const [label, w, long] of extras) add(label, w, long);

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

function claudeHelperResult(text, now) {
  const msg = jsonLines(text).find((m) => m.type === "control_response");
  if (!msg) return { at: now, limits: [], error: "No reply from the claude CLI", short: "no reply", source: "Claude CLI" };
  const res = msg.response ?? {};
  if (res.subtype !== "success") {
    const error = String(res.error ?? "claude CLI could not read usage");
    return { at: now, limits: [], error, short: error, source: "Claude CLI" };
  }
  const body = res.response ?? {};
  const rl = body.rate_limits ?? {};
  const limits = [];
  if (Array.isArray(rl.limits)) {
    for (const l of rl.limits) {
      if (!l || l.percent == null) continue;
      const kind = String(l.kind ?? "limit");
      const scope = l.scope?.model?.display_name || l.scope?.surface || null;
      if (kind === "session") {
        limits.push({ label: "5h", long: "5-hour", percent: pct(l.percent), resetsAt: ms(l.resets_at), durationMs: 5 * HOUR_MS });
      } else if (kind === "weekly_all") {
        limits.push({ label: "7d", long: "Weekly", percent: pct(l.percent), resetsAt: ms(l.resets_at), durationMs: WEEK_MS });
      } else if (kind === "weekly_scoped" && scope) {
        limits.push({ label: scope, long: `Weekly · ${scope}`, percent: pct(l.percent), resetsAt: ms(l.resets_at), durationMs: WEEK_MS });
      } else {
        const name = scope ?? kind.replace(/_/g, " ");
        limits.push({ label: name, long: name, percent: pct(l.percent), resetsAt: ms(l.resets_at) });
      }
    }
  } else {
    const w5 = rl.five_hour;
    const w7 = rl.seven_day;
    if (w5 && Number.isFinite(Number(w5.utilization ?? w5.used_percentage ?? w5.used_percent))) {
      limits.push({ label: "5h", long: "5-hour", percent: pct(w5.utilization ?? w5.used_percentage ?? w5.used_percent), resetsAt: ms(w5.resets_at), durationMs: 5 * HOUR_MS });
    }
    if (w7 && Number.isFinite(Number(w7.utilization ?? w7.used_percentage ?? w7.used_percent))) {
      limits.push({ label: "7d", long: "Weekly", percent: pct(w7.utilization ?? w7.used_percentage ?? w7.used_percent), resetsAt: ms(w7.resets_at), durationMs: WEEK_MS });
    }
    for (const m of Array.isArray(rl.model_scoped) ? rl.model_scoped : []) {
      if (!m?.display_name || !Number.isFinite(Number(m.utilization ?? m.used_percentage ?? m.used_percent))) continue;
      limits.push({ label: m.display_name, long: `Weekly · ${m.display_name}`, percent: pct(m.utilization ?? m.used_percentage ?? m.used_percent), resetsAt: ms(m.resets_at), durationMs: WEEK_MS });
    }
  }
  if (!limits.length) return { at: now, limits: [], note: "No subscription limits", source: "Claude CLI" };
  return { at: now, plan: planName(body.subscription_type), limits, source: "Claude CLI" };
}

export async function readClaude(cx) {
  const r = await runHelper("claude-usage.sh", [], cx, 18000, "Claude usage");
  if (r && r.code === 0) {
    const parsed = claudeHelperResult(r.stdout, Date.now());
    if (parsed.limits.length) return parsed;
    const cache = await readClaudeCache();
    if (cache.limits.length) return cache;
    return parsed;
  }
  return readClaudeCache();
}

// ---------------------------------------------------------------------------
// Codex: app-server helper first; newest session-log rate_limits fallback.

const CODEX = `f=$(ls -t "\${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/*.jsonl 2>/dev/null | head -n 1)
[ -n "$f" ] || exit 3
m=$(stat -f %m "$f" 2>/dev/null || stat -c %Y "$f" 2>/dev/null || echo 0)
printf '%s\\n' "$m"
grep '"rate_limits"' "$f" | tail -n 1`;

function codexWindow(w, labelBase, slot, now) {
  if (!w) return null;
  const used = w.usedPercent ?? w.used_percent;
  if (used == null) return null;
  const mins = Number(w.windowDurationMins ?? w.window_minutes) || null;
  const label = mins === 300 ? "5h" : mins === 10080 ? "7d" : mins ? windowLabel(mins) : slot;
  const resetsAt = ms(w.resetsAt ?? w.resets_at);
  const finalLabel = labelBase ? `${labelBase} ${label}` : label;
  const finalLong = labelBase ? `${limitNameFromLabel(label)} · ${labelBase}` : limitNameFromLabel(label);
  return {
    label: finalLabel,
    long: finalLong,
    percent: pct(used),
    resetsAt: resetsAt ?? (w.resets_in_seconds != null ? now + Number(w.resets_in_seconds) * 1000 : null),
    durationMs: mins ? mins * 60000 : null,
  };
}

function limitNameFromLabel(label) {
  if (label === "5h") return "5-hour";
  if (label === "7d") return "Weekly";
  if (label === "30d") return "Monthly";
  return label;
}

function codexFromResult(result, now) {
  const byId = result.rateLimitsByLimitId ?? (result.rateLimits ? { [result.rateLimits.limitId ?? "codex"]: result.rateLimits } : {});
  const ids = Object.keys(byId).sort((a, b) => Number(b === "codex") - Number(a === "codex"));
  const limits = [];
  for (const id of ids) {
    const r = byId[id];
    if (!r) continue;
    const prefix = id === "codex" ? null : (r.limitName || id);
    for (const [slot, w] of [["primary", r.primary], ["secondary", r.secondary]]) {
      const limit = codexWindow(w, prefix, slot, now);
      if (limit) limits.push(limit);
    }
  }
  const planRaw = result.rateLimits?.planType ?? byId[ids[0]]?.planType ?? null;
  if (!limits.length) return { at: now, limits: [], error: "No limits in Codex reply", short: "no limits", source: "Codex app-server" };
  return { at: now, plan: planName(planRaw), limits, source: "Codex app-server" };
}

function codexFromSnapshot(snap, now) {
  const at = ms(snap?.timestamp) ?? now;
  const rl = snap?.payload?.rate_limits ?? snap?.rate_limits ?? {};
  const limits = [];
  for (const [slot, w] of [["primary", rl.primary], ["secondary", rl.secondary]]) {
    const limit = codexWindow(w, rl.limit_id && rl.limit_id !== "codex" ? (rl.limit_name || rl.limit_id) : null, slot, now);
    if (limit) limits.push(limit);
  }
  const note = rl.rate_limit_reached_type ? `Limit reached: ${rl.rate_limit_reached_type}.` : undefined;
  if (!limits.length) return null;
  return { at, plan: planName(rl.plan_type ?? rl.planType), limits, ...(note ? { note } : {}), source: "Codex session" };
}

function codexHelperResult(text, now) {
  for (const m of jsonLines(text)) {
    if (m.id === 2 && m.result) return codexFromResult(m.result, now);
    if (m.id === 2 && m.error) {
      const error = String(m.error.message ?? "Codex error");
      return { at: now, limits: [], error, short: error, source: "Codex app-server" };
    }
    if (m.snapshot) {
      const fromSnap = codexFromSnapshot(m.snapshot, now);
      if (fromSnap) return fromSnap;
    }
  }
  return null;
}

async function readCodexLog() {
  const r = await exec("sh", ["-c", CODEX], { timeout: 15000 }).catch(() => null);
  if (!r || r.code === 3) return { limits: [], note: "No Codex session yet.", source: "Codex session" };
  if (r.code !== 0) return { limits: [], note: "Could not read the Codex session.", source: "Codex session" };
  const lines = r.stdout.split("\n");
  const at = Number(lines[0]) * 1000 || null;
  const line = lines.slice(1).join("\n").trim();
  if (!line) return { at, limits: [], note: "No rate limits in the last Codex turn.", source: "Codex session" };
  let event;
  try { event = JSON.parse(line); } catch { return { at, limits: [], note: "Codex wrote a limit line this mod cannot read.", source: "Codex session" }; }
  const snap = event.payload?.rate_limits ?? event.rate_limits ? event : null;
  if (!snap) {
    const fromEvent = codexFromSnapshot(event, at ?? Date.now());
    if (fromEvent) return fromEvent;
    return { at, limits: [], note: "No rate limits in the last Codex turn.", source: "Codex session" };
  }
  const fromLog = codexFromSnapshot(snap, at ?? Date.now());
  return fromLog ?? { at, limits: [], note: "No rate limits in the last Codex turn.", source: "Codex session" };
}

export async function readCodex(cx) {
  const r = await runHelper("codex-limits.sh", [], cx, 18000, "Codex usage");
  if (r && r.code === 0) {
    const parsed = codexHelperResult(r.stdout, Date.now());
    if (parsed?.limits?.length) return parsed;
    const log = await readCodexLog();
    if (log.limits.length) return log;
    return parsed ?? log;
  }
  return readCodexLog();
}

// ---------------------------------------------------------------------------
// Antigravity: agy /usage plus optional tier line from the helper.

const AGY_ORDER = ["gemini-5h", "gemini-weekly", "3p-5h", "3p-weekly"];

function agyName(group) {
  if (group === "gemini" || !group) return null;
  return group === "3p" ? "others" : group;
}

function agyPlan(tier) {
  if (!tier || typeof tier !== "object") return null;
  if (tier.id === "free-tier") return "Free";
  const raw = typeof tier.name === "string" ? tier.name.trim() : "";
  if (!raw) return null;
  if (!tier.id && /\bfor individuals$/i.test(raw)) return "Free";
  return raw.replace(/^(?:Google AI|Gemini(?: Code Assist)?|Antigravity)\s+/i, "").replace(/\s+(?:Quota|Tier|Plan)$/i, "").trim() || raw;
}

function antigravityHelperResult(text, now) {
  const lines = jsonLines(text);
  const reply = lines.find((m) => m.problem || m.status);
  if (!reply) return { at: now, limits: [], error: "No reply from agy", short: "no reply", source: "Antigravity" };
  if (reply.problem) {
    const map = {
      "old-version": "Needs agy 1.1.11 or newer",
      "signed-out": "Sign in to agy to see its limits",
      unreachable: "agy couldn't reach Antigravity",
    };
    const msg = map[reply.problem] ?? "No reply from agy";
    return { at: now, limits: [], note: msg, source: "Antigravity" };
  }
  if (reply.status !== "SUCCESS") return { at: now, limits: [], error: "agy could not read usage", short: "usage error", source: "Antigravity" };
  const buckets = (reply.command?.data?.groups ?? []).flatMap((g) => g?.buckets ?? []);
  const limits = buckets
    .filter((b) => b && typeof b.id === "string" && Number.isFinite(Number(b.remaining_fraction)))
    .map((b) => {
      const dash = b.id.indexOf("-");
      const group = dash < 0 ? null : b.id.slice(0, dash);
      const span = dash < 0 ? b.id : b.id.slice(dash + 1);
      const short = span === "weekly" ? "wk" : span;
      const long = span === "5h" ? "5-hour" : span === "weekly" ? "Weekly" : span;
      const name = agyName(group);
      return {
        id: b.id,
        label: name ? `${name} ${short}` : short,
        long: name ? `${long} · ${name}` : long,
        percent: pct((1 - Number(b.remaining_fraction)) * 100),
        resetsAt: ms(b.reset_time),
        durationMs: span === "5h" ? 5 * HOUR_MS : span === "weekly" ? WEEK_MS : null,
      };
    })
    .sort((a, b) => {
      const ra = AGY_ORDER.indexOf(a.id), rb = AGY_ORDER.indexOf(b.id);
      return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || a.id.localeCompare(b.id);
    });
  if (!limits.length) return { at: now, limits: [], note: "No limits in agy's quota", source: "Antigravity" };
  const tier = lines.map((m) => m.result?._meta?.antigravity?.tier).find((x) => x && typeof x === "object");
  return { at: now, plan: agyPlan(tier), limits, source: "Antigravity" };
}

export async function readAntigravity(cx) {
  const r = await runHelper("agy-limits.sh", ["tier"], cx, 27000, "Antigravity usage");
  if (!r) return { at: Date.now(), limits: [], error: "Antigravity helper failed", short: "failed", source: "Antigravity" };
  if (r.code === 127) return { at: Date.now(), limits: [], note: "Antigravity is not installed.", source: "Antigravity" };
  if (r.code !== 0) return { at: Date.now(), limits: [], error: "No reply from agy", short: "no reply", source: "Antigravity" };
  return antigravityHelperResult(r.stdout, Date.now());
}

// ---------------------------------------------------------------------------
// OpenCode Go limits.

async function opencodeCandidates(cx) {
  const out = [];
  const add = (key, org) => {
    if (typeof key !== "string" || !key) return;
    if (out.some((c) => c.key === key)) return;
    out.push({ key, org: org || null });
  };
  const addRow = (row) => {
    if (!row || (row.integration_id !== "opencode" && row.integration_id !== "opencode-go")) return;
    let value;
    try { value = typeof row.value === "string" ? JSON.parse(row.value) : row.value; } catch { return; }
    if (!value) return;
    const org = value.metadata?.orgID ?? value.metadata?.orgId ?? null;
    if (row.integration_id === "opencode-go") {
      if ((value.type === "key" || !value.type) && value.key) add(value.key, org);
      return;
    }
    if ((value.type === "key" || !value.type) && value.key) {
      add(value.key, org);
    } else if (value.type === "oauth" && value.access) {
      const server = value.metadata?.server;
      const consoleUrl = !server || /opencode\.ai\/console|console\.opencode\.ai/.test(server);
      const fresh = !value.expires || Number(value.expires) > Date.now() + 300000;
      if (consoleUrl && fresh) add(value.access, org);
    }
  };
  const queries = [
    "select integration_id, active, value from credential order by active desc, time_created desc, id desc;",
    "select integration_id, active, value from credential;",
  ];
  for (const query of queries) {
    try {
      const r = await race(
        exec("sqlite3", ["-json", `${home()}/.local/share/opencode/opencode.db`, query], { timeout: 3000 }),
        cx, 4000, "OpenCode credentials",
      );
      if (r.code === 0) {
        const rows = JSON.parse(r.stdout || "[]");
        for (const row of rows) addRow(row);
        break;
      }
    } catch { /* no v2 database */ }
  }
  const bin = await findOpencode(cx);
  if (bin) {
    try {
      const r = await race(exec(bin, ["api", "credential.list"], { timeout: 4000 }), cx, 5000, "OpenCode credentials");
      if (r.code === 0) {
        const body = JSON.parse(r.stdout);
        const data = Array.isArray(body) ? body : body?.data ?? [];
        for (const c of data) {
          const id = c?.integrationID ?? c?.integration_id;
          const value = c?.value ?? {};
          const org = value.metadata?.orgID ?? value.metadata?.orgId ?? null;
          if (id === "opencode-go" && (value.type === "key" || !value.type) && value.key) add(value.key, org);
          if (id === "opencode" && (value.key ?? value.access)) add(value.key ?? value.access, org);
        }
      }
    } catch { /* older CLI */ }
  }
  try {
    const auth = JSON.parse(await readTextFile(`${home()}/.local/share/opencode/auth.json`));
    const go = auth["opencode-go"];
    if (go) add(go.key ?? go.access ?? go.token, go.orgID ?? go.orgId ?? null);
    const oc = auth.opencode;
    if (oc) add(oc.key ?? oc.access ?? oc.token, oc.orgID ?? oc.orgId ?? null);
  } catch { /* no stored login */ }
  try {
    const r = await exec("sh", ["-c", 'printf %s "${OPENCODE_API_KEY:-}"'], { timeout: 5000 });
    add(r.stdout.trim(), null);
  } catch { /* no env key */ }
  return out;
}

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
    } catch { /* try next */ }
  }
  opencodeBin = null;
  return null;
}

async function fetchWithin(promise, cx, limit) {
  const result = await Promise.race([
    Promise.resolve(promise).then((value) => ({ value }), (error) => ({ error })),
    cx.sleep(limit).then(() => ({ timeout: true })),
  ]);
  if (result.timeout) throw new Error("request timed out");
  if (result.error) throw result.error;
  return result.value;
}

function opencodeLimits(meters) {
  return [
    ["5h", meters.rolling ?? meters.rolling5h, 5 * HOUR_MS],
    ["7d", meters.weekly, WEEK_MS],
    ["30d", meters.monthly, null],
  ]
    .map(([label, m, durationMs]) => m && {
      label,
      percent: pct(m.percent),
      resetsAt: ms(m.resetsAt),
      durationMs,
      limited: m.status === "rate-limited" || Boolean(m.limited),
    })
    .filter(Boolean);
}

export async function readOpenCode(cx, deep) {
  let firstError = null;
  let candidates = [];
  try {
    candidates = await race(opencodeCandidates(cx), cx, 9000, "OpenCode credentials");
  } catch (e) {
    firstError = errorText(e);
  }
  const endpoints = [
    "https://opencode.ai/zen/go/v1/usage",
    USAGE,
  ];
  for (const candidate of candidates) {
    for (const url of endpoints) {
      try {
        const res = await fetchWithin(
          fetch(url, {
            headers: {
              Authorization: `Bearer ${candidate.key}`,
              "User-Agent": "herdr-provider-usage/1.0",
              ...(candidate.org ? { "x-opencode-org-id": candidate.org } : {}),
            },
          }),
          cx, 10000,
        );
        if (!res.ok) {
          throw new Error(res.status === 401 ? "key expired" : res.status === 403 ? "Go subscription required" : `HTTP ${res.status}`);
        }
        const body = await res.json();
        const limits = opencodeLimits(body.usage ?? body);
        if (limits.length) return { at: Date.now(), plan: "Go", limits, source: "Go usage API" };
        throw new Error("no limits in response");
      } catch (e) {
        if (!firstError) firstError = errorText(e);
      }
    }
  }
  if (!candidates.length && !firstError) firstError = "no key";

  const bin = await findOpencode(cx);
  if (bin) {
    try {
      const r = await race(exec(bin, ["api", "experimental.usage.limits"], { timeout: 8000 }), cx, 9000, "OpenCode server");
      if (r.code === 0) {
        const body = JSON.parse(r.stdout);
        const go = body.data?.go;
        if (go) {
          const limits = opencodeLimits(go);
          if (limits.length) return { at: Date.now(), plan: "Go", limits, source: "OpenCode server" };
        }
      }
    } catch { /* server not running */ }
  }

  if (deep && bin) {
    try {
      const r = await race(exec(bin, ["stats", "--json", "--days", "7"], { timeout: 15000 }), cx, 16000, "OpenCode stats");
      if (r.code === 0) {
        const st = JSON.parse(r.stdout);
        const tokens = st.tokens ?? {};
        const cost = Number(st.cost) ? `$${Number(st.cost).toFixed(2)}` : "included";
        return {
          at: Date.now(), limits: [], plan: "Go",
          error: firstError ? `Limits unavailable (${firstError})` : "Limits unavailable",
          short: firstError ?? "unavailable",
          info: `Local 7d: ${count(tokens.input)} in · ${count(tokens.output)} out · ${cost}`,
          source: "local stats",
        };
      }
    } catch { /* stats unavailable too */ }
  }
  return { limits: [], plan: "Go", error: firstError ?? "OpenCode data unavailable", short: firstError ?? "unavailable", source: "Go usage API" };
}

export async function readAll(ids, cx, deep) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const read = id === "claude" ? readClaude(cx)
        : id === "codex" ? readCodex(cx)
        : id === "antigravity" ? readAntigravity(cx)
        : readOpenCode(cx, deep);
      out[id] = await race(read, cx, 35000, `${NAMES[id]} data`);
    } catch (e) {
      out[id] = { limits: [], error: errorText(e), source: NAMES[id] };
    }
  }));
  return out;
}
