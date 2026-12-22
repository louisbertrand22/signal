import { setupReports } from './reports.js';
import { createClient } from '@supabase/supabase-js';
import { afterFeedCursor, feedPage, feedPageSize, feedTopicValues, parseFeedCursor } from './feed-pages.mjs';

const db = createClient(PROJECT_URL, PUBLIC_KEY);
const updateReportAccess = setupReports(db);
const microsoft = document.querySelector('#microsoft-login');
const account = document.querySelector('#account');
const member = document.querySelector('#member');
const identity = document.querySelector('#identity');
const guestMessage = identity.textContent;
const accountMessage = document.querySelector('#account-message');
const notice = document.querySelector('#notice');
const merge = document.querySelector('#merge');
const tables = { liked: 'likes', saved: 'bookmarks' };
let authError = new URLSearchParams(location.hash.slice(1)).get('error')
  || new URLSearchParams(location.search).get('error');
let user;
let generation = 0;
let busy = false;
let loaded = false;
let profileReadAt = 0;
const usePublicCache = typeof USE_PUBLIC_CACHE !== 'undefined' && USE_PUBLIC_CACHE;

function deviceState() {
  let data;
  try { data = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  return {
    liked: new Set(Array.isArray(data?.liked) ? data.liked : []),
    saved: new Set(Array.isArray(data?.saved) ? data.saved : []),
  };
}

async function pages(query) {
  const result = [];
  const size = 250;
  for (;;) {
    const { data } = await query().range(result.length, result.length + size - 1).throwOnError();
    if (!data.length) return result;
    result.push(...data);
    if (data.length < size) return result;
  }
}

// Only fetch the public aggregate while the ranking is in use.
let rankingRequest = 0;
rankingStatus = 'Chargement du classement…';
refreshRanking = async () => {
  if (!rankingActive()) return;
  const request = ++rankingRequest;
  try {
    const rows = await pages(() => db.rpc('signal_like_counts').order('article_id'));
    if (request !== rankingRequest) return;
    likeCounts = new Map(rows.filter(row => row.like_count > 0).map(row => [row.article_id, row.like_count]));
    rankingStatus = '';
  } catch {
    if (request !== rankingRequest) return;
    rankingStatus = 'Classement temporairement indisponible. Nouvelle tentative dans une minute.';
  }
  if (rankingActive()) render();
};

async function fetchFeedPage(topic, after) {
  const allowedTopics = feedTopicValues(topic);
  let page;
  if (usePublicCache) {
    const url = new URL('/api/signal-public', location.origin);
    url.searchParams.set('view', 'feed');
    if (topic) url.searchParams.set('topic', topic);
    if (after) url.searchParams.set('after', after);
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Veille indisponible');
    page = await response.json();
  } else {
    let query = db.from('signal_feed').select('*').order('date', { ascending: false })
      .order('importance', { ascending: false }).order('published_at', { ascending: false, nullsFirst: false })
      .order('id').limit(feedPageSize + 1);
    if (allowedTopics) query = query.in('topic', allowedTopics).is('grouped_into', null);
    if (after) query = query.or(afterFeedCursor(parseFeedCursor(after)));
    const { data } = await query.throwOnError();
    page = feedPage(data);
  }
  if (page.next && (page.next === after || !parseFeedCursor(page.next))) throw new Error('Fil indisponible');
  validateFeedRows(page.rows);
  if (allowedTopics && page.rows.some(row => !allowedTopics.includes(row.topic))) throw new Error('Rubrique indisponible');
  return page;
}

function validateFeedRows(rows) {
  if (!Array.isArray(rows) || rows.some(row => !/^[a-zA-Z0-9_-]+$/.test(row.id)
      || (row.published_at != null && !Number.isFinite(Date.parse(row.published_at)))
      || !Object.hasOwn(topics, row.topic) || !/^https:\/\//.test(row.url)
      || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)))) {
    throw new Error('Fil indisponible');
  }
}

const recentSearches = new Map();
let searchTimer;
let searchVersion = 0;
let searchAbort;

refreshSearch = (more = false, force = false) => {
  const params = remoteSearchParameters();
  if (!params) {
    if (searchResult?.pending) {
      clearTimeout(searchTimer);
      searchAbort?.abort();
      searchVersion++;
      searchResult = null;
    }
    return;
  }
  const key = JSON.stringify(params);
  const active = currentSearch();
  const cached = recentSearches.get(key);
  if (more && (!active || active.pending || active.next === null)) return;
  if (!more && !force && active && (active.pending || (!active.error && cached && Date.now() - cached.time < 60_000))) return;
  clearTimeout(searchTimer);
  searchAbort?.abort();
  const version = ++searchVersion;
  const controller = new AbortController();
  searchAbort = controller;
  if (!more && !force && cached && Date.now() - cached.time < 60_000) {
    searchResult = cached.result;
    render();
    return;
  }
  const previous = more ? active : { key, rows: [], total: null, next: null };
  const offset = more ? previous.next : 0;
  searchResult = { ...previous, pending: true, error: false };
  render();

  async function search() {
    if (version !== searchVersion) return;
    try {
      const { data } = await db.rpc('signal_search', { ...params, search_offset: offset })
        .abortSignal(controller.signal).throwOnError();
      if (version !== searchVersion) return;
      validateFeedRows(data.rows);
      if (!Number.isSafeInteger(data.total) || data.total < 0 || data.rows.length > 20
        || (data.next !== null && (!Number.isSafeInteger(data.next) || data.next <= offset))) {
        throw new Error('Résultats invalides');
      }
      const rows = data.rows.map(displayArticle);
      for (const row of rows) {
        additionalArticles.set(row.id, row);
        unavailablePersonalArticles.delete(row.id);
      }
      searchResult = { key, rows: [...new Map([...previous.rows, ...rows].map(row => [row.id, row])).values()],
        total: data.total, next: data.next, pending: false, error: false };
      recentSearches.delete(key);
      recentSearches.set(key, { time: Date.now(), result: searchResult });
      if (recentSearches.size > 10) recentSearches.delete(recentSearches.keys().next().value);
      updateMerge();
    } catch {
      if (version !== searchVersion) return;
      searchResult = { ...previous, pending: false, error: true };
    } finally {
      if (version === searchVersion) render();
    }
  }

  if (more || force) return search();
  searchTimer = setTimeout(search, 350);
};

const feedCache = new Map();
function readFeed(mode = 'refresh', topic = null) {
  if (!feedCache.has(topic)) feedCache.set(topic, { rows: [], next: null, count: 0, request: Promise.resolve() });
  const cache = feedCache.get(topic);
  const task = cache.request.then(() => fetchFeed(mode, topic, cache));
  cache.request = task.catch(() => {});
  return task;
}

async function fetchFeed(mode, topic, cache) {
  let { rows, next, count } = cache;
  if (mode === 'refresh' || mode.startsWith('reload') || !count) {
    const page = await fetchFeedPage(topic);
    if (mode === 'refresh' && count > 1 && page.next) {
      // Automatic updates only read the front of the feed. Keep the pages the reader already opened.
      rows = [...new Map([...rows, ...page.rows].map(row => [row.id, row])).values()];
    } else {
      rows = page.rows;
      next = page.next;
      count = 1;
    }
  }
  const target = mode === 'all' || mode === 'reload-all' ? Infinity
    : mode === 'more' ? count + 1 : mode === 'reload' ? cache.count : count;
  while (next && count < target) {
    if (topic && mode.endsWith('all') && activeFeedTopic() !== topic) break;
    const page = await fetchFeedPage(topic, next);
    rows = [...new Map([...rows, ...page.rows].map(row => [row.id, row])).values()];
    next = page.next;
    count++;
  }
  Object.assign(cache, { rows, next, count });
  const feed = rows.slice().sort(compareArticles).map(displayArticle);
  return { feed, more: Boolean(next) };
}

function applyFeed(result, topic) {
  if (topic) {
    topicFeeds.set(topic, result);
    failedTopics.delete(topic);
    for (const article of result.feed) {
      additionalArticles.set(article.id, article);
      unavailablePersonalArticles.delete(article.id);
    }
  } else {
    articles = result.feed;
    feedHasMore = result.more;
  }
}

loadTopicFeed = async (topic, mode) => {
  if (pendingTopics.has(topic)) return;
  pendingTopics.add(topic);
  render();
  let success = false;
  try {
    applyFeed(await readFeed(mode, topic), topic);
    notice.textContent = '';
    updateMerge();
    success = true;
  } catch {
    failedTopics.add(topic);
  } finally {
    pendingTopics.delete(topic);
    render();
    if (success) requestFeedForView();
  }
};

loadRemoteFeed = async (all = false) => {
  if (feedExpansionPending || !feedHasMore) return;
  feedExpansionPending = true;
  render();
  let success = false;
  try {
    applyFeed(await readFeed(all ? 'all' : 'more'));
    notice.textContent = '';
    updateMerge();
    success = true;
  } catch {
    notice.textContent = 'Chargement interrompu. Réessayez avec « Afficher plus d’actualités ».';
  } finally {
    feedExpansionPending = false;
    render();
    // The view can change while a page is loading.
    if (success) requestFeedForView();
  }
};

// Bookmarks and likes are private selections of public articles. Keep the lookups
// out of the shared public feed cache and avoid re-reading unrelated articles.
async function readPersonalArticles(ids) {
  const requested = [...new Set(ids)];
  const validIds = requested.filter(id => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id));
  const rows = new Map();
  for (let offset = 0; offset < validIds.length; offset += feedPageSize) {
    const batch = validIds.slice(offset, offset + feedPageSize);
    const { data } = await db.from('signal_feed').select('*').in('id', batch).throwOnError();
    validateFeedRows(data);
    for (const row of data) rows.set(row.id, row);
  }
  for (const id of requested) {
    if (rows.has(id)) {
      additionalArticles.set(id, displayArticle(rows.get(id)));
      unavailablePersonalArticles.delete(id);
    } else {
      additionalArticles.delete(id);
      unavailablePersonalArticles.add(id);
    }
  }
  // Refresh copies already present in the ordinary feed without adding older
  // personal selections to its pagination or changing its cursor.
  const requestedIds = new Set(requested);
  const stillAvailable = row => !requestedIds.has(row.id) || rows.has(row.id);
  for (const cache of feedCache.values()) cache.rows = cache.rows.filter(stillAvailable).map(row => rows.get(row.id) || row);
  const updateRows = feed => feed.filter(stillAvailable).map(row => rows.has(row.id) ? displayArticle(rows.get(row.id)) : row);
  articles = updateRows(articles);
  for (const result of topicFeeds.values()) result.feed = updateRows(result.feed);
}

loadPersonalFeed = async ids => {
  if (feedExpansionPending || !ids.length) return;
  feedExpansionPending = true;
  render();
  let success = false;
  try {
    await readPersonalArticles(ids);
    notice.textContent = '';
    updateMerge();
    success = true;
  } catch {
    notice.textContent = 'Chargement interrompu. Réessayez avec « Afficher plus d’actualités ».';
  } finally {
    feedExpansionPending = false;
    render();
    if (success) requestFeedForView();
  }
};

async function readProfile(id) {
  const interactions = table => pages(() => db.from(table).select('article_id')
    .eq('user_id', id).order('article_id'));
  const [likes, bookmarks] = await Promise.all([interactions('likes'), interactions('bookmarks')]);
  return {
    liked: new Set(likes.map(row => row.article_id)),
    saved: new Set(bookmarks.map(row => row.article_id)),
  };
}

function updateMerge() {
  const local = deviceState();
  merge.hidden = !loaded || !user || !Object.keys(tables).some(key =>
    [...local[key]].some(id => !state[key].has(id)
      && (articleById(id) || (feedHasMore && !unavailablePersonalArticles.has(id)))));
}

async function refresh() {
  const version = ++generation;
  loaded = false;
  updateMerge();
  try {
    const initial = feedPending;
    const topic = activeFeedTopic();
    const [feed, profile] = await Promise.all([
      initial || (!personalPage() && !remoteSearchParameters()) ? readFeed('refresh', topic) : null,
      user ? readProfile(user.id) : null, initial ? refreshRanking() : null,
    ]);
    if (version !== generation) return;
    if (feed) {
      applyFeed(feed, topic);
      remoteFeedAvailable = true;
    }
    feedPending = false;
    if (profile) {
      Object.assign(state, profile);
      profileReadAt = Date.now();
    }
    loaded = true;
    if (!initial) void refreshRanking();
    notice.textContent = '';
    updateMerge();
    render();
    requestFeedForView();
  } catch {
    if (version === generation) {
      if (feedPending) return showOfflineFeed();
      notice.textContent = user ? 'Synchronisation indisponible. Rechargez la page pour réessayer.'
        : 'Actualisation indisponible. Le dernier fil disponible reste affiché.';
    }
  }
}

async function writeInteraction(action, ids, add, owner) {
  const table = db.from(tables[action]);
  if (add) {
    await table.upsert(ids.map(article_id => ({ article_id })), { ignoreDuplicates: true }).throwOnError();
  } else {
    await table.delete().eq('user_id', owner).in('article_id', ids).throwOnError();
  }
}

async function change({ action, id, importing }) {
  if (busy || !loaded || !user) return;
  busy = true;
  document.querySelectorAll('[data-action], #merge').forEach(button => button.disabled = true);
  const version = generation;
  const owner = user.id;
  notice.textContent = '';
  try {
    if (importing) {
      const local = deviceState();
      const missing = [...new Set([...local.saved, ...local.liked])].filter(id => !articleById(id) && !unavailablePersonalArticles.has(id));
      if (missing.length) await readPersonalArticles(missing);
      for (const key of Object.keys(tables)) {
        const ids = [...local[key]].filter(articleById);
        if (version !== generation) return;
        if (ids.length) await writeInteraction(key, ids, true, owner);
      }
      if (version === generation) await refresh();
    } else {
      const add = !state[action].has(id);
      await writeInteraction(action, [id], add, owner);
      if (version !== generation) return;
      if (add) state[action].add(id);
      else state[action].delete(id);
      if (action === 'liked') {
        void refreshRanking();
        if (remoteSearchParameters() && rankingActive()) void refreshSearch(false, true);
      }
    }
    if (version === generation) {
      updateMerge();
      render();
    }
  } catch {
    if (version === generation) {
      await refresh();
      if (loaded) notice.textContent = 'Enregistrement incomplet. Vérifiez vos choix et réessayez.';
    }
  } finally {
    busy = false;
    document.querySelectorAll('[data-action], #merge').forEach(button => button.disabled = false);
  }
}

function sessionChanged(session) {
  const next = session?.user ?? null;
  if (next?.id === user?.id && next?.email === user?.email && user !== undefined) return;
  user = next;
  window.signalUser = user;
  void updateReportAccess(user);
  microsoft.disabled = false;
  if (account.open && user) account.close();
  document.querySelector('#profile-title').textContent = user ? 'Mon compte' : 'Mode invité';
  document.querySelector('#profile').setAttribute('aria-label', user ? 'Mon compte' : 'Profil, mode invité');
  document.querySelector('#guest').hidden = Boolean(user);
  document.querySelector('#unavailable').hidden = true;
  member.hidden = !user;
  identity.textContent = user?.email ?? guestMessage;
  syncAccount = user ? change : null;
  Object.assign(state, user ? { liked: new Set(), saved: new Set() } : deviceState());
  if (!user && authError) {
    history.replaceState(null, '', location.pathname);
    accountMessage.textContent = authError === 'access_denied'
      ? 'Connexion annulée. Vous pouvez réessayer.'
      : 'Connexion impossible. Réessayez avec votre compte Microsoft EPITA.';
    authError = null;
    if (!account.open) document.querySelector('#profile').click();
  }
  render();
  void refresh();
}

microsoft.addEventListener('click', async () => {
  microsoft.disabled = true;
  accountMessage.textContent = 'Ouverture de Microsoft…';
  try {
    // Supabase redirects to a raw error page when the provider is disabled.
    // Read its public settings on each attempt so activation needs no new build.
    const response = await fetch(new URL('/auth/v1/settings', PROJECT_URL), {
      headers: { apikey: PUBLIC_KEY },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || !(await response.json()).external?.azure) {
      throw new Error('Microsoft indisponible');
    }
    if (!account.open || user) {
      microsoft.disabled = false;
      return;
    }
    const { error } = await db.auth.signInWithOAuth({
      provider: 'azure',
      options: { scopes: 'email', redirectTo: location.origin + location.pathname },
    });
    if (error) throw error;
  } catch {
    accountMessage.textContent = 'Connexion Microsoft EPITA indisponible. Réessayez dans un instant.';
    microsoft.disabled = false;
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    microsoft.disabled = false;
    accountMessage.textContent = '';
  }
});

merge.addEventListener('click', () => change({ importing: true }));
document.querySelector('#logout').addEventListener('click', async () => {
  const { error } = await db.auth.signOut({ scope: 'local' });
  if (error) accountMessage.textContent = 'Déconnexion impossible. Réessayez.';
  else account.close();
});

db.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => sessionChanged(session), 0);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden || busy || user === undefined) return;
  if (user && Date.now() - profileReadAt >= 60_000) void refresh();
  else void refreshFeed(false);
});

// A burst of inserts in one collection transaction should trigger just one read.
const retryMessage = 'Actualisation interrompue. Le dernier fil reste visible.';
let feedTimer;
let reading = false;
function queueFeedUpdate() {
  clearTimeout(feedTimer);
  feedTimer = setTimeout(() => refreshFeed(false), 600);
}

// Pull-to-refresh shares the live feed reader without resetting the session or bookmarks.
refreshFeed = async (manual = true) => {
  if (document.hidden || user === undefined) return;
  if (busy || reading) {
    if (manual) notify('Synchronisation en cours');
    return queueFeedUpdate();
  }
  if (!loaded) return refresh();
  if (remoteSearchParameters()) {
    if (manual) await refreshSearch(false, true);
    else if ((currentSearch()?.rows.length ?? 0) <= 20) void refreshSearch();
    return;
  }
  if (personalPage()) {
    if (manual) await loadPersonalFeed([...state[state.page]]);
    else requestFeedForView();
    return;
  }
  const version = generation;
  const topic = activeFeedTopic();
  if (topic && pendingTopics.has(topic)) return;
  reading = true;
  try {
    const result = await readFeed(manual ? (needsFullFeed() ? 'reload-all' : 'reload') : 'refresh', topic);
    if (version !== generation) return;
    if (busy) return queueFeedUpdate();
    if (notice.textContent === retryMessage) notice.textContent = '';
    const previous = topic ? topicFeeds.get(topic) : { feed: articles, more: feedHasMore };
    const changed = !previous || failedTopics.has(topic) || result.more !== previous.more
      || JSON.stringify(result.feed) !== JSON.stringify(previous.feed);
    if (manual || changed) void refreshRanking();
    if (changed) {
      applyFeed(result, topic);
      remoteFeedAvailable = true;
      updateMerge();
      render();
      requestFeedForView();
    }
  } catch {
    if (version === generation) notice.textContent = retryMessage;
  } finally {
    reading = false;
  }
};

let live = false;
if (!usePublicCache) {
  db.channel('signal-news')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_analysis' }, queueFeedUpdate)
    .subscribe(status => {
      live = status === 'SUBSCRIBED';
      if (live) queueFeedUpdate();
    });
}
setInterval(() => {
  if (document.hidden) return;
  void refreshRanking();
  if (!usePublicCache && (!live || !loaded || notice.textContent === retryMessage)) queueFeedUpdate();
}, 60_000);
// The shared feed needs no Supabase Realtime connection per reader.
if (usePublicCache) {
  setInterval(() => {
    if (!document.hidden) queueFeedUpdate();
  }, 120_000);
}
