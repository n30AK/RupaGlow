import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const migrationPath = fileURLToPath(new URL('../supabase/migrations/20261211153000_create_salon_booking_foundation.sql', import.meta.url));
const sql = await readFile(migrationPath, 'utf8');

test('booking requests are bound to a service and salon tenant in the database', () => {
  assert.match(sql, /unique \(tenant_id, id\)/i);
  assert.match(sql, /foreign key \(tenant_id, service_id\)\s+references public\.salon_services\(tenant_id, id\)/i);
  assert.match(sql, /tenant\.slug = p_tenant_slug[\s\S]*service\.slug = p_service_slug/i);
  assert.match(sql, /tenant\.status = 'active'[\s\S]*service\.status = 'active'/i);
  assert.match(sql, /join public\.salon_tenants as tenant[\s\S]*tenant\.status = 'active'/i);
});

test('public submissions require consent and remain unconfirmed without holding availability', () => {
  assert.match(sql, /status text not null default 'pending_confirmation'/i);
  assert.match(sql, /p_privacy_consent is distinct from true/i);
  assert.match(sql, /p_preferred_time < \(pg_catalog\.now\(\) at time zone v_time_zone\)::time/i);
  assert.match(sql, /pending_confirmation; they do not hold availability or confirm an appointment/i);
  assert.match(sql, /It does not reserve a slot or notify a salon/i);
  assert.match(sql, /grant execute on function public\.rupaglow_submit_salon_request[\s\S]*to anon, authenticated, service_role/i);
});

test('anonymous and authenticated clients receive no direct table writes; staff policies are tenant-scoped', () => {
  assert.match(sql, /revoke all on table public\.salon_tenants,[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /using \(public\.rupaglow_is_salon_staff\(tenant_id\)\)/i);
  assert.match(sql, /with check \(public\.rupaglow_is_salon_manager\(tenant_id\)\)/i);
  assert.doesNotMatch(sql, /grant (?:insert|update|delete) on table public\.salon_booking_requests to anon/i);
  assert.doesNotMatch(sql, /grant all on table public\.salon_booking_requests to authenticated/i);
});
