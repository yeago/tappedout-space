// Nebula name placement (no imports, so it can be tested on its own). See NebulaLabels in nebulas.js.
export const LABEL_PX = 11;
export const labelPx = (camScale = 1) => LABEL_PX * Math.min(1.5, Math.max(0.9, Math.pow(camScale, 0.25)));
const NUDGES = [0, -1.3, 1.3];

// Greedy placement, in order (biggest nebula first). items: [{ x, y, text }] in screen px. Returns [{ dy, crowded }]
// with dy in screen px. Off-screen names don't block anything.
export const placeLabels = (items, px, width = Infinity, height = Infinity) => {
  const placed = [];
  const h = px * 1.25;
  return items.map(({ x, y, text }) => {
    const w = Math.max(1, (text || "").length) * px * 0.8 + px;
    const onScreen = x + w / 2 > 0 && x - w / 2 < width && y + h > 0 && y - h < height;
    for (const n of NUDGES) {
      const box = { x0: x - w / 2, x1: x + w / 2, y0: y + n * h - h, y1: y + n * h + h * 0.25 };
      if (!onScreen || !placed.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) {
        if (onScreen) placed.push(box);
        return { dy: n * h, crowded: false };
      }
    }
    return { dy: 0, crowded: true };
  });
};

