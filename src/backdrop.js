import { svg } from "./packages.js";

// Faint background stars: a sample of the deck's whole format (tappedout's /api/decks/<slug>/space/ "backdrop",
// [{x, y, c}] in the same coordinates as the decks), so zooming out shows the galaxy around the neighbourhood instead
// of empty space. They fade in as you zoom out, never take clicks (the real decks stay the only targets), and are
// coloured by colour identity in the site's chart palette (two colours: a split dot; three or more: gold): --mana-* from the theme stylesheet when the page has them,
// the dark palette otherwise.

// Opacity per zoom level (0 = the galaxy, the whole format … 5 = closest): bright in the galaxy view, fading as you
// zoom in, gone close in. At 1–3 only the few stars inside the neighbourhood are on screen anyway.
export const STAR_OPACITY = { 0: 0.9, 1: 0.6, 2: 0.35, 3: 0.15, 4: 0, 5: 0 };
export const STAR_PX = 1.6; // star radius on screen, whatever the zoom

const FALLBACK = { W: "#dcdcdc", U: "#62adf1", B: "#8a8794", R: "#e2503f", G: "#86d47a", M: "#c99a3c", C: "#7a8088" };

// Black stars use a lighter grey than the palette's near-black, which would be invisible on the night-sky background.
export const starColor = (c) => {
  const id = String(c || "C").toUpperCase();
  const key = id.length > 1 ? "M" : (FALLBACK[id] ? id : "C");
  if (key === "B") return FALLBACK.B;
  return `var(--mana-${key.toLowerCase()}, ${FALLBACK[key]})`;
};

// Two-colour decks are a split dot, half each colour (WUBRG order), so Commander's galaxy reads by guild instead of
// turning gold (most Commander decks have 2+ colours; the user's report, 2026-11-30). Gold is for 3+ colours only.
const ORDER = "WUBRG";
export const PAIRS = [];
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) PAIRS.push(ORDER[i] + ORDER[j]);
const pairOf = (c) => {
  const id = String(c || "").toUpperCase().split("").filter((x) => ORDER.includes(x));
  const uniq = [...new Set(id)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return uniq.length === 2 ? uniq.join("") : null;
};
export const starFill = (c) => {
  const pair = pairOf(c);
  return pair ? `url(#star-${pair})` : starColor(c);
};
const StarGradients = () => svg`
  <defs>
    ${PAIRS.map((p) => svg`<linearGradient id="star-${p}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" style="stop-color:${starColor(p[0])}"/><stop offset=".5" style="stop-color:${starColor(p[0])}"/>
      <stop offset=".5" style="stop-color:${starColor(p[1])}"/><stop offset="1" style="stop-color:${starColor(p[1])}"/>
    </linearGradient>`)}
  </defs>`;

export const starOpacity = (zoomLevel) => STAR_OPACITY[Math.round(zoomLevel)] || 0;

export const Backdrop = ({ stars, xScale, yScale, onScreen, zoomLevel }) => {
  if (!stars || !stars.length) return "";
  const opacity = starOpacity(zoomLevel);
  const r = onScreen > 0 ? STAR_PX / onScreen : 0.05;
  return svg`
    <g class="backdrop" aria-hidden="true" style="pointer-events:none;opacity:${opacity};transition:opacity .6s ease">
      ${StarGradients()}
      ${stars.map(s => svg`<circle cx="${xScale(s.x)}" cy="${yScale(s.y)}" r="${r}" style="fill:${starFill(s.c)}"/>`)}
    </g>
  `;
};
