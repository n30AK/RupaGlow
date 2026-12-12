# RupaGlow salon product: commercial-readiness plan

**Status: development preview — not ready to accept live bookings or charge salons.** The customer-facing salon site is a standalone tenant build; it must remain separate from staff/admin access and must never advertise a demo submission as a saved booking.

## Current baseline

- Each salon can be built as a separate branded static website with its own `tenantSlug`, service catalogue, simulator and PWA identity.
- The current public demo (`rupaglow-studio-demo`) remains local-only. Its form neither sends nor stores a reservation.
- Migration `20261211153000_create_salon_booking_foundation.sql` defines tenant, membership, service and booking-request tables with tenant-scoped RLS. Requests start `pending_confirmation`; they do not reserve availability, confirm an appointment or send notifications.
- The migration and its tenant-isolation checks run in the test suite using PGlite, after the existing store-schema migration. The connected Supabase project is healthy and has the referenced `auth.uid()` and timestamp helper, but the salon migration has **not** been applied there; its current schema has no salon tables.
- No salon staff UI, tenant onboarding, notification delivery, booking provider, payments, production domains or retention policy is configured.

## Working interpretation of owner decisions

- **Domains:** offer both. Proposed packaging: a RupaGlow subdomain in the base plan; salon-owned custom domain as an additional tier/add-on.
- **Booking choices:** make manual confirmation, Google Calendar-based auto-confirmation and WhatsApp follow-up available as tenant-level modes. **Recommended safe default: manual confirmation** until a salon has connected and tested its own calendar. A calendar integration must use that salon's OAuth authorization; the connected Google Calendar in this workspace is not a shared calendar for salon customers and must not be used as one.
- **Spam and notifications:** present the three requested choices—(1) Turnstile + email, (2) Turnstile + WhatsApp Business, and (3) staff dashboard notification. Turnstile/rate limiting remain security controls even for dashboard-only notifications. **Recommended pilot default: Turnstile + email plus the staff inbox**, adding WhatsApp after a salon/provider account is configured.
- **Commercial model:** recommended rollout is staged, rather than turning on all three pricing models at once: (1) a small pilot with manually invoiced salons, (2) recurring monthly subscriptions after validating onboarding and support, and (3) an optional setup fee for custom-domain onboarding. Final prices, contract/cancellation terms and payment gateway are still owner decisions.

These are implementation recommendations inferred from the owner's request to offer the listed alternatives. They are not a production launch approval.

## Must be completed before live launch

1. **Secure public submission path:** put booking submission behind a server-side endpoint with CAPTCHA verification, per-tenant/IP rate limits, request-size validation, origin controls and abuse monitoring. The current SQL RPC is callable by `anon`; do not connect the public form to it as-is. Keep service-role credentials server-side.
2. **Booking operations:** finish tenant staff sign-in/onboarding, tenant membership provisioning, request inbox, confirmation/decline/cancel actions, response-time ownership and a clear customer message distinguishing a request from a confirmed appointment.
3. **Google Calendar:** implement per-salon OAuth/consent and secure token storage, working hours, service duration/buffers, staff calendars, conflict handling, idempotent event writes and a fallback when Calendar is unavailable. Never auto-confirm merely because a calendar query returned no events unless access/errors were checked.
4. **WhatsApp and email:** choose and configure each provider, verify delivery, opt-in/consent text, retries and failure handling. Do not claim messages are sent until provider delivery is confirmed.
5. **Privacy and retention:** publish a real privacy notice, capture its version with consent, define access/deletion/export requests and a retention/deletion period for customer names and phone numbers. Obtain appropriate Indonesian privacy/legal review before launch.
6. **Tenant hosting:** choose the root domain, DNS/TLS hosting and custom-domain verification flow; keep tenant routing isolated and test that one salon cannot load another tenant's content or data.
7. **Billing and support:** set prices, plan limits, taxes/receipts, refunds/cancellations, payment gateway, support contact and incident process. No payment credentials or prices are currently configured.
8. **Release:** apply the reviewed migration through the normal migration deployment process, provision a test tenant and staff, run end-to-end/browser/accessibility/security tests, and verify backups/monitoring before accepting customers.

Until these items are addressed, keep the booking UI in explicitly labelled demo mode and do not describe the product as commercially ready.
