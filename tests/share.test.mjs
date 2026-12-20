import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

test('shares the public app URL and lets the reader copy it without native sharing', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: data => {
      window.shared = data;
      return Promise.resolve();
    } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async url => { window.copied = url; },
    } });
  });
  await page.route('https://signal.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    return /^\/(index\.html|app\.js|feed\.js|styles\.css|signal-logo\.webp)$/.test(path)
      ? route.fulfill({ path: path.slice(1) }) : route.abort();
  });
  await page.goto('https://signal.test/index.html#actu/article-inconnu');
  const dialog = page.locator('#options');
  const openShare = async () => {
    await page.locator('#profile').click();
    await page.getByRole('button', { name: 'Partager SIGnaL', exact: true }).click();
    await dialog.getByRole('heading', { name: 'Partager SIGnaL', exact: true }).waitFor();
  };
  await openShare();
  await dialog.getByRole('img', { name: 'SIGnaL' }).evaluate(img => img.decode());
  await dialog.getByRole('button', { name: 'Partager…', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const url = 'https://www.signal-app.fr/';
  assert.deepEqual(await page.evaluate(() => window.shared), {
    title: 'SIGnaL · La veille tech des SIGL', url,
  });

  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await openShare();
  assert.equal(await dialog.locator('#share-app-native').isVisible(), false);
  await dialog.getByRole('button', { name: 'Copier le lien' }).click();
  await page.getByText('Lien copié', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.copied), url);

  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Clipboard unavailable'); }; });
  await openShare();
  await dialog.getByRole('button', { name: 'Copier le lien' }).click();
  const field = dialog.getByRole('textbox', { name: 'Lien à copier' });
  await field.waitFor();
  assert.equal(await field.inputValue(), url);
});
