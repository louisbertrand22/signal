import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

test('the privacy policy scrolls on mobile', async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.route('https://signal.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    return /^\/(confidentialite\.html|styles\.css)$/.test(path)
      ? route.fulfill({ path: path.slice(1) }) : route.abort();
  });
  await page.goto('https://signal.test/confidentialite.html');
  await page.getByRole('heading', { name: 'Confidentialité', exact: true }).waitFor();

  const cdp = await page.context().newCDPSession(page);
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', {
    type: 'touch' + type, touchPoints: y ? [{ x: 190, y }] : [],
  });
  await touch('Start', 710);
  await touch('Move', 500);
  await touch('Move', 280);
  await touch('End');
  await page.waitForFunction(() => window.scrollY > 0, null, { timeout: 3000 });
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollTop > 0));
});
