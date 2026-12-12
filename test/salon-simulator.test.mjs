import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import test from 'node:test';
import { buildSalonSite } from '../scripts/build-salon-site.mjs';

const configPath = fileURLToPath(new URL('../preview/salon-site/site-config.json', import.meta.url));
const appPath = fileURLToPath(new URL('../preview/salon-site/app.js', import.meta.url));

test('generated tenant site runs the simulator and updates the recommendation when clicked', async (context) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'rupaglow-simulator-'));
  context.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const outputPath = join(temporaryRoot, 'public-site');
  const builtPath = await buildSalonSite({ configPath, outputPath });
  const [html, app, configText] = await Promise.all([
    readFile(join(builtPath, 'index.html'), 'utf8'),
    readFile(appPath, 'utf8'),
    readFile(join(builtPath, 'site-config.json'), 'utf8'),
  ]);
  const config = JSON.parse(configText);
  const browserErrors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => browserErrors.push(error.message));
  const dom = new JSDOM(html, {
    url: 'http://localhost:4175/#simulasi',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  context.after(() => dom.window.close());
  dom.window.Element.prototype.scrollIntoView = () => {};
  dom.window.fetch = async (path, options) => {
    assert.equal(path, './site-config.json');
    assert.equal(options.cache, 'no-store');
    return { ok: true, json: async () => config };
  };

  dom.window.eval(app);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const { document } = dom.window;
  const choices = [...document.querySelectorAll('.finder-choice')];
  const status = document.querySelector('#simulation-status');
  assert.equal(status.dataset.state, 'ready');
  assert.match(status.textContent, /3 pilihan tersedia/);
  assert.equal(choices.length, config.serviceFinder.length);
  assert.equal(choices[0].getAttribute('aria-pressed'), 'true');
  assert.ok(document.querySelectorAll('#service-grid [data-book-service]').length > 0);

  const selectedFinder = config.serviceFinder[1];
  const selectedService = config.services.find((service) => service.id === selectedFinder.serviceId);
  choices[1].click();
  assert.equal(document.querySelector('#match-name').textContent, selectedService.name);
  assert.equal(document.querySelector('#match-description').textContent, selectedFinder.description);
  assert.equal(document.querySelector('#match-steps').children.length, selectedService.steps.length);
  assert.equal(choices[1].getAttribute('aria-pressed'), 'true');
  assert.equal(document.querySelectorAll('.finder-choice.active').length, 1);

  document.querySelector(`[data-book-service="${selectedService.id}"]`).click();
  assert.equal(document.querySelector('#booking-service').value, selectedService.id);
  assert.deepEqual(browserErrors, []);
});

test('simulator has an explicit loading state and a JavaScript-disabled message', async () => {
  const html = await readFile(new URL('../preview/salon-site/index.html', import.meta.url), 'utf8');
  const app = await readFile(appPath, 'utf8');
  assert.match(html, /id="simulation-status"[^>]*>Memuat pilihan simulasi/);
  assert.match(html, /<noscript>[\s\S]*Aktifkan JavaScript[\s\S]*<\/noscript>/);
  assert.match(app, /Simulasi tidak dapat dimuat/);
});

test('simulator displays a persistent error when tenant configuration cannot load', async (context) => {
  const html = await readFile(new URL('../preview/salon-site/index.html', import.meta.url), 'utf8');
  const app = await readFile(appPath, 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost:4175/#simulasi', runScripts: 'outside-only' });
  context.after(() => dom.window.close());
  dom.window.Element.prototype.scrollIntoView = () => {};
  dom.window.fetch = async () => ({ ok: false, json: async () => ({}) });

  dom.window.eval(app);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const status = dom.window.document.querySelector('#simulation-status');
  assert.equal(status.dataset.state, 'error');
  assert.match(status.textContent, /site-config.json/);
});
