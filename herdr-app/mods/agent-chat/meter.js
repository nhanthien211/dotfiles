// Timeline's usage control and card. Pure rules for tests/console-usage.test.mjs.

/** The colour a share calls for: "" up to 69%, "warn" from 70%, "bad" from 90%. */
export function level(pct) {
  if (!Number.isFinite(pct)) return "";
  return pct >= 90 ? "bad" : pct >= 70 ? "warn" : "";
}

/** 197000 -> "197K", 1000000 -> "1M", 1250000 -> "1.3M", 840 -> "840". */
export function tokens(n) {
  if (!Number.isFinite(n)) return "";
  if (n >= 999500) { const m = n / 1e6; return `${m >= 10 || Math.abs(m - Math.round(m)) < 0.05 ? Math.round(m) : m.toFixed(1)}M`; }
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(Math.round(n));
}

// Context info only: current tokens used and the CLI's context window.
// Usage-limit reminders belong to the CLI, not to this footer.
export function usageOf(view) {
  const { contextWindow, contextInfo } = view.p.usage;
  const screenPct = view.line?.context;
  const size = contextWindow({ model: view.model, used: view.usage, screenPct });
  const ctx = contextInfo(view.usage, size, null, { model: view.model, version: view.tl?.version })
    ?? (Number.isFinite(screenPct) ? { pct: Math.max(0, Math.min(100, Math.round(screenPct))) } : null);
  return { ctx };
}
