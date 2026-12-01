import { useEffect } from "./packages.js";
import { useLocationHashQueryParams } from "./use-location-hash.js";
import { defaultSlug, fetchDeck } from "./fetch-deck.js";

// zoom: [0, 1, 2, 3, 4, 5]

// 0 is the galaxy: the deck's whole format, with the backdrop stars; 1 fits the deck's neighbourhood.
export const MAX = 5;
export const MIN = 0;
const DEFAULT_ZOOM_LEVEL = 5;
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

// A trackpad swipe fires dozens of wheel events; a mouse notch fires one. Step the zoom
// when a new gesture starts (a pause between events), and at most every STEP_MS during
// a long one, so a single swipe doesn't run straight to the min or max zoom.
const GESTURE_GAP_MS = 200;
export const DOUBLE_TAP_MS = 300, DOUBLE_TAP_PX = 25, TWO_FINGER_TAP_MS = 250;
const STEP_MS = 400;
let lastWheelAt = 0;
let lastStepAt = 0;
const shouldStep = (now) => {
  const newGesture = now - lastWheelAt > GESTURE_GAP_MS;
  lastWheelAt = now;
  if (newGesture || now - lastStepAt > STEP_MS) {
    lastStepAt = now;
    return true;
  }
  return false;
};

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
    const handleWheel = e => {
      const delta = Math.sign(e.deltaY);  // -1 or 1; 0 for a sideways scroll
      if (delta && shouldStep(Date.now())) handleDelta(delta);
    };
    // Double-click (desktop) or double-tap (touch, two taps within DOUBLE_TAP_MS and DOUBLE_TAP_PX) zooms in a level;
    // a two-finger tap zooms out. The first tap is never delayed: it selects or flies as usual, and only the second
    // zooms (the user: "I expect rapid double tap to zoom").
    let lastTap = null, twoFinger = null;
    // Only inside the map itself (its <svg>), never page text or controls: a double-click elsewhere must still select
    // words (Tess's review).
    const inMap = (e) => Boolean(e.target && e.target.closest && e.target.closest("svg") &&
      !e.target.closest("button, a, input, .zoom-controls, .legend, .hud"));
    const handleDblClick = (e) => { if (inMap(e)) { e.preventDefault(); handleDelta(1); } };
    const handlePointerUp = (e) => {
      if (e.pointerType !== "touch" || !inMap(e)) return;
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
    window.addEventListener("wheel", handleWheel);
    window.addEventListener("dblclick", handleDblClick);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("dblclick", handleDblClick);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
    };

  }, [handleDelta]);
  return zoomLevel;
};
