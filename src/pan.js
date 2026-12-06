// Where the map pans to: [translateX, translateY, scale] for the svg's outer <g>.
// Pure (no imports, no hooks) so test/run.js can check it on its own.
export const panFor = ({ focusedDeck, zoomLevel, xValues, yValues, xScale, yScale, width, height }) => {
  // returning [0, 0, 1] will fit the entire coordinate space into the svg area, viewing everything. Decks will look tiny.
  if (!focusedDeck) return [0, 0, 1];
  // the larger the factor, the more zoomed out.
  // size = 1 * diameter means that one deck circle will fit the viewport at the smallest dimension.
  // size = 10 * diameter means that ten deck circles can fit the viewport at the smallest dimension.
  const size = 1; // diameter * zScale(zoomLevel)

  // Zoom 0, the galaxy: centre on the middle of the whole map (zoomScaleFor fits all of it).
  const galaxy = zoomLevel < 1;

  // mlrec's 2D layout often puts a deck at the edge of its own neighbourhood, so centring on
  // the deck left the cluster half off screen when zoomed out. At the outermost zoom level,
  // centre on the whole neighbourhood (the deck included); from there in, on the deck. (Blending
  // the two landed in the empty gap when a deck sits far from its cluster.)
  const mid = (values, fallback) => values.length ? (Math.min(...values) + Math.max(...values)) / 2 : fallback;
  // Regional (1) centres on the neighbourhood; from the neighbourhood (2, the default stop) in, on the deck: a deck's link
  // opens on it at level 2 (no zoom= in the tile's link or after the login detour), and a user reported "opens without
  // the deck centred" when mlrec had put the deck at its cluster's edge (2026-12-06).
  const t = zoomLevel <= 1 ? 0 : 1;
  const centerX = galaxy ? width / 2 : xScale(mid(xValues, focusedDeck.x) * (1 - t) + focusedDeck.x * t);
  const centerY = galaxy ? height / 2 : yScale(mid(yValues, focusedDeck.y) * (1 - t) + focusedDeck.y * t);

  const k = Math.min(width, height) / size; // scale
  const translate = [
    width / 2 - centerX * k,
    height / 2 - centerY * k
  ];
  return [...translate, k];
};

// How far each zoom level scales the map, on top of panFor's k (zoom 5 = 1, the closest view).
// The outermost level used to be a fixed 0.15 of the closest view. That fits a tight neighbourhood
// (most Commander decks), but where mlrec spreads a deck's neighbours widely (Pauper, often) zoom 1
// showed a sliver of the cluster centred on an empty gap: "zooming out shows an empty map".
// Zoom 1 now fits the whole neighbourhood (with a margin) when that needs more room than 0.15,
// and the levels in between step evenly in ratio, so each click zooms by the same factor.
export const MIN_ZOOM_SCALE = 0.15;

// One spring for the view's pan (x, y) and zoom (k): the same speed and critically damped, so they move together and
// never overshoot. They used to differ (zoom: stiffness 150, mass 3, overdamped; pan: stiffness 100, mass 10,
// underdamped and about twice as slow), so zooming out to the galaxy shrank the map around the old centre first and
// then slid it across late and past its mark: "the transition to the galaxy view bounces strangely" (2026-12-01).
// The screen position is zoom x pan, so they must arrive together. overshootClamping is the guard for retargets.
export const VIEW_SPRING = { stiffness: 150, mass: 3, damping: 2 * Math.sqrt(150 * 3), overshootClamping: true };

// One view transition (pan translate T and zoom k together), as a function of one progress p from 0 to 1. On screen a
// map point u is at C + k * (T + panK * u - C) (the zoom scales around the svg's centre C). With separate springs, or
// with log(k) and the centre simply interpolated, the old centre's screen position goes k(p) * p * (...): out and back
// again on a big zoom-out (the user, 2026-12-01: "the zoom out to galaxy still bounces"). Here k moves evenly in ratio
// (log-linear) and the centre is chosen so the old centre slides to its final screen spot in a straight line, at an
// even pace: nothing ever turns back.
const viewAtOut = (from, to, p, cx, cy, panK) => {
  const t = Math.min(Math.max(p, 0), 1);
  const k0 = from.k, k1 = to.k;
  const k = k0 > 0 && k1 > 0 ? k0 * Math.pow(k1 / k0, t) : k0 + (k1 - k0) * t;
  const centre = (T, c) => (c - T) / panK; // the map point at the screen centre
  const along = (T0, T1, c) => {
    const u0 = centre(T0, c), u1 = centre(T1, c);
    const u = u0 - t * (k > 0 ? k1 / k : 1) * (u0 - u1);
    return c - panK * u;
  };
  return { x: along(from.x, to.x, cx), y: along(from.y, to.y, cy), k };
};

// Zooming out anchors the old centre; zooming in is the same path run backwards, anchored on the NEW centre (Tess's
// review: anchoring the old centre on a zoom-in made t * k1/k(t) pass 1 mid-flight, so the clicked deck overshot the
// centre and came back). Both ends are exact either way.
export const viewAt = (from, to, p, cx, cy, panK) =>
  to.k > from.k ? viewAtOut(to, from, 1 - p, cx, cy, panK) : viewAtOut(from, to, p, cx, cy, panK);
export const GALAXY_MARGIN = 0.92; // zoom 0 shows the whole map, a little inside the edges
export const REGIONAL_MIN = 3, REGIONAL_MAX = 4.5;
export const zoomScaleFor = ({ zoomLevel, xValues, yValues, xScale, yScale, width, height, k, margin = 1.2 }) => {
  if (zoomLevel < 1 && k > 0) return GALAXY_MARGIN / k; // the galaxy: the whole format in view
  let zMin = MIN_ZOOM_SCALE;
  if (xValues.length > 1 && k > 0) {
    const spanX = Math.abs(xScale(Math.max(...xValues)) - xScale(Math.min(...xValues)));
    const spanY = Math.abs(yScale(Math.max(...yValues)) - yScale(Math.min(...yValues)));
    // The scale at which the neighbourhood's span, plus the margin, fills the viewport.
    const fit = Math.min(width / Math.max(spanX * margin, 1e-9), height / Math.max(spanY * margin, 1e-9)) / k;
    if (fit < zMin) zMin = fit;
  }
  // The user's ladder (2026-12-01): 0 galaxy, 1 "local regional neighborhoods", 2 "zoom 1" (the neighbourhood),
  // 3 "hyper close"; each clearly different. Regional shows about a quarter of the galaxy's width: a third of the way
  // (in ratio) to the neighbourhood, held between 3x and 4.5x the galaxy, so a dense format (Commander, whose
  // neighbourhoods are tighter) sits a little further in, "but not by much" (at most 1.5x).
  if (zoomLevel < 2) {
    const galaxy = k > 0 ? GALAXY_MARGIN / k : zMin;
    if (!(galaxy < zMin)) return zMin;
    const regional = galaxy * Math.min(REGIONAL_MAX, Math.max(REGIONAL_MIN, Math.pow(zMin / galaxy, 1 / 3)));
    return Math.min(regional, Math.sqrt(galaxy * zMin));  // a small map: never past halfway to the neighbourhood
  }
  if (zoomLevel < 3) return zMin;                 // 2: the neighbourhood ("zoom 1")
  return Math.min(1, zMin * HYPER_CLOSE);         // 3: hyper close
};
export const HYPER_CLOSE = 3.5;

// A deck's radius in map units: 0.1 normally; larger only when the view is zoomed out so far that a deck
// would be drawn smaller than MIN_DOT_PX across (zoom 1 on a widely spread neighbourhood).
export const BASE_RADIUS = 0.1;
export const MIN_DOT_PX = 5;
export const deckRadiusFor = ({ k, zoom }) => {
  const onScreen = k * zoom; // screen px per map unit
  if (!(onScreen > 0)) return BASE_RADIUS;
  return Math.max(BASE_RADIUS, MIN_DOT_PX / 2 / onScreen);
};
