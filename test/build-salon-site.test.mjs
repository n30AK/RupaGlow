import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buildSalonSite, validateSalonConfig } from '../scripts/build-salon-site.mjs';

const sourceConfigPath = fileURLToPath(new URL('../preview/salon-site/site-config.json', import.meta.url));
const sourceConfig = JSON.parse(await readFile(sourceConfigPath, 'utf8'));

test('tenant site builder accepts only public demo configuration', () => {
  assert.equal(validateSalonConfig(sourceConfig).tenantSlug, 'rupaglow-studio-demo');
  assert.throws(() => validateSalonConfig({ ...sourceConfig, turnstileSecret: 'must-not-be-public' }), /Unknown tenant config field/);
  assert.throws(() => validateSalonConfig({ ...sourceConfig, isDemo: false }), /live booking is not connected/);
  assert.throws(() => validateSalonConfig({ ...sourceConfig, tenantSlug: '../admin' }), /tenantSlug/);
  assert.throws(() => validateSalonConfig({ ...sourceConfig, brandMark: '<x' }), /brandMark/);
  assert.throws(() => validateSalonConfig({ ...sourceConfig, heroImage: './%2e%2e/private.jpg' }), /heroImage/);
  assert.throws(() => validateSalonConfig({
    ...sourceConfig,
    services: [{ ...sourceConfig.services[0], internalNote: 'private' }],
  }), /Unknown services\[0\] field/);
});

test('builder creates a separately branded public bundle with its own PWA identity', async (context) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'rupaglow-tenant-build-'));
  context.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const tenant = {
    ...sourceConfig,
    tenantSlug: 'luna-beauty-studio',
    brandName: 'Luna <Glow> & "Co"',
    brandMark: 'lb',
    heroImage: './assets/luna%20hero.jpg',
    heroImageAlt: 'Ruang Luna & Glow',
    theme: { ...sourceConfig.theme, forest: '#244b3a', paper: '#fffaf3' },
  };
  const tenantConfigPath = join(temporaryRoot, 'luna-config.json');
  const outputPath = join(temporaryRoot, 'luna-public-site');
  const heroAsset = Buffer.from('luna tenant hero fixture');
  await mkdir(join(temporaryRoot, 'assets'), { recursive: true });
  await writeFile(join(temporaryRoot, 'assets/luna hero.jpg'), heroAsset);
  await writeFile(tenantConfigPath, JSON.stringify(tenant));

  const builtPath = await buildSalonSite({ configPath: tenantConfigPath, outputPath });
  const builtConfig = JSON.parse(await readFile(join(builtPath, 'site-config.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(join(builtPath, 'manifest.webmanifest'), 'utf8'));
  const icon = await readFile(join(builtPath, 'site-icon.svg'), 'utf8');
  const worker = await readFile(join(builtPath, 'sw.js'), 'utf8');
  const publicHtml = await readFile(join(builtPath, 'index.html'), 'utf8');

  assert.equal(builtConfig.tenantSlug, 'luna-beauty-studio');
  assert.equal(manifest.name, 'Luna <Glow> & "Co" · Perawatan & Reservasi');
  assert.equal(manifest.theme_color, '#244b3a');
  assert.match(icon, /lb/);
  assert.match(worker, /const CACHE_NAME = "rupaglow-salon-luna-beauty-studio-[a-f0-9]{12}";/);
  assert.match(worker, /const HERO_IMAGE = "\.\/assets\/luna%20hero\.jpg";/);
  assert.doesNotMatch(worker, /const HERO_IMAGE = '\.\/images\/studio-hero\.jpg';/);
  assert.match(publicHtml, /<title>Luna &lt;Glow&gt; &amp; &quot;Co&quot; · Perawatan &amp; Reservasi<\/title>/);
  assert.match(publicHtml, /property="og:title" content="Luna &lt;Glow&gt; &amp; &quot;Co&quot; · Perawatan &amp; Reservasi"/);
  assert.match(publicHtml, /aria-label="Luna &lt;Glow&gt; &amp; &quot;Co&quot;, beranda"/);
  assert.match(publicHtml, /src="\.\/assets\/luna%20hero\.jpg" alt="Ruang Luna &amp; Glow"/);
  assert.doesNotMatch(publicHtml, /RupaGlow Studio|Luna <Glow>/);
  assert.doesNotMatch(publicHtml, /href=["'][^"']*(?:\/admin|dashboard|login)/i);
  assert.deepEqual(await readFile(join(builtPath, 'assets/luna hero.jpg')), heroAsset);
  await assert.rejects(buildSalonSite({ configPath: tenantConfigPath, outputPath }), /already exists/);

  await writeFile(join(builtPath, 'stale-build-marker.txt'), 'old build');
  tenant.tagline = 'Versi terbaru Luna';
  await writeFile(tenantConfigPath, JSON.stringify(tenant));
  const rebuiltPath = await buildSalonSite({ configPath: tenantConfigPath, outputPath, force: true });
  const rebuiltConfig = JSON.parse(await readFile(join(rebuiltPath, 'site-config.json'), 'utf8'));
  const rebuiltWorker = await readFile(join(rebuiltPath, 'sw.js'), 'utf8');
  const previousCacheName = worker.match(/const CACHE_NAME = "([^"]+)";/)?.[1];
  const rebuiltCacheName = rebuiltWorker.match(/const CACHE_NAME = "([^"]+)";/)?.[1];
  assert.equal(rebuiltConfig.tagline, 'Versi terbaru Luna');
  assert.ok(previousCacheName && rebuiltCacheName);
  assert.notEqual(rebuiltCacheName, previousCacheName);
  await assert.rejects(readFile(join(rebuiltPath, 'stale-build-marker.txt')), { code: 'ENOENT' });
});
