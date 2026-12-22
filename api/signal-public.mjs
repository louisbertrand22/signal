import { afterFeedCursor, feedOrder, feedPage, feedPageSize, feedTopicValues, parseFeedCursor } from '../feed-pages.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  const { searchParams } = new URL(req.url, 'https://signal.invalid');
  const view = searchParams.get('view');
  const after = searchParams.get('after');
  const cursor = after && parseFeedCursor(after);
  const topic = searchParams.get('topic');
  const topics = feedTopicValues(topic);
  if (!['feed', 'watch'].includes(view) || (searchParams.has('after') && (!cursor || view !== 'feed'))
      || (searchParams.has('topic') && (!topics || view !== 'feed'))
      || searchParams.size !== 1 + Number(Boolean(after)) + Number(Boolean(topic))) {
    return res.status(400).json({ error: 'Requête invalide' });
  }

  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return res.status(503).json({ error: 'Veille indisponible' });

  try {
    const upstream = new URL(view === 'feed' ? '/rest/v1/signal_feed' : '/rest/v1/signal_watch', url);
    if (view === 'feed') {
      upstream.searchParams.set('select', '*');
      upstream.searchParams.set('order', feedOrder);
      upstream.searchParams.set('limit', String(feedPageSize + 1));
      if (topics) {
        upstream.searchParams.set('topic', `in.(${topics.join(',')})`);
        upstream.searchParams.set('grouped_into', 'is.null');
      }
      if (cursor) upstream.searchParams.set('or', `(${afterFeedCursor(cursor)})`);
    } else {
      upstream.searchParams.set('select', 'report,checked_at');
      upstream.searchParams.set('order', 'publisher.asc');
    }

    // The CDN only receives data available to the anonymous Supabase role.
    const response = await fetch(upstream, { headers: { apikey: key }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Supabase indisponible');
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Réponse invalide');
    res.setHeader('Cache-Control', 'public, max-age=15');
    res.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${view === 'feed' ? 60 : 300}`);
    return res.status(200).json(view === 'feed' ? feedPage(rows) : { rows, next: null });
  } catch {
    return res.status(502).json({ error: 'Veille indisponible' });
  }
}
