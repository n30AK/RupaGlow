create table if not exists public.store_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'viewer' check (role in ('admin', 'manager', 'viewer')),
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text unique,
  slug text not null unique,
  name text not null,
  description text,
  category text not null,
  price numeric(12,2) not null check (price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= price),
  stock integer not null default 0 check (stock >= 0),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'processing', 'shipped', 'completed', 'cancelled')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'failed', 'refunded')),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  shipping_fee numeric(12,2) not null default 0 check (shipping_fee >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  currency text not null default 'IDR' check (currency ~ '^[A-Z]{3}$'),
  shipping_address jsonb not null default '{}'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  sku_snapshot text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create unique index if not exists customers_email_lower_unique_idx
  on public.customers (lower(email)) where email is not null;
create index if not exists products_status_created_at_idx
  on public.products (status, created_at desc);
create index if not exists products_category_idx
  on public.products (category);
create index if not exists orders_created_at_idx
  on public.orders (created_at desc);
create index if not exists orders_status_created_at_idx
  on public.orders (status, created_at desc);
create index if not exists orders_customer_id_idx
  on public.orders (customer_id);
create index if not exists order_items_order_id_idx
  on public.order_items (order_id);
create index if not exists order_items_product_id_idx
  on public.order_items (product_id);

create or replace function public.rupaglow_is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_staff s
    where s.user_id = (select auth.uid())
  );
$$;

create or replace function public.rupaglow_is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_staff s
    where s.user_id = (select auth.uid())
      and s.role in ('admin', 'manager')
  );
$$;

create or replace function public.rupaglow_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.rupaglow_is_staff() from public, anon;
revoke all on function public.rupaglow_is_manager() from public, anon;
grant execute on function public.rupaglow_is_staff() to authenticated, service_role;
grant execute on function public.rupaglow_is_manager() to authenticated, service_role;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.rupaglow_set_updated_at();
create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function public.rupaglow_set_updated_at();
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.rupaglow_set_updated_at();

alter table public.store_staff enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on table public.store_staff, public.products, public.customers, public.orders, public.order_items from anon;
revoke all on table public.store_staff, public.products, public.customers, public.orders, public.order_items from public;
grant select on table public.store_staff to authenticated;
grant select, insert, update on table public.products, public.customers, public.orders, public.order_items to authenticated;
grant all on table public.store_staff, public.products, public.customers, public.orders, public.order_items to service_role;

create policy "staff can read their own record or managers can read all"
  on public.store_staff for select to authenticated
  using (user_id = (select auth.uid()) or public.rupaglow_is_manager());

create policy "staff can read products"
  on public.products for select to authenticated
  using (public.rupaglow_is_staff());
create policy "managers can insert products"
  on public.products for insert to authenticated
  with check (public.rupaglow_is_manager());
create policy "managers can update products"
  on public.products for update to authenticated
  using (public.rupaglow_is_manager()) with check (public.rupaglow_is_manager());

create policy "staff can read customers"
  on public.customers for select to authenticated
  using (public.rupaglow_is_staff());
create policy "managers can insert customers"
  on public.customers for insert to authenticated
  with check (public.rupaglow_is_manager());
create policy "managers can update customers"
  on public.customers for update to authenticated
  using (public.rupaglow_is_manager()) with check (public.rupaglow_is_manager());

create policy "staff can read orders"
  on public.orders for select to authenticated
  using (public.rupaglow_is_staff());
create policy "managers can insert orders"
  on public.orders for insert to authenticated
  with check (public.rupaglow_is_manager());
create policy "managers can update orders"
  on public.orders for update to authenticated
  using (public.rupaglow_is_manager()) with check (public.rupaglow_is_manager());

create policy "staff can read order items"
  on public.order_items for select to authenticated
  using (public.rupaglow_is_staff());
create policy "managers can insert order items"
  on public.order_items for insert to authenticated
  with check (public.rupaglow_is_manager());
create policy "managers can update order items"
  on public.order_items for update to authenticated
  using (public.rupaglow_is_manager()) with check (public.rupaglow_is_manager());
create policy "managers can delete order items"
  on public.order_items for delete to authenticated
  using (public.rupaglow_is_manager());
