// TextView can set a foreground on the entire Markdown run. A nearly transparent
// mark gives prose the native contrasting ink while leaving code in that
// foreground. Keep one selectable document and keep the original source
// separate for copy/quote. Only the constant tags below may reach HTML.
const OPEN = '<mark color="#18181b01">';
const CLOSE = "</mark>";
const HEX = /^#[0-9a-f]{6}$/i;
function marked(s) {
  const body = s.trim();
  if (!body) return s;
  const i = s.indexOf(body);
  return s.slice(0, i) + OPEN + body + CLOSE + s.slice(i + body.length);
}

// Preserve the prompt as one selectable literal document. Escape the whole
// message once, including indentation and hard breaks. Only our own constant
// tags are ever allowed to switch raw HTML on.
export function skillInk(text, marks, plainMd) {
  const boundary = "\uE000";
  if (!marks.length || text.length > 65536 || text.includes("<") || text.includes(boundary)) return null;
  const parts = [];
  let offset = 0;
  for (const { start, end } of marks) {
    parts.push(text.slice(offset, start), text.slice(start, end));
    offset = end;
  }
  parts.push(text.slice(offset));
  return plainMd(parts.join(boundary)).split(boundary)
    .map((part, i) => i % 2 ? part : part.split("\n").map(marked).join("\n")).join("");
}

// Split unescaped ** or __ spans so they can stay on the base text color.
function strongParts(s) {
  const parts = [];
  let plain = "";
  for (let i = 0; i < s.length;) {
    if (s[i] === "\\" && i + 1 < s.length) { plain += s.slice(i, i + 2); i += 2; continue; }
    const d = s.startsWith("**", i) ? "**" : s.startsWith("__", i) ? "__" : null;
    if (d) {
      const next = s[i + 2] ?? "", prev = i > 0 ? s[i - 1] : "";
      const opens = next && !/\s/.test(next) &&
        (d === "**" || !/\w/.test(prev) || !/\w/.test(next));
      if (opens) {
        let j = i + 2, end = -1;
        while (j < s.length) {
          if (s[j] === "\\") { j += 2; continue; }
          if (s.startsWith(d, j) && j > i + 2 && !/\s/.test(s[j - 1]) &&
              (d === "**" || !/\w/.test(s[j + 2] ?? ""))) { end = j; break; }
          j++;
        }
        if (end > 0) {
          if (plain) { parts.push({ text: plain, strong: false }); plain = ""; }
          parts.push({ text: s.slice(i, end + d.length), strong: true });
          i = end + d.length;
          continue;
        }
      }
    }
    plain += s[i++];
  }
  if (plain) parts.push({ text: plain, strong: false });
  return parts;
}

function strongInLine(line) {
  const ticks = /\\.|`+/g;
  let pos = 0, start;
  while ((start = ticks.exec(line))) {
    if (start[0][0] === "\\") continue;
    if (strongParts(line.slice(pos, start.index)).some((p) => p.strong)) return true;
    const begin = ticks.lastIndex;
    const closing = /`+/g;
    closing.lastIndex = begin;
    let end;
    do { end = closing.exec(line); } while (end && end[0].length !== start[0].length);
    if (!end) return false;
    pos = ticks.lastIndex = closing.lastIndex;
  }
  return strongParts(line.slice(pos)).some((p) => p.strong);
}

/** Whether the source has an inline strong span outside code spans/blocks. */
export function hasStrongMarkdown(source) {
  const src = String(source ?? "");
  if (!src || src.length > 65536) return false;
  let fence = null;
  for (const line of src.split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim()) fence = null;
      continue;
    }
    if (f) { fence = f[1]; continue; }
    if (/^(?: {4}|\t| {0,3}\[[^\]]+\]:)/.test(line)) continue;
    if (strongInLine(line)) return true;
  }
  return false;
}

function prose(s, strong = false) {
  // Leave table pipes and the link/formatting syntax in the Markdown parser.
  return s.split(/((?<!\\)\|)/g).map(t => {
    if (t === "|") return t;
    // A mark that starts at the first character of a native link wins
    // over its blue ink. Leave leading file links outside the mark.
    const links = /^(?:\s*\[[^[\]\n]+\]\(acref:[a-z0-9]+:\d+\))+/.exec(t)?.[0] ?? "";
    const rest = t.slice(links.length);
    if (!strong) return links + marked(rest);
    return links + strongParts(rest).map((p) => p.strong ? p.text : marked(p.text)).join("");
  }).join("");
}

// Code is literal, including embedded punctuation, links and markup. Convert
// HTML delimiters only after isolating the code. Never inject HTML from a log.
function literal(body) {
  if (body.startsWith(" ") && body.endsWith(" ") && body.trim()) body = body.slice(1, -1);
  return body.replace(/[\\`*_{}[\]()#+.!|~$=:^]/g, "\\$&")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function codeLiteral(body, opts) {
  const lit = literal(body);
  const mark = opts?.codeMark;
  return mark && HEX.test(String(mark).slice(0, 7)) ? `<mark color="${mark}">${lit}</mark>` : lit;
}

// Returns null for ordinary Markdown and ambiguous constructs. Those still
// go to the default raw_html(false) renderer (including incomplete streams).
// `opts.strong` keeps Markdown strong spans unmarked (base color), while
// `opts.codeMark` tints code spans that share a strong-colored run.
export function inlineInk(source, opts = null) {
  if (source.length > 65536) return null;
  const wantStrong = Boolean(opts?.strong);
  if (!wantStrong && !source.includes("`")) return null;
  const result = [];
  let count = 0;
  for (const line of source.split("\n")) {
    if (/^(\s*$|[\s:|=-]+$| *([-*_] *){3,}$)/.test(line)) {
      result.push(line);
      continue;
    }
    if (/^(?: {4}|\t| {0,3}(?:`{3,}|~{3,}|\[[^\]]+\]:))/.test(line)) return null;
    const head = /^(?: {0,3}>[ \t]?)* {0,3}(?:(?:#{1,6}|[-+*]|\d+[.)])[ \t]+)?/.exec(line)[0];
    let pos = head.length, out = head;
    const ticks = /\\.|`+/g;
    ticks.lastIndex = pos;
    let start;
    while ((start = ticks.exec(line))) {
      if (start[0][0] === "\\") continue;
      const before = line.slice(pos, start.index);
      // An inline link destination or a code label inside a link needs the
      // original parser. A quote or heading in the code itself stays literal.
      if (before.includes("<") || before.lastIndexOf("](") > before.lastIndexOf(")") ||
          before.lastIndexOf("[") > before.lastIndexOf("]")) return null;
      const begin = ticks.lastIndex;
      const closing = /`+/g;
      closing.lastIndex = begin;
      let end;
      do { end = closing.exec(line); } while (end && end[0].length !== start[0].length);
      if (!end || ++count > 256) return null;
      out += prose(before, wantStrong) + codeLiteral(line.slice(begin, end.index), opts);
      pos = ticks.lastIndex = closing.lastIndex;
    }
    const tail = line.slice(pos);
    if (tail.includes("<")) return null;
    const rest = tail.trimEnd();
    result.push(out + prose(rest, wantStrong) + tail.slice(rest.length));
  }
  if (!count && !wantStrong) return null;
  const md = result.join("\n");
  return md.replace(/<mark color="#[0-9a-f]{6,8}">|<\/mark>/gi, "").includes("<") ? null : md;
}
