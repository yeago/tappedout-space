import { svg } from "./packages.js";

// Faint background stars: a sample of the deck's whole format (tappedout's /api/decks/<slug>/space/ "backdrop",
// [{x, y, c}] in the same coordinates as the decks), so zooming out shows the galaxy around the neighbourhood instead
// of empty space. They fade in as you zoom out, never take clicks (the real decks stay the only targets), and are
// coloured by colour identity in the galaxy palette (GALAXY below: one colour for each of the 32 identities).

// Opacity per zoom level (0 = the galaxy, the whole format … 5 = closest): bright in the galaxy view, fading as you
// zoom in, gone close in. At 1–3 only the few stars inside the neighbourhood are on screen anyway.
export const STAR_OPACITY = { 0: 0.9, 1: 0.55, 2: 0.25, 3: 0 };  // galaxy, regional, neighbourhood, hyper close
export const STAR_PX = 1.6; // star radius on screen, whatever the zoom

// The galaxy's own palette (the user's pick, 2026-11-30: "make the colors more extreme"): one colour per colour
// identity, all 32. Base colours pushed to extremes on the night sky (black is a strong violet, not grey), and each 2–4
// colour mix started as the OKLab blend of its colours, then pushed apart from the others, so every combination stays
// distinguishable as a 3 px star (nearest pair 0.106 apart in OKLab). Gold is five-colour only. Fixed colours, not the
// theme's --mana-*: the galaxy is always drawn on its own night sky. Shown in the legend (legend.js).
export const GALAXY = {
  W: "#ffffff",
  U: "#1f8fff",
  B: "#9b30ff",
  R: "#ff2a1a",
  G: "#14c43c",
  WU: "#97e7fd",
  WB: "#c5b9ff",
  WR: "#feb69f",
  WG: "#bdffb8",
  UB: "#4854fe",
  UR: "#c471aa",
  UG: "#10a091",
  BR: "#f1188d",
  BG: "#847779",
  RG: "#bb730a",
  WUB: "#a28ffc",
  WUR: "#ffd4f4",
  WUG: "#0bcebc",
  WBR: "#fd91d2",
  WBG: "#b0cc95",
  WRG: "#e6a100",
  UBR: "#b230ad",
  UBG: "#057ba9",
  URG: "#607f24",
  BRG: "#b94755",
  WUBR: "#e462f8",
  WUBG: "#54bdfc",
  WURG: "#91a54b",
  WBRG: "#f17f70",
  UBRG: "#7f68c3",
  WUBRG: "#ffd446",
  C: "#9aa3ad",
};
const ORDER = "WUBRG";
export const identityOf = (c) => {
  const id = new Set(String(c || "").toUpperCase());
  return [...ORDER].filter((x) => id.has(x)).join("") || "C";
};
export const starFill = (c) => GALAXY[identityOf(c)];

export const starOpacity = (zoomLevel) => STAR_OPACITY[Math.round(zoomLevel)] || 0;

export const Backdrop = ({ stars, xScale, yScale, onScreen, zoomLevel }) => {
  if (!stars || !stars.length) return "";
  const opacity = starOpacity(zoomLevel);
  const r = onScreen > 0 ? STAR_PX / onScreen : 0.05;
  return svg`
    <g class="backdrop" aria-hidden="true" style="pointer-events:none;opacity:${opacity};transition:opacity .6s ease">
      ${stars.map(s => svg`<circle cx="${xScale(s.x)}" cy="${yScale(s.y)}" r="${r}" style="fill:${starFill(s.c)}"/>`)}
    </g>
  `;
};
