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
import { bakeLayer, NebulaLayer, NebulaLabels } from "./nebulas.js";
import { panFor, zoomScaleFor, deckRadiusFor } from "./pan.js";

const useZoomSpring = (ik) => {
  const k = useSpring2({ fromValue: ik, toValue: ik, stiffness: 150, damping: 50, mass: 3 });
  const update = useCallback((_k) => {
    k.updateConfig({ toValue: _k });
    k.start();
  }, [k]);
  const springs = useMemo(() => [k], [k]);
  const [currentKValue] = useSprings(springs);
  return { update, k: currentKValue };
};

const usePanSpring = (ix, iy) => {
  const x = useSpring2({ fromValue: ix, toValue: ix, stiffness: 100, damping: 50, mass: 10 });
  const y = useSpring2({ fromValue: iy, toValue: iy, stiffness: 100, damping: 50, mass: 10 });
  const update = useCallback((_x, _y, _k) => {
    x.updateConfig({ toValue: _x });
    y.updateConfig({ toValue: _y });
    x.start();
    y.start();
  }, [x, y]);
  const springs = useMemo(() => { return [x, y]; }, [x, y]);
  const syncedValues = useSprings(springs);
  return { update, syncedValues };
};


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

export const Svg = ({ bySlug, data, width, height, insetLeft = 0, focused, focus, unfocus, zoomLevel, nebulasHidden = false }) => {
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
  const click = useCallback(
    e => {
      e.preventDefault();
      const slug = e.target.dataset.slug;
      const params = window.location.hash.split('?')[1];
      if (slug) window.location.hash = slug + (params ? '?' + params : '');
      //if (slug) focus(slug);
    },
    [focus, unfocus]
  );
  const nextPan = panFor({ focusedDeck: focused && bySlug[focused], zoomLevel, xValues, yValues, xScale, yScale, width, height });
  const nextZoom = zoomScaleFor({ zoomLevel, xValues, yValues, xScale, yScale, width, height, k: nextPan[2] });

  // r = 1 is equal to 1px while completely focused out, when the coordinate space is entirely in view.
  // When zoom 1 has to fit a widely spread neighbourhood, decks would shrink below a pixel: keep each
  // at least MIN_DOT_PX across on screen (no change at the usual zoom levels, where they're far larger).
  const r = deckRadiusFor({ k: nextPan[2], zoom: nextZoom });
  const diameter = r * 2;

  const { syncedValues, update: updatePanSpring } = usePanSpring(
    ...nextPan
  );
  const { k, update: updateZoomSpring } = useZoomSpring(nextZoom);

  useEffect(() => {
    updatePanSpring(...nextPan);
  }, [...nextPan]);

  useEffect(() => {
    updateZoomSpring(nextZoom);
  }, [nextZoom]);

  // The clouds and the galaxy's stars, baked once per reply into an image in map coordinates (see nebulas.js).
  const layer = useMemo(() => bakeLayer({ nebulas: data.nebulas, stars: data.backdrop }), [data.nebulas, data.backdrop]);
  const panK = nextPan[2];
  const [translateX, translateY] = syncedValues;
  const transform = `translate(${translateX}, ${translateY}) scale(${panK})`;
  const transformScale = `scale(${k})`;
  const circumference = 2 * Math.PI * r;
  return html`
    <svg
      viewBox="${viewBox}"
      xmlns="http://www.w3.org/2000/svg"
      style="display: block; width: ${width}px; height: ${height}px; margin-left: ${insetLeft}px; overflow: visible"
      class="${css`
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
      <g id="view-scale" transform="${transformScale}" transform-origin="center" class="view">
      <g id="view" transform="${transform}" class="view">
        ${NebulaLayer({ layer, xScale, yScale, zoomLevel, hidden: nebulasHidden })}
        ${layer && !nebulasHidden ? "" : Backdrop({ stars: data.backdrop, xScale, yScale, onScreen: nextPan[2] * nextZoom, zoomLevel })}
        ${NebulaLabels({ nebulas: data.nebulas, xScale, yScale, zoomLevel, scale: panK * k, hidden: nebulasHidden })}
        ${repeat(
          reorderedDecks,
          deck => deck.slug,
          deck => {
            return Deck({
              deck,
              cx: xScale(deck.x),
              cy: yScale(deck.y),
              r,
              highlighted: deck.slug === highlighted,
              focused: deck.slug === focused,
              circumference
            });
          }
        )}
      </g>
      </g>
    </svg>
  `;
};
