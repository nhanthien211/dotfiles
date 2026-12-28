// Server-side syntax highlighting for code blocks using highlight.js (BSD-3-Clause,
// bundled from highlight.js 11.11.1 common languages; see vendor/highlight.LICENSE).
// Returns neutral token spans; the mod maps token classes to theme colors.

import hljs from "./vendor/highlight.mjs";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", "#x27": "'" };

function decode(s) {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (all, e) => {
    if (ENTITIES[e]) return ENTITIES[e];
    if (e.startsWith("#x") || e.startsWith("#X")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
    return all;
  });
}

function resolveLanguage(lang) {
  const raw = String(lang ?? "").trim().toLowerCase();
  if (!raw) return null;
  const aliases = {
    sh: "bash", shell: "bash", zsh: "bash", console: "bash",
    ts: "typescript", tsx: "typescript", typescriptreact: "typescript",
    js: "javascript", jsx: "javascript", cjs: "javascript", mjs: "javascript",
    py: "python", rb: "ruby", rs: "rust", yml: "yaml", toml: "ini",
    md: "markdown", jsonc: "json", html: "xml", svg: "xml", vue: "xml",
    cs: "csharp", "c++": "cpp", hpp: "cpp", kt: "kotlin", kts: "kotlin",
    text: "plaintext", txt: "plaintext", plain: "plaintext",
  };
  const wanted = aliases[raw] ?? raw;
  if (hljs.getLanguage(wanted)) return wanted;
  return null;
}

// highlight.js HTML → [{c: "keyword" | "title function_", t: "const"}, ...]
function parseHtml(html) {
  const tokens = [];
  const stack = [];
  const re = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) {
      let cls = m[1];
      if (cls.startsWith("hljs-")) cls = cls.slice(5);
      // highlight.js v11 nests spans with "hljs-…" classes; keep the stack.
      stack.push(cls.split(/\s+/).filter(Boolean));
    } else if (m[0] === "</span>") {
      stack.pop();
    } else if (m[2]) {
      const cls = stack.length ? [...new Set(stack[stack.length - 1])].join(" ") : "";
      tokens.push({ c: cls, t: decode(m[2]) });
    }
  }
  return tokens;
}

function tokensToLines(tokens, totalLines) {
  const lines = Array.from({ length: totalLines }, () => []);
  let line = 0;
  for (const tok of tokens) {
    const parts = String(tok.t).split("\n");
    parts.forEach((part, i) => {
      if (i > 0) line++;
      if (part && line < lines.length) lines[line].push({ c: tok.c, t: part });
    });
  }
  return lines.filter((l) => l.length || true);
}

export function highlightLines(lang, code) {
  const raw = String(code ?? "").replace(/\n$/, "");
  const total = raw.split("\n").length;
  if (!raw) return { lang: lang || "text", lines: [[]] };
  try {
    const language = resolveLanguage(lang);
    let value;
    let used = lang || "text";
    if (language) {
      value = hljs.highlight(raw, { language, ignoreIllegals: true }).value;
      used = language;
    } else {
      // Unknown label: let highlight.js detect among common web/system languages,
      // else keep it plain rather than guessing something wrong.
      const res = hljs.highlightAuto(raw, ["javascript", "typescript", "python", "go", "rust", "json", "bash", "sql", "xml", "yaml", "markdown", "cpp", "java", "csharp", "ruby", "php"]);
      if (res.relevance > 0 && res.language) {
        value = res.value;
        used = res.language;
      } else {
        return { lang: used, lines: raw.split("\n").map((l) => (l ? [{ c: "", t: l }] : [])) };
      }
    }
    const tokens = parseHtml(value);
    const lines = tokensToLines(tokens, total);
    // Guard against rare parser/line-count mismatches: pad or trim to source lines.
    while (lines.length < total) lines.push([]);
    return { lang: used, lines: lines.slice(0, total) };
  } catch {
    return { lang: lang || "text", lines: raw.split("\n").map((l) => (l ? [{ c: "", t: l }] : [])) };
  }
}
