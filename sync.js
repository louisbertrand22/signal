import { createClient } from '@supabase/supabase-js';

const db = createClient(PROJECT_URL, PUBLIC_KEY);
const microsoft = document.querySelector('#microsoft-login');
const account = document.querySelector('#account');
const form = document.querySelector('#login');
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

async function publicRows(view) {
  const rows = [];
  let after;
  const signal = AbortSignal.timeout(12000);
  do {
    const url = new URL('/api/signal-public', location.origin);
    url.searchParams.set('view', view);
    if (after) url.searchParams.set('after', after);
    const response = await fetch(url, { credentials: 'omit', signal });
    if (!response.ok) throw new Error('Veille indisponible');
    const page = await response.json();
    if (!Array.isArray(page.rows) || (page.next && page.next === after)) throw new Error('Réponse invalide');
    rows.push(...page.rows);
    after = page.next;
  } while (after);
  return rows;
}

let feedRequest;
function readFeed() {
  feedRequest ??= fetchFeed().finally(() => { feedRequest = null; });
  return feedRequest;
}

async function fetchFeed() {
  const rows = usePublicCache ? await publicRows('feed') : await pages(() => db.from('signal_feed').select('*')
    .order('date', { ascending: false }).order('id'));
  if (rows.some(row => !/^[a-zA-Z0-9_-]+$/.test(row.id)
      || (row.published_at != null && !Number.isFinite(Date.parse(row.published_at)))
      || !Object.hasOwn(topics, row.topic) || !/^https:\/\//.test(row.url)
      || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)))) {
    throw new Error('Fil indisponible');
  }
  // Keep the API compatible while an existing database is being migrated.
  return rows.sort((a, b) => b.date.localeCompare(a.date)
    || (b.importance || 0) - (a.importance || 0)
    || (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0)).map(displayArticle);
}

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
    [...local[key]].some(id => !state[key].has(id) && articles.some(article => article.id === id)));
}

async function refresh() {
  const version = ++generation;
  loaded = false;
  updateMerge();
  try {
    const initial = feedPending;
    const [feed, profile] = await Promise.all([
      readFeed(), user ? readProfile(user.id) : null, initial ? refreshRanking() : null,
    ]);
    if (version !== generation) return;
    articles = feed;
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
      for (const key of Object.keys(tables)) {
        const ids = articles.filter(row => local[key].has(row.id)).map(row => row.id);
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
      if (action === 'liked') void refreshRanking();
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
  if (next?.id === user?.id && user !== undefined) return;
  user = next;
  window.signalUser = user;
  microsoft.disabled = false;
  if (account.open && user) account.close();
  document.querySelector('#profile-title').textContent = user ? 'Mon compte' : 'Mode invité';
  document.querySelector('#profile').setAttribute('aria-label', user ? 'Mon compte' : 'Profil, mode invité');
  document.querySelector('#guest').hidden = Boolean(user);
  document.querySelector('#unavailable').hidden = true;
  document.querySelectorAll('[data-auth]').forEach(button => button.disabled = false);
  form.hidden = true;
  member.hidden = !user;
  identity.textContent = user?.email ?? guestMessage;
  syncAccount = user ? change : null;
  Object.assign(state, user ? { liked: new Set(), saved: new Set() } : deviceState());
  if (!user && authError) {
    history.replaceState(null, '', location.pathname);
    accountMessage.textContent = authError === 'access_denied'
      ? 'Connexion annulée. Vous pouvez réessayer ou utiliser votre e-mail.'
      : 'Connexion impossible. Réessayez ou utilisez votre e-mail.';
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
    accountMessage.textContent = 'Connexion Microsoft EPITA indisponible. Réessayez ou utilisez votre e-mail.';
    microsoft.disabled = false;
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    microsoft.disabled = false;
    accountMessage.textContent = '';
  }
});

document.querySelectorAll('[data-auth]').forEach(button => {
  button.onclick = () => {
    const signup = button.dataset.auth === 'signup';
    form.dataset.mode = button.dataset.auth;
    form.querySelector('button').textContent = signup ? 'Confirmer mon inscription' : 'Connexion';
    form.elements.password.autocomplete = signup ? 'new-password' : 'current-password';
    accountMessage.textContent = '';
    form.hidden = false;
    form.elements.email.focus();
  };
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const signup = form.dataset.mode === 'signup';
  const credentials = Object.fromEntries(new FormData(form));
  form.querySelectorAll('button').forEach(button => button.disabled = true);
  try {
    const result = signup
      ? await db.auth.signUp({ ...credentials, options: { emailRedirectTo: location.origin } })
      : await db.auth.signInWithPassword(credentials);
    if (result.error) throw result.error;
    form.reset();
    if (!result.data.session) accountMessage.textContent = 'Consultez votre messagerie pour confirmer votre inscription.';
  } catch {
    accountMessage.textContent = signup ? 'Inscription impossible. Vérifiez votre adresse et votre mot de passe.'
      : 'Connexion impossible. Vérifiez vos identifiants et la confirmation de votre e-mail.';
  } finally {
    form.querySelectorAll('button').forEach(button => button.disabled = false);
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
  const version = generation;
  reading = true;
  try {
    const feed = await readFeed();
    if (version !== generation) return;
    if (busy) return queueFeedUpdate();
    if (notice.textContent === retryMessage) notice.textContent = '';
    const changed = JSON.stringify(feed) !== JSON.stringify(articles);
    if (manual || changed) void refreshRanking();
    if (changed) {
      articles = feed;
      updateMerge();
      render();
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

const watchPanel = document.querySelector('#watch');
watchPanel.hidden = false;
watchPanel.addEventListener('toggle', async () => {
  if (!watchPanel.open) return;
  const display = watchPanel.querySelector('div');
  display.textContent = 'Lecture du dernier relevé…';
  try {
    const reports = usePublicCache ? await publicRows('watch')
      : await pages(() => db.from('signal_watch').select('report,checked_at').order('publisher'));
    if (!reports.length) throw new Error();
    const available = reports.filter(row => row.report.total > 0).length;
    const latest = new Date(Math.max(...reports.map(row => Date.parse(row.checked_at))));
    const date = latest.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' });
    display.innerHTML = `<strong>${available} sur ${reports.length} avec des éléments datés</strong>
      <p>Dernier relevé le ${date} à Paris. Les agrégateurs servent au repérage. La date de publication vient de la source.</p>
      ${reports.sort((a, b) => Number(!!b.report.note) - Number(!!a.report.note)).map(({ report: row }) =>
        `<a href="${escapeText(safeLink(row.url)?.href)}" rel="noopener noreferrer" target="_blank">
          <strong>${escapeText(row.publisher)}</strong><small>${escapeText(row.note || `${row.total} éléments datés · dernier le ${row.latest}`)}</small></a>`).join('')}`;
  } catch {
    display.textContent = 'Le relevé des sources est temporairement indisponible.';
  }
});
