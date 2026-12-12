import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';

const siteRoot = new URL('../preview/salon-site/', import.meta.url);
const html = await readFile(new URL('index.html', siteRoot), 'utf8');
const app = await readFile(new URL('app.js', siteRoot), 'utf8');
const worker = await readFile(new URL('sw.js', siteRoot), 'utf8');
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', siteRoot), 'utf8'));
const config = JSON.parse(await readFile(new URL('site-config.json', siteRoot), 'utf8'));

test('public salon website is a branded standalone tenant site without an admin entry point', async () => {
  assert.match(html, /CONTOH WEBSITE SALON MANDIRI/);
  assert.match(html, /website publik/i);
  assert.doesNotMatch(html, /href=["'][^"']*(?:\/admin|dashboard|login)/i);
  assert.doesNotMatch(html, /id=["']login/i);
  assert.match(html, /id="reservasi"/);
  assert.match(html, /href="#reservasi"/);
  assert.match(html, /rel="manifest"/);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.match(app, /navigator\.serviceWorker\.register/);
  assert.ok((await stat(new URL('images/studio-hero.jpg', siteRoot))).size > 10_000);
  assert.ok((await stat(new URL('site-icon.svg', siteRoot))).size > 100);
});

test('tenant configuration supplies its own treatments and finder mappings', () => {
  assert.equal(config.isDemo, true);
  assert.ok(config.tenantSlug);
  assert.ok(config.brandName);
  assert.ok(config.services.length >= 4);
  assert.ok(config.serviceFinder.length >= 3);
  for (const finder of config.serviceFinder) {
    assert.ok(config.services.some((service) => service.id === finder.serviceId));
  }
  for (const service of config.services) {
    assert.ok(service.durationMinutes > 0);
    assert.ok(service.price > 0);
    assert.ok(service.steps.length > 0);
  }
});

test('public reservation is an explicit local preview, not a live booking request', () => {
  const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
  const appIds = new Set(Array.from(app.matchAll(/\$\('#([^']+)'\)/g), (match) => match[1]));
  assert.deepEqual([...appIds].filter((id) => !ids.has(id)), []);
  assert.match(html, /tidak mengirim atau menyimpan data/);
  assert.match(html, /belum menjadi reservasi terkonfirmasi/);
  assert.match(app, /fetch\('\.\/site-config\.json'/);
  assert.match(worker, /request\.method !== 'GET'/);
  assert.match(worker, /requestUrl\.origin !== self\.location\.origin/);
  assert.doesNotMatch(app, /localStorage|sessionStorage|\/auth\/v1|rest\/v1|service_role/i);
  assert.doesNotMatch(app, /fetch\((?!'\.\/site-config\.json')/);
});
