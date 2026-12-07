/* ============================================================
   browsecraft/core.mjs — pure, DOM-free logic for BrowseCraft.

   Everything here is unit-tested (browsecraft/tests/core.test.js)
   and shared by the page. Keeping it free of DOM access means the
   address-bar rules, embed heuristics, history model and profile
   import/export can be verified in Node.
   ============================================================ */

/* `framable` records whether the engine's results page can legally render in an
   iframe. Google, DuckDuckGo, YouTube and GitHub all send X-Frame-Options or a
   CSP frame-ancestors rule, so a page cannot embed them no matter what it does. */
export const SEARCH_ENGINES = {
  bing: {
    id: 'bing',
    label: 'Bing',
    framable: true,
    build: (q) => 'https://www.bing.com/search?q=' + encodeURIComponent(q),
  },
  wikipedia: {
    id: 'wikipedia',
    label: 'Wikipedia',
    framable: true,
    build: (q) => 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(q),
  },
  google: {
    id: 'google',
    label: 'Google',
    framable: false,
    build: (q) => 'https://www.google.com/search?q=' + encodeURIComponent(q),
  },
  duckduckgo: {
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    framable: false,
    build: (q) => 'https://duckduckgo.com/?q=' + encodeURIComponent(q),
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    framable: false,
    build: (q) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q),
  },
  github: {
    id: 'github',
    label: 'GitHub',
    framable: false,
    build: (q) => 'https://github.com/search?type=repositories&q=' + encodeURIComponent(q),
  },
};

export const DEFAULT_ENGINE = 'bing';

/* Engines whose results page really does load inside a frame. */
export function inAppEngines() {
  return Object.values(SEARCH_ENGINES).filter((engine) => engine.framable);
}

/* Read the query back out of a search URL, so a blocked engine's search can be
   re-run somewhere that works. Returns '' when the URL is not a search. */
export function searchQueryFrom(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return '';
  }
  const host = parsed.hostname.replace(/^www\./, '');
  const q = parsed.searchParams.get('q') || parsed.searchParams.get('query') || parsed.searchParams.get('search_query') || parsed.searchParams.get('search') || '';
  if (!q) return '';
  const searchHosts = ['google.com', 'google.co.uk', 'bing.com', 'duckduckgo.com', 'search.brave.com', 'startpage.com', 'ecosia.org', 'search.yahoo.com', 'mojeek.com', 'wikipedia.org'];
  const isSearchPath = /^\/(search|web|results)\b/.test(parsed.pathname) || host === 'duckduckgo.com';
  if (!searchHosts.includes(host) && !isSearchPath) return '';
  return q;
}

/* When a search lands on an engine that refuses framing, the same query can run
   on an engine that does. Returns '' when there is nothing to rescue. */
export function rescueSearchUrl(url, engineId = DEFAULT_ENGINE) {
  const query = searchQueryFrom(url);
  if (!query) return '';
  const target = SEARCH_ENGINES[engineId] || SEARCH_ENGINES[DEFAULT_ENGINE];
  if (!target || !target.framable) return '';
  const current = hostOf(url).toLowerCase();
  if (current === hostOf(target.build(query)).toLowerCase()) return '';
  return target.build(query);
}

export const BANGS = {
  g: 'google',
  google: 'google',
  d: 'duckduckgo',
  ddg: 'duckduckgo',
  b: 'bing',
  bing: 'bing',
  w: 'wikipedia',
  wiki: 'wikipedia',
  yt: 'youtube',
  youtube: 'youtube',
  gh: 'github',
  github: 'github',
};

export function toSearchUrl(query, engineId = DEFAULT_ENGINE) {
  const engine = SEARCH_ENGINES[engineId] || SEARCH_ENGINES[DEFAULT_ENGINE];
  return engine.build(String(query));
}

const PRIVATE_HOST = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/i;
const DOTTED_HOST = /^[\w-]+(?:\.[\w-]+)+(?::\d{1,5})?(?:[/?#].*)?$/;
const LOCAL_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?(?:[/?#].*)?$/i;

/** http(s) URL we are willing to load, or null. */
export function toUsableUrl(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : (DOTTED_HOST.test(value) ? 'https://' + value : value);
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Turn whatever the user typed into an intent.
 * kinds: empty | url | search | invalid
 */
export function parseQuery(raw, options = {}) {
  const engine = options.engine && SEARCH_ENGINES[options.engine] ? options.engine : DEFAULT_ENGINE;
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return { kind: 'empty' };

  // !bang / @engine prefixes pick a search engine for one query.
  const bang = value.match(/^[!@]([a-z]{1,10})\s+(.+)$/i);
  if (bang) {
    const key = bang[1].toLowerCase();
    if (BANGS[key]) {
      const q = bang[2].trim();
      if (!q) return { kind: 'empty' };
      return { kind: 'search', query: q, engine: BANGS[key], url: toSearchUrl(q, BANGS[key]), viaBang: key };
    }
  }

  if (/^https?:\/\//i.test(value)) {
    const url = toUsableUrl(value);
    if (!url) return { kind: 'invalid', message: 'That address is not a valid web address.' };
    return { kind: 'url', url };
  }

  if (LOCAL_HOST.test(value)) return { kind: 'url', url: 'http://' + value };
  if (DOTTED_HOST.test(value) && !/\s/.test(value)) return { kind: 'url', url: 'https://' + value };

  // Other schemes (javascript:, data:, file:, chrome:, …) are refused outright.
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme) return { kind: 'invalid', message: 'Only http:// and https:// addresses can be opened.' };

  return { kind: 'search', query: value, engine, url: toSearchUrl(value, engine) };
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function titleFromUrl(url) {
  const host = hostOf(url);
  if (!host) return 'Website';
  return host;
}

export function isPrivateHost(url) {
  const host = hostOf(url) || (url || '').replace(/^https?:\/\//i, '').split(/[/:?#]/)[0];
  return PRIVATE_HOST.test(host);
}

/** Display form: strip scheme, strip trailing slash on a bare origin. */
export function displayUrl(url) {
  if (!url) return '';
  const bare = String(url).replace(/^https?:\/\//i, '');
  return bare.endsWith('/') ? bare.slice(0, -1) : bare;
}

export function faviconUrl(url) {
  const origin = originOf(url);
  return origin ? origin + '/favicon.ico' : '';
}

/* ------------------------------------------------------------
   Embed heuristics. These sites are known to send
   X-Frame-Options / frame-ancestors that refuse third-party
   frames. BrowseCraft still tries the page (the rule can change
   per path), but warns up front instead of showing a silent blank.
   ------------------------------------------------------------ */
const BLOCKED_SUFFIXES = [
  ['google.com', 'Google'],
  ['google.co.uk', 'Google'],
  ['youtube.com', 'YouTube'],
  ['facebook.com', 'Facebook'],
  ['instagram.com', 'Instagram'],
  ['x.com', 'X'],
  ['twitter.com', 'X'],
  ['linkedin.com', 'LinkedIn'],
  ['reddit.com', 'Reddit'],
  ['github.com', 'GitHub'],
  ['gitlab.com', 'GitLab'],
  ['stackoverflow.com', 'Stack Overflow'],
  ['netflix.com', 'Netflix'],
  ['spotify.com', 'Spotify'],
  ['discord.com', 'Discord'],
  ['tiktok.com', 'TikTok'],
  ['pinterest.com', 'Pinterest'],
  ['amazon.com', 'Amazon'],
  ['amazon.co.uk', 'Amazon'],
  ['ebay.com', 'eBay'],
  ['paypal.com', 'PayPal'],
  ['apple.com', 'Apple'],
  ['microsoft.com', 'Microsoft'],
  ['office.com', 'Microsoft 365'],
  ['notion.so', 'Notion'],
  ['figma.com', 'Figma'],
  ['dropbox.com', 'Dropbox'],
  ['booking.com', 'Booking.com'],
  ['airbnb.com', 'Airbnb'],
  ['twitch.tv', 'Twitch'],
  ['medium.com', 'Medium'],
  ['quora.com', 'Quora'],
  ['duckduckgo.com', 'DuckDuckGo'],
  ['search.brave.com', 'Brave Search'],
  ['startpage.com', 'Startpage'],
  ['ecosia.org', 'Ecosia'],
  ['search.yahoo.com', 'Yahoo'],
  ['mojeek.com', 'Mojeek'],
];

const SEARCH_HOSTS = ['google.com', 'duckduckgo.com', 'search.brave.com', 'startpage.com', 'ecosia.org', 'search.yahoo.com', 'mojeek.com'];

export function isLikelyBlocked(url) {
  const host = hostOf(url).toLowerCase();
  if (!host) return { blocked: false, label: '' };
  for (const [suffix, label] of BLOCKED_SUFFIXES) {
    if (host === suffix || host.endsWith('.' + suffix)) {
      const engine = SEARCH_HOSTS.some((host2) => suffix === host2 || suffix.endsWith('.' + host2));
      return {
        blocked: true,
        label,
        reason: engine
          ? label + ' sends X-Frame-Options / CSP frame-ancestors on its results page, so the results cannot load inside an app. Open the query in a real tab to read them.'
          : label + ' sends X-Frame-Options / CSP frame-ancestors, so most of its pages refuse to be embedded. If the frame stays blank, open it in a real tab.',
      };
    }
  }
  return { blocked: false, label: '' };
}

/* ------------------------------------------------------------
   Bookmarks
   ------------------------------------------------------------ */
export function normalizeBookmark(input) {
  if (!input || typeof input !== 'object') return null;
  const url = toUsableUrl(input.url);
  if (!url) return null;
  const title = String(input.title || '').trim().slice(0, 200) || titleFromUrl(url);
  const addedAt = Number.isFinite(input.addedAt) ? input.addedAt : Date.now();
  return { url, title, addedAt };
}

export function upsertBookmark(list, entry) {
  const items = Array.isArray(list) ? list.slice() : [];
  const next = normalizeBookmark(entry);
  if (!next) return items;
  const at = items.findIndex((x) => x.url === next.url);
  if (at >= 0) {
    items[at] = { ...items[at], title: next.title };
    return items;
  }
  items.unshift(next);
  return items;
}

export function removeBookmark(list, url) {
  return (Array.isArray(list) ? list : []).filter((x) => x.url !== url);
}

export function isBookmarked(list, url) {
  return (Array.isArray(list) ? list : []).some((x) => x.url === url);
}

/* ------------------------------------------------------------
   History
   ------------------------------------------------------------ */
export function addHistory(list, entry, options = {}) {
  const limit = Number.isFinite(options.limit) ? options.limit : 500;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const url = toUsableUrl(entry && entry.url);
  if (!url) return Array.isArray(list) ? list.slice() : [];
  const items = (Array.isArray(list) ? list : []).filter((x) => x && x.url !== url);
  const previous = (Array.isArray(list) ? list : []).find((x) => x && x.url === url);
  const priorVisits = Number(previous && previous.visits) || 0;
  items.unshift({
    url,
    title: String((entry && entry.title) || (previous && previous.title) || titleFromUrl(url)).slice(0, 200),
    time: now,
    visits: priorVisits + 1,
  });
  return items.slice(0, limit);
}

export function removeHistory(list, url) {
  return (Array.isArray(list) ? list : []).filter((x) => x && x.url !== url);
}

export function searchHistory(list, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return (Array.isArray(list) ? list : []).slice();
  return (Array.isArray(list) ? list : []).filter((x) => {
    if (!x) return false;
    return String(x.title || '').toLowerCase().includes(q) || String(x.url || '').toLowerCase().includes(q);
  });
}

const DAY = 86400000;
function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function groupHistory(list, now = Date.now()) {
  const today = startOfDay(now);
  const groups = new Map();
  (Array.isArray(list) ? list : []).forEach((item) => {
    if (!item || !item.time) return;
    const day = startOfDay(item.time);
    let label;
    if (day === today) label = 'Today';
    else if (day === today - DAY) label = 'Yesterday';
    else {
      const d = new Date(day);
      label = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
    }
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  });
  return [...groups.entries()].map(([label, items]) => ({
    label,
    items: items.slice().sort((a, b) => b.time - a.time),
  }));
}

export function formatRelativeTime(ts, now = Date.now()) {
  if (!Number.isFinite(ts)) return '';
  const diff = Math.max(0, now - ts);
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' min ago';
  if (diff < DAY) return Math.floor(diff / 3600000) + ' h ago';
  const days = Math.floor(diff / DAY);
  if (days === 1) return 'yesterday';
  if (days < 7) return days + ' days ago';
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/* ------------------------------------------------------------
   Omnibox suggestions
   ------------------------------------------------------------ */
export function rankOmnibox(input) {
  const query = String(input.query || '').trim();
  const engine = SEARCH_ENGINES[input.engine] ? input.engine : DEFAULT_ENGINE;
  const limit = Number.isFinite(input.limit) ? input.limit : 8;
  const bookmarks = Array.isArray(input.bookmarks) ? input.bookmarks : [];
  const history = Array.isArray(input.history) ? input.history : [];
  const quickLinks = Array.isArray(input.quickLinks) ? input.quickLinks : [];
  const out = [];

  if (!query) {
    const top = history
      .filter((x) => x && x.url)
      .sort((a, b) => (b.visits || 1) - (a.visits || 1))
      .slice(0, 4)
      .map((x) => ({ type: 'history', title: x.title, url: x.url, subtitle: 'Frequently visited' }));
    quickLinks.slice(0, 3).forEach((x) => {
      if (x && x.url) out.push({ type: 'quick', title: x.title || titleFromUrl(x.url), url: x.url, subtitle: 'Pinned link' });
    });
    return [...top, ...out].slice(0, limit);
  }

  const parsed = parseQuery(query, { engine });
  if (parsed.kind === 'url') {
    out.push({ type: 'url', title: 'Go to ' + displayUrl(parsed.url), url: parsed.url, subtitle: 'Open this address' });
  }

  const q = query.toLowerCase();
  bookmarks
    .filter((x) => x && (String(x.title || '').toLowerCase().includes(q) || String(x.url || '').toLowerCase().includes(q)))
    .slice(0, 3)
    .forEach((x) => out.push({ type: 'bookmark', title: x.title || titleFromUrl(x.url), url: x.url, subtitle: 'Bookmark' }));

  history
    .filter((x) => x && x.url !== (parsed.kind === 'url' ? parsed.url : null))
    .filter((x) => String(x.title || '').toLowerCase().includes(q) || String(x.url || '').toLowerCase().includes(q))
    .slice(0, 3)
    .forEach((x) => out.push({ type: 'history', title: x.title || titleFromUrl(x.url), url: x.url, subtitle: 'History · ' + formatRelativeTime(x.time) }));

  const searchEngine = parsed.kind === 'search' ? parsed.engine : engine;
  const searchQuery = parsed.kind === 'search' ? parsed.query : query;
  out.push({
    type: 'search',
    title: 'Search ' + SEARCH_ENGINES[searchEngine].label + ' for “' + searchQuery + '”',
    url: toSearchUrl(searchQuery, searchEngine),
    subtitle: 'Search · ' + (parsed.viaBang ? '!' + parsed.viaBang + ' override' : SEARCH_ENGINES[searchEngine].label)
      + (SEARCH_ENGINES[searchEngine].framable ? '' : ' · opens in a new tab'),
    engine: searchEngine,
    query: searchQuery,
    viaBang: Boolean(parsed.viaBang),
  });

  const seen = new Set();
  return out.filter((row) => {
    if (!row.url || seen.has(row.url)) return false;
    seen.add(row.url);
    return true;
  }).slice(0, limit);
}

/* ------------------------------------------------------------
   Profile import / export
   ------------------------------------------------------------ */
export const PROFILE_FORMAT = 'browsecraft-profile';
export const PROFILE_VERSION = 1;

export function exportProfile(state = {}) {
  const clean = {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    exportedAt: new Date().toISOString(),
    settings: state.settings && typeof state.settings === 'object' ? state.settings : {},
    bookmarks: (Array.isArray(state.bookmarks) ? state.bookmarks : []).map(normalizeBookmark).filter(Boolean),
    history: (Array.isArray(state.history) ? state.history : [])
      .filter((x) => x && toUsableUrl(x.url))
      .slice(0, 500)
      .map((x) => ({ url: toUsableUrl(x.url), title: String(x.title || '').slice(0, 200), time: Number(x.time) || 0, visits: Number(x.visits) || 1 })),
    quickLinks: (Array.isArray(state.quickLinks) ? state.quickLinks : [])
      .filter((x) => x && toUsableUrl(x.url))
      .map((x) => ({ url: toUsableUrl(x.url), title: String(x.title || titleFromUrl(x.url)).slice(0, 80) })),
  };
  return JSON.stringify(clean, null, 2);
}

export function importProfile(text) {
  let data;
  try {
    data = JSON.parse(String(text));
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!data || data.format !== PROFILE_FORMAT) {
    return { ok: false, error: 'That is not a BrowseCraft profile file.' };
  }
  const settings = {};
  if (data.settings && typeof data.settings === 'object') {
    if (SEARCH_ENGINES[data.settings.engine]) settings.engine = data.settings.engine;
    if (['auto', 'dark', 'light'].includes(data.settings.theme)) settings.theme = data.settings.theme;
    if (typeof data.settings.newTabSearch === 'boolean') settings.newTabSearch = data.settings.newTabSearch;
    if (typeof data.settings.restoreSession === 'boolean') settings.restoreSession = data.settings.restoreSession;
  }
  const seen = new Set();
  const bookmarks = (Array.isArray(data.bookmarks) ? data.bookmarks : [])
    .map(normalizeBookmark)
    .filter((x) => x && !seen.has(x.url) && seen.add(x.url))
    .slice(0, 500);
  const history = (Array.isArray(data.history) ? data.history : [])
    .filter((x) => x && toUsableUrl(x.url))
    .map((x) => ({ url: toUsableUrl(x.url), title: String(x.title || titleFromUrl(x.url)).slice(0, 200), time: Number(x.time) || Date.now(), visits: Math.max(1, Number(x.visits) || 1) }))
    .slice(0, 500);
  const quickLinks = (Array.isArray(data.quickLinks) ? data.quickLinks : [])
    .filter((x) => x && toUsableUrl(x.url))
    .map((x) => ({ url: toUsableUrl(x.url), title: String(x.title || titleFromUrl(x.url)).slice(0, 80) }))
    .slice(0, 24);
  return { ok: true, profile: { settings, bookmarks, history, quickLinks } };
}

/** One-time import of the pre-rename SiteLoader keys. */
export function migrateLegacy(stores = {}) {
  const parse = (raw) => {
    try {
      const value = JSON.parse(raw || '[]');
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  };
  const bookmarks = parse(stores.bookmarks).map(normalizeBookmark).filter(Boolean);
  const history = parse(stores.history)
    .filter((x) => x && toUsableUrl(x.url))
    .map((x) => ({ url: toUsableUrl(x.url), title: String(x.title || titleFromUrl(x.url)).slice(0, 200), time: Number(x.time) || Date.now(), visits: 1 }));
  return { bookmarks: bookmarks.slice(0, 500), history: history.slice(0, 500) };
}
