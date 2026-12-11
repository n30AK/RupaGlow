create or replace function public.rupaglow_admin_dashboard_summary()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  with local_today as (
    select (pg_catalog.now() at time zone 'Asia/Jakarta')::date as day
  ),
  calendar as (
    select series.day::date as day
    from local_today
    cross join lateral pg_catalog.generate_series(
      (local_today.day - 179)::timestamp,
      local_today.day::timestamp,
      interval '1 day'
    ) as series(day)
  ),
  daily_sales as (
    select
      calendar.day,
      coalesce(
        sum(orders.total) filter (
          where orders.payment_status = 'paid' and orders.status <> 'cancelled'
        ),
        0
      ) as revenue
    from calendar
    left join public.orders as orders
      on orders.created_at >= (calendar.day::timestamp at time zone 'Asia/Jakarta')
     and orders.created_at < ((calendar.day + 1)::timestamp at time zone 'Asia/Jakarta')
    group by calendar.day
  ),
  order_summary as (
    select
      coalesce(sum(orders.total) filter (
        where orders.payment_status = 'paid' and orders.status <> 'cancelled'
      ), 0) as revenue,
      count(*) filter (where orders.status <> 'cancelled') as orders,
      count(*) filter (where orders.status in ('pending', 'processing')) as pending_orders,
      coalesce(avg(orders.total) filter (
        where orders.payment_status = 'paid' and orders.status <> 'cancelled'
      ), 0) as average_order_value
    from public.orders as orders
  ),
  top_products as (
    select
      products.id,
      products.name,
      products.category,
      products.price,
      products.stock,
      products.status,
      coalesce(sum(order_items.quantity) filter (
        where orders.payment_status = 'paid' and orders.status <> 'cancelled'
      ), 0)::integer as sold,
      coalesce(sum(order_items.line_total) filter (
        where orders.payment_status = 'paid' and orders.status <> 'cancelled'
      ), 0) as revenue
    from public.products as products
    left join public.order_items as order_items on order_items.product_id = products.id
    left join public.orders as orders on orders.id = order_items.order_id
    where products.status <> 'archived'
    group by products.id
    order by sold desc, products.created_at desc
    limit 4
  ),
  low_stock_products as (
    select products.id, products.name, products.category, products.stock, products.sku
    from public.products as products
    where products.status = 'active' and products.stock <= 10
    order by products.stock asc, products.name asc
    limit 5
  ),
  top_customers as (
    select
      customers.id,
      customers.full_name as name,
      count(orders.id) filter (where orders.status <> 'cancelled')::integer as orders,
      coalesce(sum(orders.total) filter (
        where orders.payment_status = 'paid' and orders.status <> 'cancelled'
      ), 0) as spent
    from public.customers as customers
    left join public.orders as orders on orders.customer_id = customers.id
    group by customers.id
    order by spent desc, customers.created_at desc
    limit 4
  ),
  recent_orders as (
    select
      orders.id,
      orders.order_number,
      customers.full_name as customer,
      orders.created_at,
      orders.status,
      orders.payment_status,
      orders.total,
      coalesce(sum(order_items.quantity), 0)::integer as items
    from public.orders as orders
    join public.customers as customers on customers.id = orders.customer_id
    left join public.order_items as order_items on order_items.order_id = orders.id
    group by orders.id, customers.full_name
    order by orders.created_at desc
    limit 8
  )
  select jsonb_build_object(
    'revenue', order_summary.revenue,
    'orders', order_summary.orders,
    'pending_orders', order_summary.pending_orders,
    'average_order_value', order_summary.average_order_value,
    'customers', (select count(*) from public.customers),
    'active_products', (select count(*) from public.products where status = 'active'),
    'daily_sales', coalesce((
      select jsonb_agg(jsonb_build_object('date', daily_sales.day, 'revenue', daily_sales.revenue) order by daily_sales.day)
      from daily_sales
    ), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(to_jsonb(top_products) order by top_products.sold desc, top_products.name asc)
      from top_products
    ), '[]'::jsonb),
    'low_stock_products', coalesce((
      select jsonb_agg(to_jsonb(low_stock_products) order by low_stock_products.stock asc)
      from low_stock_products
    ), '[]'::jsonb),
    'top_customers', coalesce((
      select jsonb_agg(to_jsonb(top_customers) order by top_customers.spent desc, top_customers.name asc)
      from top_customers
    ), '[]'::jsonb),
    'recent_orders', coalesce((
      select jsonb_agg(to_jsonb(recent_orders) order by recent_orders.created_at desc)
      from recent_orders
    ), '[]'::jsonb)
  )
  from order_summary;
$function$;

revoke all on function public.rupaglow_admin_dashboard_summary() from public, anon;
grant execute on function public.rupaglow_admin_dashboard_summary() to authenticated, service_role;
