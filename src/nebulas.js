import { html, svg, css } from "./packages.js";
import { GALAXY, identityOf, starOpacity } from "./backdrop.js";

// Deck Space nebulas (tappedout's weekly build_nebulas; the API's "nebulas" field when the site turns them on):
// named clouds of decks that do the same thing, drawn as one layer of the same map.
//
// - Rein: far outliers are pulled toward the main body (unchanged out to r0, then an exponential approach capped at
//   `cap`). Applied to every coordinate the page draws, so the clickable decks, stars and clouds stay aligned.
// - The clouds and the galaxy's stars are baked ONCE into an image in map coordinates (additive glows per nebula,
//   star sprites in the galaxy palette) and placed inside the map's transformed group: panning and zooming move it for
//   free, with no per-frame drawing and no SVG filters (smooth on phones).
// - Semantic zoom: the clouds and the big names are strongest at galaxy scale and fade as you zoom in, where the
//   clickable neighbourhood takes over; tiny nebulas (stable niches) appear only when zoomed in, named on hover.
// - A small toggle hides the nebulas; the choice is remembered per viewer (localStorage, guarded).

export const reiner = (params) => {
  if (!params || !(params.cap > params.r0)) return (x, y) => [x, y];
  const { cx, cy, r0, cap } = params;
  const span = cap - r0;
  return (x, y) => {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
    if (r <= r0 || r === 0) return [x, y];
    const r2 = r0 + span * (1 - Math.exp(-(r - r0) / span));
    return [cx + dx * r2 / r, cy + dy * r2 / r];
  };
};

// The rein's parameters from a sample of the format's points, exactly as the server's nebula build does
// (tappedout nebulas_core.rein): centre = the median, unchanged out to the 80th-percentile radius, nothing beyond 1.3x
// the 90th. Used when the reply has no nebula build (the backdrop is an unbiased sample of the whole format).
export const REIN_FROM = 80, REIN_CAP = 1.3, REIN_MIN_POINTS = 200;
const percentile = (sorted, p) => {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * p / 100, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};
const median = (values) => percentile([...values].sort((a, b) => a - b), 50);
export const reinParams = (points) => {
  const pts = (points || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < REIN_MIN_POINTS) return null;
  const cx = median(pts.map((p) => p.x)), cy = median(pts.map((p) => p.y));
  const radii = pts.map((p) => Math.hypot(p.x - cx, p.y - cy)).sort((a, b) => a - b);
  const r0 = percentile(radii, REIN_FROM);
  const cap = Math.max(r0 * 1.05, REIN_CAP * percentile(radii, 90));
  return { cx, cy, r0, cap };
};

// Every coordinate in the API reply, reined. With a nebula build its own parameters are used; without one (nebulas off,
// or not built yet) they come from the backdrop, so far outlying islands no longer stretch the map (the user,
// 2026-12-01: "significant islanding").
export const reinReply = (json) => {
  if (!json) return json;
  const neb = json.nebulas;
  const params = (neb && neb.rein) || reinParams(json.backdrop);
  if (!params) return json;
  const f = reiner(params);
  // raw_x/raw_y and glow_raw keep the model's own coordinates: "which nebula is this deck in" votes on them, exactly
  // as the deck page's card does on the server (tappedout #3989)
  const at = (p) => { const [x, y] = f(p.x, p.y); return { ...p, x, y, raw_x: p.x, raw_y: p.y }; };
  const pair = ([x, y, ...rest]) => [...f(x, y), ...rest];
  return {
    ...json,
    limit_coordinates: undefined, // the reined map has new bounds: the page fits what it draws
    nodes: (json.nodes || []).map(at),
    backdrop: (json.backdrop || []).map(at),
    nebulas: neb ? {
      ...neb,
      glow: (neb.glow || []).map(pair),
      glow_raw: neb.glow || [],
      nebulas: (neb.nebulas || []).map((n) => ({ ...n, label: f(n.label[0], n.label[1]) })),
      tiny: (neb.tiny || []).map((t) => ({ ...t, label: f(t.label[0], t.label[1]) })),
    } : neb,
  };
};

export const hue = (i) => `hsl(${(i * 137.508) % 360}, 85%, 60%)`;

// Opacity by zoom level (0 = the galaxy … 5 = closest).
export const CLOUD_OPACITY = { 0: 1, 1: 0.85, 2: 0.55, 3: 0.3, 4: 0.12, 5: 0 };
export const LABELS_SHOWN = { 0: 5, 1: 8, 2: 12, 3: 16, 4: 0, 5: 0 };
export const TINY_FROM_ZOOM = 2;
export const cloudOpacity = (zoomLevel) => CLOUD_OPACITY[Math.round(zoomLevel)] ?? 0;

const sprites = {};
const sprite = (colour, size, core) => {
  const key = colour + size + core;
  if (sprites[key]) return sprites[key];
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const h = size / 2;
  const glow = g.createRadialGradient(h, h, 0, h, h, h);
  glow.addColorStop(0, colour);
  glow.addColorStop(core ? 0.3 : 1, core ? colour.replace(")", ", .35)").replace("rgb(", "rgba(") : "rgba(0,0,0,0)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  if (core) {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(h, h, size / 6, 0, Math.PI * 2);
    g.fill();
  }
  return (sprites[key] = c);
};
const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

// The baked layer: { url, x0, y0, x1, y1, stars_only } in map coordinates, or null (nothing to bake, or no canvas).
// Without nebulas a big backdrop (BAKE_STARS_FROM stars or more) is baked too: thousands of SVG circles are slow on
// phones, and soft additive stars let dense regions glow while thin UMAP filaments stop reading as hard streaks (the
// user, 2026-12-01: "has strange streaks in it").
export const BAKE_STARS_FROM = 1000;
export const bakeLayer = ({ nebulas, stars, width = 1600 }) => {
  if (typeof document === "undefined") return null;
  const glowPts = (nebulas && nebulas.glow) || [];
  const starsOnly = !glowPts.length;
  if (starsOnly && (stars || []).length < BAKE_STARS_FROM) return null;
  const pts = [...glowPts.map(([x, y]) => [x, y]), ...(stars || []).map((s) => [s.x, s.y])];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 0.06 * Math.max(x1 - x0, y1 - y0);
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const W = width, H = Math.max(1, Math.round(width * (y1 - y0) / (x1 - x0)));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  if (!g) return null;
  const px = (x) => (x - x0) / (x1 - x0) * W, py = (y) => (1 - (y - y0) / (y1 - y0)) * H; // y up, as yScale
  const blob = Math.max(24, W * 0.045);
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = 0.05;
  for (const [x, y, n] of glowPts) {
    g.drawImage(sprite(hue(n), 64, false), px(x) - blob / 2, py(y) - blob / 2, blob, blob);
  }
  // Soft stars, added together: smaller and fainter the more there are, so dense regions glow and thin chains stay faint.
  const many = (stars || []).length >= BAKE_STARS_FROM;
  g.globalCompositeOperation = many ? "lighter" : "source-over";
  g.globalAlpha = many ? 0.55 : 1;
  const star = many ? Math.max(4, W * 0.003) : Math.max(5, W * 0.004);
  for (const s of stars || []) {
    g.drawImage(sprite(hexToRgb(GALAXY[identityOf(s.c)] || "#8a9098"), 32, true), px(s.x) - star / 2, py(s.y) - star / 2, star, star);
  }
  let url = null;
  try { url = c.toDataURL("image/png"); } catch (e) { return null; }
  return { url, x0, y0, x1, y1, stars_only: starsOnly };
};

export const NebulaLayer = ({ layer, xScale, yScale, zoomLevel, hidden }) => {
  if (!layer || (hidden && !layer.stars_only)) return "";  // the nebula toggle hides clouds, never a stars-only layer
  const opacity = layer.stars_only ? starOpacity(zoomLevel) : cloudOpacity(zoomLevel);
  const x = xScale(layer.x0), y = yScale(layer.y1);
  return svg`<image class="nebula-layer" href="${layer.url}" x="${x}" y="${y}" width="${xScale(layer.x1) - x}"
    height="${yScale(layer.y0) - y}" preserveAspectRatio="none" aria-hidden="true"
    style="pointer-events:none;opacity:${opacity};transition:opacity .6s ease"/>`;
};

// Star-chart labels: small, soft, uppercase-tracked, with a faint halo; the biggest nebulas at galaxy scale, more as
// you zoom; tiny nebulas only zoomed in, as faint rings named on hover. `scale` is screen px per map unit.
export const NebulaLabels = ({ nebulas, xScale, yScale, zoomLevel, scale, hidden }) => {
  if (!nebulas || hidden) return "";
  const level = Math.round(zoomLevel);
  const shown = (nebulas.nebulas || []).slice(0, LABELS_SHOWN[level] || 0);
  const size = 11 / Math.max(scale, 1e-6);
  const tiny = level >= TINY_FROM_ZOOM ? (nebulas.tiny || []) : [];
  return svg`<g class="nebula-labels" aria-hidden="true" style="font: 600 ${size}px Helvetica Neue, Arial, sans-serif; letter-spacing: ${size * 0.18}px">
    ${tiny.map((t) => svg`<circle class="tiny-nebula" cx="${xScale(t.label[0])}" cy="${yScale(t.label[1])}"
      r="${Math.max(8 / scale, Math.abs(xScale(t.radius || 0) - xScale(0)))}"
      style="fill:${hue(t.parent)};fill-opacity:.07;stroke:${hue(t.parent)};stroke-opacity:.35;stroke-width:${1 / scale}">
      <title>${t.name}${t.commanders && t.commanders.length ? " · " + t.commanders.join(" · ") : ""}</title></circle>`)}
    ${shown.map((n) => svg`<text x="${xScale(n.label[0])}" y="${yScale(n.label[1])}" text-anchor="middle"
      style="fill:#eceeff;fill-opacity:.8;stroke:rgba(7,6,26,.7);stroke-width:${3 / scale};paint-order:stroke">
      ${(n.name || n.themes[0] || "").toUpperCase()}<title>${n.name}${n.note ? " (" + n.note + ")" : ""} · ${n.themes.join(" · ")}${n.commanders.length ? " · " + n.commanders.join(" · ") : ""}</title></text>`)}
  </g>`;
};

// Which nebula a point is in: the majority among the nearest glow points (no membership list is ever sent).
export const nebulaAt = (nebulas, x, y, k = 15) => {
  const glow = (nebulas && (nebulas.glow_raw || nebulas.glow)) || [];
  if (!glow.length) return null;
  const near = glow
    .map(([gx, gy, n]) => [Math.hypot(gx - x, gy - y), n])
    .sort((a, b) => a[0] - b[0])
    .slice(0, k);
  const tally = {};
  for (const [, n] of near) tally[n] = (tally[n] || 0) + 1;
  const [best, votes] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  if (votes < k / 2) return null; // between nebulas
  return (nebulas.nebulas || []).find((n) => String(n.n) === best) || null;
};

const KEY = "deck-space-nebulas-hidden";
export const nebulasHidden = () => { try { return window.localStorage.getItem(KEY) === "1"; } catch (e) { return false; } };
export const setNebulasHidden = (hidden) => { try { window.localStorage.setItem(KEY, hidden ? "1" : "0"); } catch (e) { /* private mode */ } };

export const NebulaToggle = ({ hidden, toggle }) => html`
  <button type="button" class="nebula-toggle ${css`
      position: absolute; right: 12px; top: 12px; z-index: 1;
      padding: 5px 10px; border-radius: 10px; border: 1px solid #3a3f78;
      background: rgba(12, 14, 30, .84); color: #e8e9f2; font: 12px Helvetica Neue, Arial, sans-serif; cursor: pointer;
      &[aria-pressed="false"] { color: #9aa0c8; border-style: dashed; }
    `}" aria-pressed="${String(!hidden)}" title="Show or hide the nebulas" @click=${toggle}>Nebulas</button>`;
