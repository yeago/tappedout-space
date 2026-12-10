// Browser tests for Deck Space: `test/run.sh` (Docker) or, with playwright installed, `npm test`.
//
// Serves the repo on a local port, loads test/index.html in headless Chromium with the deck API
// stubbed by test/fixtures/, and checks:
//   - panFor (src/pan.js): what the map centres on at each zoom level;
//   - the loading freeze: while a deck's neighbourhood loads, an aria-busy overlay covers the map
//     and swallows clicks and the wheel, and each deck is requested exactly once.
// The page's packages come from jsdelivr (see the import map), so this needs network access.
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'count-your-days-defender.json'));
const SLUG = 'count-your-days-defender';
const OTHER = 'build-your-own-monsters-1'; // a neighbour in the fixture
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html>'); }
  const file = path.join(ROOT, url === '/' ? 'test/index.html' : path.normalize(url));
  if (!file.startsWith(ROOT)) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---- panFor --------------------------------------------------------------------------------
// A plain linear scale over [0, 10] -> [0, 100] (y flipped, as in svg.js), so the numbers are easy.
const panCase = async (page, args) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  return page.evaluate(async (args) => {
  const { panFor } = await import('/src/pan.js');
  const xScale = (v) => v * 10;
  const yScale = (v) => 100 - v * 10;
  return panFor({ xScale, yScale, width: 200, height: 100, ...args });
  }, args);
};

test('panFor: nothing focused shows the whole space', async (page) => {
  assert.deepStrictEqual(await panCase(page, { focusedDeck: null, zoomLevel: 3, xValues: [1], yValues: [1] }), [0, 0, 1]);
});

test('panFor: regional (level 1) centres on the whole neighbourhood, not the deck', async (page) => {
  // The deck sits at the edge (0, 0) of a neighbourhood spanning x 0..8, y 0..4: centre (4, 2).
  for (const zoomLevel of [1]) {
    const [tx, ty, k] = await panCase(page, { focusedDeck: { x: 0, y: 0 }, zoomLevel, xValues: [0, 8, 5], yValues: [0, 4, 1] });
    assert.strictEqual(k, 100); // min(width, height)
    assert.strictEqual(tx, 200 / 2 - 40 * k); // xScale(4) = 40
    assert.strictEqual(ty, 100 / 2 - 80 * k); // yScale(2) = 80
  }
});

test('panFor: from the neighbourhood (level 2, the default for a link) in, centres on the deck itself', async (page) => {
  for (const zoomLevel of [2, 3, 4, 5]) {
    const [tx, ty, k] = await panCase(page, { focusedDeck: { x: 0, y: 0 }, zoomLevel, xValues: [0, 8], yValues: [0, 4] });
    assert.deepStrictEqual([tx, ty, k], [100 - 0 * k, 50 - 100 * k, 100], 'zoom ' + zoomLevel);
  }
});

test('panFor: no neighbours yet, centres on the deck even at zoom 1', async (page) => {
  const [tx, ty] = await panCase(page, { focusedDeck: { x: 3, y: 1 }, zoomLevel: 1, xValues: [], yValues: [] });
  assert.deepStrictEqual([tx, ty], [100 - 30 * 100, 50 - 90 * 100]);
});

test('panFor: zoom 0 (the galaxy) centres on the middle of the whole map', async (page) => {
  const [tx, ty, k] = await panCase(page, { focusedDeck: { x: 0, y: 0 }, zoomLevel: 0, xValues: [0, 8], yValues: [0, 4] });
  assert.deepStrictEqual([tx, ty, k], [100 - 100 * 100, 50 - 50 * 100, 100]);
});

// ---- zoomScaleFor / deckRadiusFor ----------------------------------------------------------------
// Same easy scales as panFor's cases: map units x10 -> px, viewport 200x100, panFor's k = min(w, h) = 100.
const zoomCase = async (page, fn, args) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  return page.evaluate(async ([fn, args]) => {
    const mod = await import('/src/pan.js');
    const xScale = (v) => v * 10;
    const yScale = (v) => 100 - v * 10;
    return mod[fn]({ xScale, yScale, width: 200, height: 100, k: 100, ...args });
  }, [fn, args]);
};

test('view spring: pan and zoom share one critically damped spring (the galaxy zoom-out no longer bounces)', async (page) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  const s = await page.evaluate(async () => (await import('/src/pan.js')).VIEW_SPRING);
  assert.ok(s.damping * s.damping >= 4 * s.stiffness * s.mass - 1e-6, 'underdamped: it would overshoot');
  assert.strictEqual(s.overshootClamping, true);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'svg.js'), 'utf8');
  assert.strictEqual((src.match(/useSpring2\(\{ \.\.\.VIEW_SPRING,/g) || []).length, 1, 'one progress spring drives pan and zoom (#29)');
  assert.ok(!/stiffness: \d+, damping: \d+, mass: \d+/.test(src), 'no per-spring constants left in svg.js');
});

test('view transition: a 7x zoom-out with a big pan never turns back, and ends exactly on target', async (page) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  const out = await page.evaluate(async () => {
    const { viewAt } = await import('/src/pan.js');
    const C = [550, 320], panK = 640;
    const from = { x: -2000, y: -1500, k: 1 }, to = { x: 120, y: 40, k: 1 / 7 };
    // the old centre (map point under C at the start) on screen, through the transition
    const u0 = [(C[0] - from.x) / panK, (C[1] - from.y) / panK];
    const steps = Array.from({ length: 41 }, (_, i) => i / 40).map((p) => {
      const v = viewAt(from, to, p, C[0], C[1], panK);
      return [C[0] + v.k * (v.x + panK * u0[0] - C[0]), C[1] + v.k * (v.y + panK * u0[1] - C[1]), v.k];
    });
    return { steps, end: viewAt(from, to, 1, C[0], C[1], panK), start: viewAt(from, to, 0, C[0], C[1], panK) };
  });
  const d = out.steps.map(([x, y]) => Math.hypot(x - out.steps[0][0], y - out.steps[0][1]));
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1] - 1e-6, `turned back at step ${i}`);
  const ks = out.steps.map((s) => s[2]);
  for (let i = 1; i < ks.length; i++) assert.ok(ks[i] <= ks[i - 1] + 1e-12, 'zoom goes one way');
  assert.deepStrictEqual([out.start.x, out.start.y, out.start.k], [-2000, -1500, 1]);
  assert.ok(Math.abs(out.end.x - 120) < 1e-6 && Math.abs(out.end.y - 40) < 1e-6 && Math.abs(out.end.k - 1 / 7) < 1e-12);
});

test('view transition: a 7x zoom-in onto a far deck brings it straight to the centre, without overshooting', async (page) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  const out = await page.evaluate(async () => {
    const { viewAt } = await import('/src/pan.js');
    const C = [550, 320], panK = 640;
    const from = { x: 120, y: 40, k: 1 / 7 }, to = { x: -2000, y: -1500, k: 1 };
    const u1 = [(C[0] - to.x) / panK, (C[1] - to.y) / panK];  // the deck that ends at the centre
    const steps = Array.from({ length: 41 }, (_, i) => i / 40).map((p) => {
      const v = viewAt(from, to, p, C[0], C[1], panK);
      return [C[0] + v.k * (v.x + panK * u1[0] - C[0]), C[1] + v.k * (v.y + panK * u1[1] - C[1]), v.k];
    });
    return { steps, end: viewAt(from, to, 1, C[0], C[1], panK), start: viewAt(from, to, 0, C[0], C[1], panK), C };
  });
  const d = out.steps.map(([x, y]) => Math.hypot(x - out.C[0], y - out.C[1]));
  for (let i = 1; i < d.length; i++) assert.ok(d[i] <= d[i - 1] + 1e-6, `moved away from the centre at step ${i}`);
  // never past the centre: the direction to the centre never flips
  const dir = (s) => [out.C[0] - s[0], out.C[1] - s[1]];
  const first = dir(out.steps[0]);
  for (const s of out.steps.slice(0, -1)) { const v = dir(s); assert.ok(v[0] * first[0] + v[1] * first[1] >= -1e-6, 'overshot the centre'); }
  const ks = out.steps.map((s) => s[2]);
  for (let i = 1; i < ks.length; i++) assert.ok(ks[i] >= ks[i - 1] - 1e-12, 'zoom goes one way');
  assert.ok(Math.abs(out.start.x - 120) < 1e-6 && Math.abs(out.start.y - 40) < 1e-6 && Math.abs(out.start.k - 1 / 7) < 1e-12);
  assert.ok(Math.abs(out.end.x + 2000) < 1e-6 && Math.abs(out.end.y + 1500) < 1e-6 && Math.abs(out.end.k - 1) < 1e-12);
});

test('zoom gauge: its cursor spring is critically damped (it bounced)', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'zoom-controls.js'), 'utf8');
  assert.ok(src.includes('stiffness: 200, mass: 1, damping: 2 * Math.sqrt(200), overshootClamping: true'));
});

test('zoomScaleFor: the four stops (galaxy, regional, neighbourhood, hyper close) are each clearly different', async (page) => {
  // A neighbourhood spanning 4 x 6 px of a 200 x 100 map: with the 1.2 margin it fits at min(200/4.8, 100/7.2)/100.
  const wide = { xValues: [1, 1.4], yValues: [1, 1.6] };
  const zs = [];
  for (const zoomLevel of [0, 1, 2, 3]) zs.push(await zoomCase(page, 'zoomScaleFor', { zoomLevel, ...wide }));
  assert.ok(Math.abs(zs[0] - 0.92 / 100) < 1e-12, `galaxy ${zs[0]}`);          // the whole map
  assert.ok(Math.abs(zs[2] - (100 / 7.2) / 100) < 1e-9, `neighbourhood ${zs[2]}`); // fits the neighbourhood
  assert.ok(Math.abs(zs[3] - zs[2] * 3.5) < 1e-12, `hyper close ${zs[3]}`);
  const regional = zs[1] / zs[0];
  assert.ok(regional >= 3 - 1e-9 && regional <= 4.5 + 1e-9, `regional is ${regional}x the galaxy`);
  for (let i = 1; i < 4; i++) assert.ok(zs[i] / zs[i - 1] >= 1.5, `stop ${i} too close to ${i - 1}: ${zs}`);
});

test('zoomScaleFor: a dense format sits a little further in at the regional stop, but at most 1.5x', async (page) => {
  // k = 1000: a big map, so neighbourhoods are a small part of it, as on the site
  const tight = { xValues: [5, 5.01], yValues: [5, 5.01], k: 1000 };  // a dense format's tight neighbourhood
  const wide = { xValues: [1, 1.4], yValues: [1, 1.6], k: 1000 };      // a sparse one
  const at = async (v) => [await zoomCase(page, 'zoomScaleFor', { zoomLevel: 0, ...v }), await zoomCase(page, 'zoomScaleFor', { zoomLevel: 1, ...v })];
  const [g1, r1] = await at(tight), [g2, r2] = await at(wide);
  assert.ok(r1 / g1 > r2 / g2, 'denser is deeper');
  assert.ok((r1 / g1) / (r2 / g2) <= 1.5 + 1e-9, 'but not by much');
  assert.ok(await zoomCase(page, 'zoomScaleFor', { zoomLevel: 3, ...tight }) <= 1);  // hyper close never past the old closest view
});

test('deckRadiusFor: normal radius at usual zooms, larger only when decks would be under 5 px', async (page) => {
  assert.strictEqual(await zoomCase(page, 'deckRadiusFor', { k: 800, zoom: 0.15 }), 0.1);
  const r = await zoomCase(page, 'deckRadiusFor', { k: 800, zoom: 0.001 });
  assert.ok(Math.abs(r * 800 * 0.001 * 2 - 5) < 1e-9, `drawn ${r * 800 * 0.001 * 2} px`);
});

// ---- the loading freeze ----------------------------------------------------------------------
test('loading: an overlay covers the map and swallows clicks and the wheel; one request per deck', async (page) => {
  const requested = [];
  let release;
  await page.route('**/api/decks/**', async (route) => {
    requested.push(new URL(route.request().url()).pathname);
    await new Promise((resolve) => { release = resolve; });
    await route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE });
  });
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=3`, { waitUntil: 'domcontentloaded' });

  // First load: no map yet, the overlay says so.
  await page.waitForSelector('[aria-busy=true]', { timeout: 15000 });
  assert.match(await page.innerText('[aria-busy=true]'), /Charting this deck's neighbourhood/);
  release();
  await page.waitForSelector('[aria-busy=true]', { state: 'detached', timeout: 15000 });
  await page.waitForSelector('.deck', { timeout: 15000 });
  assert.deepStrictEqual(requested, [`/api/decks/${SLUG}/space/`]);

  // Moving to another deck: the map stays, the overlay covers it.
  await page.evaluate((slug) => { location.hash = slug + '?zoom=3'; }, OTHER);
  await page.waitForSelector('[aria-busy=true]', { timeout: 15000 });
  assert.match(await page.innerText('[aria-busy=true]'), /Moving to that deck/);
  const covered = await page.evaluate(() => {
    const overlay = document.querySelector('[aria-busy=true]');
    const points = [[10, 10], [550, 320], [1090, 630], [1058, 446]];
    return points.every(([x, y]) => overlay.contains(document.elementFromPoint(x, y)));
  });
  assert.ok(covered, 'the overlay is on top of the whole map');

  // Clicks, double clicks and the wheel while it loads change nothing (no zoom, no new deck).
  const before = await page.evaluate(() => location.hash);
  await page.mouse.move(550, 320);
  await page.mouse.wheel(0, 400);
  await page.mouse.click(550, 320);
  await page.mouse.dblclick(300, 200);
  await page.waitForTimeout(300);
  assert.strictEqual(await page.evaluate(() => location.hash), before);

  release();
  await page.waitForSelector('[aria-busy=true]', { state: 'detached', timeout: 15000 });
  assert.ok(await page.locator('.deck').count() > 0, 'the map is back');
  assert.deepStrictEqual(requested, [`/api/decks/${SLUG}/space/`, `/api/decks/${OTHER}/space/`]);

  // Changing only the zoom of a deck already loaded asks for nothing.
  await page.evaluate((slug) => { location.hash = slug + '?zoom=1'; }, OTHER);
  await page.waitForTimeout(500);
  assert.strictEqual(requested.length, 2);
});

// ---- backdrop stars -----------------------------------------------------------------------------
test('backdrop: colours by identity in the palette, opacity fades in as you zoom out', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const out = await page.evaluate(async () => {
    const m = await import('/src/backdrop.js');
    return {
      opacity: [0, 1, 2, 3, 4, 5].map(m.starOpacity),
      fills: ['WU', 'UW', 'GB', 'BRG', 'R', 'WUBG', 'WUBRG', 'C', ''].map(m.starFill),
      combos: Object.keys(m.GALAXY).length,
    };
  });
  // the galaxy palette: one colour per identity (32), any input order, five-colour gold, empty = colourless
  assert.strictEqual(out.combos, 32);
  assert.strictEqual(out.fills[0], out.fills[1]); // WU == UW
  assert.strictEqual(new Set(out.fills.slice(0, 7)).size, 6);
  assert.strictEqual(out.fills[6], '#ffd446'); // WUBRG
  assert.strictEqual(out.fills[7], out.fills[8]); // C == ''
  for (let i = 1; i < 6; i++) assert.ok(out.opacity[i] <= out.opacity[i - 1], 'monotonic');
  assert.ok(out.opacity[0] > 0.8); // the galaxy view
  assert.strictEqual(out.opacity[5], 0);
});

const withBackdrop = (n) => {
  const json = JSON.parse(FIXTURE);
  const xs = json.nodes.map((d) => d.x), ys = json.nodes.map((d) => d.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const ids = ['W', 'U', 'B', 'R', 'G', 'C', 'UB'];
  json.backdrop = Array.from({ length: n }, (_, i) => ({
    x: x0 + (x1 - x0) * (((i * 37) % 101) / 50 - 0.5), y: y0 + (y1 - y0) * (((i * 53) % 103) / 51 - 0.5), c: ids[i % ids.length],
  }));
  return JSON.stringify(json);
};

test('backdrop: drawn behind the decks, visible in the galaxy (zoom 0), hidden at zoom 5, never takes clicks', async (page) => {
  const body = withBackdrop(300);
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const state = () => page.evaluate(() => {
    const g = document.querySelector('g.backdrop');
    const view = document.getElementById('view');
    return {
      stars: g ? g.querySelectorAll('circle').length : 0,
      first: g && view.firstElementChild === g,
      pe: g && getComputedStyle(g).pointerEvents,
      hidden: g && g.getAttribute('aria-hidden'),
      opacity: g && Number(g.style.opacity),
      legend: document.querySelectorAll('details.legend li').length,
    };
  });
  const out = await state();
  assert.strictEqual(out.stars, 300);
  assert.strictEqual(out.legend, 32); // the legend lists every star colour while zoomed out
  assert.ok(out.first, 'stars come before (under) the decks');
  assert.strictEqual(out.pe, 'none');
  assert.strictEqual(out.hidden, 'true');
  assert.ok(out.opacity > 0.8);
  await page.evaluate((slug) => { location.hash = slug + '?zoom=5'; }, SLUG);
  await page.waitForTimeout(400);
  const close = await state();
  assert.strictEqual(close.opacity, 0);
  assert.strictEqual(close.legend, 0); // no legend when the stars are gone
});

test('backdrop: a big backdrop (1000+ stars) without nebulas is one soft baked image, not thousands of circles', async (page) => {
  const body = withBackdrop(1500);
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => ({
    layer: document.querySelectorAll('image.nebula-layer').length,
    circles: document.querySelectorAll('g.backdrop circle').length,
    opacity: Number((document.querySelector('image.nebula-layer') || { style: {} }).style.opacity),
    toggle: document.querySelectorAll('.nebula-toggle').length,
  }));
  assert.strictEqual(out.layer, 1);
  assert.strictEqual(out.circles, 0);
  assert.ok(out.opacity > 0.8, 'the stars\' own opacity at the galaxy');
  assert.strictEqual(out.toggle, 0, 'no nebula toggle without nebulas');
});

test('backdrop: no backdrop in the reply (older tappedout) draws nothing and breaks nothing', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  assert.strictEqual(await page.$$eval('g.backdrop', (xs) => xs.length), 0);
});

test('zoom: the control steps down to 0 (the galaxy) and no further; ?zoom=0 is honoured', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const { getZoomLevel, MIN, MAX } = await page.evaluate(async () => {
    const m = await import('/src/use-zoom-levels.js');
    return { getZoomLevel: [m.getZoomLevel(new URLSearchParams('zoom=0')), m.getZoomLevel(new URLSearchParams('zoom=-3'))], MIN: m.MIN, MAX: m.MAX };
  });
  assert.deepStrictEqual([getZoomLevel, MIN, MAX], [[0, 0], 0, 3]);
  assert.strictEqual(await page.$$eval('.zoom-guage-tick', (xs) => xs.length), 4);  // the gauge shows the four stops
  const old = await page.evaluate(async () => (await import('/src/use-zoom-levels.js')).getZoomLevel(new URLSearchParams('zoom=5')));
  assert.strictEqual(old, 3);  // an old link's zoom=5 lands on hyper close
});

test('page strips: the map draws only right of the left inset and above the bottom inset; nothing scrolls sideways', async (page) => {
  // tappedout.net reserves a left column (the info card + a 300x600) and the sticky footer ad's height.
  await page.addInitScript(() => { window.deckSpaceInsetLeft = 324; window.deckSpaceInsetBottom = 90; });
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const r = await page.evaluate(() => {
    const svg = document.getElementById('view').ownerSVGElement;
    const b = svg.getBoundingClientRect();
    const root = document.querySelector('#root > div');
    root.scrollLeft = 200; window.scrollTo(200, 200);
    return { svg: [b.left, b.top, b.width, b.height], overflow: getComputedStyle(svg).overflow,
             rootScroll: root.scrollLeft, winScroll: [window.scrollX, window.scrollY], hud: document.querySelector('.hud').getBoundingClientRect().left };
  });
  assert.deepStrictEqual(r.svg, [324, 0, 1100 - 324, 640 - 90]);
  assert.strictEqual(r.overflow, 'hidden');
  assert.deepStrictEqual([r.rootScroll, r.winScroll], [0, [0, 0]]);
  assert.strictEqual(r.hud, 12);
  // the strips go away (the visitor closed the ads): the map takes the whole window again
  await page.evaluate(() => { window.deckSpaceInsetLeft = 0; window.deckSpaceInsetBottom = 0; window.dispatchEvent(new Event('deckspace:inset')); });
  await page.waitForTimeout(100);
  const full = await page.evaluate(() => { const b = document.getElementById('view').ownerSVGElement.getBoundingClientRect(); return [b.left, b.width, b.height]; });
  assert.deepStrictEqual(full, [0, 1100, 640]);
});

// ---- nebulas ------------------------------------------------------------------------------------
const withNebulas = () => {
  const json = JSON.parse(withBackdrop(200));
  const xs = json.nodes.map((d) => d.x), ys = json.nodes.map((d) => d.y);
  const cx = xs.reduce((a, b) => a + b) / xs.length, cy = ys.reduce((a, b) => a + b) / ys.length;
  const names = ['The Zombie Horde', 'Hydra', 'The Treasure Coast', 'The Elfwood', 'Draco', 'The Wheel', 'The Great Wall'];
  json.nebulas = {
    decks: 5000,
    rein: { cx, cy, r0: 0.5, cap: 2 },
    nebulas: names.map((name, i) => ({ n: i, name, note: name === 'Hydra' ? 'Named after the Hydra constellation' : null,
      themes: ['T' + i], commanders: ['Cmdr ' + i], share: 0.1, colours: 5, label: [cx + (i - 3) * 0.1, cy] })),
    tiny: [{ parent: 0, name: 'Tiny Zombies', themes: ['Z'], commanders: [], share: 0.002, label: [cx, cy], radius: 0.05 }],
    glow: json.nodes.map((d) => [d.x, d.y, 0]).concat([[cx + 40, cy, 1]]),  // one far point: the rein pulls it in
  };
  return JSON.stringify(json);
};

test('nebulas, phone: the nebula picker sits clear of the deck card and the galaxy badge (Penny, live 2026-12-06)', async (page) => {
  const body = withNebulas();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.nebula-picker select', { timeout: 15000 });
  await page.waitForTimeout(400);
  const box = async (sel) => { const el = await page.$(sel); return el && el.boundingBox(); };
  const picker = await box('.nebula-picker select'), hud = await box('.hud'), badge = await box('.galaxy-badge');
  const hit = (a, b) => !!(a && b) && !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  assert.ok(picker, 'picker shown');
  assert.strictEqual(hit(picker, hud), false, JSON.stringify({ picker, hud }));
  assert.strictEqual(hit(picker, badge), false, JSON.stringify({ picker, badge }));
});

test('nebula names: a "NAME · COMMANDER" next to its plain NAME is left out ("Duplicate names", 2026-12-10)', async (page) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  const out = await page.evaluate(async () => {
    const { sameNameRepeats, SAME_NAME_PX } = await import('/src/labels.js');
    const items = [
      { x: 100, y: 100, text: 'THE ENCHANTRESS GARDEN' },
      { x: 160, y: 140, text: 'THE ENCHANTRESS GARDEN · TOM BOMBADIL' },  // a line apart: left out
      { x: 100 + SAME_NAME_PX + 50, y: 100, text: 'THE ENCHANTRESS GARDEN · FAR AWAY' },  // stands apart: named
      { x: 300, y: 300, text: 'DRACO · THE UR-DRAGON' },  // no plain DRACO drawn: named
      { x: 600, y: 600, text: 'THE TREASURE COAST · MR. HOUSE' },
      { x: 640, y: 620, text: 'THE TREASURE COAST · ADMIRAL BECKETT BRASS' },  // two suffixed, no plain one: both named
    ];
    return [...sameNameRepeats(items)];
  });
  assert.deepStrictEqual(out, [1]);
});

test('nebula names: a repeat is named after all when its plain twin is crowded or off-screen (Tess, #37)', async (page) => {
  if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`);
  const out = await page.evaluate(async () => {
    const { placeNames } = await import('/src/labels.js');
    const crowd = [
      { x: 200, y: 200, text: 'THE BIG BLOCKER' },  // drawn first: the plain twin under it comes back crowded
      { x: 200, y: 200, text: 'THE ENCHANTRESS GARDEN' },
      { x: 260, y: 300, text: 'THE ENCHANTRESS GARDEN · TOM BOMBADIL' },
    ];
    // a twin that only crowds at every nudge: block all of them with reserved boxes around (200, 200)
    const reserved = [{ x0: 0, x1: 400, y0: 100, y1: 260 }];
    const a = placeNames(crowd, 3, 12, 800, 800, reserved).map((p) => p.crowded);
    const off = [
      { x: -100, y: 300, text: 'THE ENCHANTRESS GARDEN' },  // off the left edge
      { x: 60, y: 300, text: 'THE ENCHANTRESS GARDEN · TOM BOMBADIL' },
    ];
    const b = placeNames(off, 2, 12, 800, 800).map((p) => p.crowded);
    const near = [
      { x: 300, y: 300, text: 'THE ENCHANTRESS GARDEN' },
      { x: 340, y: 330, text: 'THE ENCHANTRESS GARDEN · TOM BOMBADIL' },
    ];
    const c = placeNames(near, 2, 12, 800, 800).map((p) => p.crowded);
    return { a, b, c };
  });
  assert.deepStrictEqual(out.a.slice(1), [true, false]);  // the twin is crowded, so the repeat names the cloud
  assert.deepStrictEqual(out.b, [false, false]);  // the twin is off-screen, so the repeat is placed
  assert.deepStrictEqual(out.c, [false, true]);  // the twin is drawn: the repeat stays hidden
});

test('nebulas: one baked layer replaces the SVG stars, labels at galaxy scale, the card names the nebula', async (page) => {
  const body = withNebulas();
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => ({
    layer: document.querySelectorAll('image.nebula-layer').length,
    href: (document.querySelector('image.nebula-layer') || {}).getAttribute && document.querySelector('image.nebula-layer').getAttribute('href').slice(0, 22),
    svgStars: document.querySelectorAll('g.backdrop circle').length,
    labels: document.querySelectorAll('g.nebula-labels text').length,
    tiny: document.querySelectorAll('g.nebula-labels .tiny-nebula').length,
    hud: (document.querySelector('.hud .hint') || {}).textContent || '',
  }));
  assert.strictEqual(out.layer, 1);
  assert.strictEqual(out.href, 'data:image/png;base64,');
  assert.strictEqual(out.svgStars, 0); // baked into the layer
  assert.strictEqual(out.labels, 7); // every nebula is named; collisions hide some (see the label tests)
  assert.strictEqual(out.tiny, 1); // tiny ones as small rings even in the galaxy (the universe view)
  assert.ok(out.hud.includes('This deck is in The Zombie Horde'), out.hud);
  await page.evaluate((slug) => { location.hash = slug + '?zoom=2'; }, SLUG);
  await page.waitForTimeout(400);
  assert.strictEqual(await page.$$eval('g.nebula-labels .tiny-nebula', (xs) => xs.length), 1);
});

// v3 (tappedout #4132): colour sub-regions, deck-count estimates, and the haze as the cloud layer.
const withNebulasV3 = () => {
  const json = JSON.parse(withNebulas());
  const neb = json.nebulas, [cx, cy] = [neb.rein.cx, neb.rein.cy];
  neb.nebulas.forEach((n, i) => { n.est = [12000, 1200, 15000, 3800, 5700, 900, 640][i]; });
  neb.tiny[0].est = 2000;
  neb.regions = [{ parent: 0, name: 'Gruul Cascade', colours: 'RG', share: 0.02, label: [cx, cy - 0.15], est: 1200 },
    { parent: 1, name: 'Black Vampires', colours: 'B', share: 0.01, label: [cx + 0.2, cy + 0.15], est: 830 }];
  const x0 = cx - 1, y0 = cy - 1, dx = 2 / 64, dy = 2 / 64, cells = [];
  for (let i = 20; i < 44; i++) for (let j = 20; j < 44; j++) cells.push([i, j, 1 + ((i * j) % 7), (i + j) % 2 ? 'RG' : 'U']);
  cells.push([63, 63, 50, 'W']);  // an outlying cell: reined in, not stretching the layer
  neb.haze = { bins: 64, x0, y0, dx, dy, cells };
  return JSON.stringify(json);
};

test('nebulas v3: regions named from the regional stop in, smaller than nebula names; estimates on hover', async (page) => {
  const body = withNebulasV3();
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.waitForTimeout(400);
  const at0 = await page.evaluate(() => ({
    regions: document.querySelectorAll('g.nebula-labels .region-label').length,
    names: document.querySelectorAll('g.nebula-labels .nebula-label').length,
    title: [...document.querySelectorAll('g.nebula-labels .nebula-label title')].map((t) => t.textContent).find((t) => t.startsWith('The Zombie Horde')),
    tiny: document.querySelector('g.nebula-labels .tiny-nebula title').textContent,
    picker: [...document.querySelectorAll('.nebula-picker option')].map((o) => o.textContent).find((t) => t.startsWith('The Treasure Coast')),
    hud: (document.querySelector('.hud .hint strong') || { title: '' }).title,
  }));
  assert.strictEqual(at0.regions, 0, 'regions only from the regional stop');
  assert.strictEqual(at0.names, 7);
  assert.ok(at0.title.startsWith('The Zombie Horde · ~12,000 decks'), at0.title);
  assert.ok(at0.tiny.startsWith('Tiny Zombies · ~2,000 decks'), at0.tiny);
  assert.strictEqual(at0.picker, 'The Treasure Coast (~15,000 decks)');
  assert.ok(at0.hud.includes('~12,000 decks'), at0.hud);
  await page.evaluate((slug) => { location.hash = slug + '?zoom=1'; }, SLUG);
  await page.waitForTimeout(500);
  const at1 = await page.evaluate(() => {
    const r = [...document.querySelectorAll('g.nebula-labels .region-label')];
    const n = document.querySelector('g.nebula-labels .nebula-label');
    const size = (el) => el.getBoundingClientRect().height;
    return { count: r.length, titles: r.map((x) => x.querySelector('title').textContent), smaller: r.every((x) => size(x) < size(n)),
      italic: r.every((x) => getComputedStyle(x).fontStyle === 'italic') };
  });
  assert.strictEqual(at1.count, 2);
  assert.deepStrictEqual(at1.titles.sort(), ['Black Vampires · ~830 decks', 'Gruul Cascade · ~1,200 decks']);
  assert.ok(at1.smaller && at1.italic, JSON.stringify(at1));
  await page.evaluate((slug) => { location.hash = slug + '?zoom=3'; }, SLUG);
  await page.waitForTimeout(500);
  assert.strictEqual(await page.$$eval('g.nebula-labels .region-label', (xs) => xs.length), 2, 'and closer in');
});

test('labels: names never sit under the top-right controls (Nebulas toggle, nebula picker)', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const out = await page.evaluate(async () => {
    const { placeLabels } = await import('/src/labels.js');
    const { controlBoxes } = await import('/src/nebulas.js');
    const r = placeLabels([{ x: 1180, y: 60, text: 'UNDER THE PICKER' }, { x: 600, y: 60, text: 'IN THE CLEAR' }], 11, 1280, 860, controlBoxes(1280, true));
    return { r, none: controlBoxes(1280, false), phone: controlBoxes(390, true) };
  });
  assert.strictEqual(out.r[0].crowded || out.r[0].dy !== 0, true, JSON.stringify(out.r[0]));
  assert.deepStrictEqual(out.r[1], { dy: 0, crowded: false });
  assert.deepStrictEqual(out.none, []);
  assert.strictEqual(out.phone[0].y1, 166, JSON.stringify(out.phone));  // phones: the picker sits lower (top 132 px)
});

test('nebulas v3: the haze replaces the glow (reined, tinted by colour, blurred) and an old reply still bakes', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const out = await page.evaluate(async (body) => {
    const m = await import('/src/nebulas.js');
    const json = m.reinReply(JSON.parse(body));
    const neb = json.nebulas, pts = neb.haze.pts;
    const far = pts.find((p) => p[3] === 'W');
    const rein = m.reiner(JSON.parse(body).nebulas.rein);
    const h = JSON.parse(body).nebulas.haze, raw = [h.x0 + 63.5 * h.dx, h.y0 + 63.5 * h.dy];
    const layer = m.bakeLayer({ nebulas: neb, stars: [] });
    const glowOnly = m.bakeLayer({ nebulas: { ...neb, haze: undefined }, stars: [] });
    // pixels: a red-green cell's tint is mostly red+green, a lone blue one blue; empty space transparent
    const px = m.hazePixels([[0.25, 0.5, 10, 'RG'], [0.75, 0.5, 10, 'U']], 0, 0, 1, 1, 64);
    const at = (x, y) => Array.from(px.data.slice((Math.floor((1 - y) * px.height) * px.width + Math.floor(x * px.width)) * 4).slice(0, 4));
    return { n: pts.length, cells: h.cells.length, far, want: rein(raw[0], raw[1]), regionLabel: neb.regions[0].label,
      regionWant: rein(...JSON.parse(body).nebulas.regions[0].label), layer: !!layer, glowOnly: !!glowOnly,
      // the layer's bounds come from the haze (incl. the reined outlier), not the glow's far point
      width: layer.x1 - layer.x0, glowWidth: glowOnly.x1 - glowOnly.x0,
      rg: at(0.25, 0.5), u: at(0.75, 0.5), empty: at(0.02, 0.02), tint: m.hazeTint('WUBRG'), none: m.hazeTint(''),
      est: [m.estText(1200), m.estText(15000), m.estText(null), m.estText(0)] };
  }, withNebulasV3());
  assert.strictEqual(out.n, out.cells);
  assert.deepStrictEqual(out.far.slice(0, 2), out.want);  // cell centres reined like every other coordinate
  assert.deepStrictEqual(out.regionLabel, out.regionWant);
  assert.ok(out.layer && out.glowOnly);
  assert.ok(out.width < out.glowWidth, JSON.stringify([out.width, out.glowWidth]));
  assert.ok(out.rg[0] > out.rg[2] && out.rg[1] > out.rg[2] && out.rg[3] > 200, 'RG: ' + out.rg);
  assert.ok(out.u[2] > out.u[0] && out.u[3] > 200, 'U: ' + out.u);
  assert.strictEqual(out.empty[3], 0);
  assert.strictEqual(out.tint.length, 3);
  assert.deepStrictEqual(out.none, [191, 191, 204]);
  assert.deepStrictEqual(out.est, ['~1,200 decks', '~15,000 decks', '', '']);
});

test('nebulas: the toggle (neighbourhood and closer only) hides them and brings the plain stars back, remembered', async (page) => {
  const body = withNebulas();
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=2`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.nebula-toggle', { timeout: 15000 });
  await page.click('.nebula-toggle');
  await page.waitForTimeout(300);
  const hidden = await page.evaluate(() => ({ layer: document.querySelectorAll('image.nebula-layer').length,
    stars: document.querySelectorAll('g.backdrop circle').length, stored: localStorage.getItem('deck-space-nebulas-hidden') }));
  assert.deepStrictEqual([hidden.layer, hidden.stored], [0, '1']);
  assert.ok(hidden.stars > 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.nebula-toggle', { timeout: 15000 });
  assert.strictEqual(await page.$eval('.nebula-toggle', (b) => b.getAttribute('aria-pressed')), 'false');
  // at the galaxy stop there's no toggle, and the nebulas show even though they're hidden close in
  await page.evaluate((slug) => { location.hash = slug + '?zoom=0'; }, SLUG);
  await page.waitForTimeout(500);
  assert.strictEqual(await page.$$eval('.nebula-toggle', (xs) => xs.length), 0);
  assert.strictEqual(await page.$$eval('image.nebula-layer', (xs) => xs.length), 1);
});

test('nebulas: the rein pulls far points in and leaves the core alone', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const out = await page.evaluate(async () => {
    const m = await import('/src/nebulas.js');
    const f = m.reiner({ cx: 0, cy: 0, r0: 1, cap: 2 });
    return { core: f(0.5, 0.5), far: f(100, 0), mid: f(1.5, 0), off: m.reiner(null)(3, 4) };
  });
  assert.deepStrictEqual(out.core, [0.5, 0.5]);
  assert.ok(out.far[0] <= 2 && out.far[0] > out.mid[0]); // never past the cap
  assert.deepStrictEqual(out.off, [3, 4]);
});

test('rein without nebulas: parameters from the backdrop pull an outlying island in (the server\'s rule)', async (page) => {
  // the app page, not /blank: nebulas.js imports lit-html through the page's import map
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  const out = await page.evaluate(async () => {
    const m = await import('/src/nebulas.js');
    // a 300-star core on a 10x10 grid around (5, 5), plus an island of 10 stars far away at (60, 5)
    const core = Array.from({ length: 300 }, (_, i) => ({ x: (i % 20) / 2, y: Math.floor(i / 20) / 1.5 }));
    const island = Array.from({ length: 10 }, (_, i) => ({ x: 60 + i / 10, y: 5 }));
    const json = { nodes: [{ id: 1, x: 5, y: 5 }, { id: 2, x: 60, y: 5 }], backdrop: core.concat(island), limit_coordinates: { min: { x: 0, y: 0 }, max: { x: 61, y: 10 } } };
    const p = m.reinParams(json.backdrop);
    const r = m.reinReply(json);
    return { p, few: m.reinParams(core.slice(0, 50)), r, untouched: m.reinReply({ nodes: [{ id: 1, x: 5, y: 5 }], backdrop: [] }) };
  });
  assert.ok(out.p && out.p.cap > out.p.r0, 'parameters from a big enough backdrop');
  assert.strictEqual(out.few, null, 'too few stars: no rein');
  const island = out.r.nodes.find((n) => n.id === 2);
  assert.ok(island.x < 60 && Math.hypot(island.x - out.p.cx, island.y - out.p.cy) <= out.p.cap + 1e-9, 'the island is pulled in, never past the cap');
  assert.strictEqual(island.raw_x, 60);  // the model's own coordinate is kept
  assert.strictEqual(out.r.limit_coordinates, undefined);  // the page fits what it draws
  assert.strictEqual(out.r.nebulas, undefined);
  assert.deepStrictEqual(out.untouched.nodes[0], { id: 1, x: 5, y: 5 });  // no backdrop: unchanged
});

test('zoom: a double-click outside the map does nothing (text stays selectable)', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=2`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.evaluate(() => { const p = document.createElement('p'); p.id = 'words'; p.textContent = 'some page text'; p.style.cssText = 'position:fixed;top:300px;left:20px;z-index:9;background:#fff'; document.body.appendChild(p); });
  await page.dblclick('#words');
  await page.waitForTimeout(300);
  assert.ok((await page.evaluate(() => location.hash)).includes('zoom=2'));
  assert.ok((await page.evaluate(() => String(window.getSelection()))).length > 0);  // the word got selected
});

test('zoom: double-click zooms in a level; a single click still flies at once', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=2`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.mouse.dblclick(500, 300);
  await page.waitForTimeout(300);
  assert.ok((await page.evaluate(() => location.hash)).includes('zoom=3'));
  const other = await page.$$eval('.deck', (ds) => ds.map((d) => d.dataset.slug).find((s) => s && !location.hash.includes(s)));
  await page.$eval('.deck[data-slug="' + other + '"]', (d) => d.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  await page.waitForTimeout(150);
  assert.ok((await page.evaluate(() => location.hash)).startsWith('#' + other));  // no double-tap wait
});

test('legend: inside the map area, clear of the page\'s ad column and sticky footer strips', async (page) => {
  await page.addInitScript(() => { window.deckSpaceInsetLeft = 324; window.deckSpaceInsetBottom = 90; });
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('details.legend');
  const box = await page.evaluate(() => {
    const leg = document.querySelector('details.legend'); leg.open = true;
    const b = leg.getBoundingClientRect(); return { left: b.left, bottom: innerHeight - b.bottom };
  });
  assert.ok(box.left >= 324, 'clear of the ad column: ' + box.left);  // bottom centre on desktop
  assert.strictEqual(Math.round(box.bottom), 90 + 12);  // above the sticky footer
});

// ---- free camera, clickable nebulas, label placement (2026-12-01) --------------------------------------------
const blank = async (page) => { if (page.url() === 'about:blank') await page.goto(`http://localhost:${server.address().port}/blank`); };

test('camera: zoomAround keeps the pointer still; clampCam keeps the centre over the map', async (page) => {
  await blank(page);
  const out = await page.evaluate(async () => {
    const { zoomAround, clampCam, CAM_MAX } = await import('/src/camera.js');
    const c = { x: 10, y: -20, s: 1.5 };
    const z = zoomAround(c, 2, 300, 200);
    const before = [(300 - c.x) / c.s, (200 - c.y) / c.s], after = [(300 - z.x) / z.s, (200 - z.y) / z.s];
    const box = { x0: 0, y0: 0, x1: 1000, y1: 600 };
    return { before, after, s: z.s, capped: zoomAround(c, 1e6, 0, 0).s === CAM_MAX,
      far: clampCam({ x: -99999, y: 99999, s: 1 }, box, 1000, 600), inside: clampCam({ x: 50, y: -40, s: 1 }, box, 1000, 600) };
  });
  assert.deepStrictEqual(out.after.map(Math.round), out.before.map(Math.round));
  assert.strictEqual(out.s, 3);
  assert.ok(out.capped);
  assert.deepStrictEqual(out.far, { x: -1000, y: 600, s: 1 });  // centre can go half a viewport past the edge, no further
  assert.deepStrictEqual(out.inside, { x: 50, y: -40, s: 1 });  // inside the bounds nothing changes
});

test('labels: overlapping names are nudged a line, then the smaller one hides; off-screen names never block', async (page) => {
  await blank(page);
  const out = await page.evaluate(async () => {
    const { placeLabels } = await import('/src/labels.js');
    const same = [0, 1, 2, 3].map(() => ({ x: 100, y: 100, text: 'THE ZOMBIE HORDE' }));
    return { same: placeLabels(same, 11, 800, 600),
      apart: placeLabels([{ x: 100, y: 100, text: 'A' }, { x: 500, y: 100, text: 'B' }], 11, 800, 600),
      off: placeLabels([{ x: -900, y: 100, text: 'GONE' }, { x: -900, y: 100, text: 'GONE TOO' }], 11, 800, 600) };
  });
  assert.deepStrictEqual(out.same.map((p) => p.crowded), [false, false, false, true]);
  assert.deepStrictEqual(out.same.slice(0, 3).map((p) => Math.round(p.dy)), [0, -18, 18]);
  assert.deepStrictEqual(out.apart.map((p) => [p.dy, p.crowded]), [[0, false], [0, false]]);
  assert.deepStrictEqual(out.off.map((p) => p.crowded), [false, false]);
});

const camOf = (page) => page.$eval('#space-camera', (g) => g.getAttribute('transform'));
const openNebulas = async (page, zoom = 0) => {
  const body = withNebulas();
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=${zoom}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.waitForTimeout(900);
};

test('camera: drag pans (no deck opens), the wheel zooms smoothly without changing the level, keys move, 0 goes home', async (page) => {
  await openNebulas(page, 3);
  assert.strictEqual(await camOf(page), 'translate(0 0) scale(1)');
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(560, 330, { steps: 6 });
  await page.waitForTimeout(150);  // a slow release: no glide
  await page.mouse.up();
  await page.waitForTimeout(200);
  const dragged = await camOf(page);
  assert.ok(/translate\(60 30\) scale\(1\)/.test(dragged), dragged);
  assert.ok((await page.evaluate(() => location.hash)).startsWith('#' + SLUG + '?zoom=3'));
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(200);
  const zoomed = await camOf(page);
  assert.ok(Number(/scale\(([\d.]+)\)/.exec(zoomed)[1]) > 1.2, zoomed);
  assert.ok((await page.evaluate(() => location.hash)).endsWith('zoom=3'));  // the level is untouched
  const t0 = await camOf(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  assert.notStrictEqual(await camOf(page), t0);
  await page.keyboard.press('0');
  await page.waitForTimeout(500);
  assert.strictEqual(await camOf(page), 'translate(0 0) scale(1)');
});

test('nebulas: a name is clickable (flies there, the card lists the nebula and its decks); the picker jumps too', async (page) => {
  await openNebulas(page, 0);
  const visible = await page.$$('g.nebula-labels text.nebula-label:not(.crowded)');
  assert.ok(visible.length >= 1);
  const name = await visible[0].evaluate((t) => t.firstChild.textContent.trim());
  await visible[0].click();
  await page.waitForTimeout(900);
  assert.notStrictEqual(await camOf(page), 'translate(0 0) scale(1)');  // flew
  const hud = await page.$eval('.hud', (h) => h.textContent);
  assert.ok(/Nebula/.test(hud) && hud.toUpperCase().includes(name), hud);
  assert.ok((await page.evaluate(() => location.hash)).startsWith('#' + SLUG));  // no deck opened
  const options = await page.$$eval('.nebula-picker option', (os) => os.length);
  assert.strictEqual(options, 8);  // a prompt + the 7 nebulas
  await page.selectOption('.nebula-picker select', '1');
  await page.waitForTimeout(900);
  assert.ok((await page.$eval('.hud', (h) => h.textContent)).includes('Hydra'));
  assert.ok((await page.evaluate(() => location.hash)).endsWith('&nebula=hydra'), 'the pick is in the hash');
  await page.goBack();
  await page.waitForTimeout(700);
  assert.ok(!(await page.evaluate(() => location.hash)).endsWith('nebula=hydra'), 'Back returns to the previous pick');
  await page.goForward();
  await page.waitForTimeout(700);
  assert.ok((await page.$eval('.hud', (h) => h.textContent)).includes('Hydra'), 'Forward picks it again');
  await page.click('button.recentre');
  await page.waitForTimeout(600);
  assert.strictEqual(await camOf(page), 'translate(0 0) scale(1)');
  assert.ok((await page.$eval('.hud', (h) => h.textContent)).includes('This deck is in'));
  assert.ok(!(await page.evaluate(() => location.hash)).includes('nebula='), 'recentre drops the pick');
});

test('nebulas: an unnamed nebula gets a faint dot; a tap shows its name, a tap on the name flies there (the user, option (b))', async (page) => {
  await openNebulas(page, 0);
  const counts = () => page.evaluate(() => ({
    crowded: document.querySelectorAll('g.nebula-labels text.nebula-label.crowded').length,
    dots: document.querySelectorAll('g.nebula-labels circle.nebula-dot').length,
    hits: document.querySelectorAll('g.nebula-labels circle.nebula-dot-hit').length,
  }));
  const before = await counts();
  assert.ok(before.crowded >= 1, 'the test galaxy crowds at least one name');
  assert.strictEqual(before.dots, before.crowded);  // one dot per unnamed nebula
  assert.strictEqual(before.hits, before.crowded);
  const n = await page.$eval('circle.nebula-dot-hit', (c) => c.dataset.nebulaDot);
  await page.dispatchEvent('circle.nebula-dot-hit', 'click');
  await page.waitForTimeout(300);
  const shown = await page.$eval(`text.nebula-label[data-nebula="${n}"]`, (t) => ({ crowded: t.classList.contains('crowded'), name: t.firstChild.textContent.trim() }));
  assert.strictEqual(shown.crowded, false, 'the tap shows the name');
  assert.strictEqual((await counts()).dots, before.dots - 1);  // its dot gives way to the name
  assert.strictEqual(await camOf(page), 'translate(0 0) scale(1)');  // showing a name doesn't fly
  await page.dispatchEvent(`text.nebula-label[data-nebula="${n}"]`, 'click');
  await page.waitForTimeout(900);
  assert.notStrictEqual(await camOf(page), 'translate(0 0) scale(1)');  // the name flies there, as before
  assert.ok((await page.$eval('.hud', (h) => h.textContent)).toUpperCase().includes(shown.name));
});

test('nebulas: a link with &nebula= opens on that nebula', async (page) => {
  const body = withNebulas();
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=1&nebula=the-treasure-coast`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.waitForTimeout(1000);
  assert.ok((await page.$eval('.hud', (h) => h.textContent)).includes('The Treasure Coast'));
  assert.notStrictEqual(await camOf(page), 'translate(0 0) scale(1)');
});

test('neighbours: their dots fade out at the nebula and galaxy levels (your deck stays) and back in closer', async (page) => {
  await openNebulas(page, 0);
  const op = () => page.$$eval('circle.deck', (cs) => cs.map((c) => [c.dataset.focused, getComputedStyle(c).opacity]));
  await page.waitForTimeout(700);
  const out = await op();
  assert.ok(out.filter(([f]) => f !== 'true').every(([, o]) => o === '0'), JSON.stringify(out.slice(0, 3)));
  assert.ok(out.some(([f, o]) => f === 'true' && o === '1'));
  await page.evaluate((slug) => { location.hash = slug + '?zoom=3'; }, SLUG);
  await page.waitForTimeout(900);
  assert.ok((await op()).every(([, o]) => o === '1'));
});

test('labels: an outlying small nebula outranks a crowded central one of similar size', async (page) => {
  await page.goto(`http://localhost:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
  const order = await page.evaluate(async () => {
    const { labelOrder } = await import('/src/nebulas.js');
    const n = (name, share, x, y) => ({ name, share, label: [x, y] });
    return labelOrder([n('Big', 0.3, 0, 0), n('Mid', 0.1, 1, 0), n('Central small', 0.05, 0.5, 0.5), n('Far island', 0.04, 20, 20)]).map((x) => x.name);
  });
  assert.deepStrictEqual(order, ['Big', 'Far island', 'Mid', 'Central small']);  // the island jumps ahead of bigger central ones
  const byGlow = await page.evaluate(async () => {
    const { labelOrder } = await import('/src/nebulas.js');
    const n = (k, name, share, x) => ({ n: k, name, share, label: [x, 0] });
    const glow = [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 0]];  // nebula 1 glows three times as strongly
    return labelOrder([n(0, 'Bigger share, faint', 0.3, 0), n(1, 'Bright', 0.1, 0.1), n(2, 'Dim', 0.05, 0.05)], glow).map((x) => x.name);
  });
  assert.strictEqual(byGlow[0], 'Bright');  // glow strength, not deck share, is the size weight
});

test('locator: a "you are here" pin over your deck at the galaxy and regional stops; clicking it returns to the neighbourhood', async (page) => {
  await openNebulas(page, 0);
  assert.strictEqual(await page.$$eval('g.locator', (xs) => xs.length), 1);
  const size = await page.$eval('g.locator path', (p) => p.getBoundingClientRect().height);
  assert.ok(size > 10 && size < 40, `pin ${size}px on screen`);
  await page.click('g.locator path', { force: true });  // the ring keeps pulsing, so it's never 'stable'
  await page.waitForTimeout(700);
  assert.ok((await page.evaluate(() => location.hash)).includes('zoom=2'));
  assert.strictEqual(await page.$$eval('g.locator', (xs) => xs.length), 0);  // in the neighbourhood the dots are back, no pin
});

test('badge: names the galaxy, and the nebula once one is picked; slugs match Django slugify', async (page) => {
  await openNebulas(page, 0);
  const before = await page.$eval('.galaxy-badge', (b) => b.textContent.replace(/\s+/g, ' ').trim());
  assert.strictEqual(before, 'Commander galaxy');
  await page.selectOption('.nebula-picker select', '1');
  await page.waitForTimeout(700);
  assert.ok((await page.$eval('.galaxy-badge', (b) => b.textContent)).includes('Hydra'));
  const slug = await page.evaluate(async () => (await import('/src/nebulas.js')).nebulaSlug({ name: "The Elf's Wood \u00c9clair" }));
  assert.strictEqual(slug, 'the-elfs-wood-eclair');
});

test('labels: no two visible nebula names overlap on screen', async (page) => {
  await openNebulas(page, 0);
  const boxes = await page.$$eval('g.nebula-labels text.nebula-label:not(.crowded)', (ts) => ts.map((t) => {
    const r = t.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom];
  }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    assert.ok(!(a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1), JSON.stringify([a, b]));
  }
});

test('legend: clear of the ad column even before the ad fills (no left inset yet), at common desktop widths', async (page) => {
  await page.addInitScript(() => { window.deckSpaceInsetBottom = 90; });   // no deckSpaceInsetLeft: the ad hasn't filled
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  for (const [w, h] of [[1024, 700], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('details.legend');
    const left = await page.evaluate(() => { const l = document.querySelector('details.legend'); l.open = true; return l.getBoundingClientRect().left; });
    assert.ok(left > 12 + 300 + 4, `${w}x${h}: legend at x=${left} would overlap the 300px ad column`);
  }
});

// ---- the Dec 3 URL merge: #deck=<slug>&zoom=…&nebula=… (and the legacy #<slug>?zoom=…), the universe stop ----------
const asMergedPage = (page, extra = {}) => page.addInitScript((extra) => {
  // index.html assigns window.django; add what the site's /mtg-deck-space/<format>/ page sets on top of it
  let v;
  Object.defineProperty(window, 'django', { configurable: true, get: () => v, set: (x) => { v = Object.assign(x, { hashStyle: 'deck' }, extra); } });
}, extra);

test('hash: parses both spellings and writes the page\'s own', async (page) => {
  await page.goto(`http://localhost:${server.address().port}/blank`);
  const out = await page.evaluate(async () => {
    const { parseHash, formatHash } = await import('/src/hash.js');
    const p = (h) => { const r = parseHash(h); return [r.slug, r.params.toString()]; };
    return {
      fresh: p('#deck=my-deck&zoom=1&nebula=the-void'), reordered: p('#zoom=1&deck=my-deck'), legacy: p('#my-deck?zoom=3&nebula=x'),
      bare: p('#my-deck'), empty: p(''), zoomOnly: p('#zoom=2'),
      newStyle: formatHash('my-deck', new URLSearchParams('zoom=2&nebula=x'), 'deck'),
      oldStyle: formatHash('my-deck', new URLSearchParams('zoom=2'), 'legacy'),
      noParams: formatHash('my-deck', null, 'deck'),
    };
  });
  assert.deepStrictEqual(out.fresh, ['my-deck', 'zoom=1&nebula=the-void']);
  assert.deepStrictEqual(out.reordered, ['my-deck', 'zoom=1']);
  assert.deepStrictEqual(out.legacy, ['my-deck', 'zoom=3&nebula=x']);
  assert.deepStrictEqual(out.bare, ['my-deck', '']);
  assert.deepStrictEqual(out.empty, ['', '']);
  assert.deepStrictEqual(out.zoomOnly, ['', 'zoom=2']);  // a view with no deck: the page's own deck fills in
  assert.strictEqual(out.newStyle, '#deck=my-deck&zoom=2&nebula=x');
  assert.strictEqual(out.oldStyle, '#my-deck?zoom=2');
  assert.strictEqual(out.noParams, '#deck=my-deck');
});

test('merged page: #deck= opens the deck, and zooming keeps the new spelling', async (page) => {
  await asMergedPage(page);
  const requested = [];
  await page.route('**/api/decks/**', (route) => { requested.push(new URL(route.request().url()).pathname); route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }); });
  await page.goto(`http://localhost:${server.address().port}/#deck=${SLUG}&zoom=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  assert.deepStrictEqual(requested, [`/api/decks/${SLUG}/space/`]);
  await page.click('.zoom-controls a.top');
  await page.waitForFunction(() => location.hash.includes('zoom=2'));
  assert.strictEqual(await page.evaluate(() => location.hash), `#deck=${SLUG}&zoom=2`);
});

test('merged page: an old link\'s hash (carried by the 301) still opens its deck and view', async (page) => {
  await asMergedPage(page);
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=3`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.click('.zoom-controls a.bottom');
  await page.waitForFunction(() => location.hash.includes('zoom=2'));
  assert.strictEqual(await page.evaluate(() => location.hash), `#deck=${SLUG}&zoom=2`);
});

test('universe stop: zooming out of the galaxy opens the universe page, only when the site gives one', async (page) => {
  await asMergedPage(page, { universeUrl: '/blank?universe' });
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#deck=${SLUG}&zoom=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  assert.strictEqual(await page.$eval('.zoom-controls a.bottom', (a) => a.dataset.universe), '');  // not at the galaxy yet
  await page.click('.zoom-controls a.bottom');
  await page.waitForFunction(() => location.hash.includes('zoom=0'));
  assert.strictEqual(await page.$eval('.zoom-controls a.bottom', (a) => a.title), 'Zoom out to the universe');
  await Promise.all([page.waitForURL('**/blank?universe'), page.click('.zoom-controls a.bottom')]);
});

test('universe stop: without a universe page, zoom-out simply stops at the galaxy', async (page) => {
  await page.route('**/api/decks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE }));
  await page.goto(`http://localhost:${server.address().port}/#${SLUG}?zoom=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.deck', { timeout: 15000 });
  await page.click('.zoom-controls a.bottom');
  await page.waitForTimeout(300);
  assert.strictEqual(await page.evaluate(() => location.hash), `#${SLUG}?zoom=0`);
});

// ---- runner ----------------------------------------------------------------------------------
(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  const browser = await chromium.launch();
  let failed = 0;
  for (const { name, fn } of tests) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 640 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await fn(page);
      assert.deepStrictEqual(errors, [], 'page errors');
      console.log('ok   ' + name);
    } catch (e) {
      failed++;
      console.log('FAIL ' + name + '\n     ' + String(e.stack || e).split('\n').slice(0, 6).join('\n     '));
    }
    await page.close();
  }
  await browser.close();
  server.close();
  console.log(`${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
