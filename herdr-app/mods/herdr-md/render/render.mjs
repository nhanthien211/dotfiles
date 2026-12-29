// Batch renderer for the md viewer: TeX -> SVG (MathJax, no browser).
//   node render.mjs '<jobs JSON>' | jobs.json   ->  prints [{ out, w, h, error? }] (w/h in CSS px)
// jobs: [{ kind: "math", src, out, color, font, display?, inline? }]
// A job whose `out` exists is skipped (outputs are named by content hash).
import fs from "node:fs";

// The jobs arrive as a JSON argument (a mod can't write temp files outside its
// app folder when it's installed as a symlink), or as a path to a JSON file.
const arg = process.argv[2] ?? "[]";
const jobs = JSON.parse(arg.trimStart().startsWith("[") ? arg : fs.readFileSync(arg, "utf8"));
const results = [];

function svgSize(svg, exPx) {
  const w = svg.match(/width="([\d.]+)ex"/), h = svg.match(/height="([\d.]+)ex"/);
  return { w: Math.ceil(+w[1] * exPx), h: Math.ceil(+h[1] * exPx) };
}

// ---- math ----
let tex;
async function math(job) {
  if (!tex) {
    const { mathjax } = await import("mathjax-full/js/mathjax.js");
    const { TeX } = await import("mathjax-full/js/input/tex.js");
    const { SVG } = await import("mathjax-full/js/output/svg.js");
    const { liteAdaptor } = await import("mathjax-full/js/adaptors/liteAdaptor.js");
    const { RegisterHTMLHandler } = await import("mathjax-full/js/handlers/html.js");
    const { AllPackages } = await import("mathjax-full/js/input/tex/AllPackages.js");
    const adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor);
    const doc = mathjax.document("", { InputJax: new TeX({ packages: AllPackages }), OutputJax: new SVG({ fontCache: "none" }) });
    tex = (src, display) => adaptor.innerHTML(doc.convert(src, { display }));
  }
  let svg = tex(job.src, !job.inline && job.display !== false);
  if (/data-mjx-error|merror/.test(svg)) throw new Error("TeX error");
  svg = svg.replace(/currentColor/g, job.color || "#c0caf5");
  if (!/xmlns=/.test(svg)) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  if (job.inline) return inlineSvg(job, svg);
  fs.writeFileSync(job.out, svg);
  // ~9.5px per ex at the viewer's 19px display-math size.
  return svgSize(svg, job.exPx || 9.5);
}

// Inline math sits in a line of text, which centers an image on the line
// (`center` px above the baseline). Pad the SVG so its baseline lands on the
// text's, and size it in px.
function inlineSvg(job, svg) {
  const exPx = job.exPx || 7.5, { w, h } = svgSize(svg, exPx);
  const depth = +(svg.match(/vertical-align:\s*(-?[\d.]+)ex/)?.[1] ?? 0) * -exPx;
  const vb = svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/).slice(1).map(Number);
  const unit = vb[3] / h, above = h - depth, center = job.center ?? exPx * 0.66;
  // Centered, the image's middle is at `center`: above - center must equal half its height.
  const top = Math.max(0, h - 2 * (above - center)), bottom = Math.max(0, 2 * (above - center) - h);
  const H = h + top + bottom;
  svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${vb[0]} ${vb[1] - top * unit} ${vb[2]} ${H * unit}"`)
    .replace(/width="[\d.]+ex"/, `width="${w}"`).replace(/height="[\d.]+ex"/, `height="${H}"`)
    .replace(/ style="[^"]*"/, "");
  fs.writeFileSync(job.out, svg);
  return { w, h: H };
}

for (const job of jobs) {
  try {
    if (fs.existsSync(job.out) && fs.existsSync(job.out + ".json")) { results.push({ out: job.out, ...JSON.parse(fs.readFileSync(job.out + ".json", "utf8")) }); continue; }
    const size = await math(job);
    fs.writeFileSync(job.out + ".json", JSON.stringify(size));
    results.push({ out: job.out, ...size });
  } catch (e) {
    results.push({ out: job.out, error: String(e.message || e).split("\n")[0].slice(0, 200) });
  }
}
process.stdout.write(JSON.stringify(results));
