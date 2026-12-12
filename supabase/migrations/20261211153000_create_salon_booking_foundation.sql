create table public.salon_tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 70),
  time_zone text not null default 'Asia/Jakarta',
  status text not null default 'draft' check (status in ('draft', 'active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.salon_tenant_memberships (
  tenant_id uuid not null references public.salon_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'staff')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table public.salon_services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.salon_tenants(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 2 and 90),
  category text not null check (char_length(btrim(category)) between 2 and 60),
  duration_minutes integer not null check (duration_minutes between 5 and 600),
  price_idr bigint not null check (price_idr >= 0),
  description text not null default '' check (char_length(description) <= 320),
  steps text[] not null check (cardinality(steps) between 1 and 12),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, slug),
  unique (tenant_id, id)
);

create table public.salon_booking_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  service_id uuid not null,
  service_name_snapshot text not null,
  service_price_idr_snapshot bigint not null check (service_price_idr_snapshot >= 0),
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 100),
  customer_phone text not null check (customer_phone ~ '^[+0-9(). -]{8,24}$'),
  preferred_date date not null,
  preferred_time time without time zone not null,
  preferred_therapist text check (preferred_therapist is null or char_length(preferred_therapist) <= 80),
  status text not null default 'pending_confirmation'
    check (status in ('pending_confirmation', 'confirmed', 'declined', 'cancelled')),
  consented_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint salon_booking_requests_same_tenant_service_fk
    foreign key (tenant_id, service_id)
    references public.salon_services(tenant_id, id)
    on delete restrict
);

create index salon_services_tenant_status_idx
  on public.salon_services (tenant_id, status, name);
create index salon_booking_requests_tenant_status_created_idx
  on public.salon_booking_requests (tenant_id, status, created_at desc);
create index salon_booking_requests_tenant_preferred_date_idx
  on public.salon_booking_requests (tenant_id, preferred_date, preferred_time);

create trigger salon_tenants_set_updated_at
  before update on public.salon_tenants
  for each row execute function public.rupaglow_set_updated_at();
create trigger salon_services_set_updated_at
  before update on public.salon_services
  for each row execute function public.rupaglow_set_updated_at();
create trigger salon_booking_requests_set_updated_at
  before update on public.salon_booking_requests
  for each row execute function public.rupaglow_set_updated_at();

create or replace function public.rupaglow_is_salon_staff(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.salon_tenant_memberships as membership
    where membership.tenant_id = p_tenant_id
      and membership.user_id = (select auth.uid())
  );
$function$;

create or replace function public.rupaglow_is_salon_manager(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.salon_tenant_memberships as membership
    where membership.tenant_id = p_tenant_id
      and membership.user_id = (select auth.uid())
      and membership.role in ('owner', 'manager')
  );
$function$;

revoke all on function public.rupaglow_is_salon_staff(uuid) from public, anon;
revoke all on function public.rupaglow_is_salon_manager(uuid) from public, anon;
grant execute on function public.rupaglow_is_salon_staff(uuid) to authenticated, service_role;
grant execute on function public.rupaglow_is_salon_manager(uuid) to authenticated, service_role;

create or replace function public.rupaglow_submit_salon_request(
  p_tenant_slug text,
  p_service_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_preferred_date date,
  p_preferred_time time without time zone,
  p_privacy_consent boolean,
  p_preferred_therapist text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_service_id uuid;
  v_time_zone text;
  v_request_id uuid;
begin
  if p_tenant_slug is null or p_tenant_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_service_slug is null or p_service_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using errcode = '22023', message = 'Invalid salon or service.';
  end if;
  if p_customer_name is null
    or char_length(btrim(p_customer_name)) not between 2 and 100
    or p_customer_name ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Enter a valid customer name.';
  end if;
  if p_customer_phone is null or p_customer_phone !~ '^[+0-9(). -]{8,24}$' then
    raise exception using errcode = '22023', message = 'Enter a valid contact phone number.';
  end if;
  if p_preferred_date is null or p_preferred_time is null then
    raise exception using errcode = '22023', message = 'Choose a preferred date and time.';
  end if;
  if p_privacy_consent is distinct from true then
    raise exception using errcode = '22023', message = 'Privacy consent is required.';
  end if;
  if p_preferred_therapist is not null
    and (char_length(btrim(p_preferred_therapist)) > 80 or p_preferred_therapist ~ '[[:cntrl:]]') then
    raise exception using errcode = '22023', message = 'Preferred therapist value is invalid.';
  end if;

  select tenant.id, service.id, tenant.time_zone
    into v_tenant_id, v_service_id, v_time_zone
  from public.salon_tenants as tenant
  join public.salon_services as service on service.tenant_id = tenant.id
  where tenant.slug = p_tenant_slug
    and tenant.status = 'active'
    and service.slug = p_service_slug
    and service.status = 'active';

  if not found then
    raise exception using errcode = 'P0002', message = 'Salon or service unavailable.';
  end if;
  if p_preferred_date < (pg_catalog.now() at time zone v_time_zone)::date then
    raise exception using errcode = '22023', message = 'Preferred date cannot be in the past.';
  end if;

  if p_preferred_date = (pg_catalog.now() at time zone v_time_zone)::date
    and p_preferred_time < (pg_catalog.now() at time zone v_time_zone)::time then
    raise exception using errcode = '22023', message = 'Preferred time must be in the future.';
  end if;

  insert into public.salon_booking_requests (
    tenant_id,
    service_id,
    service_name_snapshot,
    service_price_idr_snapshot,
    customer_name,
    customer_phone,
    preferred_date,
    preferred_time,
    preferred_therapist,
    consented_at
  )
  select
    service.tenant_id,
    service.id,
    service.name,
    service.price_idr,
    btrim(p_customer_name),
    btrim(p_customer_phone),
    p_preferred_date,
    p_preferred_time,
    nullif(btrim(p_preferred_therapist), ''),
    pg_catalog.now()
  from public.salon_services as service
  join public.salon_tenants as tenant
    on tenant.id = service.tenant_id
   and tenant.status = 'active'
  where service.id = v_service_id
    and service.tenant_id = v_tenant_id
    and service.status = 'active'
  returning id into v_request_id;

  if v_request_id is null then
    raise exception using errcode = 'P0002', message = 'Salon or service unavailable.';
  end if;
  return v_request_id;
end;
$function$;

comment on table public.salon_booking_requests is
  'Public booking requests are tenant-scoped and always begin pending_confirmation; they do not hold availability or confirm an appointment.';
comment on function public.rupaglow_submit_salon_request(text, text, text, text, date, time without time zone, boolean, text) is
  'Creates an unconfirmed request for an active salon and service. It does not reserve a slot or notify a salon.';

revoke all on function public.rupaglow_submit_salon_request(text, text, text, text, date, time without time zone, boolean, text) from public;
grant execute on function public.rupaglow_submit_salon_request(text, text, text, text, date, time without time zone, boolean, text) to anon, authenticated, service_role;

alter table public.salon_tenants enable row level security;
alter table public.salon_tenant_memberships enable row level security;
alter table public.salon_services enable row level security;
alter table public.salon_booking_requests enable row level security;

revoke all on table public.salon_tenants, public.salon_tenant_memberships, public.salon_services, public.salon_booking_requests from public, anon, authenticated;
grant select on table public.salon_tenants, public.salon_tenant_memberships, public.salon_services, public.salon_booking_requests to authenticated;
grant insert (tenant_id, slug, name, category, duration_minutes, price_idr, description, steps, status)
  on table public.salon_services to authenticated;
grant update (slug, name, category, duration_minutes, price_idr, description, steps, status)
  on table public.salon_services to authenticated;
grant update (status) on table public.salon_booking_requests to authenticated;
grant all on table public.salon_tenants, public.salon_tenant_memberships, public.salon_services, public.salon_booking_requests to service_role;

create policy "salon staff can read assigned tenants"
  on public.salon_tenants for select to authenticated
  using (public.rupaglow_is_salon_staff(id));

create policy "members can read own membership and managers can read tenant members"
  on public.salon_tenant_memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.rupaglow_is_salon_manager(tenant_id));

create policy "salon staff can read their tenant services"
  on public.salon_services for select to authenticated
  using (public.rupaglow_is_salon_staff(tenant_id));
create policy "salon managers can create tenant services"
  on public.salon_services for insert to authenticated
  with check (public.rupaglow_is_salon_manager(tenant_id));
create policy "salon managers can update tenant services"
  on public.salon_services for update to authenticated
  using (public.rupaglow_is_salon_manager(tenant_id))
  with check (public.rupaglow_is_salon_manager(tenant_id));
create policy "salon staff can read their tenant booking requests"
  on public.salon_booking_requests for select to authenticated
  using (public.rupaglow_is_salon_staff(tenant_id));
create policy "salon managers can update request status"
  on public.salon_booking_requests for update to authenticated
  using (public.rupaglow_is_salon_manager(tenant_id))
  with check (public.rupaglow_is_salon_manager(tenant_id));
