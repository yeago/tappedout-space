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
import { nebulaAt, nebulasHidden, setNebulasHidden, NebulaToggle, NebulaPicker, decksInNebula } from "./nebulas.js";
import { home } from "./camera.js";
import { defaultSlug } from "./fetch-deck.js";
import { useViewport } from "./use-viewport.js";
import { Svg } from "./svg.js";
import { Hud } from "./hud.js";
import { useComposeActiveState } from "./use-compose-active-state.js";
import { useLocationHash } from "./use-location-hash.js";
import { useSpace } from "./use-space.js";
import { useZoomLevels } from "./use-zoom-levels.js";
import { ZoomControls } from "./zoom-controls.js";
import { Legend } from "./legend.js";
import { Status } from "./status.js";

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
  const [hiddenNebulas, setHiddenNebulas] = useState(nebulasHidden());
  // which nebula the focused deck is in, on the model's raw coordinates (as the deck page's card); memoised
  const focusedDeck = bySlugForNebula(json, focused);
  const focusedNebula = useMemo(
    () => (json && json.nebulas && focusedDeck && !hiddenNebulas
      ? nebulaAt(json.nebulas, focusedDeck.raw_x ?? focusedDeck.x, focusedDeck.raw_y ?? focusedDeck.y) : null),
    [json, focusedDeck, hiddenNebulas]
  );
  // A nebula picked by its name, its glow or the picker: the map flies there and the card lists its decks.
  const [picked, setPicked] = useState(null);
  const pickNebula = useCallback((nebula) => setPicked(nebula ? { nebula, at: Date.now() } : null), []);
  useEffect(() => { setPicked(null); }, [focused]);
  const recentre = useCallback(() => {
    setPicked(null);
    home();
    const params = window.location.hash.split("?")[1];
    if (defaultSlug && focused !== defaultSlug) window.location.hash = defaultSlug + (params ? "?" + params : "");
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
      <button type="button" class="recentre ${recentreStyle}" @click=${recentre} title="Back to my deck (0)">◎ My deck</button>
      ${json && json.nebulas && !hiddenNebulas ? NebulaPicker({ nebulas: json.nebulas, picked: picked && picked.nebula, pick: pickNebula }) : ""}
      ${json && json.nebulas && (json.nebulas.nebulas || []).length ? NebulaToggle({ hidden: hiddenNebulas, toggle: toggleNebulas }) : ""}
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
