import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseQuery,
  toSearchUrl,
  toUsableUrl,
  hostOf,
  faviconUrl,
  displayUrl,
  titleFromUrl,
  isLikelyBlocked,
  SEARCH_ENGINES,
  DEFAULT_ENGINE,
  searchQueryFrom,
  rescueSearchUrl,
  normalizeBookmark,
  upsertBookmark,
  removeBookmark,
  isBookmarked,
  addHistory,
  removeHistory,
  searchHistory,
  groupHistory,
  formatRelativeTime,
  rankOmnibox,
  exportProfile,
  importProfile,
  migrateLegacy,
} from '../core.mjs';

test('address bar: real URLs pass through', () => {
  assert.equal(parseQuery('https://example.com/a?b=1').kind, 'url');
  assert.equal(parseQuery('HTTP://EXAMPLE.COM').url, 'http://example.com/');
  const bare = parseQuery('example.com/docs');
  assert.equal(bare.kind, 'url');
  assert.equal(bare.url, 'https://example.com/docs');
  assert.equal(parseQuery('sub.domain.co.uk:8080/x').url, 'https://sub.domain.co.uk:8080/x');
});

test('address bar: localhost uses http, not https', () => {
  assert.equal(parseQuery('localhost:5173').url, 'http://localhost:5173');
  assert.equal(parseQuery('127.0.0.1:8000/app').url, 'http://127.0.0.1:8000/app');
});

test('address bar: plain text becomes a search on the chosen engine', () => {
  const ddg = parseQuery('how to fold a paper plane', { engine: 'duckduckgo' });
  assert.equal(ddg.kind, 'search');
  assert.equal(ddg.engine, 'duckduckgo');
  assert.match(ddg.url, /^https:\/\/duckduckgo\.com\/\?q=how%20to%20fold/);
  assert.equal(parseQuery('').kind, 'empty');
  assert.equal(parseQuery('   ').kind, 'empty');
});

test('address bar: bangs override the engine for one query', () => {
  const wiki = parseQuery('!w Ada Lovelace');
  assert.equal(wiki.kind, 'search');
  assert.equal(wiki.engine, 'wikipedia');
  assert.match(wiki.url, /en\.wikipedia\.org\/w\/index\.php\?search=Ada%20Lovelace/);
  assert.equal(parseQuery('@yt lo-fi beats').engine, 'youtube');
  // An unknown bang is just text, so it searches normally.
  assert.equal(parseQuery('!nope thing', { engine: 'bing' }).engine, 'bing');
});

test('address bar: unsafe schemes are refused, never normalised into a URL', () => {
  for (const raw of ['javascript:alert(1)', 'data:text/html,<script>x</script>', 'file:///etc/passwd', 'chrome://settings']) {
    const parsed = parseQuery(raw);
    assert.equal(parsed.kind, 'invalid', raw);
    assert.ok(!parsed.url);
  }
});

test('search URLs are encoded, not concatenated raw', () => {
  const url = toSearchUrl('a b&c=d', 'google');
  assert.equal(url, 'https://www.google.com/search?q=a%20b%26c%3Dd');
});

test('display and host helpers', () => {
  assert.equal(hostOf('https://www.example.com/x'), 'example.com');
  assert.equal(hostOf('not a url'), '');
  assert.equal(displayUrl('https://example.com/'), 'example.com');
  assert.equal(displayUrl('https://example.com/x'), 'example.com/x');
  assert.equal(faviconUrl('https://example.com/a'), 'https://example.com/favicon.ico');
  assert.equal(faviconUrl('bogus'), '');
  assert.equal(titleFromUrl('https://www.example.com'), 'example.com');
});

test('toUsableUrl only accepts http(s)', () => {
  assert.equal(toUsableUrl('example.com'), 'https://example.com/');
  assert.equal(toUsableUrl('ftp://example.com'), null);
  assert.equal(toUsableUrl('javascript:alert(1)'), null);
  assert.equal(toUsableUrl(null), null);
});

test('embed heuristic flags the usual blockers and leaves ordinary sites alone', () => {
  assert.equal(isLikelyBlocked('https://www.youtube.com/watch?v=1').blocked, true);
  assert.equal(isLikelyBlocked('https://github.com/HomekidChud/artcraft-live').blocked, true);
  assert.equal(isLikelyBlocked('https://m.youtube.com/watch?v=1').label, 'YouTube');
  assert.equal(isLikelyBlocked('https://example.com').blocked, false);
  assert.equal(isLikelyBlocked('https://en.wikipedia.org/wiki/Wales').blocked, false);
});

test('bookmarks normalise, dedupe by URL and never store unsafe links', () => {
  assert.equal(normalizeBookmark({ url: 'javascript:alert(1)' }), null);
  let list = upsertBookmark([], { url: 'https://example.com', title: 'Example' });
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Example');
  list = upsertBookmark(list, { url: 'https://example.com/', title: 'Renamed' });
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Renamed');
  assert.equal(isBookmarked(list, 'https://example.com/'), true);
  assert.equal(removeBookmark(list, 'https://example.com/').length, 0);
  assert.equal(upsertBookmark([], { url: 'https://example.com' }).length, 1);
  assert.equal(upsertBookmark([], { url: 'https://example.com' })[0].title, 'example.com');
});

test('history keeps one row per URL, counts visits and respects the limit', () => {
  let list = addHistory([], { url: 'https://a.example' }, { now: 1000 });
  list = addHistory(list, { url: 'https://b.example' }, { now: 2000 });
  list = addHistory(list, { url: 'https://a.example' }, { now: 3000 });
  assert.equal(list.length, 2);
  assert.equal(list[0].url, 'https://a.example/');
  assert.equal(list[0].visits, 2);
  assert.equal(list[0].time, 3000);
  assert.equal(list[1].visits, 1);
  const capped = addHistory(list, { url: 'https://c.example' }, { limit: 2 });
  assert.equal(capped.length, 2);
  assert.equal(removeHistory(list, 'https://a.example/').length, 1);
  assert.equal(addHistory([], { url: 'nonsense' }).length, 0);
});

test('history search matches title or URL', () => {
  const list = [
    { url: 'https://example.com/a', title: 'Alpha' },
    { url: 'https://beta.example', title: 'Gamma' },
  ];
  assert.equal(searchHistory(list, 'beta').length, 1);
  assert.equal(searchHistory(list, 'alpha')[0].url, 'https://example.com/a');
  assert.equal(searchHistory(list, '').length, 2);
});

test('history groups by day and formats relative times', () => {
  const now = new Date('2026-12-07T12:00:00Z').getTime();
  const list = [
    { url: 'https://a.example', time: now - 1000 },
    { url: 'https://b.example', time: now - 86400000 },
    { url: 'https://c.example', time: now - 86400000 * 3 },
  ];
  const groups = groupHistory(list, now);
  assert.equal(groups[0].label, 'Today');
  assert.equal(groups[1].label, 'Yesterday');
  assert.equal(groups[2].items.length, 1);
  assert.equal(formatRelativeTime(now - 5000, now), 'just now');
  assert.equal(formatRelativeTime(now - 300000, now), '5 min ago');
  assert.equal(formatRelativeTime(now - 7200000, now), '2 h ago');
  assert.equal(formatRelativeTime(now - 86400000, now), 'yesterday');
});

test('omnibox ranks a direct address above search and dedupes rows', () => {
  const rows = rankOmnibox({
    query: 'example.com',
    bookmarks: [{ url: 'https://example.com/', title: 'Example', addedAt: 1 }],
    history: [{ url: 'https://example.com/', title: 'Example', time: 1, visits: 4 }],
  });
  assert.equal(rows[0].type, 'url');
  assert.equal(rows.filter((r) => r.url === 'https://example.com/').length, 1);
  assert.equal(rows[rows.length - 1].type, 'search');
});

test('omnibox search row carries the engine and query so clicks can re-run them', () => {
  const rows = rankOmnibox({ query: '!g quokka facts', engine: 'bing' });
  const search = rows[rows.length - 1];
  assert.equal(search.type, 'search');
  assert.equal(search.engine, 'google');
  assert.equal(search.query, 'quokka facts');
  assert.equal(search.viaBang, true);
  assert.match(search.subtitle, /opens in a new tab/);

  const plain = rankOmnibox({ query: 'quokka facts', engine: 'bing' }).pop();
  assert.equal(plain.engine, 'bing');
  assert.equal(plain.query, 'quokka facts');
  assert.equal(plain.viaBang, false);
  assert.ok(!plain.subtitle.includes('opens in a new tab'));
});

test('omnibox search row honours a bang instead of searching the literal text', () => {
  const rows = rankOmnibox({ query: '!w Ada Lovelace', engine: 'google' });
  const search = rows[rows.length - 1];
  assert.equal(search.type, 'search');
  assert.match(search.url, /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?search=Ada%20Lovelace$/);
  assert.ok(!search.url.includes('%21w'));
  assert.match(search.title, /Wikipedia/);
});

test('omnibox shows frequent sites when the box is empty, but only safe ones', () => {
  const rows = rankOmnibox({
    query: '',
    history: [
      { url: 'https://rare.example', title: 'Rare', visits: 1 },
      { url: 'https://often.example', title: 'Often', visits: 9 },
    ],
    quickLinks: [{ url: 'https://wiki.example', title: 'Wiki' }],
  });
  assert.equal(rows[0].url, 'https://often.example');
  assert.ok(rows.some((r) => r.url === 'https://wiki.example'));
  assert.equal(rows.some((r) => r.type === 'search'), false);
});

test('profile export/import round-trips and sanitises', () => {
  const text = exportProfile({
    settings: { engine: 'duckduckgo', theme: 'light' },
    bookmarks: [{ url: 'https://example.com', title: 'Example', addedAt: 5 }, { url: 'javascript:alert(1)' }],
    history: [{ url: 'https://example.com', title: 'Example', time: 10, visits: 2 }],
    quickLinks: [{ url: 'https://example.com', title: 'Example' }],
  });
  const imported = importProfile(text);
  assert.equal(imported.ok, true);
  assert.equal(imported.profile.settings.engine, 'duckduckgo');
  assert.equal(imported.profile.bookmarks.length, 1);
  assert.equal(imported.profile.history.length, 1);
  assert.equal(imported.profile.quickLinks.length, 1);

  assert.equal(importProfile('not json').ok, false);
  assert.equal(importProfile('{"format":"something-else"}').ok, false);

  const hostile = importProfile(JSON.stringify({
    format: 'browsecraft-profile',
    settings: { engine: 'evil', theme: 'neon', newTabSearch: 'yes' },
    bookmarks: [{ url: 'data:text/html,x' }],
    history: [{ url: 'file:///etc/passwd' }],
  }));
  assert.equal(hostile.ok, true);
  assert.deepEqual(hostile.profile.settings, {});
  assert.equal(hostile.profile.bookmarks.length, 0);
  assert.equal(hostile.profile.history.length, 0);
});

test('legacy SiteLoader storage migrates without unsafe entries', () => {
  const migrated = migrateLegacy({
    bookmarks: JSON.stringify([{ url: 'https://example.com', title: 'Example' }, { url: 'javascript:alert(1)' }]),
    history: JSON.stringify([{ url: 'https://example.com', title: 'Example', time: 42 }]),
  });
  assert.equal(migrated.bookmarks.length, 1);
  assert.equal(migrated.history.length, 1);
  assert.equal(migrated.history[0].time, 42);
  assert.deepEqual(migrateLegacy({ bookmarks: 'garbage' }), { bookmarks: [], history: [] });
});

test('search engines are flagged with results-page wording, embeddable sites are not', () => {
  const ddg = isLikelyBlocked('https://duckduckgo.com/?q=red+panda');
  assert.equal(ddg.blocked, true);
  assert.match(ddg.reason, /results page/);
  assert.equal(isLikelyBlocked('https://en.wikipedia.org/wiki/Wales').blocked, false);
  assert.equal(isLikelyBlocked('https://example.com/notes').blocked, false);
});

test('search queries are recoverable from blocked engines and re-run on a framable one', () => {
  assert.equal(searchQueryFrom('https://www.google.com/search?q=red+panda'), 'red panda');
  assert.equal(searchQueryFrom('https://duckduckgo.com/?q=red+panda'), 'red panda');
  assert.equal(searchQueryFrom('https://www.youtube.com/results?search_query=lo-fi'), 'lo-fi');
  assert.equal(searchQueryFrom('https://example.com/notes'), '');
  assert.equal(rescueSearchUrl('https://www.google.com/search?q=red+panda'), 'https://www.bing.com/search?q=red%20panda');
  assert.equal(rescueSearchUrl('https://www.bing.com/search?q=red+panda'), '');
  assert.equal(rescueSearchUrl('https://example.com/'), '');
});

test('engines that refuse framing are marked, and Bing is not treated as blocked', () => {
  assert.equal(SEARCH_ENGINES.google.framable, false);
  assert.equal(SEARCH_ENGINES.duckduckgo.framable, false);
  assert.equal(SEARCH_ENGINES.bing.framable, true);
  assert.equal(SEARCH_ENGINES.wikipedia.framable, true);
  assert.equal(isLikelyBlocked(SEARCH_ENGINES.bing.build('chromebook')).blocked, false);
  assert.equal(isLikelyBlocked(SEARCH_ENGINES.google.build('chromebook')).blocked, true);
  assert.equal(DEFAULT_ENGINE, 'bing');
});
