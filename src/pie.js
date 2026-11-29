import { svg } from "./packages.js";
import { MANA, BLACK_EDGE } from "./palette.js";

// The deck's colour pie, as the site draws it (tappedout tapped/deck/templatetags/deck_pie.py): Deck.cluster is the
// percentages in W U B R G [C] order; slices have real gaps, and black gets an inner edge on the dark background.
const KEYS = ["W", "U", "B", "R", "G", "C"];
const NAMES = { W: "white", U: "blue", B: "black", R: "red", G: "green", C: "colorless" };
const R = 48, GAP = 1.6, EDGE = 3;

export const parseCluster = (cluster) => {
  const values = String(cluster || "").split("-").map(Number);
  if (![5, 6].includes(values.length) || values.some(isNaN) || values.reduce((a, b) => a + b, 0) <= 0) return [];
  return values.map((v, i) => [KEYS[i], v]).filter(([, v]) => v > 0);
};

const point = (a) => [50 + R * Math.sin(a), 50 - R * Math.cos(a)];

const slicePath = (start, end) => {
  const pad = GAP / 2 / R, a0 = start + pad, a1 = end - pad;
  const [x0, y0] = point(a0), [x1, y1] = point(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0, mid = (a0 + a1) / 2;
  const off = GAP / 2 / Math.max(Math.sin((end - start) / 2), 0.05);
  const cx = 50 + off * Math.sin(mid), cy = 50 - off * Math.cos(mid);
  const f = (v) => v.toFixed(2);
  return `M${f(cx)} ${f(cy)} L${f(x0)} ${f(y0)} A${R} ${R} 0 ${large} 1 ${f(x1)} ${f(y1)} Z`;
};

export const pieLabel = (parts) => "Deck colors: " + parts.map(([k, p]) => `${p}% ${NAMES[k]}`).join(", ");

export const Pie = (cluster, size = 44) => {
  const parts = parseCluster(cluster);
  if (!parts.length) return "";
  let body;
  if (parts.length === 1) {
    const [key] = parts[0];
    body = svg`<circle cx="50" cy="50" r="${R}" fill="${MANA[key]}" />${key === "B"
      ? svg`<circle cx="50" cy="50" r="${R - EDGE / 4}" fill="none" stroke="${BLACK_EDGE}" stroke-width="${EDGE / 2}" />` : ""}`;
  } else {
    let start = 0;
    body = parts.map(([key, pct]) => {
      const end = start + (2 * Math.PI * pct) / 100, d = slicePath(start, end);
      start = end;
      const id = `space-pie-${key}-${cluster}`;
      return svg`<path d="${d}" fill="${MANA[key]}" />${key === "B" ? svg`<clipPath id="${id}"><path d="${d}" /></clipPath>
        <path d="${d}" fill="none" clip-path="url(#${id})" stroke="${BLACK_EDGE}" stroke-width="${EDGE}" />` : ""}`;
    });
  }
  return svg`<svg class="pie" width="${size}" height="${size}" viewBox="0 0 100 100" role="img"
    aria-label="${pieLabel(parts)}" focusable="false"><title>${pieLabel(parts)}</title>${body}</svg>`;
};
