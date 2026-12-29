// PlantUML renderer for fenced ```plantuml / ```puml blocks in Timeline.
// Job JSON: { items: [{ id, source, out }] }; writes <out>.svg, <out>.png (when
// a converter exists) and <out>.json = { path, w, h } or { error }.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");

process.env.PATH = "/opt/homebrew/bin:/usr/local/bin:" + (process.env.PATH || "");

function svgSize(svg) {
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { w: Math.round(vb[2]), h: Math.round(vb[3]) };
  const w = /width="([\d.]+)(?:px)?"/.exec(svg);
  const h = /height="([\d.]+)(?:px)?"/.exec(svg);
  return { w: Math.max(1, Math.round(w ? parseFloat(w[1]) : 600)), h: Math.max(1, Math.round(h ? parseFloat(h[1]) : 320)) };
}

function run(cmd, args, input, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const p = cp.spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "", done = false;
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

// Keep diagrams simple in a light or dark palette. User `!theme` directives are
// stripped so the chosen palette always wins.
function withTheme(source, theme) {
  const src = String(source ?? "").replace(/^\s*!theme\b.*$/gm, "");
  const prelude = (theme === "dark" ? [
    "skinparam backgroundColor #14171C",
    "skinparam shadowing false",
    "skinparam defaultFontName sans-serif",
    "skinparam defaultFontColor #CDD6F4",
    "skinparam defaultTextColor #CDD6F4",
    "skinparam arrowColor #CDD6F4",
    "skinparam arrowFontColor #CDD6F4",
    "skinparam actorBorderColor #89B4FA",
    "skinparam actorBackgroundColor #1E222A",
    "skinparam actorFontColor #CDD6F4",
    "skinparam participantBorderColor #89B4FA",
    "skinparam participantBackgroundColor #1E222A",
    "skinparam participantFontColor #CDD6F4",
    "skinparam sequenceLifeLineBorderColor #7F849C",
    "skinparam sequenceLifeLineBackgroundColor #1E222A",
    "skinparam sequenceGroupBorderColor #7F849C",
    "skinparam sequenceGroupBackgroundColor #1E222A",
    "skinparam sequenceGroupFontColor #CDD6F4",
    "skinparam sequenceGroupBodyBackgroundColor #14171C",
    "skinparam sequenceDividerBackgroundColor #1E222A",
    "skinparam sequenceDividerBorderColor #7F849C",
    "skinparam sequenceReferenceBackgroundColor #1E222A",
    "skinparam noteBackgroundColor #1E222A",
    "skinparam noteBorderColor #7F849C",
    "skinparam noteFontColor #CDD6F4",
    "skinparam classBorderColor #89B4FA",
    "skinparam classBackgroundColor #1E222A",
    "skinparam classFontColor #CDD6F4",
    "skinparam classHeaderBackgroundColor #1E222A",
    "skinparam objectBorderColor #89B4FA",
    "skinparam objectBackgroundColor #1E222A",
    "skinparam objectFontColor #CDD6F4",
    "skinparam componentBorderColor #89B4FA",
    "skinparam componentBackgroundColor #1E222A",
    "skinparam componentFontColor #CDD6F4",
    "skinparam stateBorderColor #89B4FA",
    "skinparam stateBackgroundColor #1E222A",
    "skinparam stateFontColor #CDD6F4",
    "skinparam usecaseBorderColor #89B4FA",
    "skinparam usecaseBackgroundColor #1E222A",
    "skinparam usecaseFontColor #CDD6F4",
    "skinparam activityBackgroundColor #1E222A",
    "skinparam activityBorderColor #89B4FA",
    "skinparam activityFontColor #CDD6F4",
    "skinparam activityDiamondBackgroundColor #1E222A",
    "skinparam activityDiamondBorderColor #89B4FA",
    "skinparam activityDiamondFontColor #CDD6F4",
    "skinparam swimlaneTitleBackgroundColor #1E222A",
    "skinparam swimlaneBorderColor #7F849C",
    "skinparam packageBorderColor #89B4FA",
    "skinparam packageBackgroundColor #1E222A",
    "skinparam rectangleBorderColor #89B4FA",
    "skinparam rectangleBackgroundColor #1E222A",
    "skinparam databaseBorderColor #89B4FA",
    "skinparam databaseBackgroundColor #1E222A",
    "skinparam queueBorderColor #89B4FA",
    "skinparam queueBackgroundColor #1E222A",
    "skinparam cloudBorderColor #89B4FA",
    "skinparam cloudBackgroundColor #1E222A",
    "skinparam nodeBorderColor #89B4FA",
    "skinparam nodeBackgroundColor #1E222A",
    "skinparam artifactBorderColor #89B4FA",
    "skinparam artifactBackgroundColor #1E222A",
    "skinparam frameBorderColor #7F849C",
  ] : [
    "skinparam backgroundColor #FFFFFF",
    "skinparam shadowing false",
    "skinparam monochrome true",
    "skinparam defaultFontName sans-serif",
    "skinparam defaultFontColor #24292F",
  ]).join("\n");
  if (/@startuml/.test(src)) return src.replace(/(@startuml[^\n]*\n?)/, `$1${prelude}\n`);
  return `@startuml\n${prelude}\n${src}\n@enduml\n`;
}

function plantumlJars() {
  const home = process.env.HOME || "";
  return [
    process.env.PLANTUML_JAR,
    path.join(home, ".config", "herdr-app", "data", "chat", "render", "plantuml.jar"),
    path.join(home, ".config", "herdr-app", "data", "plantuml", "plantuml.jar"),
    "/opt/homebrew/share/plantuml/plantuml.jar",
    "/usr/local/share/plantuml/plantuml.jar",
  ].filter(Boolean);
}

async function tryConvertPng(svgPath, pngPath, w, h, bg = "#ffffff") {
  const pw = Math.max(1, Math.round(w * 2));
  const ph = Math.max(1, Math.round(h * 2));
  const attempts = [
    ["rsvg-convert", ["-b", bg, "-w", String(pw), "-h", String(ph), "-o", pngPath, svgPath]],
    ["magick", ["-background", bg, "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
    ["convert", ["-background", bg, "-density", "144", svgPath, "-resize", `${pw}x${ph}`, "-alpha", "remove", "-alpha", "off", pngPath]],
  ];
  for (const [cmd, args] of attempts) {
    try {
      await run(cmd, args, null, 15000);
      if (fs.existsSync(pngPath)) return true;
    } catch {}
  }
  return false;
}

async function renderOne(source, out, theme) {
  const svgPath = `${out}.svg`, pngPath = `${out}.png`;
  const dark = theme === "dark";
  const themed = withTheme(source, dark ? "dark" : "light");
  const jar = plantumlJars().find((p) => fs.existsSync(p));
  let res;
  if (jar) {
    res = await run("java", ["-jar", jar, "-tsvg", "-pipe"], themed, 45000);
  } else {
    try {
      res = await run("plantuml", ["-tsvg", "-pipe"], themed, 45000);
    } catch (e) {
      throw new Error("PlantUML needs plantuml on PATH or plantuml.jar in data/chat/render/ (java -jar)" + (e?.message ? `: ${e.message}` : ""));
    }
  }
  const svg = res.stdout;
  if (!/<svg\b/i.test(svg)) throw new Error("PlantUML did not return an SVG: " + (res.stderr || svg || "").slice(0, 200));
  fs.mkdirSync(path.dirname(svgPath), { recursive: true });
  fs.writeFileSync(svgPath, svg);
  const size = svgSize(svg);
  await tryConvertPng(svgPath, pngPath, size.w, size.h, dark ? "#14171c" : "#ffffff");
  return { path: fs.existsSync(pngPath) ? pngPath : svgPath, w: size.w, h: size.h };
}

(async () => {
  const job = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  fs.mkdirSync(path.dirname(process.argv[2]), { recursive: true });
  for (const item of job.items ?? []) {
    const meta = `${item.out}.json`;
    fs.mkdirSync(path.dirname(item.out), { recursive: true });
    try {
      const result = await renderOne(item.source, item.out, item.theme);
      fs.writeFileSync(meta, JSON.stringify(result));
    } catch (e) {
      fs.writeFileSync(meta, JSON.stringify({ error: String(e?.message ?? e).slice(0, 500) }));
    }
  }
})().catch((e) => {
  console.error(e && e.stack || String(e));
  process.exit(1);
});
