import {
  html,
  svg,
  useReducer,
  virtual,
  useCallback,
  useEffect,
  useMemo,
  css,
  useState,
} from "./packages.js";
import { nebulaAt, nebulasHidden, setNebulasHidden, NebulaToggle, NebulaPicker, decksInNebula, nebulaSlug } from "./nebulas.js";
import { home } from "./camera.js";
import { defaultSlug } from "./fetch-deck.js";
import { useViewport } from "./use-viewport.js";
import { Svg } from "./svg.js";
import { Hud } from "./hud.js";
import { useComposeActiveState } from "./use-compose-active-state.js";
import { useLocationHash, useLocationHashQueryParams } from "./use-location-hash.js";
import { useSpace } from "./use-space.js";
import { useZoomLevels } from "./use-zoom-levels.js";
import { ZoomControls } from "./zoom-controls.js";
import { Legend } from "./legend.js";
import { Status } from "./status.js";

// Which galaxy you're in (the user: "there is no visual cue what galaxy you're looking at"): "Commander galaxy", or
// "Commander · Vampire Court" once a nebula is picked or you're in close on a deck that sits in one. The map is always
// dark, so the badge is too; top centre on wide screens, under the nebula controls on phones.
const badgeStyle = css`
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 1; max-width: calc(100% - 520px);
  padding: 5px 12px; border-radius: 14px; background: rgba(12, 10, 36, .82); border: 1px solid rgba(160, 150, 255, .4);
  color: #eceeff; font: 600 13px/1.3 Helvetica Neue, Arial, sans-serif; letter-spacing: .03em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none;
  @media (max-width: 900px) { left: auto; right: 12px; transform: none; top: 92px; max-width: 60vw; font-size: 12px; }
`;
const GalaxyBadge = ({ format, nebula }) => !format && !nebula ? "" : html`
  <div class="galaxy-badge ${badgeStyle}" role="status">${format ? html`${format}${nebula ? "" : " galaxy"}` : ""}${
    format && nebula ? html` &middot; ` : ""}${nebula ? nebula.name : ""}</div>`;

const recentreStyle = css`
  position: fixed; right: 12px; bottom: 260px; z-index: 1; padding: 6px 10px; border-radius: 14px; cursor: pointer;
  background: rgba(12, 10, 36, .8); color: #eceeff; border: 1px solid rgba(160, 150, 255, .45); font-size: 12px;
  &:hover, &:focus { background: rgba(40, 34, 96, .9); }
`;

const styles = css`
  position: relative;
  color: white;
  font-family: sans-serif;
  height: 100%;
  /* clip, not hidden: a hidden box can still be scrolled (a focus, a find-in-page, a sideways swipe), which slid
     the info card and the page's ad off the window's left edge. */
  overflow: hidden;
  overflow: clip;
  width: 100%;
`;

const EMPTY_ARRAY = [];
const bySlugForNebula = (json, slug) => (json && slug ? (json.nodes || []).find((d) => d.slug === slug) : null);

export const App = virtual(() => {
  const state = useSpace();
  const slug = state.lastLoadingSlug;
  const json = state.lastLoadedSlug && state.bySlug[state.lastLoadedSlug].json;
  const { width, height, insetLeft } = useViewport();
  const { value: focused, on: focus, reset: unfocus } = useComposeActiveState(
    "FOCUS",
    slug
  );
  const zoomLevel = useZoomLevels();
  const [hiddenChoice, setHiddenNebulas] = useState(nebulasHidden());
  // The toggle only matters close in, over the dots (the user: at galaxy view it "doesn't really do anything but turn it
  // all into ugly dots"): at the galaxy and regional stops the nebulas always show and the toggle is gone.
  const hiddenNebulas = hiddenChoice && zoomLevel >= 2;
  // which nebula the focused deck is in, on the model's raw coordinates (as the deck page's card); memoised
  const focusedDeck = bySlugForNebula(json, focused);
  const focusedNebula = useMemo(
    () => (json && json.nebulas && focusedDeck && !hiddenNebulas
      ? nebulaAt(json.nebulas, focusedDeck.raw_x ?? focusedDeck.x, focusedDeck.raw_y ?? focusedDeck.y) : null),
    [json, focusedDeck, hiddenNebulas]
  );
  // A nebula picked by its name, its glow or the picker: the map flies there and the card lists its decks. The pick
  // lives in the hash (&nebula=<name>, the user's choice 2026-12-01), so it gets a history entry (Back returns to the
  // previous view) and a shared link opens on it. Opening a deck drops it (svg.js).
  const { queryParams, updateQueryParams } = useLocationHashQueryParams();
  const nebulaParam = queryParams.get("nebula");
  const picked = useMemo(() => {
    const list = (json && json.nebulas && json.nebulas.nebulas) || [];
    const nebula = nebulaParam ? list.find((n) => nebulaSlug(n) === nebulaParam) : null;
    return nebula ? { nebula } : null;
  }, [json, nebulaParam]);
  const pickNebula = useCallback((nebula) => updateQueryParams({ nebula: nebula ? nebulaSlug(nebula) : null }), [updateQueryParams]);
  const recentre = useCallback(() => {
    home();
    const params = new URLSearchParams(window.location.hash.split("?")[1] || "");
    params.delete("nebula");
    const rest = params.toString();
    const slugNow = defaultSlug && focused !== defaultSlug ? defaultSlug : (window.location.hash.slice(1).split("?")[0] || defaultSlug);
    window.location.hash = slugNow + (rest ? "?" + rest : "");
  }, [focused]);
  const toggleNebulas = useCallback(() => {
    setHiddenNebulas((h) => { setNebulasHidden(!h); return !h; });
  }, []);

  useEffect(() => {
    focus(slug);
  }, [focus, slug]);

  const decks = json && json.nodes || EMPTY_ARRAY;

  const decksWithClusters = useMemo(() => {
    return decks.filter((deck) => deck.cluster);
  }, [decks]);

  const bySlug = useMemo(
    () =>
      decksWithClusters.reduce((bySlug, deck) => {
        bySlug[deck.slug] = deck;
        return bySlug;
      }, {}),
    [decksWithClusters]
  );
  const dataWithClusters = { ...json, nodes: decksWithClusters };
  return html`
    <div
      style="
        --viewport-width: ${width};
        --viewport-height: ${height};
      "
      class="${styles}"
    >
      ${Hud({
        width,
        height,
        bySlug,
        focused,
        loading: state.loading,
        error: state.error,
        zoomLevel,
        nebula: (picked && picked.nebula) || focusedNebula,
        nebulaPicked: Boolean(picked),
        nebulaDecks: picked ? decksInNebula(json && json.nebulas, json && json.nodes, picked.nebula) : null
      })}
      ${ZoomControls()}
      ${GalaxyBadge({ format: window.django && window.django.formatName,
        nebula: (picked && picked.nebula) || (zoomLevel >= 2 ? focusedNebula : null) })}
      <button type="button" class="recentre ${recentreStyle}" @click=${recentre} title="Back to my deck (0)">◎ My deck</button>
      ${json && json.nebulas && !hiddenNebulas ? NebulaPicker({ nebulas: json.nebulas, picked: picked && picked.nebula, pick: pickNebula }) : ""}
      ${zoomLevel >= 2 && json && json.nebulas && (json.nebulas.nebulas || []).length ? NebulaToggle({ hidden: hiddenNebulas, toggle: toggleNebulas }) : ""}
      ${Legend({ zoomLevel, insetLeft, insetBottom: window.innerHeight - height })}
      ${Status({
        loading: state.loading,
        error: state.error,
        retry: state.retry,
        hasMap: Boolean(state.lastLoadedSlug)
      })}
      ${state.lastLoadedSlug
        ? Svg({
            width,
            height,
            insetLeft,
            data: dataWithClusters,
            focused,
            focus,
            unfocus,
            bySlug,
            zoomLevel,
            nebulasHidden: hiddenNebulas,
            picked,
            pickNebula
          })
        : ""}
    </div>
  `;
});
