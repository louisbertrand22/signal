import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

// Playwright mocks the Microsoft and Supabase authentication flow.
test('Microsoft EPITA activation, cancellation, guest import and private bookmarks', async t => {
  const origin = 'https://signal.test/';
  const project = 'https://demo.supabase.co';
  const user = { id: '11111111-2222-4333-8444-555555555555', email: 'lucie@example.org' };
  const encoded = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const token = [encoded({ alg: 'HS256', typ: 'JWT' }),
    encoded({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }), encoded('test')].join('.');
  const { outputFiles } = await build({
    entryPoints: ['sync.js'], bundle: true, write: false,
    define: { PROJECT_URL: JSON.stringify(project), PUBLIC_KEY: JSON.stringify('sb_publishable_test'),
      USE_PUBLIC_CACHE: 'true' },
  });
  const html = (await readFile('index.html', 'utf8')).replace('</body>', '<script defer src="sync.js"></script></body>');
  const article = {
    id: 'live', title: 'Une actu de test', publisher: 'Alibaba Cloud', topic: 'tech',
    date: '2026-12-16', published_at: '2026-12-16T18:46:05Z', url: 'https://example.org/news',
    generated: true, reviewed: false, ai_checked: true, summary: 'Test',
    image_url: 'https://cdn.arstechnica.net/broken.jpg',
    brief: { faits: 'Les faits sont ici.', analyse: '<script>danger</script>', messages: 'Comparer les délais.', entreprise: 'Entreprise test', origin: 'ai' },
    coverage: { sources: ['Premier', 'Deuxième'].map((publisher, i) => ({
      publisher, date: '2026-12-16', url: 'https://example.org/' + i,
    })) },
  };
  const sourceCard = {
    ...article, id: 'source', publisher: 'AWS', brief: null, coverage: null, image_url: null, source_title: 'Original source headline',
    title: 'Titre IA à masquer', summary: 'Résumé IA à masquer', ai_checked: false,
  };
  const saved = new Set();
  const liked = new Set();
  let sourceLikes = 0;
  const firstFeed = Promise.withResolvers();
  let firstRanking;
  let feedOffline = false;
  let rankingOffline = false;
  const errors = [];
  let azureEnabled = false;
  let admin = false;
  const reports = [];
  let oauth;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket(/.*/, ws => ws.close());
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (url.origin === new URL(origin).origin) {
      if (path === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (path === '/sync.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
      if (path === '/api/signal-public' && url.searchParams.get('view') === 'feed') {
        assert.equal(req.headers().authorization, undefined);
        if (feedOffline) return route.fulfill({ status: 502, json: {} });
        return firstFeed.promise.then(() => route.fulfill({ json: { rows: [
          article, sourceCard, { ...article, id: 'alternate', grouped_into: 'live' },
        ], next: null } }));
      }
      if (path === '/logos/aws.png') return route.abort();
      if (/^\/logos\/[a-z]+\.(png|ico|webp|jpg)$/.test(path)) return route.fulfill({ path: path.slice(1) });
      if (/^\/(app\.js|feed\.js|styles\.css|signal-logo\.webp|images\/\w+\.webp)$/.test(path)) {
        return route.fulfill({ path: path.slice(1) });
      }
      return route.abort();
    }
    if (url.origin !== project) return route.abort();
    if (path === '/rest/v1/rpc/signal_is_report_admin') return route.fulfill({ json: admin });
    if (path === '/rest/v1/signal_reports') {
      if (req.method() === 'POST') {
        reports.push(req.postDataJSON());
        return route.fulfill({ status: 201 });
      }
      assert.equal(admin, true);
      return route.fulfill({ json: reports.map(row => ({ ...row, created_at: '2026-12-19T13:00:00Z', id: 1 })) });
    }
    if (path === '/auth/v1/settings') return route.fulfill({ json: { external: { azure: azureEnabled } } });
    if (path === '/auth/v1/authorize') {
      oauth = url;
      const callback = origin + '#access_token=' + token + '&refresh_token=demo&token_type=bearer&expires_in=3600';
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace("${callback}")</script>` });
    }
    if (path === '/auth/v1/user') return route.fulfill({ json: user });
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (path === '/rest/v1/rpc/signal_like_counts') {
      if (firstRanking) return firstRanking.promise.then(() => route.fulfill({ json: [
        { article_id: 'source', like_count: sourceLikes }, { article_id: 'live', like_count: 1 },
      ] }));
      if (rankingOffline) return route.fulfill({ status: 403, json: {} });
      return route.fulfill({ json: [
        { article_id: 'source', like_count: sourceLikes },
        { article_id: 'live', like_count: Number(liked.has('live')) },
      ].filter(row => row.like_count) });
    }
    if (path === '/rest/v1/bookmarks' || path === '/rest/v1/likes') {
      const reactions = path.endsWith('likes') ? liked : saved;
      if (req.method() === 'POST') {
        for (const row of req.postDataJSON()) reactions.add(row.article_id);
      }
      if (req.method() === 'DELETE' && url.searchParams.get('user_id') === 'eq.' + user.id) {
        reactions.delete(url.searchParams.get('article_id').slice(4, -1).replaceAll('"', ''));
      }
      return route.fulfill({ json: [...reactions].map(article_id => ({ article_id })) });
    }
    errors.push(path);
    return route.abort();
  });

  await page.goto(origin + '#error=access_denied&error_description=Cancelled');
  await page.getByText(/Connexion annulée/).waitFor();
  await page.locator('#account [data-close]').click();
  await page.locator('#feed-loading').waitFor();
  assert.equal(await page.locator('#stories .card, #stories .empty, #latest button').count(), 0);
  assert.equal(await page.locator('#stories').getAttribute('aria-busy'), 'true');
  firstFeed.resolve();
  await page.locator('#feed-loading').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#stories').getAttribute('aria-busy'), 'false');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('html[data-theme=dark]').waitFor();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('html[data-theme=light]').waitFor();
  await page.locator('#theme').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  const brand = page.getByRole('button', { name: 'Signal, retour au fil' });
  await brand.locator('img').evaluate(img => img.decode());
  assert.equal(await brand.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(237, 245, 240)');
  const card = page.locator('.card[data-id="live"]');
  const popular = page.locator('[data-topic=popular]');
  const home = page.locator('[data-topic=all]');
  const sort = page.locator('#sort-likes');
  await card.locator('[data-action=liked]').click();
  await popular.click();
  await page.getByText(/Aucune actualité n’a encore/).waitFor();
  assert.equal(await page.locator('.card').count(), 0);
  assert.equal(liked.size, 0);
  await home.click();
  assert.match(await card.innerText(), /19 h 46/);
  const source = page.locator('.card[data-id="source"]');
  await card.locator('.emblem img[src="logos/alibaba.png"]').evaluate(img => img.decode());
  await source.locator('.emblem').filter({ hasText: /^AWS$/ }).waitFor();
  assert.match(await source.innerText(), /Original source headline/);
  assert.doesNotMatch(await source.innerText(), /IA à masquer|Voir les impacts/);
  assert.equal(await source.getByRole('link', { name: 'Lire la source', exact: true }).getAttribute('href'), sourceCard.url);
  await source.getByRole('button', { name: sourceCard.source_title }).click();
  assert.match(await page.locator('#analysis').innerText(), /Original source headline/);
  assert.doesNotMatch(await page.locator('#analysis').innerText(), /IA à masquer|Pour le comité/);
  assert.equal(await page.locator('.brief .unavailable').count(), 1);
  assert.equal(await page.locator('.brief details, .brief [data-expand]').count(), 0);
  await page.locator('#back').click();
  await page.locator('#detail').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.card').count(), 2);
  assert.equal(await page.locator('#watch').count(), 0);
  await card.locator('.carousel').waitFor({ state: 'detached' });
  assert.equal(await source.locator('img').count(), 0);
  await card.getByText('2 sources').click();
  assert.equal(await card.locator('.sources a').count(), 2);
  assert.equal(await card.locator('.sources a').last().getAttribute('href'), 'https://example.org/1');
  const cdp = await page.context().newCDPSession(page);
  const swipe = (type, y) => cdp.send('Input.dispatchTouchEvent', {
    type: 'touch' + type, touchPoints: y ? [{ x: 180, y }] : [],
  });
  const top = selector => page.locator(selector).evaluate(node => node.getBoundingClientRect().top);
  await page.locator('main').evaluate(el => el.scrollTo(0, 0));
  const header = await top('.masthead');
  const content = await top('#stories');
  await swipe('Start', 260);
  await swipe('Move', 390);
  assert.equal(await top('.masthead'), header);
  assert.ok(await top('#stories') > content);
  const update = page.waitForRequest(req => req.url() === origin + 'api/signal-public?view=feed');
  await swipe('End');
  await update;
  await page.locator('#pull').waitFor({ state: 'hidden' });
  assert.equal(await top('#stories'), content);
  assert.equal(await top('.masthead'), header);
  await card.getByText('Lire le décryptage').click();
  await page.locator('.brief').waitFor();
  await page.locator('#analysis .emblem img[src="logos/alibaba.png"]').evaluate(img => img.decode());
  assert.deepEqual(await page.locator('.brief h3').allTextContents(), ['Les faits', 'Ce que ça change', 'Les messages clés à retenir']);
  assert.equal(await page.locator('.brief details').count(), 1);
  assert.equal(await page.locator('.brief .unavailable').count(), 0);
  assert.equal(await page.locator('.brief p').nth(1).textContent(), '<script>danger</script>');
  await page.getByText('Tout ouvrir').click();
  assert.equal(await page.locator('.brief details[open]').count(), 1);
  assert.equal(await page.locator('.brief script').count(), 0);
  assert.equal(await page.locator('#detail').evaluate(e => e.scrollWidth <= e.clientWidth), true);
  await page.locator('#back').click();
  await card.locator('[data-action=saved]').click();
  await page.locator('#profile').click();
  assert.equal(await page.locator('#open-inbox').isVisible(), false);
  await page.locator('#open-report').click();
  await page.locator('#report-category').selectOption('suggestion');
  await page.locator('#report-message').fill('   ');
  assert.equal(await page.locator('#report-form button').isDisabled(), true);
  const report = 'Les favoris disparaissent. <script>test</script>';
  await page.locator('#report-message').fill(report);
  await page.locator('#report-form button').click();
  await page.locator('#account-message').getByText(/envoyé/).waitFor();
  assert.deepEqual(reports, [{ category: 'suggestion', message: report }]);
  const microsoftLogin = page.getByRole('button', { name: 'Continuer avec Microsoft EPITA' });
  assert.equal(await page.locator('#guest button').count(), 1);
  assert.equal(await page.locator('#account input[type="email"], #account input[type="password"]').count(), 0);
  await microsoftLogin.click();
  await page.getByText(/Connexion Microsoft EPITA indisponible/).waitFor();
  assert.equal(oauth, undefined);
  azureEnabled = true;
  await microsoftLogin.click();
  await page.waitForFunction(() => window.signalUser?.email === 'lucie@example.org');
  assert.equal(oauth.searchParams.get('provider'), 'azure');
  assert.equal(oauth.searchParams.get('scopes'), 'email');
  assert.equal(oauth.searchParams.get('redirect_to'), origin);
  await page.locator('#profile').click();
  assert.equal(await page.locator('#open-inbox').isVisible(), false);
  await page.locator('#merge').click();
  await page.locator('#merge').waitFor({ state: 'hidden' });
  assert(saved.has('live'));
  assert(liked.has('live'));
  await page.reload();
  await card.locator('[data-action=saved][aria-pressed=true]').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await popular.click();
  await card.getByText('1 J’aime').waitFor();
  assert.equal(await page.locator('.card').count(), 1);
  await card.locator('[data-action=liked]').click();
  await page.getByText(/Aucune actualité n’a encore/).waitFor();
  await home.click();
  sourceLikes = 3;
  await sort.click();
  await source.getByText('3 J’aime').waitFor();
  const order = () => page.locator('.card').evaluateAll(nodes => nodes.map(n => n.dataset.id));
  assert.deepEqual(await order(), ['source', 'live']);
  await card.locator('[data-action=liked]').click();
  await card.getByText('1 J’aime').waitFor();
  await popular.click();
  assert.deepEqual(await order(), ['source', 'live']);
  admin = true;
  firstRanking = Promise.withResolvers();
  const response = page.waitForResponse(r => r.url() === origin + 'api/signal-public?view=feed');
  await page.reload();
  await response;
  await page.locator('#feed-loading').waitFor();
  assert.deepEqual(await order(), []);
  firstRanking.resolve();
  firstRanking = null;
  await source.getByText('3 J’aime').waitFor();
  assert.equal(await sort.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await order(), ['source', 'live']);
  await sort.click();
  assert.deepEqual(await order(), ['live', 'source']);
  rankingOffline = true;
  await popular.click();
  await page.getByText(/Classement temporairement indisponible/).waitFor();
  rankingOffline = false;
  await home.click();
  await page.locator('.navigation [data-page=saved]').click();
  await card.locator('[data-action=saved]').click();
  await card.waitFor({ state: 'hidden' });
  assert.equal(saved.size, 0);
  await page.locator('#profile').click();
  await page.locator('#open-inbox').click();
  await page.locator('#report-list article').waitFor();
  assert.equal(await page.locator('#report-list strong').textContent(), 'Recommandation');
  assert.equal(await page.locator('#report-list p').textContent(), report);
  assert.equal(await page.locator('#report-list script').count(), 0);
  await page.locator('#inbox [data-close]').click();
  await page.locator('#logout').click();
  await page.waitForFunction(() => window.signalUser === null);
  await card.waitFor();
  assert.equal(await page.locator('#open-inbox').evaluate(el => el.hidden), true);
  assert.equal(await page.locator('#report-list article').count(), 0);
  feedOffline = true;
  await page.reload();
  await page.locator('#notice').getByText(/actualités enregistrées/).waitFor();
  assert.equal(await page.locator('#feed-loading').isVisible(), false);
  assert.equal(await page.locator('.card').count(), 15);
  assert.deepEqual(errors, []);
});

test('bottom bar previews a drag and commits only on release inside the bar', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, colorScheme: 'dark',
  });
  page.setDefaultTimeout(5000);
  await page.route(/^https?:/, route => route.abort());
  await page.route('https://signal.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    return /^\/(index\.html|app\.js|feed\.js|styles\.css|signal-logo\.webp)$/.test(path)
      ? route.fulfill({ path: path.slice(1) }) : route.abort();
  });
  await page.goto('https://signal.test/index.html');
  const cdp = await page.context().newCDPSession(page);
  const nav = page.locator('.navigation');
  const current = () => nav.locator('[aria-current]').getAttribute('data-page');
  const points = await nav.locator('button').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }));
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {
    type: 'touch' + type, touchPoints: point ? [point] : [],
  });
  const [feed, explore, saved, profile] = points;
  const header = await page.locator('.masthead').boundingBox();
  await touch('Start', { x: 310, y: 100 });
  await touch('Move', { x: 100, y: 110 });
  await touch('End');
  assert.equal(await page.locator('#pull').textContent(), '');
  await touch('Start', { x: 190, y: 310 });
  await touch('Move', { x: 190, y: 480 });
  await touch('Cancel');
  await page.locator('#pull').waitFor({ state: 'hidden' });
  await touch('Start', { x: 190, y: 380 });
  await touch('Move', { x: 190, y: 430 });
  await touch('End');
  await page.locator('#pull').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#status').textContent(), '');
  await touch('Start', { x: 190, y: 500 });
  await touch('Move', { x: 190, y: 270 });
  await touch('End');
  await page.waitForFunction(() => document.querySelector('main').scrollTop > 0);
  assert.deepEqual(await page.locator('.masthead').boundingBox(), header);
  await page.locator('main').evaluate(el => el.scrollTo(0, 0));
  await page.locator('.card').first().getByText('Lire le décryptage').click();
  await page.locator('.brief').getByText(/quelle faille reste ouverte/).waitFor();
  assert.equal(await page.locator('.brief [data-section]').count(), 12);
  await page.getByText('Tout ouvrir').click();
  assert.equal(await page.locator('.brief details[open]').count(), 10);
  assert.equal(await page.locator('.brief [data-section=secteur] a').count(), 1);
  await page.getByText('Tout fermer').click();
  await page.locator('#back').click();
  await page.locator('#detail').waitFor({ state: 'hidden' });
  await touch('Start', feed);
  await touch('Move', explore);
  await nav.locator('.preview[data-page=explore]').waitFor();
  assert.equal(await current(), 'feed');
  assert.equal(await page.locator('#query').isVisible(), false);
  await touch('Move', saved);
  await touch('End');
  assert.equal(await current(), 'saved');

  await touch('Start', saved);
  await touch('Move', feed);
  await touch('Move', { x: feed.x, y: feed.y - 100 });
  await touch('End');
  assert.equal(await current(), 'saved');
  await touch('Start', saved);
  await touch('Move', profile);
  await touch('Cancel');
  assert.equal(await nav.locator('.preview').count(), 0);
  assert.equal(await page.locator('#account').isVisible(), false);

  await page.locator('#theme').tap();
  await page.locator('html[data-theme=light]').waitFor();
  await touch('Start', saved);
  await touch('Move', profile);
  await touch('End');
  await page.locator('#account [data-close]').tap();
  await page.locator('#account').waitFor({ state: 'hidden' });
  await touch('Start', saved);
  await touch('Move', explore);
  await touch('End');
  assert.equal(await current(), 'explore');
  await nav.locator('[data-page=feed]').tap();
  await nav.locator('[data-page=feed][aria-current]').waitFor();
  await nav.locator('[data-page=saved]').press('Enter');
  assert.equal(await current(), 'saved');
});
