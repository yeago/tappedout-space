import {
  html,
  svg,
  css,
  scaleLinear,
  repeat,
  useMemo,
  useCallback,
  useReducer,
  useState,
  useEffect,
  Spring
} from "./packages.js";
import { Deck } from "./deck.js";
import { useSpring, useSpring2 } from "./use-spring.js";
import { useSprings } from "./use-springs.js";
import { useComposeActiveState } from "./use-compose-active-state.js";
import { Gradients } from "./gradients.js";
import { MANA, BLACK_EDGE } from "./palette.js";
import { Backdrop } from "./backdrop.js";
import { bakeLayer, NebulaLayer, NebulaLabels, nebulaAt, cloudOpacity } from "./nebulas.js";
import { currentHash, setHash } from "./hash.js";
import { attachCamera, camera, cameraFrame, camTransform, flyTo, home, justDragged } from "./camera.js";
import { panFor, zoomScaleFor, deckRadiusFor, VIEW_SPRING, viewAt } from "./pan.js";

// Pan and zoom as ONE transition driven by one critically damped progress spring (0 -> 1), drawn by viewAt (pan.js).
// A new target mid-flight starts the next transition from wherever the view is now, so nothing jumps.
const useViewTransition = (target, cx, cy, panK) => {
  const progress = useSpring2({ ...VIEW_SPRING, fromValue: 1, toValue: 1 });
  const ends = useMemo(() => ({ from: target, to: target }), []);
  const springs = useMemo(() => [progress], [progress]);
  const [p] = useSprings(springs);
  useEffect(() => {
    const t = ends.to;
    if (t.x === target.x && t.y === target.y && t.k === target.k) return;
    ends.from = viewAt(ends.from, ends.to, progress.currentValue, cx, cy, panK);
    ends.to = target;
    progress.updateConfig({ fromValue: 0, toValue: 1, initialVelocity: 0 });
    progress.start();
  }, [target.x, target.y, target.k]);
  return viewAt(ends.from, ends.to, p, cx, cy, panK);
};


// "You are here" (the user: "on the galaxy view if there is a subject deck it should still have a locator icon"): at the
// galaxy and regional stops, where the neighbours' dots are gone, a pin over your deck with a pulsing ring, a constant
// size on screen (`px` is one screen pixel in map units), drawn above the stars, glow and names. Click: back to your
// neighbourhood.
const Locator = ({ x, y, px }) => svg`
  <g class="locator" style="cursor:pointer">
    <title>You are here: back to your neighbourhood</title>
    <circle cx="${x}" cy="${y}" r="${14 * px}" fill="none" stroke="#fff6c8" stroke-width="${2 * px}">
      <animate attributeName="r" values="${10 * px};${22 * px};${10 * px}" dur="2.4s" repeatCount="indefinite"/>
      <animate attributeName="stroke-opacity" values=".9;.15;.9" dur="2.4s" repeatCount="indefinite"/>
    </circle>
    <path d="M ${x} ${y - 4 * px} l ${-7 * px} ${-14 * px} a ${8 * px} ${8 * px} 0 1 1 ${14 * px} 0 z"
      fill="#fff6c8" stroke="rgba(7,6,26,.8)" stroke-width="${1.5 * px}"/>
    <circle cx="${x}" cy="${y - 20 * px}" r="${3 * px}" fill="rgba(7,6,26,.85)"/>
    <circle cx="${x}" cy="${y}" r="${24 * px}" fill="transparent"/>
  </g>`;

// The API leaves out limit_coordinates when the recommender couldn't send them (slow, or
// resting after a timeout); fall back to the bounds of the decks we did get.
const spaceLimits = (limits, xValues, yValues) => {
  if (limits && limits.min_coordinates && limits.max_coordinates) {
    return { min: limits.min_coordinates, max: limits.max_coordinates };
  }
  if (!xValues.length) return { min: { x: 0, y: 0 }, max: { x: 1, y: 1 } };
  return {
    min: { x: Math.min(...xValues), y: Math.min(...yValues) },
    max: { x: Math.max(...xValues), y: Math.max(...yValues) },
  };
};

export const Svg = ({ bySlug, data, width, height, insetLeft = 0, focused, focus, unfocus, zoomLevel, nebulasHidden = false,
  picked = null, pickNebula = () => {} }) => {
  const [, rerender] = useState(0);
  const viewBox = `0 0 ${width} ${height}`;
  const decks = data.nodes;
  const {
    value: highlighted,
    on: highlight,
    off: unhighlight
  } = useComposeActiveState("HIGHLIGHT");
  const { xValues, yValues, xScale, yScale } = useMemo(() => {
    const xValues = decks.map(({ x }) => x);
    const yValues = decks.map(({ y }) => y);
    // With nebulas the reined galaxy is fitted from everything drawn (decks, stars, glow points).
    const extraX = (data.backdrop || []).map((s) => s.x).concat(((data.nebulas || {}).glow || []).map((g) => g[0]));
    const extraY = (data.backdrop || []).map((s) => s.y).concat(((data.nebulas || {}).glow || []).map((g) => g[1]));
    const { min, max } = spaceLimits(data.limit_coordinates, xValues.concat(extraX), yValues.concat(extraY));
    const xScale = scaleLinear()
      .domain([min.x, max.x])
      //.domain([0, 13.524832725524902])
      .range([0, width]);
    const yScale = scaleLinear()
      .domain([min.y, max.y])
      //.domain([-0.23971568048000336, 4.435561180114746])
      .range([height, 0]);
    return { xValues, yValues, xScale, yScale };
  }, [decks, width, height]);
  const reorderedDecks = useMemo(() => {
    if (highlighted || focused) {
      const hDeck = bySlug[highlighted];
      const zDeck = bySlug[focused];
      const reordered = decks.slice();
      if (highlighted) {
        reordered.splice(reordered.indexOf(hDeck), 1);
        reordered.push(hDeck);
      }
      if (focused) {
        reordered.splice(reordered.indexOf(zDeck), 1);
        reordered.push(zDeck);
      }
      return reordered;
    } else {
      return decks;
    }
  }, [decks, highlighted, focused, bySlug]);
  const mouseover = useCallback(
    e => {
      const slug = e.target.dataset.slug;
      if (slug) highlight(slug);
    },
    [highlight]
  );
  const mouseout = useCallback(
    e => {
      const slug = e.target.dataset.slug;
      if (slug) unhighlight(slug);
    },
    [unhighlight]
  );
  const [revealed, setRevealed] = useState(null);  // the unnamed nebula whose name a tap on its dot is showing
  useEffect(() => { setRevealed(null); }, [data.nebulas]);  // nebula numbers are per dataset (Tess, #38)
  const click = useCallback(
    e => {
      e.preventDefault();
      if (justDragged()) return;  // the end of a drag or pinch, not a click
      const slug = e.target.dataset.slug;
      // The "you are here" locator: back to your neighbourhood.
      if (e.target.closest && e.target.closest('.locator')) {
        const { params } = currentHash();
        params.set('zoom', '2');
        params.delete('nebula');
        setHash(focused || '', params);
        return;
      }
      // A tap on an unnamed nebula's dot shows its name (nebulas.js NEBULA_DOT_PX); any other tap hides it again.
      const dot = e.target.dataset && e.target.dataset.nebulaDot;
      if (dot !== undefined) { setRevealed(Number(dot)); return; }
      if (revealed !== null) setRevealed(null);
      const n = e.target.dataset && e.target.dataset.nebula;
      if (n !== undefined && data.nebulas) {
        return pickNebula((data.nebulas.nebulas || []).find((x) => String(x.n) === n) || null);
      }
      // A click on a nebula's glow (not on a deck), while the clouds are showing, picks that nebula.
      if (!slug && data.nebulas && !nebulasHidden && cloudOpacity(zoomLevel) >= 0.3 && toMap.current) {
        const [mx, my] = toMap.current(e);
        const hit = nebulaAt({ nebulas: data.nebulas.nebulas, glow: data.nebulas.glow }, mx, my);
        if (hit) return pickNebula(hit);
      }
      const { params } = currentHash();
      params.delete('nebula');  // opening a deck leaves the picked nebula
      if (slug) setHash(slug, params);
      //if (slug) focus(slug);
    },
    [focus, unfocus, focused, data, nebulasHidden, zoomLevel, pickNebula, revealed]
  );
  const toMap = useMemo(() => ({ current: null }), []);
  const nextPan = panFor({ focusedDeck: focused && bySlug[focused], zoomLevel, xValues, yValues, xScale, yScale, width, height });
  const nextZoom = zoomScaleFor({ zoomLevel, xValues, yValues, xScale, yScale, width, height, k: nextPan[2] });

  // r = 1 is equal to 1px while completely focused out, when the coordinate space is entirely in view.
  // When zoom 1 has to fit a widely spread neighbourhood, decks would shrink below a pixel: keep each
  // at least MIN_DOT_PX across on screen (no change at the usual zoom levels, where they're far larger).
  const r = deckRadiusFor({ k: nextPan[2], zoom: nextZoom });
  const diameter = r * 2;

  const target = useMemo(() => ({ x: nextPan[0], y: nextPan[1], k: nextZoom }), [nextPan[0], nextPan[1], nextZoom]);
  const view = useViewTransition(target, width / 2, height / 2, nextPan[2]);

  // The clouds and the galaxy's stars, baked once per reply into an image in map coordinates (see nebulas.js).
  const layer = useMemo(() => bakeLayer({ nebulas: data.nebulas, stars: data.backdrop }), [data.nebulas, data.backdrop]);
  const panK = nextPan[2];
  const transform = `translate(${view.x}, ${view.y}) scale(${panK})`;
  const transformScale = `scale(${view.k})`;
  const circumference = 2 * Math.PI * r;

  // The free camera (camera.js) sits outside the level view: pre-camera screen px of a drawn map point, and back.
  const cx = width / 2, cy = height / 2;
  const pre = (X, Y) => [cx + view.k * (view.x + panK * X - cx), cy + view.k * (view.y + panK * Y - cy)];
  const cam = camera();
  // Zoomed out to the nebulas or the galaxy, the neighbourhood's dots are just an odd oval (the user: "hide the
  // neighbor space dots on deck nebula view"): fade them out (your own deck stays) and back in closer.
  // Galaxy: no dots. Regional: the dots start to come in (faint) around your deck, which stays a planet. Closer: all.
  const hideNeighbours = zoomLevel < 1 || cam.s < 0.6;
  const faintNeighbours = !hideNeighbours && zoomLevel < 2;
  const planet = zoomLevel < 2 || cam.s < 0.6;
  const toScreen = (X, Y) => { const [px, py] = pre(X, Y); return [cam.x + cam.s * px, cam.y + cam.s * py]; };
  toMap.current = (e) => {
    const el = e.currentTarget || e.target.closest("svg");
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left - cam.x) / cam.s, py = (e.clientY - r.top - cam.y) / cam.s;
    return [xScale.invert(((px - cx) / view.k + cx - view.x) / panK), yScale.invert(((py - cy) / view.k + cy - view.y) / panK)];
  };
  const [bx0, by0] = pre(0, 0), [bx1, by1] = pre(width, height);
  cameraFrame({ box: { x0: bx0, y0: by0, x1: bx1, y1: by1 }, width, height, onSettle: () => rerender((t) => t + 1) });
  useEffect(() => {
    const el = document.querySelector("svg.space-map");
    if (!el) return undefined;
    cameraFrame({ el: el.querySelector("#space-camera") });
    return attachCamera(el);
  }, []);
  useEffect(() => { home(); }, [focused, zoomLevel]);  // a new deck or level: back to the level's own view
  useEffect(() => {
    if (!picked || !picked.nebula) return;
    const [px, py] = pre(xScale(picked.nebula.label[0]), yScale(picked.nebula.label[1]));
    flyTo(px, py, zoomLevel < 1 ? 2.5 : zoomLevel < 2 ? 1.6 : 1);
  }, [picked]);
  return html`
    <svg
      tabindex="0"
      aria-label="Deck Space map: drag to move, scroll or pinch to zoom, arrow keys or WASD to move, + and - to zoom, 0 to recentre"
      viewBox="${viewBox}"
      xmlns="http://www.w3.org/2000/svg"
      style="display: block; width: ${width}px; height: ${height}px; margin-left: ${insetLeft}px; overflow: hidden; touch-action: none"
      class="space-map${hideNeighbours ? " neighbours-hidden" : faintNeighbours ? " neighbours-faint" : ""} ${css`
        &.dragging, &.dragging .deck { cursor: grabbing; }
        .deck { transition: opacity .5s ease; }
        &.neighbours-hidden .deck:not([data-focused="true"]) { opacity: 0; pointer-events: none; }
        &.neighbours-faint .deck:not([data-focused="true"]) { opacity: .35; }
        --circumference: ${circumference};
        --r: ${r}px;

        .slice {
          --stroke-width: ${r / 4};
          stroke-width: var(--stroke-width);
          r: var(--r);
          fill: transparent;
        }

        .deck {
          --stroke-width: ${r / 4};
          cursor: pointer;
          xfill: transparent;
          xstroke: #ccc;
          --r-scale: 1;
          r: calc(var(--r) * var(--r-scale));
          transition-duration: 0.15s;
          transition-property: stroke-width;
          transition-timing-function: ease-in-out;
          stroke-width: 0;

          /* Black's edge, as on the site's pies and charts: a black planet never melts into the sky. Mono-black gets
             the full edge; a multicolour deck with black only a faint one, so a Golgari or Dimir neighbourhood doesn't
             fill with rings that compete with the white highlight (Penny's review). */
          &[data-black="mono"] {
            stroke: ${BLACK_EDGE};
            stroke-width: calc(var(--r) / 12);
          }
          &[data-black="multi"] {
            stroke: rgba(220, 220, 220, .4);
            stroke-width: calc(var(--r) / 16);
          }

          &[data-highlighted="true"] {
            stroke: white;
            stroke-width: calc(var(--r) / 7);
          }

          &[data-focused="true"], &:active {
            stroke: white;
            stroke-width: calc(var(--r) / 5);
          }

          &[data-votes-size="small"] {
            --r-scale: 0.6;
          }

          &[data-votes-size="medium"] {
            --r-scale: 0.8;
          }

          &[data-votes-size="large"] {
            --r-scale: 1;
          }
        }
        .focus-halo {
          pointer-events: none;
        }
        .focus-ring {
          pointer-events: none;
          fill: none;
          stroke: #e4e0ff;
          stroke-width: calc(var(--r) / 8);
          transform-box: fill-box;
          transform-origin: center;
          animation: focus-pulse 2.6s ease-in-out infinite;
        }
        @keyframes focus-pulse {
          0%, 100% { opacity: .85; transform: scale(1); }
          50% { opacity: .3; transform: scale(1.5); }
        }
        @media (prefers-reduced-motion: reduce) {
          .focus-ring { animation: none; }
        }
        .view {
          will-change: transform;
          xtransition: transform 0.7s ease-in-out;
        }

        .stop-B {
          stop-color: ${MANA.B};
        }
        .stop-U {
          stop-color: ${MANA.U};
        }
        .stop-R {
          stop-color: ${MANA.R};
        }
        .stop-G {
          stop-color: ${MANA.G};
        }
        .stop-W {
          stop-color: ${MANA.W};
        }
      `}"
      @mouseover=${mouseover}
      @mouseout=${mouseout}
      @click=${click}
    >
      <defs>${Gradients(decks)}<radialGradient id="focus_halo"><stop offset="0" stop-color="#a096ff" stop-opacity=".55"/><stop offset="1" stop-color="#a096ff" stop-opacity="0"/></radialGradient></defs>
      <g id="space-camera" transform="${camTransform(cam)}">
      <g id="view-scale" transform="${transformScale}" transform-origin="center" class="view">
      <g id="view" transform="${transform}" class="view">
        ${NebulaLayer({ layer, xScale, yScale, zoomLevel, hidden: nebulasHidden })}
        ${layer && (layer.stars_only || !nebulasHidden) ? "" : Backdrop({ stars: data.backdrop, xScale, yScale, onScreen: nextPan[2] * nextZoom, zoomLevel })}
        ${NebulaLabels({ nebulas: data.nebulas, xScale, yScale, zoomLevel, scale: panK * view.k * cam.s, camScale: cam.s,
          toScreen, width, height, picked: picked && picked.nebula, hidden: nebulasHidden, revealed })}
        ${repeat(
          reorderedDecks,
          deck => deck.slug,
          deck => {
            return Deck({
              deck,
              cx: xScale(deck.x),
              cy: yScale(deck.y),
              // zoomed out, your own deck is a "planet": at least 7 px across on screen, with its ring and halo
              r: planet && deck.slug === focused ? Math.max(r * 2.5, 7 / Math.max(panK * view.k * cam.s, 1e-6)) : r,
              highlighted: deck.slug === highlighted,
              focused: deck.slug === focused,
              circumference
            });
          }
        )}
        ${planet && focused && bySlug[focused] ? Locator({ x: xScale(bySlug[focused].x), y: yScale(bySlug[focused].y),
          px: 1 / Math.max(panK * view.k * cam.s, 1e-6) }) : ""}
      </g>
      </g>
      </g>
    </svg>
  `;
};
