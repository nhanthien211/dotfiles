// OpenCode's context info. OpenCode stores token usage in each assistant message.
export const contextWindow = ({ model = "" } = {}) => {
  const id = String(typeof model === "string" ? model : model ?? "").toLowerCase();
  if (/deepseek|1m|million/.test(id)) return 1_000_000;
  return 200_000;
};

export function contextInfo(used, window = 200_000, setting = null) {
  if (!Number.isFinite(used) || !Number.isFinite(window) || window <= 0) return null;
  const pct = Math.min(100, Math.round(used / window * 100));
  const compactAt = Math.max(0, window - 33000);
  return { used, window, pct, compactAt, left: Math.max(0, compactAt - used) };
}


