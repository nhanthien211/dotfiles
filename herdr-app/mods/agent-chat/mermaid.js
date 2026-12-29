// Small shared helpers used by PlantUML rendering and theme colours.

/** A text's file name: 64 bits of two hashes (FNV-1a and djb2), as base 36. */
export function mmdHash(s) {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619) >>> 0;
    b = (Math.imul(b, 33) + c) >>> 0;
  }
  return a.toString(36).padStart(7, "0") + b.toString(36).padStart(7, "0");
}

const hex = (c) => {
  const m = /^#([0-9a-f]{6})/i.exec(String(c ?? ""));
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
/** color-mix(in srgb, a p, b) with hex colours. */
export function mix(a, p, b) {
  const x = hex(a), y = hex(b);
  if (!x || !y) return a;
  return "#" + x.map((v, i) => Math.round(v * p + y[i] * (1 - p)).toString(16).padStart(2, "0")).join("");
}
