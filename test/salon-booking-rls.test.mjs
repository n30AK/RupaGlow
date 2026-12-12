import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import test from 'node:test';

const priorStoreMigration = await readFile(new URL('../supabase/migrations/20261211111829_create_store_admin_schema.sql', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261211153000_create_salon_booking_foundation.sql', import.meta.url), 'utf8');
const ownerId = '11111111-1111-4111-8111-111111111111';
const otherOwnerId = '22222222-2222-4222-8222-222222222222';
const migrationPath = fileURLToPath(new URL('../supabase/migrations/20261211153000_create_salon_booking_foundation.sql', import.meta.url));

test(`salon booking migration applies and enforces tenant privacy (${migrationPath.split('/').at(-1)})`, async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);
  await db.exec(priorStoreMigration);
  await db.exec(migration);

  await db.query('insert into auth.users(id) values ($1), ($2)', [ownerId, otherOwnerId]);
  const { rows: tenants } = await db.query(`
    insert into public.salon_tenants (slug, display_name, status)
    values ('luna', 'Luna Studio', 'active'), ('sol', 'Sol Studio', 'active')
    returning id, slug
  `);
  const lunaId = tenants.find((tenant) => tenant.slug === 'luna').id;
  const solId = tenants.find((tenant) => tenant.slug === 'sol').id;
  await db.query(`
    insert into public.salon_services (tenant_id, slug, name, category, duration_minutes, price_idr, steps, status)
    values
      ($1, 'facial', 'Facial Glow', 'Perawatan wajah', 60, 250000, array['Konsultasi', 'Perawatan'], 'active'),
      ($2, 'massage', 'Massage Ritual', 'Perawatan tubuh', 75, 300000, array['Konsultasi', 'Perawatan'], 'active')
  `, [lunaId, solId]);
  await db.query(`
    insert into public.salon_tenant_memberships (tenant_id, user_id, role)
    values ($1, $2, 'owner'), ($3, $4, 'owner')
  `, [lunaId, ownerId, solId, otherOwnerId]);

  let requestId;
  await t.test('anonymous callers can create only unconfirmed requests through the consent-gated RPC', async () => {
    await db.exec('set role anon');
    const { rows } = await db.query(`
      select public.rupaglow_submit_salon_request(
        'luna', 'facial', 'Nadia Putri', '+628123456789', current_date + 1, time '10:00', true
      ) as id
    `);
    requestId = rows[0].id;
    assert.match(requestId, /^[0-9a-f-]{36}$/i);
    await assert.rejects(db.query('select * from public.salon_booking_requests'), /permission denied/i);
    await assert.rejects(db.query(`
      select public.rupaglow_submit_salon_request(
        'luna', 'facial', 'Nadia Putri', '+628123456789', current_date + 1, time '10:00', false
      )
    `), /Privacy consent is required/);
    await assert.rejects(db.query(`
      select public.rupaglow_submit_salon_request(
        'luna', 'massage', 'Nadia Putri', '+628123456789', current_date + 1, time '10:00', true
      )
    `), /Salon or service unavailable/);
    await db.exec('reset role');
    const { rows: requests } = await db.query('select tenant_id, status from public.salon_booking_requests where id = $1', [requestId]);
    assert.deepEqual(requests, [{ tenant_id: lunaId, status: 'pending_confirmation' }]);
  });

  await t.test('a salon owner can see and update only their own requests and cannot edit customer PII', async () => {
    await db.exec(`set request.jwt.claim.sub = '${ownerId}'; set role authenticated;`);
    const { rows: visibleRequests } = await db.query('select id, tenant_id, status from public.salon_booking_requests');
    assert.deepEqual(visibleRequests, [{ id: requestId, tenant_id: lunaId, status: 'pending_confirmation' }]);
    const { rows: otherServices } = await db.query('select id from public.salon_services where tenant_id = $1', [solId]);
    assert.deepEqual(otherServices, []);
    await db.query('update public.salon_booking_requests set status = $1 where id = $2', ['confirmed', requestId]);
    await assert.rejects(db.query('update public.salon_booking_requests set customer_name = $1 where id = $2', ['Changed', requestId]), /permission denied/i);
    await db.exec('reset role');
    const { rows: result } = await db.query('select status from public.salon_booking_requests where id = $1', [requestId]);
    assert.deepEqual(result, [{ status: 'confirmed' }]);
  });
});
