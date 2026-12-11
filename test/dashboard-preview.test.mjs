import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../preview/app.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../preview/config.js', import.meta.url), 'utf8');
const demoData = JSON.parse(await readFile(new URL('../preview/admin-data.json', import.meta.url), 'utf8'));

function ids(source, pattern) {
  return new Set(Array.from(source.matchAll(pattern), (match) => match[1]));
}

test('dashboard selectors resolve to markup and preview clearly labels demo data', () => {
  const markupIds = ids(html, /\bid="([^"]+)"/g);
  const appIds = ids(app, /\$\('#([^']+)'\)/g);
  const missing = [...appIds].filter((id) => !markupIds.has(id));

  assert.deepEqual(missing, []);
  assert.match(html, /PREVIEW · DATA DEMO/);
  assert.match(html, /angka penjualan, pesanan, produk, dan pelanggan adalah data simulasi/);
});

test('salon treatments and appointment examples are separate from live commerce data', () => {
  const salon = demoData.salonDemo;
  assert.ok(salon);
  assert.equal(salon.services.length, salon.summary.services);
  assert.equal(salon.appointments.length, salon.summary.appointments);
  assert.equal(salon.appointments.filter((appointment) => appointment.status === 'confirmed').length, salon.summary.confirmed);
  assert.match(html, /href="#salon-services"/);
  assert.match(html, /SIMULASI · BELUM LIVE/);
  assert.match(html, /belum tersambung ke Supabase/);
  assert.match(app, /function renderSalonDemo/);
});

test('browser config contains only a Supabase publishable key', () => {
  assert.match(config, /publishableKey:\s*'sb_publishable_[^']+'/);
  assert.doesNotMatch(config, /sb_secret_[A-Za-z0-9_-]+/);
  assert.doesNotMatch(config, /SUPABASE_SERVICE_ROLE_KEY\s*[:=]/);
});

test('live dashboard authenticates, checks staff access and calls the protected summary RPC', () => {
  assert.match(app, /grant_type=password/);
  assert.match(app, /grant_type=refresh_token/);
  assert.match(app, /\/rest\/v1\/store_staff/);
  assert.match(app, /\/rest\/v1\/rpc\/rupaglow_admin_dashboard_summary/);
  assert.match(app, /sessionStorage/);
});
