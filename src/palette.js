// The site's chart palette for dark backgrounds (tappedout webpack-static/css/dark_theme.css --mana-*, the same values
// as chart-theme.js's dark theme; the bolder set the user picked on 2026-11-29), so Deck Space's planets and pie match the deck page's charts and pies. Space is
// always drawn on its own dark sky, so it takes the dark palette whatever the site theme is.
export const MANA = {
  W: "#e8e8e8",
  U: "#4aa3ff",
  B: "#0b0a0d",
  R: "#ff4433",
  G: "#1e9c3c",
  C: "#8a9098",
};
// Black's inner edge on dark backgrounds (--mana-black-edge): a near-black slice or planet never melts into the sky.
export const BLACK_EDGE = "#dcdcdc";

// [h, s, l] for a hex colour, for the mono-colour planets' light-to-dark gradient.
export const hexToHsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.round(s * 100), Math.round(l * 100)];
};
