// PlantUML fences in Timeline. plantuml/render.cjs renders each closed block to
// a light or dark SVG (and PNG when rsvg-convert/ImageMagick is available). The
// rendered file lives in data/agent-chat/plantuml/<hash>.{svg,png}
// beside <hash>.json. Cache keys include the theme, so toggling is instant after
// the first render and never needs an app restart.
import { mmdHash } from "./mermaid.js";

export const isPlantuml = (p) => p?.code != null && /^(plantuml|puml)$/i.test(String(p.lang ?? "")) && !p.open;
export const PLANTUML_BG = { light: "#ffffff", dark: "#14171c" };
const diagramKey = (source, theme = "light") => theme === "dark" ? mmdHash("dark\n" + String(source ?? "")) : mmdHash(String(source ?? ""));

function entryOf(r) {
  if (r && r.w > 0 && r.h > 0 && r.path) return { state: "ok", w: r.w, h: r.h, path: r.path };
  return { state: "text", error: String(r?.error ?? "PlantUML couldn't draw this diagram").split("\n")[0].slice(0, 220), ascii: "" };
}

/** The PlantUML renders made or being made. */
export class PlantumlDiagrams {
  constructor(io) { this.io = io; this.got = new Map(); this.queue = new Map(); this.busy = false; }

  peek(source, theme = "light") { return this.got.get(diagramKey(source, theme)); }

  want(source, theme = "light") {
    const h = diagramKey(source, theme);
    let e = this.got.get(h);
    if (!e) { e = { state: "wait" }; this.got.set(h, e); this.queue.set(h, { source, theme }); }
    return e;
  }

  get waiting() { return this.queue.size > 0 && !this.busy; }

  async run() {
    if (this.busy) return false;
    this.busy = true;
    const io = this.io;
    try {
      while (this.queue.size) {
        const batch = [...this.queue.entries()];
        const todo = [];
        for (const [h, it] of batch) {
          this.queue.delete(h);
          const old = await io.readText(`${io.dir}/${h}.json`).catch(() => null);
          if (old) {
            let r = null;
            try { r = JSON.parse(old); } catch {}
            this.got.set(h, entryOf(r));
          } else todo.push([h, it]);
        }
        if (!todo.length) continue;
        await io.mkdir(io.dir).catch(() => null);
        const job = `${io.dir}/job-${Date.now()}.json`;
        await io.writeText(job, JSON.stringify({ items: todo.map(([h, it]) => ({ id: h, source: it.source, theme: it.theme, out: `${io.dir}/${h}` })) })).catch(() => null);
        const r = await io.exec("node", [io.script, job], { timeout: 120000 }).catch(() => null);
        for (const [h] of todo) {
          const json = await io.readText(`${io.dir}/${h}.json`).catch(() => null);
          if (json) {
            let rr = null;
            try { rr = JSON.parse(json); } catch {}
            this.got.set(h, entryOf(rr));
          } else {
            this.got.set(h, { state: "text", error: r ? "PlantUML couldn't draw this diagram" : "drawing it needs Node.js", ascii: "" });
          }
        }
        io.unlink(job).catch(() => null);
      }
    } finally { this.busy = false; }
    return true;
  }
}
