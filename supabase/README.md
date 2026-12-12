# Supabase

`config.toml` links the local CLI configuration to the existing `rupaglow` project. Migrations live in `migrations/` and are deployed from GitHub Actions after they reach `main`.

## Tables

- `github_issues`: private mirror of repository issue metadata.
- `products`: product catalogue, pricing, status, and inventory.
- `customers`: customer contact records.
- `orders` and `order_items`: individual order lines with stored product-name and price snapshots.
- `store_staff`: maps Supabase Auth users to `admin`, `manager`, or `viewer` roles.
- `salon_tenants`, `salon_tenant_memberships`, and `salon_services`: tenant-scoped salon identity, staff membership, and service catalogue foundation.
- `salon_booking_requests`: tenant-bound customer requests with a service snapshot and an initial `pending_confirmation` status.

No store or customer rows are seeded. Row-level security is enabled on every table. `anon` has no access; authenticated users must have a `store_staff` row. Staff can read store data; managers can insert/update managed records. The `rupaglow_admin_dashboard_summary()` RPC runs as the caller and returns aggregates under the same RLS policies; only `authenticated` and `service_role` can execute it. The service key must remain server-side.

## Bootstrap the first admin

1. In Supabase Dashboard → **Authentication → Users**, create the admin Auth user with an address you control. Do not put the password in the repository.
2. In **SQL Editor**, grant that account the first admin role (replace the email with the exact account address):

```sql
insert into public.store_staff (user_id, display_name, role)
select id, 'RupaGlow Admin', 'admin'
from auth.users
where lower(email) = lower('admin@example.com')
on conflict (user_id) do update
set display_name = excluded.display_name,
    role = excluded.role;
```

If the query inserts zero rows, confirm the Auth account exists and the email matches. Do not expose the service-role key to the browser.

## Salon booking foundation (not live yet)

Migration `20261211153000_create_salon_booking_foundation.sql` prepares tenant-scoped salon, service, staff-membership, and booking-request tables. Direct table access is not granted to `anon`; the public RPC accepts only an active tenant/service, requires a consent flag, and creates a request in `pending_confirmation`. It does **not** hold a slot, confirm an appointment, or notify a salon. Staff RLS policies scope reads and status changes to their own tenant.

This migration is on the active development branch and has not been applied to the production project. The public site still uses local-only demo reservations. Before enabling live submissions, add the matching privacy notice/consent, abuse controls and rate limits, notification delivery, staff management UI, retention/deletion policy, and end-to-end tests. Do not treat a request as a confirmed booking until a salon explicitly confirms it.

## Dashboard preview

The sandbox UI opens in clearly labelled demo mode. Choose **Masuk live** to authenticate against Supabase Auth; `preview/config.js` contains only a public publishable key, while the summary RPC is protected by Auth and RLS. The project currently has no Auth users or store rows, so login requires bootstrapping the first admin above. Commerce summaries are read live after login, while the salon treatment catalogue and appointment schedule shown in the preview remain clearly labelled demo data. Salon table definitions are only on the active development branch, have not been deployed, and are not connected to this UI. Product/order editing is not enabled yet.
