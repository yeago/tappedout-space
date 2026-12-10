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
      regions: (neb.regions || []).map((r) => ({ ...r, label: f(r.label[0], r.label[1]) })),
      haze: neb.haze ? { ...neb.haze, pts: hazePoints(neb.haze, f) } : neb.haze,
    } : neb,
  };
};

// v3 haze: a 2-D histogram of every sampled deck in the model's own coordinates (bins x bins cells of dx by dy from
// x0, y0; only non-empty cells are sent, as [i, j, count, colour identity]). Its cell centres, reined like everything
// else: [[x, y, count, colours]]. It replaces the glow points as the cloud layer and covers every deck, not only the
// clustered ones.
export const hazePoints = (haze, f = (x, y) => [x, y]) => {
  if (!haze || !Array.isArray(haze.cells)) return [];
  return haze.cells.map(([i, j, n, key]) => [...f(haze.x0 + (i + 0.5) * haze.dx, haze.y0 + (j + 0.5) * haze.dy), n, key]);
};

// "~1,200 decks" (the build's estimate for the whole format, already rounded); "" when there's none.
export const estText = (est) => (Number.isFinite(est) && est > 0 ? "~" + Math.round(est).toLocaleString("en-US") + " decks" : "");
const withEst = (text, est) => (estText(est) ? text + " · " + estText(est) : text);

export const hue = (i) => `hsl(${(i * 137.508) % 360}, 85%, 60%)`;

// Opacity by zoom level (0 = the galaxy … 5 = closest).
export const CLOUD_OPACITY = { 0: 1, 1: 0.75, 2: 0.3, 3: 0 };  // galaxy, regional, neighbourhood, hyper close
// Zoomed all the way out the galaxy reads as the universe view (the user: "more constellations can show on galaxy view"):
// every named nebula is a candidate there, and the tiny ones show as small rings from level 0 (named on hover).
export const LABELS_SHOWN = { 0: 60, 1: 60, 2: 16, 3: 8 };  // collisions thin them (placeLabels)
export const TINY_FROM_ZOOM = 0;
// v3 colour sub-regions ("Gruul Cascade"): named at the regional stop and closer, smaller and fainter than the nebula
// names, which they never push aside (placed after them; one that collides hides and shows on hover).
export const REGIONS_FROM_ZOOM = 1, REGION_PX_RATIO = 0.75;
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
// The haze tint: the mean of a cell's mana colours (as the approved preview, Lord's v3-render.py).
const MANA = { W: [250, 242, 204], U: [89, 153, 255], B: [166, 115, 217], R: [255, 102, 77], G: [89, 217, 115], C: [191, 191, 204] };
export const hazeTint = (key) => {
  const cs = String(key || "").split("").filter((c) => MANA[c]).map((c) => MANA[c]);
  const list = cs.length ? cs : [MANA.C];
  return [0, 1, 2].map((k) => list.reduce((a, c) => a + c[k], 0) / list.length);
};
const blur1d = (src, w, h, sigma, horizontal) => {
  const r = Math.max(1, Math.ceil(sigma * 3)), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = horizontal ? x + i : x, yy = horizontal ? y : y + i;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        acc += src[yy * w + xx] * k[i + r];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
};
// The haze as RGBA pixels on a small grid over [x0, x1] x [y0, y1] (y up): counts and count-weighted colours binned,
// Gaussian-blurred, then colour = weighted mean tint and brightness = sqrt(density / its 99.5th percentile). Blurred
// here, once, so no canvas or SVG filter is needed (Safari has no canvas filter). The bake scales it up smoothly.
export const HAZE_GRID = 256;
export const hazePixels = (pts, x0, y0, x1, y1, gw = HAZE_GRID) => {
  const gh = Math.max(1, Math.round(gw * (y1 - y0) / (x1 - x0)));
  const n = gw * gh, dens = new Float32Array(n), ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (const [x, y, count, key] of pts) {
    const i = Math.min(gw - 1, Math.max(0, Math.floor((x - x0) / (x1 - x0) * gw)));
    const j = Math.min(gh - 1, Math.max(0, Math.floor((1 - (y - y0) / (y1 - y0)) * gh)));
    const t = hazeTint(key), at = j * gw + i;
    dens[at] += count;
    for (let k = 0; k < 3; k++) ch[k][at] += t[k] * count;
  }
  const sigma = Math.max(1.2, gw * 4 / 420);
  const blur = (a) => blur1d(blur1d(a, gw, gh, sigma, true), gw, gh, sigma, false);
  const d = blur(dens), c = ch.map(blur);
  const nz = Array.from(d).filter((v) => v > 1e-6).sort((a, b) => a - b);
  const top = nz.length ? nz[Math.min(nz.length - 1, Math.floor(nz.length * 0.995))] : 1;
  const px = new Uint8ClampedArray(n * 4);
  for (let at = 0; at < n; at++) {
    if (d[at] <= 1e-6) continue;
    const glow = Math.min(1, Math.sqrt(d[at] / top));
    for (let k = 0; k < 3; k++) px[at * 4 + k] = Math.min(255, c[k][at] / d[at] * 1.15);
    px[at * 4 + 3] = Math.round(255 * glow);
  }
  return { width: gw, height: gh, data: px };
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
  const hazePts = (nebulas && nebulas.haze && nebulas.haze.pts) || [];
  const glowPts = hazePts.length ? [] : (nebulas && nebulas.glow) || [];  // the haze replaces the glow as the clouds
  const starsOnly = !glowPts.length && !hazePts.length;
  if (starsOnly && (stars || []).length < BAKE_STARS_FROM) return null;
  const pts = [...hazePts.map(([x, y]) => [x, y]), ...glowPts.map(([x, y]) => [x, y]), ...(stars || []).map((s) => [s.x, s.y])];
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
  if (hazePts.length) {
    const hz = hazePixels(hazePts, x0, y0, x1, y1);
    const hc = document.createElement("canvas");
    hc.width = hz.width; hc.height = hz.height;
    const hg = hc.getContext("2d");
    if (hg) {
      const img = hg.createImageData(hz.width, hz.height);
      img.data.set(hz.data);
      hg.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      if ("imageSmoothingQuality" in g) g.imageSmoothingQuality = "high";
      g.drawImage(hc, 0, 0, W, H);
    }
  }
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

// Star-chart labels: small, soft, uppercase-tracked, with a faint halo; tiny nebulas only zoomed in, as faint rings
// named on hover. `scale` is screen px per map unit (camera included).
// Since 2026-12-01 (the user: "I can't click over to other nebulas", "nebula names shouldn't overlap too much"): every
// level names nebulas (biggest first, fewer close in), names are clickable (they fly there), and they're placed
// without overlapping: a name that collides is nudged up or down a line, and if it still collides it hides (the
// smaller nebula's), showing on hover or once you zoom in. Names grow a little as the camera zooms in.
export { LABEL_PX, labelPx, placeLabels, placeNames, sameNameRepeats, SAME_NAME_PX } from "./labels.js";
import { labelPx, placeLabels, placeNames } from "./labels.js";

// A nebula in the URL hash (#deck?zoom=2&nebula=the-zombie-horde): Django's slugify of its name, so the deck page's
// "In <nebula>" link (space_card.html, `|slugify`) and the map agree ("The Elf's Wood" -> "the-elfs-wood").
export const nebulaSlug = (n) => String((n && (n.name || n.themes[0])) || "")
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^\w\s-]/g, "").replace(/[-\s]+/g, "-").replace(/^[-_]+|[-_]+$/g, "");

// Which names come first when they compete (the user: "a nebula could be big and central on account of its size but a
// far away nebula can be top-level because its still a feature to wonder about"): size and remoteness from the
// galaxy's middle both count, so outlying islands earn a name at galaxy scale and crowded central ones defer.
// The weight of size is the glow's strength (the user: "the strength of the glow is a natural draw"): how many of the
// glow points belong to the nebula (the glow is drawn from them, so brighter and bigger regions have more), or its
// share of decks when there's no glow.
export const labelOrder = (list, glow = null) => {
  if (list.length < 3) return list.slice();
  const counts = {};
  for (const g of glow || []) counts[g[2]] = (counts[g[2]] || 0) + 1;
  const strength = (n) => (glow && glow.length ? counts[n.n] || 0 : n.share || 0);
  const cx = list.reduce((a, n) => a + n.label[0], 0) / list.length, cy = list.reduce((a, n) => a + n.label[1], 0) / list.length;
  const far = list.map((n) => Math.hypot(n.label[0] - cx, n.label[1] - cy));
  const maxFar = Math.max(...far) || 1, maxStrength = Math.max(...list.map(strength)) || 1;
  const score = (n, i) => 0.6 * Math.sqrt(strength(n) / maxStrength) + 0.4 * (far[i] / maxFar);
  return list.map((n, i) => [score(n, i), i, n]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);
};

// The top-right corner the Nebulas toggle (top 12 px) and the "Jump to a nebula" picker (top 52 px, at most 190 px
// wide) sit in (NebulaToggle, NebulaPicker): names there would be hidden under them (Lord's review of #33).
// Up to PHONE_MAX px wide the deck card at the top left reaches under that corner, so the picker drops below the
// galaxy badge (top 92 px there): top 132 px, and the box names avoid runs down to it (Penny, live test 2026-12-06).
export const CONTROLS_BOX = { w: 214, h: 86 };
export const PHONE_MAX = 900;
export const PICKER_TOP_PHONE = 132;
export const controlBoxes = (width, hasPicker) =>
  (Number.isFinite(width) && hasPicker
    ? [{ x0: width - CONTROLS_BOX.w, x1: width, y0: 0, y1: width <= PHONE_MAX ? PICKER_TOP_PHONE + 34 : CONTROLS_BOX.h }] : []);

const labelText = (n) => (n.name || n.themes[0] || "").toUpperCase();

// Unnamed nebulas (the user, 2026-12-10, option (b)): a nebula whose name has no room gets a faint dot at the name's
// spot. Tapping the dot shows the name (svg.js keeps it as `revealed`); hovering it shows the name on
// desktop; tapping the shown name picks the nebula as before. The hit circle is bigger than the dot for fingers.
export const NEBULA_DOT_PX = 3.5, NEBULA_DOT_HIT_PX = 16;

export const NebulaLabels = ({ nebulas, xScale, yScale, zoomLevel, scale, camScale = 1, toScreen, width, height, picked, hidden, revealed = null }) => {
  if (!nebulas || hidden) return "";
  const level = Math.round(zoomLevel);
  const shown = labelOrder(nebulas.nebulas || [], nebulas.glow).slice(0, LABELS_SHOWN[level] || 0);
  const px = labelPx(camScale);
  const size = px / Math.max(scale, 1e-6);
  const regions = level >= REGIONS_FROM_ZOOM ? [...(nebulas.regions || [])].sort((a, b) => (b.share || 0) - (a.share || 0)) : [];
  const items = [
    ...shown.map((n) => ({ at: n.label, text: labelText(n) })),
    ...regions.map((r) => ({ at: r.label, text: r.name || "", px: px * REGION_PX_RATIO })),
  ];
  let all = items.map(() => ({ dy: 0, crowded: false }));
  if (toScreen) {
    const onScreen = items.map(({ at, text, px: own }) => { const [x, y] = toScreen(xScale(at[0]), yScale(at[1])); return { x, y, text, px: own }; });
    // a "NAME · EXTRA" next to its drawn plain "NAME" is left out (labels.js placeNames): hidden, hover shows it
    const controls = controlBoxes(width, (nebulas.nebulas || []).length > 0);
    all = placeNames(onScreen, shown.length, px, width, height, controls);
    // a name shown by a tap on its dot is placed on its own, clear of the controls only (Tess, #38)
    const r = shown.findIndex((n) => n.n === revealed);
    if (r >= 0 && all[r].crowded) {
      const [alone] = placeLabels([onScreen[r]], px, width, height, controls);
      all[r] = { dy: alone.crowded ? 0 : alone.dy, crowded: true };
    }
  }
  const places = all.slice(0, shown.length), regionPlaces = all.slice(shown.length);
  const tiny = level >= TINY_FROM_ZOOM ? (nebulas.tiny || []) : [];
  const fade = CLOUD_OPACITY[level] >= 0.3 ? 0.8 : 0.6;  // close in, the names are signposts over the decks
  return svg`<g class="nebula-labels" aria-hidden="true" style="font: 600 ${size}px Helvetica Neue, Arial, sans-serif; letter-spacing: ${size * 0.18}px">
    <style>.nebula-label { cursor: pointer; } .nebula-label.crowded, .region-label.crowded { fill-opacity: 0 !important; stroke-opacity: 0; }
      .nebula-label.crowded:hover, .nebula-label:hover, .region-label:hover, .nebula-dot-hit:hover + .nebula-label { fill-opacity: 1 !important; stroke-opacity: 1; }
      .nebula-dot-hit { fill: transparent; cursor: pointer; } .nebula-dot { pointer-events: none; }</style>
    ${tiny.map((t) => svg`<circle class="tiny-nebula" cx="${xScale(t.label[0])}" cy="${yScale(t.label[1])}"
      r="${Math.max(8 / scale, Math.abs(xScale(t.radius || 0) - xScale(0)))}"
      style="fill:${hue(t.parent)};fill-opacity:.07;stroke:${hue(t.parent)};stroke-opacity:.35;stroke-width:${1 / scale}">
      <title>${withEst(t.name, t.est)}${t.commanders && t.commanders.length ? " · " + t.commanders.join(" · ") : ""}</title></circle>`)}
    ${regions.map((r, i) => svg`<text class="region-label${regionPlaces[i].crowded ? " crowded" : ""}" x="${xScale(r.label[0])}"
      y="${yScale(r.label[1]) + regionPlaces[i].dy / Math.max(scale, 1e-6)}" text-anchor="middle"
      style="font-size:${size * REGION_PX_RATIO}px;font-weight:400;font-style:italic;letter-spacing:${size * REGION_PX_RATIO * 0.06}px;fill:#d9dbeb;fill-opacity:${fade * 0.8};stroke:rgba(7,6,26,.6);stroke-width:${2 / scale};paint-order:stroke">
      ${r.name}<title>${withEst(r.name, r.est)}</title></text>`)}
    ${shown.map((n, i) => places[i].crowded && revealed !== n.n ? svg`<circle class="nebula-dot" cx="${xScale(n.label[0])}" cy="${yScale(n.label[1])}"
      r="${NEBULA_DOT_PX / Math.max(scale, 1e-6)}" style="fill:#eceeff;fill-opacity:${fade * 0.6};stroke:rgba(7,6,26,.7);stroke-width:${1.5 / Math.max(scale, 1e-6)}"/>` : "")}
    ${shown.map((n, i) => svg`${places[i].crowded && revealed !== n.n ? svg`<circle class="nebula-dot-hit" data-nebula-dot="${n.n}"
      cx="${xScale(n.label[0])}" cy="${yScale(n.label[1])}" r="${NEBULA_DOT_HIT_PX / Math.max(scale, 1e-6)}"/>` : ""}<text class="nebula-label${places[i].crowded && revealed !== n.n ? " crowded" : ""}" data-nebula="${n.n}"
      x="${xScale(n.label[0])}" y="${yScale(n.label[1]) + places[i].dy / Math.max(scale, 1e-6)}" text-anchor="middle"
      style="fill:${picked && picked.n === n.n ? "#fff6c8" : "#eceeff"};fill-opacity:${picked && picked.n === n.n ? 1 : fade};stroke:rgba(7,6,26,.7);stroke-width:${3 / scale};paint-order:stroke">
      ${labelText(n)}<title>${withEst(n.name, n.est)}${n.note ? " (" + n.note + ")" : ""} · ${n.themes.join(" · ")}${n.commanders.length ? " · " + n.commanders.join(" · ") : ""}</title></text>`)}
  </g>`;
};

// A small picker to jump between nebulas (also the keyboard and screen-reader route to them).
export const NebulaPicker = ({ nebulas, picked, pick }) => {
  const list = (nebulas && nebulas.nebulas) || [];
  if (!list.length) return "";
  const choose = (e) => {
    const n = list.find((x) => String(x.n) === e.target.value);
    if (n) pick(n);
  };
  return html`<label class="nebula-picker ${css`
      position: absolute; right: 12px; top: 52px; z-index: 1; font-size: 12px; color: #d9dcf5;
      @media (max-width: ${PHONE_MAX}px) { top: ${PICKER_TOP_PHONE}px; }
      select { max-width: 190px; background: rgba(12, 10, 36, .85); color: #eceeff; border: 1px solid rgba(160, 150, 255, .45);
        border-radius: 6px; padding: 4px 6px; font-size: 12px; }
    `}"><span class="sr-only" style="position:absolute;left:-9999px">Jump to a nebula</span>
    <select @change=${choose} .value=${picked ? String(picked.n) : ""}>
      <option value="">Jump to a nebula…</option>
      ${list.map((n) => html`<option value="${n.n}">${n.name || n.themes[0]}${estText(n.est) ? " (" + estText(n.est) + ")" : ""}</option>`)}
    </select></label>`;
};

// The loaded decks in a nebula, nearest its label first (for the info card). Only the nearest `look` decks are tested.
export const decksInNebula = (nebulas, nodes, nebula, limit = 6, look = 40) => {
  if (!nebulas || !nebula || !nodes) return [];
  const [lx, ly] = nebula.label;
  const glow = { nebulas: nebulas.nebulas, glow: nebulas.glow };
  return nodes
    .map((d) => [Math.hypot(d.x - lx, d.y - ly), d])
    .sort((a, b) => a[0] - b[0])
    .slice(0, look)
    .map(([, d]) => d)
    .filter((d) => { const hit = nebulaAt(glow, d.x, d.y); return hit && hit.n === nebula.n; })
    .slice(0, limit);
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
