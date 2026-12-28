// Timeline block renderers: user bubbles, assistant markdown/code, thinking,
// tool cards (shell/diff/search/plain), approvals, questions, plan, notices
// and errors. Every foldable block uses the same disclosure header.

import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { alpha, icon, spinner, baseName, dirName, duration, shortModelName, providerIcon, shortenPath, PROVIDER_NAMES, monoFont, relTime } from "./util.js";
import { renderSegments, diffView, copyButton, prose } from "./rich.js";

function pathParts(target) {
  const s = String(target ?? "");
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(s);
  if (m) return { path: m[1], line: m[2] };
  return { path: s, line: null };
}

function fileRow(id, target, c, { compact = false } = {}) {
  const t = c.t;
  const { path, line } = pathParts(target);
  if (!path) return null;
  const name = baseName(path);
  const dir = dirName(path);
  const clickable = Boolean(c.openPath);
  let el = h_flex().id(`file-${id}`).min_w(0).gap(5).items_center().rounded(4).px(3).py(1)
    .when(clickable, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); c.openPath(path, line, cx); }));
  el = el.child(icon("file-text", 12).text_color(t.dim))
    .child(div().flex_none().font_family(monoFont()).text_size(13).text_color(t.ansi4).child(name));
  if (dir && !compact) el = el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(dir));
  if (line) el = el.child(div().flex_none().font_family(monoFont()).text_size(12).text_color(t.accent).child(`:${line}`));
  return el;
}

function toolIcon(kind) {
  switch (kind) {
    case "shell": return "terminal";
    case "read": return "file-text";
    case "edit": return "pencil";
    case "search": return "search";
    case "web": return "globe";
    case "subagent": return "bot";
    case "todo": return "list-checks";
    default: return "wrench";
  }
}

function toolVerb(kind, name) {
  switch (kind) {
    case "shell": return "Ran";
    case "read": return "Read";
    case "edit": return "Edited";
    case "search": return "Searched";
    case "web": return "Web";
    case "subagent": return "Sub-agent";
    case "todo": return "Todo";
    default: return name || "Tool";
  }
}

function statusMark(status, t) {
  if (status === "running") return spinner(12, t.working);
  if (status === "error" || status === "denied" || status === "failed") return icon("x", 12).text_color(t.blocked);
  return icon("check", 12).text_color(t.ansi2);
}

function disclosureHeader(id, { open, iconName, title, target, right, onClick, c }) {
  const t = c.t;
  return h_flex().id(`hdr-${id}`).h(30).px(8).gap(7).items_center().cursor_pointer().rounded(7)
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick?.(cx); })
    .child(icon(open ? "chevron-down" : "chevron-right", 11.5).text_color(t.dim))
    .when(Boolean(iconName), (e) => e.child(icon(iconName, 13).text_color(t.muted)))
    .child(div().flex_none().when(Boolean(title), (e) => e.text_size(13.5).text_color(t.foreground).child(title)))
    .when(Boolean(target), (e) => e.child(div().flex_1().min_w(0).truncate().child(target)))
    .when(!target, (e) => e.child(div().flex_1()))
    .children(right ? [right] : []);
}

function highlightParts(line, query, t) {
  if (!query) return [div().child(line || " ")];
  const q = String(query);
  const out = [];
  let rest = String(line ?? "");
  let guard = 0;
  while (rest && guard++ < 80) {
    const i = rest.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0 || !q) {
      out.push(div().child(rest));
      break;
    }
    if (i > 0) out.push(div().flex_none().child(rest.slice(0, i)));
    out.push(div().flex_none().rounded(2).bg(alpha(t.accent, 0.2)).text_color(t.foreground).child(rest.slice(i, i + q.length)));
    rest = rest.slice(i + q.length);
  }
  return out.length ? out : [div().child(" ")];
}

function outputLines(text, c, id, { max = 12, color, highlight = "" } = {}) {
  const t = c.t;
  const lines = String(text ?? "").replace(/\n$/, "").split("\n");
  const open = c.isOpen(`more:${id}`, false);
  const shown = open ? lines : lines.slice(0, max);
  const more = lines.length - shown.length;
  return v_flex().gap(0)
    .children(shown.map((line) => h_flex().flex_wrap().px(10).py(0.5).font_family(monoFont()).text_size(13).line_height("19px").text_color(color ?? t.foreground)
      .children(highlightParts(line, highlight, t))))
    .when(more > 0 || (open && lines.length > max), (e) =>
      e.child(h_flex().id(`more-${id}`).h(26).px(10).gap(5).items_center().cursor_pointer().border_t(1).border_color(t.border)
        .text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); c.toggle(`more:${id}`, false, cx); })
        .child(icon(open ? "chevron-up" : "chevron-down", 11.5))
        .child(open ? "Show less" : `Show ${more} more lines`)));
}

// User bubbles use a fixed neutral dark grey in every colour scheme (not the
// theme accent/background); light text keeps them readable on light themes too.
const USER_BUBBLE_BG = "#2f333b";
const USER_BUBBLE_BORDER = "#424750";
const USER_BUBBLE_FG = "#e8eaee";

function renderUser(b, c) {
  const t = c.t;
  const status = b.status ?? "confirmed";
  const tags = [];
  if (status === "pending") tags.push(h_flex().gap(4).items_center().text_size(11.5).text_color(t.working).child(spinner(10, t.working)).child("Sending…"));
  if (status === "failed") tags.push(div().text_size(11.5).text_color(t.blocked).child("Not sent"));
  const hovered = c.hovered === b.id;
  const confirming = c.revertPending === b.id;
  const hasSnap = typeof b.snapId === "number";
  const canRevert = hasSnap && status !== "pending";
  const revertTip = !hasSnap
    ? "No workspace snapshot for this message"
    : status === "pending"
      ? "Wait for the message to send"
      : confirming
        ? "Click again to revert workspace to this point"
        : "Revert workspace changes from this message onward";
  const revertBtn = h_flex().id(`user-revert-${b.id}`).h(22).w(24).items_center().justify_center().rounded(5)
    .when(canRevert, (e) => e.cursor_pointer().text_color(confirming ? t.blocked : t.dim)
      .hover((s) => s.bg(t.hover).text_color(confirming ? t.blocked : t.foreground))
      .tooltip(revertTip)
      .on_click((_e, cx) => { cx.stop_propagation?.(); c.revert?.(b, cx); }))
    .when(!canRevert, (e) => e.opacity(0.4).tooltip(revertTip))
    .child(icon("rotate-ccw", 12));
  const acts = h_flex().h(22).gap(4).items_center().opacity(hovered || confirming ? 1 : 0)
    .transition("opacity", { duration: 120, easing: "ease-out" })
    .child(copyButton(`user:${b.id}`, b.text ?? "", c))
    .child(revertBtn);
  return h_flex().w_full().justify_end()
    .on_hover((on, cx) => c.setHover?.(b.id, on, cx))
    .child(v_flex().max_w(Math.round(c.colW * 0.82)).items_end().gap(4)
      .child(v_flex().gap(4).px(12).py(8).rounded(12).bg(USER_BUBBLE_BG)
        .when(status === "pending", (e) => e.border(1).border_color(t.working))
        .when(status === "failed", (e) => e.border(1).border_color(t.blocked))
        .when(status === "confirmed", (e) => e.border(1).border_color(USER_BUBBLE_BORDER))
        .when((b.attachments ?? []).length > 0, (e) =>
          e.child(h_flex().gap(6).flex_wrap().children((b.attachments ?? []).map((a, i) => {
            const rel = c.homeRel(a.path);
            return a.image && rel
              ? div().id(`att-${b.id}-${i}`).relative().rounded(6).overflow_hidden().border(1).border_color(t.border).child(image(rel).w(64).h(48))
              : h_flex().gap(4).items_center().px(6).py(3).rounded(6).bg(t.raised).child(icon("file-text", 12).text_color(t.dim)).child(div().text_size(12.5).text_color(t.muted).child(a.name || baseName(a.path)));
          }))))
        .child(div().text_size(15).line_height("22.5px").text_color(USER_BUBBLE_FG).child(b.text ?? ""))
        .children(tags))
      .child(acts));
}

function renderAssistant(b, c) {
  const t = c.t;
  const header = h_flex().h(18).gap(6).items_center().px(1)
    .child(providerIcon(c.provider, 14))
    .when(Boolean(c.modelName), (e) => e.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(c.modelName)));
  const body = b.text ? renderSegments(b, c) : h_flex().gap(6).items_center().px(2).py(2).child(spinner(11, t.muted)).child(div().text_size(13).text_color(t.dim).child("Writing…"));
  const hovered = c.hovered === b.id;
  const actionBtn = (id, name, tip, fn) =>
    h_flex().id(id).h(22).w(24).items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation?.(); fn(cx); })
      .child(icon(name, 12));
  const acts = h_flex().h(22).gap(4).items_center().opacity(hovered ? 1 : 0)
    .transition("opacity", { duration: 120, easing: "ease-out" })
    .child(copyButton(`msg:${b.id}`, b.text ?? "", c))
    .child(actionBtn(`reply-${b.id}`, "corner-up-right", "Reply with a quote", (cx) => c.reply?.(b.text ?? "", cx)))
    .child(div().px(4).text_size(12).text_color(t.dim).tooltip(b.at ? new Date(b.at).toLocaleString() : "").child(relTime(b.at, c.now)));
  return v_flex().id(`msg-${b.id}`).w_full().gap(5)
    .on_hover((on, cx) => c.setHover?.(b.id, on, cx))
    .child(header).child(body).child(acts);
}

function renderThinking(b, c) {
  const t = c.t;
  const streaming = Boolean(b.streaming);
  const open = c.isOpen(b.id, streaming);
  const label = streaming ? "Thinking…" : `Thought for ${duration(b.durationMs ?? (b.startedAt ? Date.now() - b.startedAt : 0)) || "a moment"}`;
  return v_flex().w_full()
    .child(disclosureHeader(b.id, {
      open,
      iconName: "brain",
      title: div().flex_none().text_size(13).text_color(streaming ? t.ansi5 : t.muted).child(label),
      right: streaming ? spinner(11, t.ansi5) : null,
      onClick: (cx) => c.toggle(b.id, streaming, cx),
      c,
    }))
    .when(open && (b.text || "").trim(), (e) => e.child(v_flex().pl(26).pr(8).pb(6).child(prose(`think-${b.id}`, b.text, c.onLink, 14)).line_height("22.5px").text_color(t.muted)));
}

function renderToolOutput(b, c) {
  const t = c.t;
  const kind = b.toolKind ?? "generic";
  const args = b.args && typeof b.args === "object" ? b.args : {};
  const out = String(b.output ?? "");
  const parts = [];
  if (kind === "shell") {
    const cmd = typeof args.command === "string" ? args.command : typeof args.cmd === "string" ? args.cmd : b.target || b.title || "";
    if (cmd) {
      parts.push(v_flex().rounded(7).overflow_hidden().border(1).border_color(t.border).bg(t.background)
        .child(h_flex().px(10).py(6).gap(6).items_start()
          .child(div().font_family(monoFont()).text_size(13).text_color(t.ansi5).child("$"))
          .child(div().flex_1().min_w(0).font_family(monoFont()).text_size(13).line_height("19px").text_color(t.foreground).child(cmd))));
    }
  } else if (b.target) {
    const row = kind === "read" || kind === "edit" || kind === "search" || /[\\/]/.test(b.target) || /\.[a-z0-9]+$/i.test(b.target)
      ? fileRow(`tool-${b.id}`, b.target, c)
      : null;
    if (row) parts.push(div().px(8).py(2).child(row));
  }
  if (b.diff) {
    parts.push(v_flex().rounded(7).overflow_hidden().border(1).border_color(t.border).bg(t.background).py(4).child(diffView(b.id, b.diff, c)));
  }
  if (out.trim()) {
    const isEdit = Boolean(b.diff);
    const query = kind === "search" ? (typeof args.query === "string" ? args.query : typeof args.pattern === "string" ? args.pattern : "") : "";
    parts.push(v_flex().when(!isEdit, (e) => e.rounded(7).overflow_hidden().border(1).border_color(t.border).bg(t.background).py(4)
      .child(outputLines(out, c, b.id, { max: 12, color: b.status === "error" ? t.ansi1 : t.foreground, highlight: query }))));
  }
  if (b.exitCode !== undefined && b.exitCode !== null) {
    parts.push(h_flex().justify_end().px(2).pt(2)
      .child(div().px(5).py(1).rounded(4).text_size(11.5).font_family(monoFont())
        .when(b.exitCode === 0, (e) => e.bg(alpha(t.ansi2, 0.14)).text_color(t.ansi2))
        .when(b.exitCode !== 0, (e) => e.bg(alpha(t.blocked, 0.16)).text_color(t.blocked))
        .child(`exit ${b.exitCode}`)));
  }
  if (!parts.length && b.status === "running") {
    parts.push(h_flex().gap(6).items_center().px(2).py(2).child(spinner(11, t.muted)).child(div().text_size(12.5).text_color(t.dim).child("Working…")));
  }
  if (!parts.length && out === "") {
    parts.push(div().px(2).py(2).text_size(12.5).text_color(t.dim).child(b.status === "running" ? "Working…" : "No output"));
  }
  return v_flex().gap(5).px(8).pb(8).children(parts);
}

function renderTool(b, c) {
  const t = c.t;
  const kind = b.toolKind ?? "generic";
  const args = b.args && typeof b.args === "object" ? b.args : {};
  const running = b.status === "running";
  const failed = b.status === "error" || b.status === "denied";
  const open = c.isOpen(b.id, running || failed);
  const target = b.target || "";
  const right = h_flex().gap(6).items_center()
    .when(Boolean(b.durationMs) && !running, (e) => e.child(div().text_size(11.5).text_color(t.dim).child(duration(b.durationMs))))
    .child(statusMark(b.status, t));
  const shellCmd = typeof args.command === "string" ? args.command : typeof args.cmd === "string" ? args.cmd : "";
  const shellSummary = kind === "shell" ? (shellCmd || (b.title && b.title !== b.name ? b.title : "") || target || (String(b.output ?? "").split("\n").find((l) => l.trim()) || "")) : "";
  const summary = !open ? (b.diff ? `${baseName(pathParts(target).path) || ""}` : target || String(b.output ?? "").split("\n").find((l) => l.trim()) || "") : "";
  const titleEl = h_flex().gap(5).items_center().min_w(0)
    .child(div().flex_none().text_size(13.5).text_color(t.foreground).child(toolVerb(kind, b.name)))
    .when(Boolean(shellSummary), (e) => e.child(div().min_w(0).truncate().font_family(monoFont()).text_size(12.5).text_color(t.muted).child(shellSummary)))
    .when(Boolean(target) && kind !== "shell" && !b.diff && open, (e) => e.child(fileRow(`t-${b.id}`, target, c, { compact: true })))
    .when(Boolean(target) && kind !== "shell" && !b.diff && !open, (e) => e.child(div().min_w(0).truncate().font_family(monoFont()).text_size(12.5).text_color(t.ansi4).child(baseName(pathParts(target).path) || target)))
    .when(Boolean(summary) && !target && !b.diff && kind !== "shell", (e) => e.child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(summary)));
  let card = v_flex().w_full().rounded(8).overflow_hidden().border(1).border_color(failed ? alpha(t.blocked, 0.45) : t.border).bg(t.surface)
    .child(disclosureHeader(b.id, {
      open,
      iconName: toolIcon(kind),
      title: titleEl,
      right,
      onClick: (cx) => c.toggle(b.id, running || failed, cx),
      c,
    }));
  if (open) card = card.child(renderToolOutput(b, c));
  return card;
}

function renderPlan(b, c) {
  const t = c.t;
  const steps = b.steps ?? [];
  if (!steps.length) return div();
  const done = steps.filter((s) => s.status === "completed").length;
  const open = c.isOpen(`plan:${b.id}`, true);
  return v_flex().w_full().rounded(8).border(1).border_color(t.border).bg(t.surface)
    .child(disclosureHeader(`plan:${b.id}`, {
      open,
      iconName: "list-checks",
      title: div().text_size(13.5).text_color(t.foreground).child("Plan"),
      right: div().text_size(12).text_color(t.dim).child(`${done}/${steps.length}`),
      onClick: (cx) => c.toggle(`plan:${b.id}`, true, cx),
      c,
    }))
    .when(open, (e) => e.child(v_flex().gap(4).px(28).pb(8).children(steps.map((s) => {
      const ok = s.status === "completed";
      const active = s.status === "in_progress";
      return h_flex().gap(6).items_start()
        .child(icon(ok ? "circle-check" : "circle", 12).text_color(ok ? t.ansi2 : active ? t.accent : t.dim))
        .child(div().flex_1().text_size(13).line_height("18px").text_color(ok ? t.muted : active ? t.foreground : t.muted).when(ok, (x) => x.opacity(0.75)).child(s.text));
    }))));
}

function renderApproval(b, c) {
  const t = c.t;
  if (b.status !== "pending") {
    const denied = b.declined;
    return h_flex().w_full().gap(6).items_center().px(4).py(2)
      .child(icon(denied ? "x" : "check", 12).text_color(denied ? t.blocked : t.ansi2))
      .child(div().text_size(13).text_color(t.muted).child(`Approval · ${b.answer ?? (denied ? "Denied" : "Allowed")}`));
  }
  const choices = b.choices?.length ? b.choices : [
    { id: "allow", label: "Allow once", kind: "allow" },
    { id: "deny", label: "Deny", kind: "deny" },
  ];
  const toolArgs = b.tool?.args ?? {};
  const command = typeof toolArgs.command === "string" ? toolArgs.command : "";
  const path = toolArgs.path || toolArgs.file_path || (Array.isArray(toolArgs.changes) ? toolArgs.changes.map((x) => x?.path).filter(Boolean).join(", ") : "");
  return v_flex().w_full().gap(7).p(10).rounded(8).border(1).border_color(t.working).bg(alpha(t.working, 0.08))
    .child(h_flex().gap(6).items_center().child(icon("shield", 14).text_color(t.working)).child(div().text_size(13.5).font_semibold().text_color(t.working).child("Needs approval")))
    .child(div().text_size(13.5).text_color(t.foreground).child(b.title || "Allow this action?"))
    .when(Boolean(b.message), (e) => e.child(div().text_size(13).line_height("19px").text_color(t.muted).child(b.message)))
    .when(Boolean(command || path || b.tool?.name), (e) => e.child(v_flex().gap(4).p(8).rounded(6).bg(t.background).border(1).border_color(t.border)
      .when(Boolean(b.tool?.name), (x) => x.child(div().text_size(12).text_color(t.dim).child(b.tool.name)))
      .when(Boolean(command), (x) => x.child(div().font_family(monoFont()).text_size(13).text_color(t.foreground).child("$ " + command)))
      .when(Boolean(path), (x) => x.child(div().font_family(monoFont()).text_size(13).text_color(t.ansi4).child(path)))
      .when(Boolean(toolArgs.description), (x) => x.child(div().text_size(12.5).text_color(t.muted).child(toolArgs.description)))))
    .child(h_flex().gap(6).justify_end().flex_wrap().children(choices.map((ch, i) => {
      const deny = ch.kind === "deny";
      const solid = ch.kind === "allow";
      const label = `${ch.label ?? ch.id} (${i + 1})`;
      return h_flex().id(`approve-${b.askId}-${ch.id}`).h(26).px(9).gap(4).items_center().rounded(6).cursor_pointer().text_size(12.5)
        .when(solid, (e) => e.bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.88)))
        .when(!solid, (e) => e.bg(t.surface).border(1).border_color(deny ? alpha(t.blocked, 0.5) : t.border).text_color(deny ? t.blocked : t.foreground).hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); c.approve(b.askId, ch.id, cx); })
        .when(Boolean(ch.description), (e) => e.tooltip(ch.description))
        .child(label);
    })));
}

function optionRow(id, opt, selected, multi, onClick, c) {
  const t = c.t;
  return h_flex().id(id).h(30).px(8).gap(7).items_center().rounded(6).cursor_pointer()
    .when(selected, (e) => e.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation?.(); onClick(cx); })
    .child(icon(selected ? "circle-check" : "circle", 13).text_color(selected ? t.accent : t.dim))
    .child(div().flex_1().min_w(0).text_size(13.5).text_color(t.foreground).child(opt.label))
    .when(Boolean(opt.description), (e) => e.child(div().max_w(220).truncate().text_size(12).text_color(t.dim).child(opt.description)));
}

function renderQuestion(b, c) {
  const t = c.t;
  if (b.status !== "pending") {
    return h_flex().w_full().gap(6).items_center().px(4).py(2)
      .child(icon("check", 12).text_color(t.ansi2))
      .child(div().text_size(13).text_color(t.muted).child(`${b.formKind === "plan" ? "Plan" : "Question"} · ${b.answer ?? "Answered"}`));
  }
  const answers = c.answers?.get(b.askId) ?? {};
  const titleIcon = b.formKind === "plan" ? "list-checks" : "message-circle";
  const children = [];
  if (b.formKind === "questions") {
    for (const q of b.questions ?? []) {
      const picked = answers[q.id] ?? [];
      children.push(v_flex().gap(4)
        .when(Boolean(q.header), (e) => e.child(div().text_size(11.5).font_semibold().text_color(t.dim).child(q.header)))
        .child(div().text_size(13.5).line_height("19px").text_color(t.foreground).child(q.question))
        .children((q.options ?? []).map((opt, i) =>
          optionRow(`opt-${b.id}-${q.id}-${i}`, opt, picked.includes(opt.label), q.multiSelect, (cx) => {
            if (q.multiSelect) {
              const next = picked.includes(opt.label) ? picked.filter((x) => x !== opt.label) : [...picked, opt.label];
              c.setAnswer(b.askId, q.id, next, cx);
            } else {
              c.answer(b.askId, { answers: { [q.id]: opt.label } }, cx);
            }
          }, c)))
        .when(q.options.length === 0 || q.allowOther, (e) => e.child(div().text_size(12).text_color(t.dim).child("Or type an answer in the composer"))));
    }
    const missing = (b.questions ?? []).some((q) => !(answers[q.id]?.length));
    children.push(h_flex().gap(6).justify_end().pt(2)
      .child(h_flex().id(`q-skip-${b.askId}`).h(26).px(9).items_center().rounded(6).cursor_pointer().text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation?.(); c.answer(b.askId, { cancelled: true }, cx); }).child("Skip"))
      .child(h_flex().id(`q-send-${b.askId}`).h(26).px(10).items_center().rounded(6).cursor_pointer().text_size(12.5)
        .bg(missing ? t.raised : t.accent).text_color(missing ? t.dim : t.accent_foreground)
        .when(!missing, (e) => e.on_click((_e, cx) => { cx.stop_propagation?.(); c.answer(b.askId, { answers }, cx); }))
        .child("Send")));
  } else if (b.formKind === "confirm") {
    children.push(div().text_size(13).text_color(t.muted).child(b.message ?? "Confirm?"));
    children.push(h_flex().gap(6).justify_end()
      .child(h_flex().id(`c-no-${b.askId}`).h(26).px(9).items_center().rounded(6).cursor_pointer().border(1).border_color(t.border).text_size(12.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation?.(); c.answer(b.askId, { confirmed: false }, cx); }).child("No"))
      .child(h_flex().id(`c-yes-${b.askId}`).h(26).px(10).items_center().rounded(6).cursor_pointer().bg(t.accent).text_color(t.accent_foreground).text_size(12.5)
        .on_click((_e, cx) => { cx.stop_propagation?.(); c.answer(b.askId, { confirmed: true }, cx); }).child("Yes")));
  } else if (b.formKind === "select") {
    children.push(...(b.options ?? []).map((opt, i) => optionRow(`sel-${b.id}-${i}`, opt, false, false, (cx) => c.answer(b.askId, { value: opt.label }, cx), c)));
  } else {
    children.push(div().text_size(13).text_color(t.muted).child(b.message ?? ""));
    children.push(v_flex().gap(4).p(8).rounded(6).bg(t.background).border(1).border_color(t.border)
      .when(Boolean(b.prefill), (e) => e.child(div().text_size(13).text_color(t.foreground).child(b.prefill)))
      .child(div().text_size(12.5).text_color(t.dim).child(b.placeholder || "Type your answer in the composer and press Enter")));
    children.push(h_flex().justify_end().child(h_flex().id(`f-cancel-${b.askId}`).h(26).px(9).items_center().rounded(6).cursor_pointer().text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation?.(); c.answer(b.askId, { cancelled: true }, cx); }).child("Cancel")));
  }
  return v_flex().w_full().gap(8).p(10).rounded(8).border(1).border_color(alpha(t.accent, 0.45)).bg(alpha(t.accent, 0.06))
    .child(h_flex().gap(6).items_center().child(icon(titleIcon, 14).text_color(t.accent)).child(div().text_size(13.5).font_semibold().text_color(t.accent).child(b.title || "Question")))
    .children(children);
}

function renderNotice(b, c) {
  const t = c.t;
  const color = b.level === "error" ? t.blocked : b.level === "warning" ? t.working : t.dim;
  return h_flex().w_full().gap(6).items_start().px(4).py(1)
    .child(icon(b.level === "error" ? "x" : "info", 12).text_color(color))
    .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").text_color(color).child(b.text ?? ""));
}

function renderError(b, c) {
  const t = c.t;
  return h_flex().w_full().items_start().gap(7).p(9).rounded(7).bg(alpha(t.blocked, 0.08))
    .child(div().w(2).self_stretch().rounded(1).bg(t.blocked))
    .child(icon("x", 13).text_color(t.blocked))
    .child(div().flex_1().min_w(0).text_size(13).line_height("19px").text_color(t.blocked).child(b.text ?? "Error"));
}

function renderUserAttachment(b, c) {
  return renderUser(b, c);
}

export function blockEl(b, c) {
  switch (b.kind) {
    case "user": return renderUser(b, c);
    case "assistant": return renderAssistant(b, c);
    case "thinking": return renderThinking(b, c);
    case "tool": return renderTool(b, c);
    case "approval": return renderApproval(b, c);
    case "question": return renderQuestion(b, c);
    case "plan": return renderPlan(b, c);
    case "notice": return renderNotice(b, c);
    case "error": return renderError(b, c);
    default:
      return div().px(4).py(2).text_size(12.5).text_color(c.t.dim).child(`(${b.kind}) ${b.text ?? ""}`);
  }
}
