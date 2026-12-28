// PlantUML rendering for fenced ```plantuml / ```puml blocks.
// Uses the local `plantuml` CLI or java + plantuml.jar (no downloads from the host).
// Output is a white-background, simple monochrome light-theme PNG (falling back
// to SVG when no SVG->PNG converter is available), cached under the chat data dir.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";

function svgSize(svg) {
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { w: Math.round(vb[2]), h: Math.round(vb[3]) };
  const w = /width="([\d.]+)(?:px)?"/.exec(svg);
  const h = /height="([\d.]+)(?:px)?"/.exec(svg);
  const wn = w ? parseFloat(w[1]) : 600;
  const hn = h ? parseFloat(h[1]) : 320;
  return { w: Math.max(1, Math.round(wn || 600)), h: Math.max(1, Math.round(hn || 320)) };
}

function run(cmd, args, input, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { p.kill("SIGKILL"); } catch {}
      reject(new Error(`${cmd} timed out`));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d.toString("utf8")));
    p.stderr.on("data", (d) => (err += d.toString("utf8")));
    p.on("error", (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(new Error((err || out || `${cmd} exited ${code}`).trim().slice(0, 300)));
    });
    try { p.stdin.end(input); } catch {}
  });
}

// Keep PlantUML diagrams light, white-backed and simple: strip any colour
// theme directive from the source and inject a monochrome light prelude.
export function withLightTheme(source) {
  const src = String(source ?? "").replace(/^\s*!theme\b.*$/gm, "");
  const prelude = [
    "skinparam backgroundColor #FFFFFF",
    "skinparam shadowing false",
    "skinparam monochrome true",
    "skinparam defaultFontName sans-serif",
    "skinparam defaultFontColor #24292F",
  ].join("\n");
  if (/@startuml/.test(src)) return src.replace(/(@startuml[^\n]*\n?)/, `$1${prelude}\n`);
  return `@startuml\n${prelude}\n${src}\n@enduml\n`;
}

export function plantumlJars() {
  return [
    process.env.PLANTUML_JAR,
    join(homedir(), ".config", "herdr-app", "data", "chat", "render", "plantuml.jar"),
    join(homedir(), ".config", "herdr-app", "data", "plantuml", "plantuml.jar"),
    "/opt/homebrew/share/plantuml/plantuml.jar",
    "/usr/local/share/plantuml/plantuml.jar",
  ].filter(Boolean);
}

export async function tryConvertPng(svgPath, pngPath, w, h) {
  const pw = Math.max(1, Math.round(w * 2));
  const ph = Math.max(1, Math.round(h * 2));
  const attempts = [
    ["rsvg-convert", ["-b", "#ffffff", "-w", String(pw), "-h", String(ph), "-o", pngPath, svgPath]],
    ["magick", ["-background", "white", "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
    ["convert", ["-background", "white", "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
  ];
  for (const [cmd, args] of attempts) {
    try {
      await run(cmd, args, null, 15_000);
      if (existsSync(pngPath)) return true;
    } catch {}
  }
  return false;
}

export async function renderPlantumlFile(source, figureDir, name = "plantuml") {
  const dir = String(figureDir);
  mkdirSync(dir, { recursive: true });
  const hash = createHash("sha1").update(`v4\nplantuml\n${source}`).digest("hex").slice(0, 20);
  const out = join(dir, `${name}-${hash}.svg`);
  const png = join(dir, `${name}-${hash}.png`);
  if (existsSync(out)) {
    try {
      const svg = (await import("node:fs")).readFileSync(out, "utf8");
      const size = svgSize(svg);
      if (!existsSync(png)) await tryConvertPng(out, png, size.w, size.h);
      return { path: existsSync(png) ? png : out, ...size };
    } catch {}
  }
  const themed = withLightTheme(source);
  const jar = plantumlJars().find((p) => existsSync(p));
  let res;
  if (jar) {
    res = await run("java", ["-jar", jar, "-tsvg", "-pipe"], themed, 30_000);
  } else {
    try {
      res = await run("plantuml", ["-tsvg", "-pipe"], themed, 30_000);
    } catch (e) {
      throw new Error("PlantUML needs plantuml on PATH or plantuml.jar in data/chat/render/ (java -jar)" + (e?.message ? `: ${e.message}` : ""));
    }
  }
  const svg = res.stdout;
  if (!/<svg\b/i.test(svg)) throw new Error("PlantUML did not return an SVG: " + (res.stderr || svg || "").slice(0, 200));
  writeFileSync(out, svg);
  const size = svgSize(svg);
  await tryConvertPng(out, png, size.w, size.h);
  return { path: existsSync(png) ? png : out, ...size };
}
