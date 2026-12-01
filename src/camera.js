// A free camera on top of the level-based view (2026-12-01, the user: "we can't really move around too well"):
// drag to pan with a light glide, wheel and pinch zoom around the pointer, arrow/WASD keys (+/- zoom, 0 home), and
// fly-to for nebulas. It is one transform on an outer <g>, written straight to the DOM while a gesture runs (no
// re-render of thousands of decks per frame); the page re-renders once a gesture settles, so labels re-place.
// Focusing a deck or changing the zoom level eases the camera home, so the level views stay what they were.

export const CAM_MIN = 0.25;
export const CAM_MAX = 12;
export const DRAG_PX = 5;          // a press that moves less than this is a click
export const FRICTION = 0.92;      // glide: velocity kept per frame after a fling
export const KEY_PAN_PX = 90;
export const KEY_ZOOM = 1.3;

export const camTransform = (c) => `translate(${c.x} ${c.y}) scale(${c.s})`;

// Zoom by f keeping the screen point (px, py) still.
export const zoomAround = (c, f, px, py) => {
  const s = Math.min(CAM_MAX, Math.max(CAM_MIN, c.s * f));
  const g = s / c.s;
  return { x: px - (px - c.x) * g, y: py - (py - c.y) * g, s };
};

// Loose bounds: the screen centre stays over the map's extent (`box`, in pre-camera screen px) plus half a viewport.
export const clampCam = (c, box, width, height) => {
  if (!box) return c;
  const mx = width / 2, my = height / 2;
  const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
  const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
  const x = Math.min(mx - c.s * x0 + mx, Math.max(mx - c.s * x1 - mx, c.x));
  const y = Math.min(my - c.s * y0 + my, Math.max(my - c.s * y1 - my, c.y));
  return { x, y, s: c.s };
};

// The camera that puts pre-camera point (px, py) at the centre of a width × height screen at scale s.
export const centreOn = (px, py, s, width, height) => ({ x: width / 2 - s * px, y: height / 2 - s * py, s });

// ---- the one camera (Deck Space has a single map) -----------------------------------------------------------------
const cam = { x: 0, y: 0, s: 1 };
const frame = { el: null, box: null, width: 0, height: 0, onSettle: null };
let anim = 0, settleTimer = 0, lastDragAt = 0;

export const camera = () => cam;
export const isHome = () => cam.x === 0 && cam.y === 0 && cam.s === 1;
// True right after a drag or pinch, so the click that ends it doesn't also select a deck.
export const justDragged = () => Date.now() - lastDragAt < 250;

// svg.js calls this on every render with the camera <g>, the map's extent and a re-render callback.
export const cameraFrame = (f) => Object.assign(frame, f);

const apply = () => { if (frame.el) frame.el.setAttribute("transform", camTransform(cam)); };
const settle = () => {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => frame.onSettle && frame.onSettle(), 120);
};
const set = (c, clamp = true) => {
  Object.assign(cam, clamp ? clampCam(c, frame.box, frame.width, frame.height) : c);
  apply();
  settle();
};
const stop = () => { if (anim) cancelAnimationFrame(anim); anim = 0; };

export const tween = (to, ms = 350, clamp = true) => {
  stop();
  const from = { ...cam }, t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    set({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, s: from.s * Math.pow(to.s / from.s, e) }, clamp);
    anim = p < 1 ? requestAnimationFrame(step) : 0;
  };
  anim = requestAnimationFrame(step);
};

export const home = (ms = 350) => { if (!isHome()) tween({ x: 0, y: 0, s: 1 }, ms, false); };
export const flyTo = (px, py, s = cam.s) => tween(centreOn(px, py, s, frame.width, frame.height), 600);
export const panBy = (dx, dy) => tween({ x: cam.x + dx, y: cam.y + dy, s: cam.s }, 160);
export const zoomBy = (f) => tween(zoomAround(cam, f, frame.width / 2, frame.height / 2), 200);

const ignoredTarget = (t) => Boolean(t && t.closest && t.closest("button, a, input, select, textarea, .zoom-controls, .legend, .hud, .nebula-picker"));

// Pointer, wheel and key handling for the map's <svg>. Returns a cleanup.
export const attachCamera = (svgEl) => {
  const pointers = new Map();
  let start = null, last = null, velocity = { x: 0, y: 0 }, moved = false, pinch = null;
  const local = (e) => { const r = svgEl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  const down = (e) => {
    if ((e.pointerType === "mouse" && e.button !== 0) || ignoredTarget(e.target)) return;
    stop();
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      start = { ...pointers.get(e.pointerId), cam: { ...cam } };
      last = { ...start, t: performance.now() };
      velocity = { x: 0, y: 0 };
      moved = false;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      moved = true;
    }
  };
  const move = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = zoomAround(cam, pinch.d ? d / pinch.d : 1, m.x, m.y);
      set({ x: z.x + m.x - pinch.m.x, y: z.y + m.y - pinch.m.y, s: z.s });
      pinch = { d, m };
      lastDragAt = Date.now();
      return;
    }
    if (!start) return;
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < DRAG_PX) return;
    moved = true;
    const now = performance.now(), dt = Math.max(1, now - last.t);
    velocity = { x: 0.8 * ((p.x - last.x) / dt) + 0.2 * velocity.x, y: 0.8 * ((p.y - last.y) / dt) + 0.2 * velocity.y };
    last = { ...p, t: now };
    set({ x: start.cam.x + p.x - start.x, y: start.cam.y + p.y - start.y, s: cam.s });
    lastDragAt = Date.now();
    svgEl.classList.add("dragging");
  };
  const up = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 1) {  // pinch -> one finger: carry on as a drag from here
      const [p] = [...pointers.values()];
      start = { ...p, cam: { ...cam } };
      last = { ...p, t: performance.now() };
      pinch = null;
      return;
    }
    if (pointers.size) return;
    svgEl.classList.remove("dragging");
    const fling = moved && !pinch && performance.now() - last.t < 80;
    start = null; pinch = null;
    if (moved) lastDragAt = Date.now();
    if (!fling) return;
    let v = { x: velocity.x * 16, y: velocity.y * 16 };  // px per frame
    const glide = () => {
      v = { x: v.x * FRICTION, y: v.y * FRICTION };
      if (Math.hypot(v.x, v.y) < 0.3) { anim = 0; return; }
      set({ x: cam.x + v.x, y: cam.y + v.y, s: cam.s });
      anim = requestAnimationFrame(glide);
    };
    anim = requestAnimationFrame(glide);
  };
  const wheel = (e) => {
    if (ignoredTarget(e.target)) return;
    e.preventDefault();
    stop();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? frame.height : 1;
    const f = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015));  // ctrlKey: a trackpad pinch
    const p = local(e);
    set(zoomAround(cam, f, p.x, p.y));
  };
  const key = (e) => {
    const t = e.target;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const pan = { ArrowLeft: [1, 0], a: [1, 0], ArrowRight: [-1, 0], d: [-1, 0],
      ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1] }[k];
    if (pan) panBy(pan[0] * KEY_PAN_PX, pan[1] * KEY_PAN_PX);
    else if (k === "+" || k === "=") zoomBy(KEY_ZOOM);
    else if (k === "-" || k === "_") zoomBy(1 / KEY_ZOOM);
    else if (k === "0") home();
    else return;
    e.preventDefault();
  };
  svgEl.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  svgEl.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("keydown", key);
  return () => {
    stop();
    svgEl.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    svgEl.removeEventListener("wheel", wheel);
    window.removeEventListener("keydown", key);
  };
};
