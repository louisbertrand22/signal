import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../api/signal-public.mjs';
import { feedPageSize } from '../feed-pages.mjs';

async function request(url, method = 'GET') {
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({ url, method, headers: { authorization: 'Bearer visitor' } }, response);
  return response;
}

test('only anonymous public data is cached, with cursor pagination for the feed', async t => {
  const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    t.after(() => previous === undefined ? delete process.env[name] : (process.env[name] = previous));
    process.env[name] = value;
  }
  const rows = Array.from({ length: feedPageSize + 1 }, (_, i) => ({
    id: 'item-' + i, date: '2026-12-17', importance: 5, published_at: '2026-12-17T10:11:12+00:00',
  }));
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(rows));
  const feed = await request('/api/signal-public?view=feed');
  assert.equal(feed.code, 200);
  assert.equal(feed.headers['Vercel-CDN-Cache-Control'], 'public, s-maxage=60');
  assert.equal(feed.body.rows.length, feedPageSize);
  assert.equal(feed.body.next, JSON.stringify(['2026-12-17', 5, '2026-12-17T10:11:12+00:00', 'item-39']));
  assert.equal(fetch.mock.calls[0].arguments[0].pathname, '/rest/v1/signal_feed');
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('limit'), String(feedPageSize + 1));
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('order'), 'date.desc,importance.desc,published_at.desc.nullslast,id.asc');
  assert.deepEqual(fetch.mock.calls[0].arguments[1].headers, { apikey: env.SUPABASE_PUBLISHABLE_KEY });

  fetch.mock.mockImplementation(async () => Response.json([]));
  const next = await request('/api/signal-public?view=feed&after=' + encodeURIComponent(feed.body.next));
  assert.equal(next.body.next, null);
  assert.equal(fetch.mock.calls[1].arguments[0].searchParams.get('or'),
    '(date.lt.2026-12-17,and(date.eq.2026-12-17,importance.lt.5),and(date.eq.2026-12-17,importance.eq.5,or(published_at.lt."2026-12-17T10:11:12+00:00",published_at.is.null,and(published_at.eq."2026-12-17T10:11:12+00:00",id.gt.item-39))))');

  const watch = await request('/api/signal-public?view=watch');
  assert.equal(watch.headers['Vercel-CDN-Cache-Control'], 'public, s-maxage=300');
  assert.equal(fetch.mock.calls[2].arguments[0].pathname, '/rest/v1/signal_watch');

  for (const [topic, expected] of [['ai', 'in.(ai,models)'], ['cloud', 'in.(cloud)'], ['models', 'in.(models)']]) {
    const filtered = await request('/api/signal-public?view=feed&topic=' + topic + '&after=' + encodeURIComponent(feed.body.next));
    assert.equal(filtered.code, 200);
    const query = fetch.mock.calls.at(-1).arguments[0].searchParams;
    assert.equal(query.get('topic'), expected);
    assert.equal(query.get('grouped_into'), 'is.null');
    assert.ok(query.has('or'));
  }

  for (const query of ['view=likes', 'view=feed&extra=1', 'view=feed&after=invalid', 'view=watch&after=2026-12-17:item',
    'view=feed&topic=all', 'view=feed&topic=cloud&topic=models', 'view=watch&topic=ai']) {
    const invalid = await request('/api/signal-public?' + query);
    assert.equal(invalid.code, 400);
    assert.equal(invalid.headers['Cache-Control'], 'no-store');
  }
  assert.equal((await request('/api/signal-public?view=feed', 'POST')).code, 405);
  assert.equal(fetch.mock.callCount(), 6);

  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  const offline = await request('/api/signal-public?view=feed');
  assert.equal(offline.code, 502);
  assert.equal(offline.headers['Cache-Control'], 'no-store');
  assert.equal(offline.headers['Vercel-CDN-Cache-Control'], undefined);
});
