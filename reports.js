// Reports go directly to Supabase, never through the public feed cache.
export function setupReports(db) {
  const report = document.querySelector('#report');
  const message = document.querySelector('#report-message');
  const category = document.querySelector('#report-category');
  const problemHint = message.placeholder;
  function updateHint() {
    message.placeholder = category.value === 'suggestion'
      ? 'Que pourrait-on améliorer dans Signal ? En quoi cela vous aiderait-il ?' : problemHint;
  }
  category.onchange = updateHint;
  const form = document.querySelector('#report-form');
  const submit = form.querySelector('button');
  const status = document.querySelector('#report-status');
  const admin = document.querySelector('#open-inbox');
  const inbox = document.querySelector('#inbox');
  const list = document.querySelector('#report-list');
  const more = document.querySelector('#more-reports');
  const inboxStatus = document.querySelector('#inbox-status');
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
  let session = 0;
  let request = 0;
  let cursor;

  function updateForm() {
    document.querySelector('#report-count').textContent = message.value.length + ' / 2 000';
    submit.disabled = message.readOnly || !message.value.trim();
  }
  message.addEventListener('input', updateForm);
  const open = document.querySelector('#open-report');
  open.hidden = false;
  open.onclick = () => {
    document.querySelector('#account-message').textContent = '';
    report.showModal();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const version = session;
    message.readOnly = category.disabled = true;
    updateForm();
    status.textContent = 'Envoi en cours…';
    try {
      await db.from('signal_reports').insert({ category: category.value, message: message.value.trim() }).throwOnError();
      if (version !== session) return;
      form.reset();
      updateHint();
      status.textContent = '';
      report.close();
      document.querySelector('#account-message').textContent = 'Merci, votre message a été envoyé.';
    } catch {
      if (version === session) status.textContent = 'Envoi impossible. Votre texte est conservé ici pour réessayer.';
    } finally {
      if (version === session) {
        message.readOnly = category.disabled = false;
        updateForm();
      }
    }
  };

  function clearInbox() {
    request++;
    list.replaceChildren();
    cursor = null;
    inboxStatus.textContent = '';
    more.hidden = true;
  }
  async function loadReports() {
    if (admin.hidden || !inbox.open) return;
    const version = ++request;
    more.hidden = true;
    inboxStatus.textContent = 'Chargement des messages…';
    try {
      let query = db.from('signal_reports').select('id,created_at,category,message').order('id', { ascending: false });
      if (cursor) query = query.lt('id', cursor);
      const { data } = await query.limit(26).throwOnError();
      if (version !== request || !inbox.open) return;
      for (const row of data.slice(0, 25)) {
        const article = document.createElement('article');
        const time = document.createElement('time');
        time.dateTime = row.created_at;
        time.textContent = date.format(new Date(row.created_at));
        const body = document.createElement('p');
        body.textContent = row.message;
        const tag = document.createElement('strong');
        tag.textContent = row.category === 'suggestion' ? 'Recommandation' : 'Problème';
        article.append(tag, time, body);
        list.append(article);
        cursor = row.id;
      }
      inboxStatus.textContent = list.childElementCount ? '' : 'Aucun message pour le moment.';
      more.textContent = 'Voir les précédents';
      more.hidden = data.length <= 25;
    } catch {
      if (version !== request) return;
      inboxStatus.textContent = 'Lecture des messages impossible.';
      more.textContent = 'Réessayer';
      more.hidden = false;
    }
  }
  admin.onclick = () => {
    if (admin.hidden) return;
    inbox.showModal();
    void loadReports();
  };
  inbox.onclose = clearInbox;
  more.onclick = loadReports;

  return async user => {
    const version = ++session;
    admin.hidden = true;
    clearInbox();
    inbox.close();
    report.close();
    form.reset();
    updateHint();
    message.readOnly = category.disabled = false;
    status.textContent = '';
    updateForm();
    if (!user) return;
    const { data, error } = await db.rpc('signal_is_report_admin');
    if (version === session && !error && data === true) admin.hidden = false;
  };
}
