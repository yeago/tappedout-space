import { svg } from "./packages.js";

// Faint background stars: a sample of the deck's whole format (tappedout's /api/decks/<slug>/space/ "backdrop",
// [{x, y, c}] in the same coordinates as the decks), so zooming out shows the galaxy around the neighbourhood instead
// of empty space. They fade in as you zoom out, never take clicks (the real decks stay the only targets), and are
// coloured by colour identity in the site's chart palette (2–4 colours: a dot split equally between them; five colours: gold): --mana-* from the theme stylesheet when the page has them,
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

// Multicolour decks are a dot split into equal parts of their colours (2 halves, 3 thirds, 4 quarters, WUBRG order),
// so Commander's galaxy reads by colour instead of turning gold; gold is for five-colour decks only (the user,
// 2026-11-30). Stars are ~3 px across, where equal stripes look the same as pie wedges, so each combination is one
// shared gradient (25 of them) and every star stays a single circle: cheap on phones.
const ORDER = "WUBRG";
export const COMBOS = [];
for (let mask = 1; mask < 32; mask++) {
  const combo = [...ORDER].filter((_, i) => mask & (1 << i)).join("");
  if (combo.length >= 2 && combo.length <= 4) COMBOS.push(combo);
}
const comboOf = (c) => {
  const id = new Set(String(c || "").toUpperCase());
  return [...ORDER].filter((x) => id.has(x)).join("");
};
export const starFill = (c) => {
  const combo = comboOf(c);
  if (combo.length >= 2 && combo.length <= 4) return `url(#star-${combo})`;
  if (combo.length === 5) return starColor("M");
  return starColor(combo || c);
};
const stops = (combo) => [...combo].map((x, i) => {
  const a = i / combo.length, b = (i + 1) / combo.length, colour = starColor(x);
  return svg`<stop offset="${a}" style="stop-color:${colour}"/><stop offset="${b}" style="stop-color:${colour}"/>`;
});
const StarGradients = () => svg`
  <defs>
    ${COMBOS.map((combo) => svg`<linearGradient id="star-${combo}" x1="0" y1="0" x2="1" y2="0">${stops(combo)}</linearGradient>`)}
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
