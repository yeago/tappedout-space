import { useEffect } from "./packages.js";
import { useLocationHashQueryParams } from "./use-location-hash.js";
import { defaultSlug, fetchDeck } from "./fetch-deck.js";
import { justDragged } from "./camera.js";

// zoom: [0, 1, 2, 3, 4, 5]

// 0 is the galaxy: the deck's whole format, with the backdrop stars; 1 fits the deck's neighbourhood.
// The user's ladder (2026-12-01): "universe -> galaxy -> local regional neighborhoods -> zoom 1 -> hyper close".
// 0 galaxy, 1 regional, 2 neighbourhood ("zoom 1"), 3 hyper close; the universe above the galaxy comes with the Dec 3
// URL merge. Old links with zoom=4 or 5 land on hyper close.
export const MAX = 3;
export const MIN = 0;
const DEFAULT_ZOOM_LEVEL = 2;
const initialState = 0;


export const clamp = (value, min, max) => {
  const lowerLimitApplied = Math.max(value, min);
  const upperLimitApplied = Math.min(lowerLimitApplied, max);
  return upperLimitApplied;
};

export const getZoomLevel = queryParams => {
  const zoomLevelQueryParam = queryParams.get('zoom');
  if (zoomLevelQueryParam) {
    const parsed = Number(zoomLevelQueryParam);
    return clamp(parsed, MIN, MAX);
  }
  return DEFAULT_ZOOM_LEVEL;
};

export const DOUBLE_TAP_MS = 300, DOUBLE_TAP_PX = 25, TWO_FINGER_TAP_MS = 250;

export const useZoomLevels = () => {
  const { queryParams, updateQueryParams } = useLocationHashQueryParams();
  //const [state, dispatch] = useReducer(reducer, initialState);
  const zoomLevel = getZoomLevel(queryParams);

  const handleDelta = (delta) => {
    const nextZoom = clamp(zoomLevel + delta, MIN, MAX);
    if (getZoomLevel(queryParams) !== nextZoom) {
      updateQueryParams({ zoom: nextZoom });
    }
  };

  useEffect(() => {
    // The wheel no longer steps levels (2026-12-01): it zooms the free camera smoothly around the pointer
    // (camera.js). The levels stay on the +/- buttons, double-click/double-tap and the two-finger tap.
    // Double-click (desktop) or double-tap (touch, two taps within DOUBLE_TAP_MS and DOUBLE_TAP_PX) zooms in a level;
    // a two-finger tap zooms out. The first tap is never delayed: it selects or flies as usual, and only the second
    // zooms (the user: "I expect rapid double tap to zoom").
    let lastTap = null, twoFinger = null;
    // Only inside the map itself (its <svg>), never page text or controls: a double-click elsewhere must still select
    // words (Tess's review).
    const inMap = (e) => Boolean(e.target && e.target.closest && e.target.closest("svg") &&
      !e.target.closest("button, a, input, .zoom-controls, .legend, .hud"));
    const handleDblClick = (e) => { if (inMap(e) && !justDragged()) { e.preventDefault(); handleDelta(1); } };
    const handlePointerUp = (e) => {
      if (e.pointerType !== "touch" || !inMap(e) || justDragged()) { lastTap = null; return; }
      const now = Date.now();
      if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX) {
        lastTap = null;
        e.preventDefault();
        handleDelta(1);
      } else {
        lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    };
    const handleTouchStart = (e) => { twoFinger = e.touches.length === 2 ? Date.now() : null; };
    const handleTouchEnd = (e) => {
      if (twoFinger && e.touches.length === 0 && Date.now() - twoFinger < TWO_FINGER_TAP_MS) handleDelta(-1);
      if (e.touches.length === 0) twoFinger = null;
    };
    const handleTouchMove = () => { twoFinger = null; };
    window.addEventListener("dblclick", handleDblClick);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("dblclick", handleDblClick);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
    };

  }, [handleDelta]);
  return zoomLevel;
};
