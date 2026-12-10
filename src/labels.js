// Nebula name placement (no imports, so it can be tested on its own). See NebulaLabels in nebulas.js.
export const LABEL_PX = 11;
export const labelPx = (camScale = 1) => LABEL_PX * Math.min(1.5, Math.max(0.9, Math.pow(camScale, 0.25)));
const NUDGES = [0, -1.3, 1.3];

// Greedy placement, in order (biggest nebula first). items: [{ x, y, text, px? }] in screen px. Returns [{ dy, crowded }]
// with dy in screen px. Off-screen names don't block anything.
// `reserved`: screen boxes [{ x0, y0, x1, y1 }] that names must not sit under (the map's own controls).
export const placeLabels = (items, px, width = Infinity, height = Infinity, reserved = []) => {
  const placed = [...reserved];
  return items.map(({ x, y, text, px: own }) => {
    const p = own || px;  // an item may have its own size (the smaller region names)
    const h = p * 1.25;
    const w = Math.max(1, (text || "").length) * p * 0.8 + p;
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


// "Duplicate names" (the user, 2026-12-10, a phone shot of the EDH galaxy): finer nebulas that share a display name get
// their lead commander added on the server ("THE ENCHANTRESS GARDEN" and "THE ENCHANTRESS GARDEN · TOM BOMBADIL",
// tapped/deck/nebulas_core.py unique_names), and they usually sit side by side, so both names were drawn a line
// apart. A "NAME · EXTRA" label is left out while the plain "NAME" label is drawn within SAME_NAME_PX of it on screen:
// it still shows on hover, and once zoomed in far enough that the two stand apart. items: [{ x, y, text }] in screen
// px, in drawing order. Returns the set of indexes to leave out.
export const SAME_NAME_PX = 240;
export const sameNameRepeats = (items) => {
  const out = new Set();
  items.forEach((it, i) => {
    const text = it.text || "";
    const cut = text.indexOf(" · ");
    if (cut < 0) return;
    const base = text.slice(0, cut);
    if (items.some((other, j) => j !== i && other.text === base && Math.hypot(other.x - it.x, other.y - it.y) < SAME_NAME_PX)) out.add(i);
  });
  return out;
};

// Places nebula names (the first `named` items) and then region names, leaving out sameNameRepeats. Tess (#37): a
// repeat is only safe to hide if its plain twin was really drawn; when the twin came back crowded or off-screen, the
// repeat is placed after all (appended, so everything placed before keeps its spot). Returns one { dy, crowded } per item.
const drawnOnScreen = ({ x, y }, width, height) => x >= 0 && x <= width && y >= 0 && y <= height;
export const placeNames = (items, named, px, width = Infinity, height = Infinity, reserved = []) => {
  const repeats = sameNameRepeats(items.slice(0, named));
  const order = items.map((_, i) => i).filter((i) => !repeats.has(i));
  let placed = placeLabels(order.map((i) => items[i]), px, width, height, reserved);
  if (repeats.size) {
    const drawn = order.filter((i, k) => i < named && !placed[k].crowded && drawnOnScreen(items[i], width, height));
    const rep = [...repeats];
    const still = sameNameRepeats([...drawn, ...rep].map((i) => items[i]));
    const rescued = rep.filter((_, r) => !still.has(drawn.length + r));
    if (rescued.length) {
      order.push(...rescued);
      placed = placeLabels(order.map((i) => items[i]), px, width, height, reserved);
    }
  }
  const all = items.map(() => ({ dy: 0, crowded: true }));
  order.forEach((i, k) => { all[i] = placed[k]; });
  return all;
};
