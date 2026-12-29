// OpenCode's command list. OpenCode has no cheap public command probe, so the / menu shows
// its built-ins plus markdown commands and skills under the project and personal config folders.
import { readdir } from "fs/promises";
import { home, readTextFile } from "herdr";
import { withFound as claudeWithFound } from "../claude/catalog.js";

const BUILTIN = [
  ["new", "Start a new conversation", ""],
  ["compact", "Summarize the conversation to free context", "<instructions>"],
  ["undo", "Undo the last change in the conversation", ""],
  ["redo", "Redo the last undone change", ""],
  ["share", "Share this conversation", ""],
  ["unshare", "Stop sharing this conversation", ""],
  ["init", "Create an AGENTS.md for this project", ""],
  ["models", "Choose a model", ""],
  ["agents", "Choose an agent", ""],
  ["sessions", "Switch to another session", ""],
  ["help", "Show commands and shortcuts", ""],
  ["exit", "Exit OpenCode", ""],
];

function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text ?? ""));
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

function makeCatalog(found = []) {
  const commands = [
    ...BUILTIN.map(([name, description, hint]) => ({ name, description, hint, source: "Built-in", skill: false, terminal: false, aliases: [] })),
    ...found.map((f) => ({ name: f.name, description: f.description ?? "", hint: f.hint ?? "", source: f.source ?? "Project", skill: Boolean(f.skill), terminal: false, aliases: [] })),
  ];
  const seen = new Set();
  return {
    commands: commands.filter((c) => c.name && !seen.has(c.name) && seen.add(c.name)),
    models: [], agents: [], version: null, mode: null,
  };
}

export const fallback = (found = []) => makeCatalog(found);

export const ask = async () => null;

export async function scan(cwd, machine = null) {
  if (machine != null) return [];
  const found = [];
  const roots = [
    [`${home()}/.config/opencode`, "Personal"],
    [`${home()}/.opencode`, "Personal"],
    ...(cwd ? [[`${cwd}/.opencode`, "Project"]] : []),
  ];
  for (const [root, source] of roots) {
    for (const dir of ["command", "commands"]) {
      for (const name of (await readdir(`${root}/${dir}`).catch(() => [])) ?? []) {
        if (!/\.md$/i.test(name)) continue;
        const fm = frontmatter(await readTextFile(`${root}/${dir}/${name}`).catch(() => null));
        found.push({ name: name.replace(/\.md$/i, ""), description: fm.description ?? "", hint: fm["argument-hint"] ?? "", source, skill: false });
      }
    }
    for (const dir of ["skill", "skills"]) {
      for (const name of (await readdir(`${root}/${dir}`).catch(() => [])) ?? []) {
        const fm = frontmatter(await readTextFile(`${root}/${dir}/${name}/SKILL.md`).catch(() => null));
        if (fm.name || fm.description) found.push({ name: fm.name || name, description: fm.description ?? "", hint: fm["argument-hint"] ?? "", source, skill: true });
      }
    }
  }
  return found;
}

export const withFound = claudeWithFound;
export const opensInTerminal = () => false;
