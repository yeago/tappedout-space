import { html, css } from "./packages.js";
import { GALAXY } from "./backdrop.js";

// What the galaxy's star colours mean (all 32 colour identities), as a small collapsed panel in the corner while the
// stars are visible (zoomed out). Mana letters in WUBRG order; C is colourless; gold is five-colour only.
const NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colourless", WUBRG: "All five" };

// insetLeft / insetBottom: the strips the page keeps for its ads (use-viewport.js: the left ad column once an ad has
// filled, the sticky footer). The legend sits inside the map's own area, so it never covers an ad or hides under one.
export const Legend = ({ zoomLevel, insetLeft = 0, insetBottom = 0 }) => {
  if (zoomLevel > 1) return "";  // galaxy and regional
  const entries = Object.entries(GALAXY);
  return html`
    <details
      style="left:${12 + insetLeft}px;bottom:${12 + insetBottom}px;max-width:min(360px, calc(100vw - ${90 + insetLeft}px))"
      class="legend ${css`
        position: absolute;
        z-index: 1;
        /* Desktop (>= 992 px, the only width with tappedout's left ad column): bottom centre, away from the ad column,
           whether or not the ad has filled yet (the page reports its left inset only after a fill, so the legend must
           not depend on it). Phones keep bottom-left: no left ad there, and the zoom controls sit bottom-right. */
        @media (min-width: 992px) { left: 50% !important; transform: translateX(-50%); }
        padding: 6px 10px;
        border-radius: 10px;
        background: rgba(12, 14, 30, .84);
        border: 1px solid #3a3f78;
        color: #e8e9f2;
        font: 12px/1.3 "Helvetica Neue", Helvetica, Arial, sans-serif;
        summary { cursor: pointer; }
        ul { list-style: none; margin: 6px 0 2px; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px 10px; }
        li { white-space: nowrap; font-family: Menlo, Consolas, monospace; }
        i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
      `}"
    >
      <summary>Star colours: deck colour identity</summary>
      <ul>
        ${entries.map(([id, colour]) => html`<li title="${NAMES[id] || id}"><i style="background:${colour}"></i>${id}</li>`)}
      </ul>
    </details>
  `;
};
