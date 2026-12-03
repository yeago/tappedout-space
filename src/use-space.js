import { useEffect, useState, useReducer } from "./packages.js";
import { useLocationHash } from "./use-location-hash.js";
import { parseHash, setHash } from "./hash.js";
import { defaultSlug, fetchDeck } from "./fetch-deck.js";

const initialState = {
  bySlug: {
    // { json, slug, loading }
  },
  lastLoadingSlug: parseHash(location.hash).slug,
  lastLoadedSlug: null,
  loading: false,
  error: null,
};

const loadingReducer = (state, action) => {
  const isFinishedLoading = state.lastLoadingSlug === action.slug;
  const loading = isFinishedLoading ? false : state.loading;
  const bySlugWithLatestDeck = {
    [action.slug]: { loading: false, json: action.json, slug: action.slug }
  };
  const bySlug = isFinishedLoading ? bySlugWithLatestDeck : { ...state.bySlug, ...bySlugWithLatestDeck };
  return {
    ...state,
    loading,
    // Only the deck being asked for now becomes the one shown; a late reply for a deck
    // the visitor already left is kept but not displayed.
    lastLoadedSlug: isFinishedLoading ? action.slug : state.lastLoadedSlug,
    bySlug
  };
};

const loadReducer = (state, action) => {
  const isPresent = action.slug in state.bySlug && !state.bySlug[action.slug].error;
  const bySlug = isPresent ? state.bySlug : {
    ...state.bySlug,
    [action.slug]: { loading: true, json: null, slug: action.slug },
  };
  return {
    ...state,
    loading: bySlug[action.slug].loading,
    lastLoadingSlug: action.slug,
    error: null,
    bySlug
  };
};

const failedReducer = (state, action) => {
  const isCurrent = state.lastLoadingSlug === action.slug;
  return {
    ...state,
    loading: isCurrent ? false : state.loading,
    error: isCurrent ? action.message : state.error,
    bySlug: {
      ...state.bySlug,
      [action.slug]: { loading: false, json: null, slug: action.slug, error: action.message }
    }
  };
};

const reducer = (state, action) => {
  switch (action.type) {
    case `load`: {
      return loadReducer(state, action);
    }
    case `loaded`: {
      return loadingReducer(state, action);
    }
    case `failed`: {
      return failedReducer(state, action);
    }
  }
  return state;
};

export const useSpace = () => {
  const hash = useLocationHash();
  const [state, dispatch] = useReducer(reducer, initialState);
  // "Try again" after an error: bumping this re-runs the fetch for the same deck.
  const [attempt, setAttempt] = useState(0);
  // The hash also carries view settings (e.g. "#my-deck?zoom=3"), and every zoom step
  // rewrites it. Only a different deck needs a fetch, so depend on the slug alone.
  const slug = parseHash(hash).slug;
  useEffect(async () => {
    if (!slug) {
      if (defaultSlug) setHash(defaultSlug, parseHash(window.location.hash).params);
      return;
    }
    dispatch({ type: "load", slug });
    try {
      const json = await fetchDeck(slug);
      dispatch({ type: "loaded", json, slug });
    } catch (e) {
      dispatch({ type: "failed", message: e.message, slug });
    }
  }, [slug, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
};
