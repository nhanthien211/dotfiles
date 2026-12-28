// Rich markdown, code cards and diff rendering for the chat timeline.

import { div, image } from "gpui-kit";
import { TextView, v_flex, h_flex } from "gpui-base";
import { settings } from "herdr";
import { alpha, icon, splitMarkdown, monoFont } from "./util.js";

// Code cards follow the app theme (body on `surface`, header on `canvas`,
// ink/tokens from the theme's names). Rendered diagram cards keep their fixed
// light body/ink on white and dark header bar in every theme.
const DIAGRAM_BG = "#ffffff";
const DIAGRAM_HEAD_BG = "#14171c";
const DIAGRAM_INK = {
  foreground: "#1f2328", muted: "#57606a", dim: "#57606a", border: "#d0d7de", hover: "#eaeef2",
  ansi1: "#cf222e", ansi2: "#1a7f37", ansi3: "#9a6700", ansi4: "#0969da", ansi5: "#8250df", ansi6: "#0a7b83",
  accent: "#0969da", blocked: "#cf222e", working: "#9a6700", background: "#ffffff",
};
// Dark-friendly ink for the fixed dark header of a rendered diagram.
const DIAGRAM_HEAD_INK = {
  foreground: "#cdd6f4", muted: "#a6adc8", dim: "#7f849c", border: "#2b303b", hover: "#252a34",
  ansi1: "#f38ba8", ansi2: "#a6e3a1", ansi3: "#f9e2af", ansi4: "#89b4fa", ansi5: "#cba6f7", ansi6: "#94e2d5",
  accent: "#89b4fa", blocked: "#f38ba8", working: "#f9e2af",
};

export const CODE_CAP = 24;

// highlight.js token classes → theme colours (same language of colours as the
// terminal and herdr-md: keywords, strings, numbers, comments, types, …).
const TOKEN = {
  keyword: "ansi5", "selector-tag": "ansi5", "selector-id": "ansi6", "selector-class": "ansi6",
  "meta": "ansi5", "meta-keyword": "ansi5", "meta-string": "ansi2", doctag: "ansi5",
  built_in: "ansi4", type: "ansi6", class: "ansi6", title: "ansi4", function: "ansi4",
  string: "ansi2", regexp: "ansi2", char: "ansi2", "string-regexp": "ansi2",
  number: "ansi3", literal: "ansi3", symbol: "ansi3", boolean: "ansi3",
  comment: "dim", quote: "dim", code: "ansi6",
  attr: "ansi3", attribute: "ansi3", variable: "foreground", "template-variable": "ansi4", params: "foreground",
  property: "ansi6", tag: "ansi1", name: "ansi4", subst: "foreground", link: "ansi4",
  operator: "muted", punctuation: "muted", bullet: "ansi3", section: "ansi4",
  addition: "ansi2", deletion: "ansi1", strong: "foreground", emphasis: "foreground",
};

function tokenLook(tok, t) {
  const words = String(tok.c ?? "").split(/\s+/).filter(Boolean);
  let color = t.foreground;
  let italic = false;
  let bold = false;
  if (words.includes("title")) {
    if (words.includes("class_") || words.includes("class")) color = t.ansi6;
    else color = t.ansi4;
  } else {
    for (const w of words) {
      if (TOKEN[w]) {
        color = t[TOKEN[w]] ?? color;
        break;
      }
    }
  }
  if (words.includes("comment") || words.includes("quote") || words.includes("emphasis")) italic = true;
  if (words.includes("strong") || words.includes("section")) bold = true;
  return { color, italic, bold };
}

// Code text matches the terminal font: size and weight come from the app's
// terminal settings (15 px / weight 500 here), with a terminal-like line step.
function codeType() {
  const s = settings() ?? {};
  const size = Number(s.font_size) > 0 ? Number(s.font_size) : 15;
  const rawWeight = Number(s.font_weight);
  const weight = rawWeight >= 100 && rawWeight <= 900 ? rawWeight : 500;
  return { size, weight, line: Math.round(size * 1.4) };
}

function tokenEl(tok, t, type) {
  const look = tokenLook(tok, t);
  return div().flex_none().whitespace_nowrap().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(look.color)
    .when(look.italic, (e) => e.italic())
    .when(look.bold, (e) => e.font_semibold())
    .child(tok.t || " ");
}

// Backticked file paths (src/app.ts, src/app.ts:42) become clickable links,
// while staying code-styled; ordinary code spans are left alone.
export function linkifyFiles(text) {
  return String(text ?? "").replace(/`([A-Za-z0-9_.@+\-/\\]+\.[A-Za-z0-9]{1,10}(?::\d+)?)`/g, (all, p) => {
    if (/^https?:/i.test(p)) return all;
    return `[\`${p}\`](${p})`;
  });
}

export function prose(id, text, onLink, size = 15) {
  const view = TextView.markdown(id, linkifyFiles(text)).selectable(true).text_size(size);
  return onLink ? view.on_link_click((url, cx) => onLink(url, cx)) : view;
}

export function copyButton(id, text, c, { tip = "Copy" } = {}) {
  const t = c.t;
  const done = c.copied === id;
  return h_flex().id(`copy-${id}`).h(22).w(24).items_center().justify_center().rounded(5).cursor_pointer()
    .text_color(done ? t.ansi2 : t.dim)
    .hover((s) => s.bg(t.hover).text_color(done ? t.ansi2 : t.foreground))
    .tooltip(done ? "Copied" : tip)
    .on_click((_e, cx) => { cx.stop_propagation(); c.copy(id, text, cx); })
    .child(icon(done ? "check" : "copy", 12));
}

export function codeCard(key, lang, code, c, data = null, opts = {}) {
  const t = c.t;
  const isDiagram = Boolean(opts.isDiagram);
  const showSource = isDiagram ? Boolean(opts.showSource) : true;
  const bodyLight = isDiagram && !showSource;
  const headT = bodyLight ? { ...t, ...DIAGRAM_HEAD_INK } : t;
  const bodyT = bodyLight ? { ...t, ...DIAGRAM_INK } : t;
  const headC = bodyLight ? { ...c, t: headT } : c;
  const diag = opts.diagram ?? null;
  const all = String(code ?? "").replace(/\n$/, "");
  const rawLines = all.split("\n");
  const n = rawLines.length;
  const type = codeType();
  const gutterW = Math.max(28, String(n).length * Math.ceil(type.size * 0.6) + 10);
  // Code blocks are fully expanded by default; long ones can still be folded.
  const full = c.isOpen ? c.isOpen(`code:${key}`, true) : !c.expanded?.has?.(`code:${key}`);
  const open = Boolean(opts.openFence ?? c.openFence);
  const lines = !open && data && Array.isArray(data.lines) ? data.lines : null;
  const shownCount = full ? n : Math.min(n, CODE_CAP);
  const label = isDiagram ? (lang || "diagram") : (lang || (data?.lang ?? "text"));
  const switchBtn = isDiagram
    ? h_flex().id(`diag-sw-${key}`).h(22).w(24).items_center().justify_center().rounded(6).cursor_pointer().text_size(12.5).text_color(headT.muted)
        .hover((s) => s.bg(headT.hover).text_color(headT.foreground))
        .tooltip(showSource ? "Show rendered diagram" : "Show diagram source")
        .on_click((_e, cx) => { cx.stop_propagation(); c.toggle(`diagramSrc:${key}`, false, cx); })
        .child(icon(showSource ? "eye" : "code", 12))
    : null;
  const exportBtn = isDiagram && diag?.path
    ? h_flex().id(`diag-export-${key}`).h(22).w(24).items_center().justify_center().rounded(5).cursor_pointer().text_color(headT.muted)
        .hover((s) => s.bg(headT.hover).text_color(headT.foreground))
        .tooltip("Export diagram as PNG")
        .on_click((_e, cx) => { cx.stop_propagation(); c.exportDiagram?.(diag, cx); })
        .child(icon("download", 11.5))
    : null;
  const head = h_flex().h(28).pl(12).pr(10).gap(8).items_center().border_b(1).border_color(headT.border).bg(bodyLight ? DIAGRAM_HEAD_BG : t.canvas)
    .child(div().flex_1().min_w(0).truncate().font_family(monoFont()).text_size(12.5).text_color(headT.dim).child(label))
    .when(Boolean(open), (e) => e.child(div().text_size(12).text_color(headT.dim).child("streaming")))
    .children([exportBtn, switchBtn].filter(Boolean))
    .child(copyButton(`code:${key}`, all, headC, { tip: "Copy code" }));

  let body;
  let diagramBody = null;
  if (isDiagram && !showSource) {
    if (diag?.path) {
      const rel = c.homeRel ? c.homeRel(diag.path) : null;
      if (rel) {
        const maxW = Math.max(220, c.colW - 40);
        const k = Math.min(maxW / Math.max(1, diag.w), 520 / Math.max(1, diag.h), 1.5);
        const dw = Math.max(120, Math.round(diag.w * k));
        const dh = Math.max(60, Math.round(diag.h * k));
        diagramBody = h_flex().id(`diag-img-${key}`).w_full().justify_center().items_center().px(12).py(14)
          .child(image(rel).w(dw).h(dh).flex_none());
      }
    }
    if (!diagramBody) {
      if (diag?.error) {
        diagramBody = v_flex().px(12).py(10).gap(6)
          .child(h_flex().gap(6).items_start().child(icon("x", 12).text_color(bodyT.blocked)).child(div().flex_1().text_size(12.5).line_height("18px").text_color(bodyT.blocked).child(diag.error)))
          .child(div().text_size(12).text_color(bodyT.dim).child("Use the switch above to see the source."));
      } else {
        diagramBody = h_flex().px(12).py(16).gap(8).items_center().justify_center()
          .child(icon("spinner", 13).text_color(bodyT.muted).spin(900)).child(div().text_size(13).text_color(bodyT.dim).child(diag?.loading ? `Rendering ${label}…` : "Waiting to render…"));
      }
    }
    body = diagramBody;
  } else if (lines && isDiagram) {
    const shown = lines.slice(0, shownCount);
    body = v_flex().px(12).py(10).children(shown.map((toks, i) => {
      const content = toks?.length ? toks.map((tok) => tokenEl(tok, bodyT, type)) : [div().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(bodyT.foreground).child(" ")];
      return h_flex().min_w(0).items_start().gap(0)
        .child(h_flex().w(gutterW).flex_none().pr(10).justify_end().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(bodyT.dim).child(String(i + 1)))
        .child(h_flex().flex_1().min_w(0).flex_wrap().items_start().children(content));
    }));
  } else if (lines) {
    const shown = lines.slice(0, shownCount);
    body = v_flex().px(12).py(10).children(shown.map((toks, i) => {
      const content = toks?.length ? toks.map((tok) => tokenEl(tok, bodyT, type)) : [div().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(bodyT.foreground).child(" ")];
      return h_flex().min_w(0).items_start().gap(0)
        .child(h_flex().w(gutterW).flex_none().pr(10).justify_end().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(bodyT.dim).child(String(i + 1)))
        .child(h_flex().flex_1().min_w(0).flex_wrap().items_start().children(content));
    }));
  } else {
    body = v_flex().px(12).py(10).gap(0).children(
      rawLines.slice(0, shownCount).map((line) => div().font_family(monoFont()).text_size(type.size).font_weight(type.weight).line_height(`${type.line}px`).text_color(bodyT.foreground).child(line || " ")),
    );
  }
  const foot = showSource && n > CODE_CAP
    ? h_flex().id(`code-more-${key}`).h(26).px(12).gap(5).items_center().border_t(1).border_color(bodyT.border).cursor_pointer()
      .text_size(12.5).text_color(bodyT.muted).hover((s) => s.bg(bodyT.hover).text_color(bodyT.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); c.toggle(`code:${key}`, true, cx); })
      .child(icon(full ? "chevron-up" : "chevron-down", 11.5))
      .child(full ? "Show less" : `Show all ${n} lines`)
    : null;
  return v_flex().w_full().rounded(8).overflow_hidden().border(1).border_color(t.border).bg(bodyLight ? DIAGRAM_BG : t.surface)
    .child(head).child(body).when(Boolean(foot), (e) => e.child(foot));
}

export function splitForDisplay(text) {
  return splitMarkdown(text);
}

export function renderSegments(block, c) {
  const parts = splitMarkdown(block.text ?? "");
  let openFence = false;
  if (block.streaming) {
    const raw = String(block.text ?? "");
    const fences = raw.match(/^ {0,3}(`{3,}|~{3,})/gm) || [];
    openFence = fences.length % 2 === 1;
  }
  let prev = null;
  let fenceIdx = 0;
  const out = [];
  parts.forEach((part, i) => {
    const key = `${block.id}:${i}`;
    let el;
    if (part.type === "code") {
      const fi = fenceIdx++;
      const isLast = i === parts.length - 1;
      const isDiagram = /^(plantuml|puml)$/i.test(part.lang || "");
      const diag = block.diagrams?.[fi] ?? null;
      const showSource = isDiagram ? c.isOpen(`diagramSrc:${key}`, false) : true;
      el = codeCard(
        key,
        part.lang,
        part.code,
        { ...c, openFence: openFence && isLast },
        block.codeBlocks?.[fi] ?? null,
        { isDiagram, showSource, diagram: diag },
      );
    } else {
      const md = part.text || " ";
      el = div().min_w(0).child(prose(`md-${block.id}-${i}`, md, c.onLink));
    }
    const gap = prev === null ? 0 : 10;
    out.push(div().pt(gap).child(el));
    prev = part;
  });
  return v_flex().min_w(0).children(out);
}

// Code highlighting is done in the host (host/highlight.js) and arrives in
// block.codeBlocks; theme colours are applied here in the mod.

// Unified-style diff text from the host → colored lines in one card body.
export function diffView(key, diff, c) {
  const t = c.t;
  const lines = String(diff ?? "").replace(/\n$/, "").split("\n");
  const capped = lines.slice(0, 400);
  let file = "";
  return v_flex().gap(0).children(
    capped.map((line, i) => {
      if (line.startsWith("diff --git ")) {
        file = line.slice(11).split(" b/").pop() || file;
        return null;
      }
      if (line.startsWith("+++ b/") || line.startsWith("+++ ")) {
        const p = line.replace(/^\+\+\+ (b\/)?/, "");
        if (p && p !== "/dev/null") file = p;
        return null;
      }
      if (line.startsWith("--- ")) return null;
      if (line.startsWith("@@")) {
        return div().px(8).py(1).text_size(12.5).text_color(t.ansi4).child(line);
      }
      const add = line.startsWith("+");
      const del = line.startsWith("-");
      let el = div().px(8).py(0.5).font_family(monoFont()).text_size(13).line_height("19px")
        .when(add, (e) => e.bg(alpha(t.ansi2, 0.12)).text_color(t.ansi2))
        .when(del, (e) => e.bg(alpha(t.ansi1, 0.12)).text_color(t.ansi1))
        .when(!add && !del, (e) => e.text_color(t.muted));
      const marker = add ? "+" : del ? "-" : " ";
      return el.child(marker + " " + line.slice(add || del ? 1 : 0));
    }).filter(Boolean),
  ).when(lines.length > 400, (e) => e.child(div().px(8).py(4).text_size(12.5).text_color(t.dim).child(`… ${lines.length - 400} more diff lines (copy the tool output)`)));
}
