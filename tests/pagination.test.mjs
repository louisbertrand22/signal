import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { feedPage, feedPageSize, parseFeedCursor } from '../feed-pages.mjs';

test('feed pagination, personal selections and search request only the necessary news', async t => {
  const origin = 'https://signal.test';
  const project = 'https://demo.supabase.co';
  const { outputFiles } = await build({ entryPoints: ['sync.js'], bundle: true, write: false,
    define: { PROJECT_URL: JSON.stringify(project), PUBLIC_KEY: JSON.stringify('sb_publishable_test'), USE_PUBLIC_CACHE: 'true' } });
  const html = (await readFile('index.html', 'utf8')).replace('</body>', '<script defer src="sync.js"></script></body>');
  const rows = Array.from({ length: 85 }, (_, i) => ({
    id: 'item-' + String(i).padStart(3, '0'), date: '2026-12-17', importance: 0, published_at: null,
    title: i === 84 ? 'Ornithorynque quantique' : `Actualité ${i}`, publisher: 'AWS', topic: 'tech',
    url: 'https://example.org/' + i, generated: false, summary: 'Résumé',
  }));
  rows.push(...Array.from({ length: 45 }, (_, i) => ({
    ...rows[0], id: 'cloud-' + i, topic: 'cloud', title: 'Cloud ' + i,
  })), {
    ...rows[0], id: 'model-1', topic: 'models', title: 'Modèle IA',
  }, {
    ...rows[0], id: 'ai-1', topic: 'ai', title: 'Intelligence artificielle',
  });
  const requests = [];
  const topicRequests = [];
  const personalRequests = [];
  const searchRequests = [];
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(() => localStorage.setItem('signal-veille-v1', JSON.stringify({
    saved: ['item-005', 'item-084', 'item-999'], liked: ['item-083'],
  })));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname === '/sync.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
      if (url.pathname === '/api/signal-public') {
        const after = url.searchParams.get('after');
        const topic = url.searchParams.get('topic');
        if (topic) topicRequests.push([topic, after && parseFeedCursor(after)[3]]);
        else requests.push(after);
        const matches = topic ? rows.filter(row => row.topic === topic || (topic === 'ai' && row.topic === 'models')) : rows;
        const start = after ? matches.findIndex(row => row.id === parseFeedCursor(after)[3]) + 1 : 0;
        return route.fulfill({ json: feedPage(matches.slice(start, start + feedPageSize + 1)) });
      }
      if (/^\/(app\.js|feed\.js|styles\.css|signal-logo\.webp)$/.test(url.pathname)) {
        return route.fulfill({ path: url.pathname.slice(1) });
      }
    }
    if (url.origin === project && url.pathname === '/rest/v1/signal_feed') {
      const filter = url.searchParams.get('id');
      assert.match(filter, /^in\.\(/);
      const ids = filter.slice(4, -1).split(',').map(id => id.replaceAll('"', ''));
      personalRequests.push(ids);
      return route.fulfill({ json: rows.filter(row => ids.includes(row.id)) });
    }
    if (url.origin === project && url.pathname === '/rest/v1/rpc/signal_search') {
      const { search_text, search_topic, search_rank_likes, search_offset } = route.request().postDataJSON();
      searchRequests.push({ search_text, search_topic, search_rank_likes, search_offset });
      const matches = rows.filter(row => row.title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(search_text));
      return route.fulfill({ json: { rows: matches.slice(search_offset, search_offset + 20), total: matches.length,
        next: search_offset + 20 < matches.length ? search_offset + 20 : null } });
    }
    return route.abort();
  });

  await page.goto(origin);
  await page.locator('#stories .card').first().waitFor();
  assert.equal(await page.locator('#stories .card').count(), 20);
  assert.deepEqual(requests, [null]);

  const more = page.locator('#load-more');
  await page.locator('[data-topic="cloud"]').click();
  await page.locator('#stories .card[data-id="cloud-0"]').waitFor();
  assert.equal(await page.locator('#stories .card').count(), 20);
  assert.deepEqual(topicRequests, [['cloud', null]]);
  await more.click();
  assert.equal(await page.locator('#stories .card').count(), 40);
  assert.equal(topicRequests.length, 1);
  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('#stories .card').length === 45);
  assert.deepEqual(topicRequests, [['cloud', null], ['cloud', 'cloud-39']]);
  await page.locator('[data-topic="models"]').click();
  await page.locator('#stories .card[data-id="model-1"]').waitFor();
  assert.equal(await page.locator('#stories .card').count(), 1);
  await page.locator('[data-topic="ai"]').click();
  await page.locator('#stories .card[data-id="ai-1"]').waitFor();
  assert.equal(await page.locator('#stories .card').count(), 2);
  await page.locator('[data-topic="cloud"]').click();
  assert.equal(await page.locator('#stories .card').count(), 20);
  assert.deepEqual(topicRequests, [['cloud', null], ['cloud', 'cloud-39'], ['models', null], ['ai', null]]);
  assert.deepEqual(requests, [null]);
  await page.locator('[data-topic="all"]').click();

  const saved = page.locator('.navigation [data-page="saved"]');
  const home = page.locator('.navigation [data-page="feed"]');
  await saved.click();
  const old = page.locator('#stories .card[data-id="item-084"]');
  await old.waitFor();
  assert.equal(await page.locator('#stories .card').count(), 2);
  assert.deepEqual(personalRequests, [['item-084', 'item-999']]);
  assert.deepEqual(requests, [null]);
  await old.getByRole('button', { name: 'Ornithorynque quantique' }).click();
  await page.locator('#detail').waitFor();
  await page.locator('#back').click();
  await page.locator('#detail').waitFor({ state: 'hidden' });
  await home.click();
  assert.equal(await page.locator('#stories .card[data-id="item-084"]').count(), 0);
  await saved.click();
  await old.waitFor();
  assert.equal(personalRequests.length, 1);
  assert.equal(requests.length, 1);
  await page.evaluate(() => refreshFeed(false));
  assert.equal(personalRequests.length, 1);
  await page.evaluate(() => refreshFeed(true));
  assert.deepEqual(personalRequests[1], ['item-005', 'item-084', 'item-999']);
  assert.equal(await page.locator('#stories .card').count(), 2);
  assert.equal(requests.length, 1);
  await page.locator('[data-profile]:visible').click();
  await page.locator('#account [data-page="liked"]').click();
  await page.locator('#stories .card[data-id="item-083"]').waitFor();
  assert.deepEqual(personalRequests[2], ['item-083']);
  assert.equal(requests.length, 1);
  await home.click();

  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('#stories .card').length === 40);
  assert.equal(requests.length, 1);
  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('#stories .card').length === 60);
  assert.equal(requests.length, 2);
  assert.equal(new Set(await page.locator('#stories .card').evaluateAll(cards => cards.map(card => card.dataset.id))).size, 60);

  await page.locator('.navigation [data-page="explore"]').click();
  await page.locator('#query').fill('o');
  await page.locator('#query').fill('orni');
  await page.locator('#query').fill('ornithorynque');
  await page.getByRole('button', { name: 'Ornithorynque quantique' }).waitFor();
  assert.equal(requests.length, 2);
  assert.deepEqual(searchRequests, [{ search_text: 'ornithorynque', search_topic: 'all', search_rank_likes: false, search_offset: 0 }]);
  assert.equal(await page.locator('#stories .card').count(), 1);
  assert.equal(await page.locator('#results').textContent(), '1 résultat');
  await page.locator('#query').fill('actualité');
  await page.getByText('84 résultats', { exact: true }).waitFor();
  assert.equal(await page.locator('#stories .card').count(), 20);
  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('#stories .card').length === 40);
  assert.equal(requests.length, 2);
  assert.equal(searchRequests.at(-1).search_offset, 20);
  await page.locator('#query').fill('ornithorynque');
  await page.getByRole('button', { name: 'Ornithorynque quantique' }).waitFor();
  assert.equal(searchRequests.length, 3);
  assert.equal(requests.length, 2);
});
