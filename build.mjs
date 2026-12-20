import { copyFile, cp, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
const assets = ['app.js', 'styles.css', 'feed.js', 'confidentialite.html', 'manifest.webmanifest', 'apple-touch-icon.png', 'signal-192.png', 'signal-512.png', 'signal-logo.webp', 'signal-partage.jpg'];
let page = await readFile('index.html', 'utf8');
await mkdir('dist', { recursive: true });
await cp('logos', 'dist/logos', { recursive: true, filter: path => !path.endsWith('.md') });
for (const asset of assets) await copyFile(asset, 'dist/' + asset);

if (url || key) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !key?.startsWith('sb_publishable_')) {
    throw new Error('Vérifier SUPABASE_URL et SUPABASE_PUBLISHABLE_KEY (clé sb_publishable_).');
  }
  await build({
    entryPoints: ['sync.js'],
    outfile: 'dist/sync.js',
    bundle: true,
    minify: true,
    define: { PROJECT_URL: JSON.stringify(url), PUBLIC_KEY: JSON.stringify(key),
      USE_PUBLIC_CACHE: JSON.stringify(process.env.VERCEL === '1') },
  });
  page = page.replace('</body>', '<script defer src="sync.js"></script>\n</body>');
} else {
  try {
    await unlink('dist/sync.js');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
await writeFile('dist/index.html', page);
