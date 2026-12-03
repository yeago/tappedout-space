// The deck and the view live in the URL hash. Two spellings (Dec 3 URL merge, the user's choice 2026-12-01):
//   new:    /mtg-deck-space/<format>/#deck=<slug>&zoom=2&nebula=<name>   (window.django.hashStyle === "deck")
//   legacy: /mtg-decks/<slug>/space/#<slug>?zoom=2&nebula=<name>
// Both are read everywhere (old links and bookmarks keep working, and the site's 301 carries an old hash along);
// writes use the page's own spelling. No lit-html here, so tests can import it on a blank page.

export const parseHash = (hash) => {
  const h = String(hash || "").replace(/^#/, "");
  if (/^deck=|&deck=/.test(h) || (/^[\w-]*=/.test(h) && !h.includes("?"))) {
    const params = new URLSearchParams(h);
    const slug = params.get("deck") || "";
    params.delete("deck");
    return { slug, params };
  }
  const i = h.indexOf("?");
  return { slug: i < 0 ? h : h.slice(0, i), params: new URLSearchParams(i < 0 ? "" : h.slice(i + 1)) };
};

const deckStyle = () => Boolean(typeof window !== "undefined" && window.django && window.django.hashStyle === "deck");

export const formatHash = (slug, params, style = deckStyle() ? "deck" : "legacy") => {
  const rest = new URLSearchParams(params || "");
  rest.delete("deck");
  const tail = rest.toString();
  if (style === "deck") return "#deck=" + encodeURIComponent(slug || "") + (tail ? "&" + tail : "");
  return "#" + (slug || "") + (tail ? "?" + tail : "");
};

// Sets the hash (a history entry, as before) unless it already says the same thing.
export const setHash = (slug, params) => {
  const next = formatHash(slug, params);
  if (window.location.hash !== next) window.location.hash = next;
};

export const currentHash = () => parseHash(window.location.hash);
