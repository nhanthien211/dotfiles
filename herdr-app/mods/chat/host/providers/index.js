// Provider registry: the five supported CLIs and how to construct each
// adapter. Every adapter uses only the installed CLI's own local protocol and
// the person's existing authentication/settings.

import { execFileSync } from "node:child_process";
import { AcpAdapter } from "./acp.js";
import { opencodeProfile } from "./opencode.js";
import { ompProfile } from "./omp.js";
import { PiAdapter } from "./pi.js";
import { ClaudeAdapter } from "./claude.js";
import { CodexAdapter } from "./codex.js";

export const PROVIDERS = {
  opencode: { id: "opencode", name: "OpenCode", command: "opencode", kind: "acp", profile: opencodeProfile },
  pi: { id: "pi", name: "Pi", command: "pi", kind: "pi" },
  omp: { id: "omp", name: "omp", command: "omp", kind: "acp", profile: ompProfile },
  claude: { id: "claude", name: "Claude Code", command: "claude", kind: "claude" },
  codex: { id: "codex", name: "Codex", command: "codex", kind: "codex" },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function isProvider(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(PROVIDERS, id);
}

export function resolveCommand(command) {
  if (!command) return command;
  if (command.includes("/") || command.includes("\\")) return command;
  try {
    if (process.platform === "win32") {
      const r = execFileSync("where", [command], { encoding: "utf8", timeout: 3000, windowsHide: true });
      return r.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || command;
    }
    const dirs = [
      '"$HOME/.opencode/bin"', '"$HOME/.local/bin"', '"$HOME/.bun/bin"', '"$HOME/.claude/local"',
      '"/opt/homebrew/bin"', '"/usr/local/bin"', '"$HOME"/.nvm/versions/node/*/bin',
    ].join(" ");
    const script = `for d in ${dirs}; do [ -d "$d" ] && PATH="$d:$PATH"; done; command -v '${command.replace(/'/g, "'\\''")}' 2>/dev/null`;
    const r = execFileSync("/bin/sh", ["-lc", script], { encoding: "utf8", timeout: 3000 });
    return r.trim().split(/\r?\n/)[0] || command;
  } catch {
    return command;
  }
}

export function createAdapter({ provider, cwd, command, args, env, dataDir }) {
  const def = PROVIDERS[provider];
  if (!def) throw new Error(`Unknown provider: ${provider}`);
  const cmd = resolveCommand(command || def.command);
  const opts = { cwd, command: cmd, args: Array.isArray(args) ? args : [], env: env ?? {}, dataDir };
  switch (def.kind) {
    case "acp":
      return new AcpAdapter(opts, def.profile);
    case "pi":
      return new PiAdapter(opts);
    case "claude":
      return new ClaudeAdapter(opts);
    case "codex":
      return new CodexAdapter(opts);
    default:
      throw new Error(`No adapter for ${provider}`);
  }
}
