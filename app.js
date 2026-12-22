'use strict';

const $ = selector => document.querySelector(selector);
const icons = {
  moon: '<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  sort: '<path d="M4 5h11M4 11h7M4 17h4M17 9v11m-4-4 4 4 4-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="8"/><path d="m16.5 16.5 5 5"/>',
  person: '<circle cx="12" cy="7.5" r="4.5"/><path d="M4 21a8 7 0 0 1 16 0"/>',
  home: '<path d="M3 10 12 2l9 8v11h-7v-7h-4v7H3z"/>',
  compass: '<circle cx="12" cy="12" r="10"/><path d="m16.5 7.5-3 6-6 3 3-6z"/>',
  heart: '<path d="M20.8 4.7a5.3 5.3 0 0 0-7.5 0L12 6l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5L12 21l8.8-8.8a5.3 5.3 0 0 0 0-7.5Z"/>',
  bookmark: '<path d="M5 3h14v18l-7-5-7 5z"/>',
  more: '<path stroke-width="3.2" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  share: '<path d="M3 20c1-8 5-11 11-11V4l8 8-8 8v-5c-5 0-8 .8-11 5Z"/>',
  send: '<path d="M12 15V2m-4 4 4-4 4 4M7 9H4v13h16V9h-3"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  external: '<path d="M6 18 19 5M7 5h12v12"/>',
  back: '<path d="m15 3-9 9 9 9"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  target: '<circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="5"/><path d="m11 13 7-7h3l2-3h-2V1l-3 2v3"/>',
  finance: '<ellipse cx="9" cy="6" rx="7" ry="3"/><path d="M2 6v11c0 3 5 4 9 3M2 11c0 2 3 3 7 3M16 6v3"/><circle cx="16.5" cy="15.5" r="5.5"/>',
  shield: '<path d="M12 2 3 5v6c0 5 4 9 9 11 5-2 9-6 9-11V5zM8 12l3 3 5-6"/>',
  link: '<path d="m10 14 4-4m-6 1-3 3a4 4 0 0 0 6 6l4-4m1-3 3-3a4 4 0 0 0-6-6L9 8"/>',
  report: '<path d="M5 21V4m0 1c5-5 9 4 15-1v10c-6 5-10-4-15 1"/>',
  inbox: '<path d="M3 13 6 4h12l3 9v7H3zM3 13h5l2 3h4l2-3h5"/>',
  logout: '<path d="M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5"/>',
};
const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${icons[name]}</svg>`;
document.querySelectorAll('[data-icon]').forEach(node => node.innerHTML = icon(node.dataset.icon));

function renderTheme() {
  applyTheme();
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon');
  $('#theme').title = dark ? 'Passer en mode clair' : 'Passer en mode sombre';
  $('#theme').setAttribute('aria-pressed', dark);
}
$('#theme').onclick = () => {
  themePreference = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('signal-theme', themePreference); } catch {}
  renderTheme();
};
systemDark.addEventListener('change', renderTheme);
renderTheme();

// Keep the original guest key and preference so older installations can import their choices.
const storageKey = 'signal-veille-v1';
const roleOptions = new Set(['CEO', 'DSI']);
let stored;
try { stored = JSON.parse(localStorage.getItem(storageKey)); } catch {}
const state = {
  role: roleOptions.has(stored?.role) ? stored.role : 'CEO',
  liked: new Set(Array.isArray(stored?.liked) ? stored.liked : []),
  saved: new Set(Array.isArray(stored?.saved) ? stored.saved : []),
  page: 'feed', topic: 'all',
};
// Deferred scripts run in order after parsing, so the connected build is identifiable
// before its sync bundle runs. Keep bundled stories out of every view until needed.
let feedPending = Boolean($('script[src="sync.js"]'));
let articles = feedPending ? [] : window.signalFeed.map(displayArticle);
let syncAccount;
let refreshRanking;
let refreshFeed;
let loadRemoteFeed;
let loadTopicFeed;
let loadPersonalFeed;
let refreshSearch;
let searchResult;
let feedHasMore = false;
let feedExpansionPending = false;
let remoteFeedAvailable = false;
const topicFeeds = new Map();
const pendingTopics = new Set();
const failedTopics = new Set();
const additionalArticles = new Map();
const unavailablePersonalArticles = new Set();
const personalPage = () => ['saved', 'liked'].includes(state.page);
const mobileLayout = matchMedia('(max-width: 849px)');
const main = $('main');
const scrollArea = () => mobileLayout.matches ? main : window;
let likeCounts = new Map();
let rankingStatus = 'Classement indisponible en mode local.';
let sortLikes = false;
try { sortLikes = localStorage.getItem('signal-sort') === 'likes'; } catch {}
const rankingActive = () => ['feed', 'explore'].includes(state.page) && (state.topic === 'popular' || sortLikes);
$('#sort-likes').onclick = () => {
  sortLikes = !sortLikes;
  try { localStorage.setItem('signal-sort', sortLikes ? 'likes' : 'default'); } catch {}
  render();
  if (sortLikes) refreshRanking?.();
  requestFeedForView();
};
const topics = { ai: 'IA', models: 'Modèles IA', cloud: 'Cloud', cyber: 'Cybersécurité', tech: 'Tech' };
const stories = $('#stories');
const heading = $('#heading');
const detail = $('#detail');
const query = $('#query');
const profileMenu = $('#account');
const optionsMenu = $('#options');
function displayArticle(a) {
  if (!a.generated || a.reviewed) return a;
  const title = ['archive', 'ai'].includes(a.brief?.origin) && a.brief?.titre;
  if (a.brief?.origin === 'archive' && title) {
    // Replace the entire preliminary version, including its recommendations and search terms.
    return { ...a, title, summary: a.brief.faits, meaning: a.brief.valeur, CEO: null, board: null, DSI: null };
  }
  if (a.ai_checked) return a;
  return { ...a, sourceOnly: true, title: title || a.source_title || `Lire la source · ${a.publisher}`,
    summary: null, meaning: null, CEO: null, board: null, DSI: null };
}
const escapeText = text => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const simplify = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const dayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' });
const hourFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

function timestamp(a, expanded = false) {
  const hasTime = a.published_at && Number.isFinite(Date.parse(a.published_at));
  const instant = new Date(hasTime ? a.published_at : a.date);
  const day = dayFormat.format(instant);
  const time = hasTime ? ' · ' + hourFormat.format(instant).replace(':', ' h ') : '';
  const label = hasTime ? 'Heure de Paris' : 'Heure non précisée';
  const context = expanded ? ' · ' + (hasTime ? 'Paris' : 'heure non précisée') : '';
  return `<time datetime="${escapeText(hasTime ? a.published_at : a.date)}" title="${label}">${day}${time}</time>${context}`;
}

const extraSections = [
  ['entreprise', 'L’entreprise ou l’acteur concerné'],
  ['secteur', 'Le secteur à 360°'],
  ['objectifs', 'Les objectifs de l’annonce'],
  ['technologie', 'La technologie et son fonctionnement'],
  ['valeur', 'La valeur ajoutée'],
  ['si', 'Les impacts sur les systèmes d’information'],
  ['metiers', 'Les métiers et les modèles économiques'],
  ['historique', 'Les évolutions des dernières années'],
  ['strategie', 'L’analyse stratégique'],
  ['critique', 'L’analyse critique'],
];

function safeLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

const imageHosts = new Set([
  'cdn.lesnumeriques.com', 'cms.therecord.media', 'i0.wp.com', 'spacenews.com',
  'img.frandroid.com', 'img.numerama.com', 'yqintl.alicdn.com',
  'assets.bwbx.io', 'assets.claude.com', 'assets.new.siemens.com', 'aws.amazon.com',
  'blog.cloudflare.com', 'blogs.nvidia.com', 'cdn.arstechnica.net', 'cdn.vox-cdn.com',
  'd1.awsstatic.com', 'huggingface.co', 'image.cnbcfm.com', 'images.ctfassets.net',
  'images.frandroid.com', 'images.ft.com', 'img.lemde.fr', 'media.wired.com',
  'mistral.ai', 'next.ink', 'platform.theverge.com', 'pr.tsmc.com',
  'storage.googleapis.com', 'techcrunch.com', 'tii.imgix.net', 'wp.technologyreview.com',
  'www.apple.com', 'www.microsoft.com', 'www.numerama.com',
]);
const failedImages = new Set();
function artwork(a) {
  const url = safeLink(a.image_url);
  if (!url || url.port || !imageHosts.has(url.hostname) || failedImages.has(url.href)) return '';
  return escapeText(url.href);
}

document.addEventListener('error', event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.matches('.emblem img')) {
    failedImages.add(img.getAttribute('src'));
    img.replaceWith(img.dataset.initials);
  } else if (img.matches('.slide img, .cover')) {
    failedImages.add(img.src);
    (img.closest('.carousel') || img).remove();
  }
}, true);

function coverage(a, expanded = false) {
  const refs = a.coverage?.sources?.filter(row => safeLink(row.url)) || [];
  const first = refs[0];
  const note = a.coverage?.checks?.length
    ? 'Les extraits de médias distincts concordent selon le contrôle IA. Leur indépendance reste à vérifier.'
    : refs.length > 1 ? 'Plusieurs publications peuvent reprendre la même annonce. Confirmation indépendante non établie.'
      : 'Source unique · Confirmation indépendante non établie.';
  const group = first?.group || (a.publisher === 'Ars Technica' ? 'media' : 'primary');
  const label = a.brief?.nature || first?.nature || (group === 'primary' ? 'Publication de l’organisation' : 'Information rapportée');
  const access = a.brief?.excerpt_only ? ' Analyse fondée sur l’extrait public. Article intégral non vérifié.' : '';
  const conflict = label === 'Communiqué des partenaires' ? ' Les partenaires sont à l’origine du communiqué.'
    : group === 'primary' && label !== 'Opinion' ? ' L’organisation présente ses propres travaux ou ceux de ses clients.' : '';
  return `<div class="coverage">
    <span class="kind">${escapeText(label)}</span>
    ${refs.length > 1 ? `<details class="sources">
      <summary>${icon('link')} ${refs.length} sources</summary>
      ${refs.map(row => `<a target="_blank" rel="noopener noreferrer" href="${escapeText(row.url)}">
        <span>${escapeText(row.publisher)}<small>${timestamp(row)} · ${escapeText(row.nature)}</small></span>${icon('external')}</a>`).join('')}
      ${expanded ? '' : `<p>${note}</p>`}
    </details>` : ''}
  </div>${expanded ? `<p class="verification">${note}${conflict}${access}</p>` : ''}`;
}

function dossier(a) {
  const brief = a.brief || {};
  const seen = new Set();
  const take = value => {
    if (!value || seen.has(value)) return '';
    seen.add(value);
    return `<p>${escapeText(value)}</p>`;
  };
  const facts = take(brief.faits || a.summary || a.title);
  const analysis = take(brief.analyse);
  const takeaway = take(brief.synthese);
  const decision = take(brief.messages || a.CEO);
  const fallback = { si: a.DSI, metiers: a.board, valeur: a.meaning };
  const extra = extraSections.map(([key, label]) => {
    const text = take(brief[key] || fallback[key]);
    if (!text) return '';
    const ref = safeLink(brief.references?.[key]);
    return `<details data-section="${key}"><summary>${label}</summary>${text}
      ${ref ? `<a href="${escapeText(ref.href)}" target="_blank" rel="noopener noreferrer">${escapeText(ref.hostname.replace(/^www\./, ''))} ${icon('external')}</a>` : ''}
    </details>`;
  }).join('');
  return `<div class="brief">
    <section data-section="faits"><h3>Les faits</h3>${facts}</section>
    ${analysis ? `<h3>Ce que ça change</h3>${analysis}`
      : '<p class="unavailable">Décryptage partiel. Seuls les éléments disponibles sont présentés.</p>'}
    ${extra ? `<div class="brief-head"><strong>Pour aller plus loin</strong><button data-expand>Tout ouvrir</button></div>${extra}` : ''}
    ${takeaway || decision ? `<section class="decision" data-section="messages"><h3>Les messages clés à retenir</h3>${takeaway}
      ${decision ? `<strong>À vérifier</strong>${decision}` : ''}</section>` : ''}
  </div>`;
}

detail.addEventListener('click', event => {
  const button = event.target.closest('[data-expand]');
  if (!button) return;
  const rows = [...detail.querySelectorAll('.brief details')];
  const expand = rows.some(row => !row.open);
  rows.forEach(row => row.open = expand);
});
detail.addEventListener('toggle', event => {
  if (!event.target.matches('.brief details')) return;
  detail.querySelector('[data-expand]').textContent = detail.querySelector('.brief details:not([open])') ? 'Tout ouvrir' : 'Tout fermer';
}, true);


function disclosure(a) {
  if (a.brief?.origin === 'archive') return 'Analyse des archives assistée par IA';
  if (!a.generated) return 'Rédaction Signal';
  if (a.reviewed) return 'Synthèse IA relue';
  if (a.ai_checked) return 'Synthèse IA · Contrôle automatique par IA';
  return 'Source originale';
}

const publisherLogos = {
  'AMD': 'amd.png',
  'ASML': 'asml.ico',
  'AWS Blogs': 'aws.png',
  'AWS': 'aws.png',
  'Ahead of AI': 'aheadofai.png',
  'Alibaba Cloud': 'alibaba.png',
  'Anthropic News': 'anthropic.ico',
  'Anthropic': 'anthropic.ico',
  'Apple': 'apple.ico',
  'Ars Technica': 'ars.ico',
  'Artificial Analysis': 'artificialanalysis.ico',
  'Benedict Evans': 'ben.png',
  'BioPharma Dive': 'biopharma.ico',
  'Bloomberg Technology': 'bloomberg.ico',
  'Brian Krebs': 'krebs.ico',
  'CNBC Technology': 'cnbc.png',
  'Cloudflare': 'cloudflare.png',
  'DeepMind': 'deepmind.ico',
  'DeepSeek': 'deepseek.png',
  'ESA': 'esa.png',
  'Financial Times': 'ft.png',
  'Frandroid': 'frandroid.jpg',
  'GitHub Trending': 'github.ico',
  'Google Blog': 'google.ico',
  'Google DeepMind': 'deepmind.ico',
  'Google Research': 'google.ico',
  'Google Scholar': 'scholar.ico',
  'Google': 'google.ico',
  'Hacker News': 'hn.ico',
  'Hugging Face Papers': 'huggingface.png',
  'Hugging Face': 'huggingface.png',
  'IBM': 'ibm.ico',
  'ICLR': 'iclr.png',
  'ICML': 'icml.png',
  'IEEE Spectrum': 'ieee.png',
  'Intel': 'intel.ico',
  'Interconnects': 'interconnects.png',
  'Jeff Geerling': 'geerling.ico',
  'LMArena': 'lmarena.ico',
  'Latent Space': 'latentspace.png',
  'Le Monde Pixels': 'lemonde.png',
  'Les Numériques': 'lesnumeriques.ico',
  'Les Échos': 'lesechos.jpg',
  'L’Usine Digitale': 'usinedigitale.png',
  'MIT CSAIL': 'csail.ico',
  'MIT Technology Review': 'technologyreview.png',
  'Maddyness': 'maddyness.png',
  'Meta AI': 'meta.jpg',
  'Microsoft Research': 'microsoft.ico',
  'Microsoft Security': 'microsoft.ico',
  'Microsoft': 'microsoft.ico',
  'Mistral AI': 'mistral.ico',
  'NVIDIA': 'nvidia.ico',
  'Nature': 'nature.png',
  'NeurIPS': 'neurips.png',
  'Next': 'next.png',
  'Numerama': 'numerama.ico',
  'One Useful Thing': 'onething.jpg',
  'OpenAI': 'openai.ico',
  'Product Hunt': 'producthunt.png',
  'Qwen': 'qwen.ico',
  'Reuters': 'reuters.ico',
  'Science': 'science.png',
  'SemiAnalysis': 'semianalysis.png',
  'Siemens': 'siemens.png',
  'Simon Willison': 'simonw.ico',
  'SpaceNews': 'spacenews.png',
  'Stanford HAI': 'stanford.png',
  'Stratechery': 'stratechery.ico',
  'TLDR': 'tldr.png',
  'TSMC': 'tsmc.png',
  'TechCrunch': 'techcrunch.webp',
  'Techmeme': 'techmeme.ico',
  'The Batch': 'thebatch.ico',
  'The Decoder': 'decoder.ico',
  'The Information': 'information.png',
  'The Pragmatic Engineer': 'pragmatic.png',
  'The Record': 'therecord.ico',
  'The Verge': 'theverge.ico',
  'Troy Hunt': 'troy.png',
  'Utility Dive': 'utility.ico',
  'WIRED': 'wired.ico',
  'Zscaler': 'zscaler.png',
  'arXiv': 'arxiv.png',
  'xAI': 'xai.ico',
};

function publisher(a, expanded = false) {
  const logo = Object.hasOwn(publisherLogos, a.publisher) && 'logos/' + publisherLogos[a.publisher];
  const initials = escapeText(a.publisher.length <= 3 ? a.publisher
    : a.publisher.split(/\s+/).slice(0, 2).map(word => word[0]).join(''));
  const mark = logo && !failedImages.has(logo)
    ? `<img src="${logo}" alt="" data-initials="${initials}" decoding="async">` : initials;
  return `<a class="publisher" href="${escapeText(a.url)}" target="_blank" rel="noopener noreferrer">
    <span class="emblem" aria-hidden="true">${mark}</span>
    <span><strong>${escapeText(a.publisher)}</strong><span class="meta">${timestamp(a, expanded)}</span></span>
    <span class="sr-only">Lire la source dans un nouvel onglet</span>${expanded ? icon('external') : ''}
  </a>`;
}

function actionButton(id, action) {
  const liked = action === 'liked';
  return `<button class="icon-button" data-action="${action}" data-id="${id}" aria-pressed="${state[action].has(id)}"
    aria-label="${liked ? 'J’aime' : 'Enregistrer dans les favoris'}">${icon(liked ? 'heart' : 'bookmark')}</button>`;
}

const shareButton = (id, symbol) => `<button class="icon-button" data-share="${id}" aria-label="Partager">${icon(symbol)}</button>`;

function card(a, first) {
  const image = artwork(a);
  const slides = [
    ['Visuel de la source', ''],
    ['À retenir', a.brief?.synthese || a.brief?.messages || a.meaning || a.CEO],
    ['Impacts sur les SI', a.brief?.si || a.DSI],
  ].filter(([, value], i) => !i || value);
  const summary = a.brief?.faits || a.summary;
  return `<article class="card" data-id="${a.id}" aria-labelledby="title-${a.id}">
    <div class="byline">
      ${publisher(a)}
      <button class="icon-button" data-options="${a.id}" aria-label="Plus d’options" aria-haspopup="dialog">${icon('more')}</button>
    </div>
    ${!image ? '' : `<div class="carousel" role="group" aria-label="Aperçu de l’article" aria-roledescription="carrousel">
      <div class="slides">
        ${slides.map(([label, text], i) => `<button class="slide" data-open="${a.id}" aria-label="${label}. ${escapeText(text || a.title)}. Ouvrir le décryptage" tabindex="${i ? -1 : 0}">
          ${i ? `<span class="note"><strong>${label}</strong><span>${escapeText(text)}</span></span>`
            : `<img src="${image}" referrerpolicy="no-referrer" alt="" ${first ? 'fetchpriority="high"' : 'loading="lazy"'}>`}
        </button>`).join('')}
      </div>
      ${slides.length > 1 ? `<span class="ordinal" aria-hidden="true">1/${slides.length}</span>
      <div class="dots">${slides.map(([label], i) =>
        `<button data-slide="${i}" aria-label="${i + 1} sur ${slides.length}, ${label}" aria-current="${i === 0}"></button>`).join('')}</div>` : ''}
    </div>`}
    <div class="content">
      ${coverage(a)}
      <h2 class="headline" id="title-${a.id}"><button data-open="${a.id}">${escapeText(a.title)}</button></h2>
      ${summary && summary !== a.title ? `<p class="summary">${escapeText(summary)}</p>` : ''}
      <button class="more" data-open="${a.id}"><span>${a.sourceOnly && !a.brief?.messages ? 'Voir les informations disponibles' : 'Lire le décryptage'}</span>${icon('arrow')}</button>
      ${a.sourceOnly && !a.brief?.messages ? `<a class="more" href="${escapeText(a.url)}" target="_blank" rel="noopener noreferrer"><span>Lire la source</span>${icon('external')}</a>` : ''}
      <div class="actions">${actionButton(a.id, 'liked')}<span class="like-count"></span>${shareButton(a.id, 'share')}${actionButton(a.id, 'saved')}</div>
    </div>
  </article>`;
}

function analysis(a) {
  const img = artwork(a);
  const info = { archive: 'Analyse des archives assistée par IA', ai: 'Décryptage IA · Contrôle automatique',
    source: 'Analyse partielle · Données disponibles' }[a.brief?.origin] || disclosure(a);
  return `${img ? `<img class="cover" src="${img}" referrerpolicy="no-referrer" alt="">` : ''}
    ${publisher(a, true)}
    <div class="content">
      ${coverage(a, true)}
      <h2 class="headline" id="detail-title">${escapeText(a.title)}</h2>
      ${a.source_title && a.source_title !== a.title ? `<details class="original-title"><summary>Titre original</summary><p>${escapeText(a.source_title)}</p></details>` : ''}
      ${dossier(a)}
      <p class="disclosure">Rubrique ${topics[a.topic]} · ${info}</p>
      <a class="primary" target="_blank" href="${escapeText(a.url)}" rel="noopener noreferrer">Lire la source ${icon('external')}</a>
    </div>`;
}


function updateSlides(track) {
  const index = Math.max(0, Math.min(track.children.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
  const container = track.parentElement;
  container.querySelector('.ordinal').textContent = `${index + 1}/${track.children.length}`;
  container.querySelectorAll('[data-slide]').forEach((dot, i) => {
    dot.setAttribute('aria-current', i === index);
    track.children[i].tabIndex = i === index ? 0 : -1;
  });
}

function goToSlide(track, index) {
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  track.scrollTo({ left: index * track.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
}

stories.addEventListener('scroll', event => {
  if (event.target.classList?.contains('slides') && event.target.clientWidth) updateSlides(event.target);
}, { capture: true, passive: true });

stories.addEventListener('keydown', event => {
  const track = event.target.closest('.slides');
  if (!track || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const current = Math.round(track.scrollLeft / track.clientWidth);
  const index = current + (event.key === 'ArrowLeft' ? -1 : 1);
  if (!track.children[index]) return;
  goToSlide(track, index);
  track.children[index].focus({ preventScroll: true });
});

const articleById = id => currentSearch()?.rows.find(a => a.id === id)
  || activeTopicFeed()?.feed.find(a => a.id === id)
  || articles.find(a => a.id === id) || additionalArticles.get(id);
const compareArticles = (a, b) => b.date.localeCompare(a.date)
  || (b.importance || 0) - (a.importance || 0)
  || (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0)
  || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const articleHash = id => '#actu/' + id;
function renderDetail() {
  const a = articleById(location.hash.match(/^#actu\/([\w-]+)$/)?.[1]);
  if (!a) {
    if (detail.open) detail.close();
    document.title = 'Signal · Veille tech';
    return;
  }
  const changed = detail.dataset.id !== a.id;
  if (changed) {
    detail.dataset.id = a.id;
    $('#detail-actions').innerHTML = shareButton(a.id, 'send') + actionButton(a.id, 'saved');
  }
  const markup = analysis(a);
  if (markup !== detail.lastMarkup) {
    $('#analysis').innerHTML = markup;
    detail.lastMarkup = markup;
  }
  if (!detail.open) {
    detail.showModal();
    detail.scrollTop = 0;
  }
  if (changed) detail.scrollTop = 0;
  document.title = a.title + ' · Signal';
  updateActions(detail);
}

function closeDetail() {
  if (history.state?.fromFeed) history.back();
  else {
    history.replaceState(null, '', location.pathname + location.search);
    renderDetail();
  }
}
window.addEventListener('hashchange', () => {
  renderDetail();
  requestFeedForView();
});
$('#back').onclick = closeDetail;
detail.addEventListener('cancel', event => {
  event.preventDefault();
  closeDetail();
});

function visibleArticles() {
  if (personalPage()) return [...state[state.page]].map(articleById).filter(Boolean).sort(compareArticles);
  if (remoteSearchParameters()) return currentSearch()?.rows || [];
  const terms = state.page === 'explore' ? simplify(query.value.trim()).split(/\s+/).filter(Boolean) : [];
  // Number of search terms found in the headline: those matches are listed before description-only ones.
  const titleHits = new Map();
  const rows = activeFeedTopic() ? activeTopicFeed()?.feed || [] : articles;
  const filtered = rows.filter(a => {
    if (a.grouped_into && (feedHasMore || articleById(a.grouped_into))) return false;
    if (state.topic === 'popular') {
      if (!likeCounts.has(a.id)) return false;
    } else if (state.topic !== 'all' && a.topic !== state.topic && !(state.topic === 'ai' && a.topic === 'models')) return false;
    if (!terms.length) return true;
    const fields = [a.title, a.source_title, a.summary, a.publisher, a.meaning, a.CEO, a.board, a.DSI, topics[a.topic],
      a.brief?.faits, a.brief?.analyse, a.brief?.messages, a.brief?.synthese,
      ...extraSections.map(([key]) => a.brief?.[key]), ...(a.coverage?.sources || []).map(row => row.publisher)];
    const searchable = simplify(fields.join(' '));
    if (!terms.every(term => searchable.includes(term))) return false;
    const title = simplify(a.title || '');
    titleHits.set(a.id, terms.filter(term => title.includes(term)).length);
    return true;
  });
  // Stable sort preserves editorial order for ties and articles without votes.
  const likes = rankingActive() ? a => likeCounts.get(a.id) || 0 : () => 0;
  if (terms.length || rankingActive()) filtered.sort((a, b) =>
    (titleHits.get(b.id) || 0) - (titleHits.get(a.id) || 0) || likes(b) - likes(a));
  return filtered;
}

function updateActions(root) {
  root.querySelectorAll('[data-action]').forEach(button => {
    const { action, id } = button.dataset;
    button.setAttribute('aria-pressed', state[action].has(id));
  });
}

// Preserve open carousels, focus and scroll position when the feed refreshes in the background.
function renderCards(list) {
  const existing = new Map([...stories.querySelectorAll('.card')].map(node => [node.dataset.id, node]));
  const top = mobileLayout.matches ? main.getBoundingClientRect().top : 0;
  const anchor = stories.getBoundingClientRect().top < top
    && [...existing.values()].find(node => node.getBoundingClientRect().bottom > top);
  const before = anchor && anchor.getBoundingClientRect().top;
  if (!list.length) {
    if (feedExpansionPending || searchLoading() || topicLoading()) {
      stories.innerHTML = '<p class="empty" role="status">Chargement des actualités…</p>';
      return;
    }
    if (currentSearch()?.error) {
      stories.innerHTML = '<p class="empty">La recherche est temporairement indisponible.</p>';
      return;
    }
    if (failedTopics.has(activeFeedTopic())) {
      stories.innerHTML = '<p class="empty">Cette rubrique est temporairement indisponible.</p>';
      return;
    }
    if (state.topic === 'popular' && !query.value.trim()) {
      stories.innerHTML = rankingStatus ? '' : `<div class="empty">${icon('heart')}
        <h2>Les plus aimées</h2><p>Aucune actualité n’a encore reçu de J’aime.</p>
        <p>Les J’aime des comptes connectés alimentent ce classement.</p></div>`;
      return;
    }
    const message = {
      liked: 'Les actualités que vous aimez apparaîtront ici.',
      saved: 'Touchez le marque-page sous une actualité pour la retrouver ici.',
      explore: 'Aucun résultat. Essayez un autre mot-clé ou un autre sujet.',
    }[state.page] || 'Aucune actualité pour ce sujet pour le moment.';
    stories.innerHTML = `<p class="empty">${message}</p>`;
    return;
  }
  stories.querySelector('.empty')?.remove();
  list.forEach((a, index) => {
    let node = existing.get(a.id);
    const signature = JSON.stringify(a);
    if (!node || node.signature !== signature) {
      node?.remove();
      const template = document.createElement('template');
      template.innerHTML = card(a, index === 0);
      node = template.content.firstElementChild;
      node.signature = signature;
    }
    existing.delete(a.id);
    const count = rankingActive() && likeCounts.get(a.id);
    node.querySelector('.like-count').textContent = count ? count.toLocaleString('fr-FR') + ' J’aime' : '';
    const current = stories.children[index];
    if (current !== node) stories.insertBefore(node, current || null);
  });
  existing.forEach(node => node.remove());
  if (anchor?.isConnected) scrollArea().scrollBy(0, anchor.getBoundingClientRect().top - before);
  updateActions(stories);
}

let visibleLimit = 20;
let viewKey;
const loadMore = $('#load-more');

function remoteSearchParameters() {
  const text = simplify(query.value.trim()).replace(/\s+/g, ' ');
  return refreshSearch && state.page === 'explore' && text
    ? { search_text: text, search_topic: state.topic, search_rank_likes: rankingActive() } : null;
}

function currentSearch() {
  const params = remoteSearchParameters();
  return params && searchResult?.key === JSON.stringify(params) ? searchResult : null;
}

function searchLoading() {
  return Boolean(remoteSearchParameters() && (!currentSearch() || currentSearch().pending));
}

function needsFullFeed() {
  return rankingActive();
}

function activeFeedTopic() {
  return remoteFeedAvailable && !personalPage() && Object.hasOwn(topics, state.topic) ? state.topic : null;
}

function activeTopicFeed() {
  return topicFeeds.get(activeFeedTopic());
}

function topicLoading() {
  const topic = activeFeedTopic();
  return Boolean(topic && (pendingTopics.has(topic) || (!topicFeeds.has(topic) && !failedTopics.has(topic))));
}

function visibleFeedHasMore() {
  return activeFeedTopic() ? Boolean(activeTopicFeed()?.more) : feedHasMore;
}

function missingPersonalArticles() {
  return personalPage() ? [...state[state.page]].filter(id => !articleById(id) && !unavailablePersonalArticles.has(id)) : [];
}

function requestFeedForView() {
  const linkedId = location.hash.match(/^#actu\/([\w-]+)$/)?.[1];
  if (!feedPending && !feedExpansionPending && linkedId && !articleById(linkedId)
      && !unavailablePersonalArticles.has(linkedId) && loadPersonalFeed) {
    void loadPersonalFeed([linkedId]);
    return;
  }
  if (refreshSearch) {
    if (remoteSearchParameters()) {
      if (!feedPending) void refreshSearch();
      return;
    }
    void refreshSearch();
  }
  if (feedPending) return;
  const topic = activeFeedTopic();
  if (topic) {
    const feed = topicFeeds.get(topic);
    if (!pendingTopics.has(topic) && !failedTopics.has(topic)
        && (!feed || (feed.more && (needsFullFeed() || visibleArticles().length < visibleLimit)))) {
      void loadTopicFeed(topic, feed ? (needsFullFeed() ? 'all' : 'more') : 'refresh');
    }
    return;
  }
  if (feedExpansionPending) return;
  if (personalPage()) {
    const missing = missingPersonalArticles();
    if (missing.length) void loadPersonalFeed?.(missing);
    return;
  }
  if (!feedHasMore || !loadRemoteFeed) return;
  if (needsFullFeed()) void loadRemoteFeed(true);
  else if (visibleArticles().length < visibleLimit) void loadRemoteFeed();
}

loadMore.onclick = () => {
  if (remoteSearchParameters()) {
    const result = currentSearch();
    if (result?.error) {
      void refreshSearch(result.rows.length > 0, true);
      return;
    }
    visibleLimit += 20;
    render();
    if (result && result.rows.length < visibleLimit && result.next !== null) void refreshSearch(true);
    return;
  }
  const topic = activeFeedTopic();
  if (failedTopics.has(topic)) {
    void loadTopicFeed(topic, activeTopicFeed() ? 'more' : 'refresh');
    return;
  }
  visibleLimit += 20;
  render();
  requestFeedForView();
};

function render() {
  const page = state.page;
  heading.textContent = { feed: state.topic === 'popular' ? 'Les plus aimées' : 'À la une', explore: 'Explorer', saved: 'Mes favoris', liked: 'Mes J’aime' }[page];
  heading.classList.toggle('sr-only', page === 'feed');
  $('.search').hidden = page !== 'explore';
  $('.filters').hidden = page === 'saved' || page === 'liked';
  $('#sort-likes').hidden = $('.filters').hidden || state.topic === 'popular';
  $('#sort-likes').setAttribute('aria-pressed', sortLikes);
  $('#ranking-status').hidden = feedPending || !rankingActive() || !rankingStatus;
  $('#ranking-status').textContent = rankingStatus;
  $('[data-topic="all"]').textContent = page === 'explore' ? 'Tout' : 'À la une';
  document.querySelectorAll('[data-topic]').forEach(button => button.setAttribute('aria-pressed', button.dataset.topic === state.topic));
  document.querySelectorAll('.navigation [data-page]').forEach(button => {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('#feed-loading').hidden = !feedPending;
  const search = currentSearch();
  const loading = searchLoading() || topicLoading() || (!activeFeedTopic() && feedExpansionPending);
  stories.setAttribute('aria-busy', String(feedPending || loading));
  if (feedPending) return;
  const list = visibleArticles();
  $('#results').hidden = page !== 'explore';
  const total = search?.total ?? list.length;
  $('#results').textContent = search?.error ? 'Recherche interrompue. Réessayez.'
    : loading ? 'Chargement des résultats…'
    : `${total}${!remoteSearchParameters() && visibleFeedHasMore() ? '+' : ''} résultat${total !== 1 ? 's' : ''}`;
  for (const action of ['saved', 'liked']) {
    $('#' + action + '-total').textContent = [...state[action]].filter(id =>
      articleById(id) || (feedHasMore && !unavailablePersonalArticles.has(id))).length;
  }
  const initial = window.signalUser?.email?.[0]?.toUpperCase();
  $('.avatar').classList.toggle('member', Boolean(initial));
  if (initial) $('.avatar').textContent = initial;
  else $('.avatar').innerHTML = icon('person');
  const key = JSON.stringify([page, state.topic, query.value]);
  if (key !== viewKey) visibleLimit = 20;
  viewKey = key;
  renderCards(list.slice(0, visibleLimit));
  loadMore.hidden = remoteSearchParameters()
    ? !search || (!search.error && search.next === null && list.length <= visibleLimit)
    : !failedTopics.has(activeFeedTopic())
      && list.length <= visibleLimit && (personalPage() ? !loadPersonalFeed || !missingPersonalArticles().length : !visibleFeedHasMore());
  loadMore.disabled = loading;
  loadMore.textContent = loading ? 'Chargement…' : search?.error || failedTopics.has(activeFeedTopic())
    ? 'Réessayer' : 'Afficher plus d’actualités';
  $('#latest').innerHTML = articles.filter(a => !a.grouped_into).slice(0, 4).map(a =>
    `<button data-open="${a.id}"><span class="meta">${escapeText(a.publisher)} · ${timestamp(a)}</span><strong>${escapeText(a.title)}</strong></button>`).join('');
  renderDetail();
}

function showOfflineFeed() {
  if (!feedPending) return;
  feedPending = false;
  articles = window.signalFeed.map(displayArticle);
  $('#notice').textContent = 'Fil en ligne indisponible. Affichage des actualités enregistrées sur l’appareil.';
  render();
}

if (feedPending) {
  // A blocked bundle or a stalled connection must not leave the reader waiting forever.
  document.addEventListener('DOMContentLoaded', () => {
    if (!refreshFeed) showOfflineFeed();
  }, { once: true });
  setTimeout(showOfflineFeed, 15000);
}

// Keep the masthead outside the scrolling area. Claim only a downward drag at the top.
const pull = $('#pull');
let gesture;
let refreshing = false;
function resetPull() {
  gesture = null;
  pull.classList.remove('dragging');
  pull.style.height = '';
  pull.textContent = '';
}

main.addEventListener('touchstart', event => {
  if (refreshing) return;
  if (gesture) resetPull();
  if (!mobileLayout.matches || main.scrollTop > 0 || event.touches.length !== 1
      || event.target.closest('input')) return;
  const { clientX, clientY } = event.touches[0];
  gesture = { clientX, clientY, dragging: false, ready: false };
}, { passive: true });

main.addEventListener('touchmove', event => {
  if (!gesture) return;
  if (!event.cancelable || event.touches.length !== 1 || main.scrollTop > 0) return resetPull();
  const { clientX, clientY } = event.touches[0];
  const distance = clientY - gesture.clientY;
  if (!gesture.dragging) {
    if (Math.abs(distance) < 5 && Math.abs(clientX - gesture.clientX) < 5) return;
    if (distance <= Math.abs(clientX - gesture.clientX)) return resetPull();
    gesture.dragging = true;
    pull.classList.add('dragging');
  }
  event.preventDefault();
  gesture.ready = distance >= 100;
  pull.style.height = Math.min(80, Math.max(0, distance / 2)) + 'px';
  const label = gesture.ready ? 'Relâchez pour actualiser' : 'Tirez pour actualiser';
  if (pull.textContent !== label) pull.textContent = label;
}, { passive: false });

main.addEventListener('touchcancel', () => { if (gesture) resetPull(); });
main.addEventListener('touchend', async () => {
  if (!gesture) return;
  if (!gesture.ready) return resetPull();
  gesture = null;
  refreshing = true;
  pull.classList.remove('dragging');
  pull.style.height = '44px';
  pull.textContent = 'Actualisation…';
  try {
    if (feedPending) return;
    if (refreshFeed) await refreshFeed();
    else {
      articles = window.signalFeed.map(displayArticle);
      render();
      notify('Mode local · Actualités enregistrées sur l’appareil');
    }
  } finally {
    refreshing = false;
    resetPull();
  }
});

let toastTimer;
function notify(message) {
  const toast = $('#status');
  (detail.open ? detail : document.body).append(toast);
  toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 2200);
}

async function toggleAction(action, id) {
  const active = state[action].has(id);
  const removing = state.page === action && active;
  const current = removing && document.getElementById('title-' + id)?.closest('.card');
  const next = current && (current.nextElementSibling || current.previousElementSibling);
  let persisted = true;
  if (syncAccount) {
    await syncAccount({ action, id });
    if (state[action].has(id) === active) {
      notify($('#notice').textContent || 'Synchronisation en cours. Réessayez dans un instant.');
      return;
    }
  } else {
    if (active) state[action].delete(id);
    else state[action].add(id);
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        role: state.role, liked: [...state.liked], saved: [...state.saved],
      }));
    } catch { persisted = false; }
    render();
  }
  if (removing && !detail.open) (next?.querySelector(`[data-action="${action}"]`) || heading).focus();
  const message = action === 'liked' ? (active ? 'Mention J’aime retirée' : 'J’aime')
    : (active ? 'Retiré des favoris' : 'Ajouté aux favoris');
  notify(persisted ? message : message + ' pour cette session.');
}

function shareUrl(a) {
  if (!a) return $('link[rel="canonical"]').href;
  return location.protocol === 'file:' ? a.url : location.origin + location.pathname + articleHash(a.id);
}

function showOptions(a) {
  $('#options-title').textContent = a ? 'Cette actualité' : 'Partager SIGnaL';
  $('#origin').hidden = !a;
  $('#original').hidden = !a;
  $('#share-app-preview').hidden = Boolean(a);
  $('#share-app-native').hidden = Boolean(a) || !navigator.share;
  if (a) {
    $('#origin').textContent = `${a.publisher} · ${disclosure(a)}`;
    $('#original').href = a.url;
  }
  $('#copy').onclick = () => copyLink(a);
  $('#copy-url').hidden = true;
  $('#copy-url').value = shareUrl(a);
  $('#copy-status').textContent = '';
  if (!optionsMenu.open) optionsMenu.showModal();
}

async function copyLink(a) {
  try {
    await navigator.clipboard.writeText(shareUrl(a));
    optionsMenu.close();
    notify('Lien copié');
  } catch {
    showOptions(a);
    $('#copy-url').hidden = false;
    $('#copy-url').select();
    $('#copy-status').textContent = 'Copiez ce lien pour le partager.';
  }
}

async function share(a) {
  if (navigator.share) {
    try {
      const title = a?.title || $('meta[property="og:title"]').content;
      await navigator.share({ title, url: shareUrl(a) });
      if (!a) optionsMenu.close();
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  await copyLink(a);
}

$('#share-app').onclick = () => {
  profileMenu.close();
  showOptions();
};
$('#share-app-native').onclick = () => share();

profileMenu.addEventListener('close', () => {
  document.querySelectorAll('[data-profile]').forEach(button => button.setAttribute('aria-expanded', 'false'));
  $('#account-message').textContent = '';
});
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
    if (dialog === detail) closeDetail();
    else dialog.close();
  }
}));

// Scrub across the bottom bar without opening intermediate pages or the keyboard.
const navigation = $('.navigation');
const tabs = [...navigation.querySelectorAll('button')];
let drag;
let ignoreDragClick = false;

// Do not let a quick horizontal swipe start inertia that swallows the next tap.
navigation.addEventListener('touchmove', event => {
  if (event.cancelable && event.touches.length === 1 && drag?.sliding) event.preventDefault();
}, { passive: false });

navigation.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  ignoreDragClick = false;
  if (!mobileLayout.matches) return;
  const first = tabs[0].getBoundingClientRect();
  drag = {
    id: event.pointerId, x: event.clientX, y: event.clientY, sliding: false,
    bounds: navigation.getBoundingClientRect(), start: first.left, width: first.width,
  };
  (event.target.closest('button') || navigation).setPointerCapture(event.pointerId);
});

function tabAt(x, y) {
  const { bounds, start, width } = drag;
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  const index = Math.floor((x - start) / width);
  return tabs[Math.max(0, Math.min(index, tabs.length - 1))];
}

navigation.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  if (!drag.sliding) {
    const distance = Math.abs(event.clientX - drag.x);
    if (distance < 6 || distance < Math.abs(event.clientY - drag.y)) return;
    drag.sliding = true;
    ignoreDragClick = true;
  }
  const target = tabAt(event.clientX, event.clientY);
  navigation.classList.toggle('sliding', Boolean(target));
  tabs.forEach(tab => tab.classList.toggle('preview', tab === target));
  if (target) {
    const { start, width } = drag;
    const offset = Math.max(0, Math.min(event.clientX - start - width / 2, (tabs.length - 1) * width));
    navigation.style.setProperty('--slide-x', offset + 'px');
  }
});

function endSlide(event) {
  if (!drag || (event.pointerId != null && event.pointerId !== drag.id)) return;
  const target = event.type === 'pointerup' && tabAt(event.clientX, event.clientY);
  const activate = drag.sliding && target && !target.hasAttribute('aria-current');
  if (!target) ignoreDragClick = true;
  drag = null;
  navigation.classList.remove('sliding');
  navigation.style.removeProperty('--slide-x');
  tabs.forEach(tab => tab.classList.remove('preview'));
  if (activate) target.click();
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  navigation.addEventListener(type, endSlide);
}
mobileLayout.addEventListener('change', endSlide);
window.addEventListener('blur', endSlide);
navigation.addEventListener('click', event => {
  // A touch release can still dispatch a click on the original tab.
  if (ignoreDragClick && event.detail > 0) event.stopPropagation();
});

query.addEventListener('input', () => {
  render();
  requestFeedForView();
});
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (button.hasAttribute('data-profile')) {
    document.querySelectorAll('[data-profile]').forEach(node => node.setAttribute('aria-expanded', 'true'));
    profileMenu.showModal();
  } else if (button.hasAttribute('data-close')) {
    button.closest('dialog').close();
  } else if (data.topic) {
    state.topic = data.topic;
    render();
    if (rankingActive()) refreshRanking?.();
    requestFeedForView();
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } else if (data.page) {
    if (profileMenu.open) profileMenu.close();
    state.page = data.page;
    state.topic = 'all';
    if (data.page !== 'explore') query.value = '';
    render();
    if (rankingActive()) refreshRanking?.();
    requestFeedForView();
    $('.filters').scrollLeft = 0;
    scrollArea().scrollTo(0, 0);
    (data.page === 'explore' ? query : heading).focus({ preventScroll: true });
  } else if (data.action) {
    void toggleAction(data.action, data.id);
  } else if (data.open) {
    history.pushState({ fromFeed: true }, '', articleHash(data.open));
    renderDetail();
    requestFeedForView();
  } else if (data.options) {
    showOptions(articleById(data.options));
  } else if (data.share) {
    void share(articleById(data.share));
  } else if (data.slide) {
    goToSlide(button.closest('.carousel').querySelector('.slides'), Number(data.slide));
  }
});
render();
