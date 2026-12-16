import { createClient } from '@supabase/supabase-js';

const db = createClient(PROJECT_URL, PUBLIC_KEY);
const account = document.querySelector('#account');
const form = document.querySelector('#login');
const member = document.querySelector('#member');
const identity = document.querySelector('#identity');
const guestMessage = identity.textContent;
const accountMessage = document.querySelector('#account-message');
const notice = document.querySelector('#notice');
const merge = document.querySelector('#merge');
const tables = { liked: 'likes', saved: 'bookmarks' };
let user;
let generation = 0;
let busy = false;
let loaded = false;

function deviceState() {
  let data;
  try { data = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  return {
    liked: new Set(Array.isArray(data?.liked) ? data.liked : []),
    saved: new Set(Array.isArray(data?.saved) ? data.saved : []),
    role: roleOptions.has(data?.role) ? data.role : 'CEO',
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

async function readFeed() {
  const rows = await pages(() => db.from('signal_feed').select('*')
    .order('date', { ascending: false }).order('id'));
  if (!rows.length || rows.some(row => !/^[a-zA-Z0-9_-]+$/.test(row.id)
      || !Object.hasOwn(topics, row.topic) || !/^https:\/\//.test(row.url)
      || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)))) {
    throw new Error('Fil indisponible');
  }
  return rows;
}

async function readProfile(id) {
  const interactions = table => pages(() => db.from(table).select('article_id')
    .eq('user_id', id).order('article_id'));
  const [profile, likes, bookmarks] = await Promise.all([
    db.from('profiles').select('preferred_role').eq('id', id).single().throwOnError(),
    interactions('likes'), interactions('bookmarks'),
  ]);
  return {
    role: profile.data.preferred_role,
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
    const [feed, profile] = await Promise.all([readFeed(), user ? readProfile(user.id) : null]);
    if (version !== generation) return;
    articles = feed;
    if (profile) Object.assign(state, profile);
    loaded = true;
    notice.textContent = '';
    updateMerge();
    render();
  } catch {
    if (version === generation) {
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

async function change({ role, action, id, importing }) {
  if (busy || !loaded || !user) return;
  busy = true;
  document.querySelectorAll('[data-role], [data-action], #merge').forEach(button => button.disabled = true);
  const version = generation;
  const owner = user.id;
  notice.textContent = '';
  try {
    if (role) {
      await db.from('profiles').update({ preferred_role: role }).eq('id', owner)
        .select('id').single().throwOnError();
      if (version === generation) state.role = role;
    } else if (importing) {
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
    document.querySelectorAll('[data-role], [data-action], #merge').forEach(button => button.disabled = false);
  }
}

function sessionChanged(session) {
  const next = session?.user ?? null;
  if (next?.id === user?.id && user !== undefined) return;
  user = next;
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
  Object.assign(state, user ? { liked: new Set(), saved: new Set(), role: 'CEO' } : deviceState());
  render();
  void refresh();
}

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
  if (!document.hidden && !busy && user !== undefined) void refresh();
});
