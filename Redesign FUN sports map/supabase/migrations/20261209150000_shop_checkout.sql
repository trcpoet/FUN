-- Shop, part 4 of 4: orders — reserve, pay, expire — and the member's order history.
--
-- Depends on: 20261209120000_shop_schema.sql, 20261209130000_shop_catalog_reads.sql,
--             20260928180000_account_setup_and_legal.sql (profile_private, fun_age_tier)
--
-- The flow, driven by the /api routes with the service-role key:
--
--   1. POST /api/shop-checkout (member's JWT verified by the route)
--        shop_create_pending_order(user, items)
--          - adults only, decided here from profile_private, not by the client
--          - locks the variant rows, then checks stock minus every OTHER live
--            reservation, so two people cannot both get the last pair
--          - prices every line from shop_variants; the client never sends a price
--          - supersedes the member's own earlier pending checkout (one at a time)
--          - writes a 'pending' order whose lines now reserve stock
--        → Stripe Checkout Session is created, then
--        shop_attach_checkout_session(order, session, its expiry)
--   2. Stripe redirects back / sends its webhook
--        shop_mark_order_paid(order, session, amounts, shipping …)
--          - idempotent; takes the stock; clears those lines from the member's cart
--          - a payment that lands after its reservation lapsed takes stock only if
--            it is still there, else the order is 'needs_review' (refund by hand)
--   3. Checkout abandoned
--        shop_expire_order(order, session)   (webhook: checkout.session.expired)
--        — and even without it, an expired reservation stops counting on its own.
--
--   shop_release_order   cancels a pending order whose Stripe session never opened
--   get_my_orders        the member's orders, newest first
--   get_my_order         one order with its lines
--
-- The order-writing functions are executable by service_role only.
-- Additive. Ships before the client that reads it.

create or replace function public.shop_create_pending_order(
  p_user_id uuid,
  p_items   jsonb,
  p_email   text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tier       text;
  v_order_id   uuid;
  v_expires_at timestamptz := now() + interval '35 minutes';
  v_superseded text[];
  v_short      jsonb := '[]'::jsonb;
  v_lines      jsonb := '[]'::jsonb;
  v_subtotal   integer := 0;
  v_count      integer := 0;
  v_ids        uuid[];
  r            record;
begin
  if p_user_id is null then
    raise exception 'SHOP_NOT_SIGNED_IN' using errcode = '42501';
  end if;

  -- One definition of the age line for the whole app (fun_age_tier). No birthdate on
  -- file means the account never finished setup.
  select public.fun_age_tier(pp.birthdate) into v_tier
    from public.profile_private pp
   where pp.user_id = p_user_id;
  if v_tier is null then
    raise exception 'SHOP_ACCOUNT_SETUP' using errcode = 'P0001';
  end if;
  if v_tier <> 'adult' then
    raise exception 'SHOP_ADULTS_ONLY' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'SHOP_EMPTY_CART' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'SHOP_TOO_MANY_ITEMS' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
     where jsonb_typeof(e) <> 'object'
        or coalesce(e ->> 'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or coalesce(e ->> 'quantity', '') !~ '^[0-9]{1,3}$'
        or (e ->> 'quantity')::int not between 1 and 10
  ) then
    raise exception 'SHOP_INVALID_ITEMS' using errcode = '22023';
  end if;

  -- Starting a new checkout replaces any earlier one of this member's: its
  -- reservation is released here, and the route expires its Stripe session.
  with c as (
    update public.shop_orders o
       set status = 'cancelled', updated_at = now()
     where o.user_id = p_user_id and o.status = 'pending'
     returning o.stripe_session_id
  )
  select coalesce(array_agg(c.stripe_session_id) filter (where c.stripe_session_id is not null), '{}')
    into v_superseded
    from c;

  select array_agg(distinct (e ->> 'variant_id')::uuid order by (e ->> 'variant_id')::uuid)
    into v_ids
    from jsonb_array_elements(p_items) e;

  -- Lock in a fixed order so two checkouts over the same items cannot deadlock.
  -- Everything below runs as later statements, so it sees any reservation another
  -- checkout committed while we waited for these locks.
  perform 1 from public.shop_variants v where v.id = any (v_ids) order by v.id for update;

  for r in
    select
      n.variant_id,
      n.quantity,
      v.id is not null and p.id is not null as sellable,
      coalesce(v.sale_price_cents, v.price_cents) as unit_price,
      v.stock,
      v.size,
      p.id   as product_id,
      p.slug,
      p.name as product_name,
      cw.name as colorway_name,
      (select i.path from public.shop_images i
        where i.product_id = p.id and (i.colorway_id = cw.id or i.colorway_id is null)
        order by (i.colorway_id is null), i.sort limit 1) as image_path,
      coalesce((
        select sum(oi.quantity)::int
          from public.shop_order_items oi
          join public.shop_orders o on o.id = oi.order_id
         where oi.variant_id = n.variant_id
           and o.status = 'pending'
           and o.expires_at > now()
      ), 0) as reserved
    from (
      select (e ->> 'variant_id')::uuid as variant_id,
             least(10, sum((e ->> 'quantity')::int))::int as quantity
        from jsonb_array_elements(p_items) e
       group by 1
    ) n
    left join public.shop_variants v   on v.id = n.variant_id
    left join public.shop_products p   on p.id = v.product_id and p.is_published
    left join public.shop_colorways cw on cw.id = v.colorway_id
    order by n.variant_id
  loop
    if not r.sellable then
      v_short := v_short || jsonb_build_object('variant_id', r.variant_id, 'available', 0, 'reason', 'unavailable');
    elsif r.stock - r.reserved < r.quantity then
      v_short := v_short || jsonb_build_object(
        'variant_id', r.variant_id,
        'available', greatest(0, r.stock - r.reserved),
        'reason', 'stock');
    else
      v_subtotal := v_subtotal + r.unit_price * r.quantity;
      v_count := v_count + r.quantity;
      v_lines := v_lines || jsonb_build_object(
        'variant_id', r.variant_id,
        'product_id', r.product_id,
        'product_slug', r.slug,
        'product_name', r.product_name,
        'colorway_name', r.colorway_name,
        'size', r.size,
        'image_path', r.image_path,
        'unit_price_cents', r.unit_price,
        'quantity', r.quantity,
        'line_total_cents', r.unit_price * r.quantity);
    end if;
  end loop;

  if jsonb_array_length(v_short) > 0 then
    -- The route reads DETAIL to tell the shopper exactly which lines changed.
    raise exception 'SHOP_OUT_OF_STOCK' using errcode = 'P0001', detail = v_short::text;
  end if;

  insert into public.shop_orders (user_id, status, subtotal_cents, total_cents, item_count, email, expires_at)
  values (p_user_id, 'pending', v_subtotal, v_subtotal, v_count, nullif(btrim(coalesce(p_email, '')), ''), v_expires_at)
  returning id into v_order_id;

  insert into public.shop_order_items (
    order_id, variant_id, product_id, product_slug, product_name, colorway_name, size,
    image_path, unit_price_cents, quantity, line_total_cents)
  select v_order_id,
         (l ->> 'variant_id')::uuid,
         (l ->> 'product_id')::uuid,
         l ->> 'product_slug',
         l ->> 'product_name',
         l ->> 'colorway_name',
         l ->> 'size',
         l ->> 'image_path',
         (l ->> 'unit_price_cents')::int,
         (l ->> 'quantity')::int,
         (l ->> 'line_total_cents')::int
    from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'order_id', v_order_id,
    'expires_at', v_expires_at,
    'subtotal_cents', v_subtotal,
    'item_count', v_count,
    'items', v_lines,
    'superseded_sessions', to_jsonb(v_superseded)
  );
end $function$;

revoke all on function public.shop_create_pending_order(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.shop_create_pending_order(uuid, jsonb, text) to service_role;

-- The reservation lasts as long as the Stripe session can be paid, plus a margin
-- for a payment completed in its last seconds.
create or replace function public.shop_attach_checkout_session(
  p_order_id           uuid,
  p_session_id         text,
  p_session_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.shop_orders
     set stripe_session_id = p_session_id,
         expires_at        = greatest(expires_at, p_session_expires_at + interval '5 minutes'),
         updated_at        = now()
   where id = p_order_id
     and status = 'pending'
     and stripe_session_id is null;
  if not found then
    raise exception 'SHOP_ORDER_NOT_PENDING' using errcode = 'P0001';
  end if;
end $function$;

revoke all on function public.shop_attach_checkout_session(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.shop_attach_checkout_session(uuid, text, timestamptz) to service_role;

-- Stripe never opened (the session call failed): give the reservation back now.
create or replace function public.shop_release_order(p_order_id uuid)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  update public.shop_orders
     set status = 'cancelled', updated_at = now()
   where id = p_order_id
     and status = 'pending'
     and stripe_session_id is null;
$function$;

revoke all on function public.shop_release_order(uuid) from public, anon, authenticated;
grant execute on function public.shop_release_order(uuid) to service_role;

create or replace function public.shop_mark_order_paid(
  p_order_id         uuid,
  p_session_id       text,
  p_payment_intent   text,
  p_amount_subtotal  integer,
  p_amount_shipping  integer,
  p_amount_tax       integer,
  p_amount_total     integer,
  p_email            text,
  p_shipping_name    text,
  p_shipping_address jsonb,
  p_shipping_method  text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  o        public.shop_orders%rowtype;
  v_short  boolean := false;
  v_status text;
  r        record;
begin
  select * into o from public.shop_orders where id = p_order_id for update;
  if not found then
    raise exception 'SHOP_ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if o.stripe_session_id is distinct from p_session_id then
    raise exception 'SHOP_SESSION_MISMATCH' using errcode = 'P0001';
  end if;

  -- The webhook and the return page both call this; the second is a no-op.
  if o.status in ('paid', 'fulfilled', 'needs_review') then
    return jsonb_build_object('order_id', o.id, 'status', o.status, 'already', true);
  end if;

  -- Take the stock. While the reservation was live this cannot fall short; after it
  -- lapsed (pending past expiry, cancelled, expired) it takes only what is there.
  for r in
    select oi.variant_id, sum(oi.quantity)::int as quantity
      from public.shop_order_items oi
     where oi.order_id = o.id and oi.variant_id is not null
     group by oi.variant_id
     order by oi.variant_id
  loop
    update public.shop_variants
       set stock = stock - r.quantity
     where id = r.variant_id
       and stock >= r.quantity;
    if not found then v_short := true; end if;
  end loop;

  v_status := case
    when v_short then 'needs_review'
    -- Stripe charged a different subtotal than we priced: a person should look.
    when p_amount_subtotal is not null and p_amount_subtotal <> o.subtotal_cents then 'needs_review'
    else 'paid'
  end;

  update public.shop_orders
     set status                = v_status,
         paid_at               = now(),
         stripe_payment_intent = p_payment_intent,
         shipping_cents        = greatest(0, coalesce(p_amount_shipping, 0)),
         tax_cents             = greatest(0, coalesce(p_amount_tax, 0)),
         total_cents           = greatest(0, coalesce(p_amount_total, o.subtotal_cents)),
         email                 = coalesce(nullif(btrim(coalesce(p_email, '')), ''), o.email),
         shipping_name         = nullif(btrim(coalesce(p_shipping_name, '')), ''),
         shipping_address      = p_shipping_address,
         shipping_method       = nullif(btrim(coalesce(p_shipping_method, '')), ''),
         updated_at            = now()
   where id = o.id;

  -- Bought: those lines leave the member's cart on every device.
  delete from public.shop_cart_items c
   where c.user_id = o.user_id
     and c.variant_id in (select oi.variant_id from public.shop_order_items oi where oi.order_id = o.id);

  return jsonb_build_object('order_id', o.id, 'status', v_status, 'already', false);
end $function$;

revoke all on function public.shop_mark_order_paid(uuid, text, text, integer, integer, integer, integer, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.shop_mark_order_paid(uuid, text, text, integer, integer, integer, integer, text, text, jsonb, text) to service_role;

create or replace function public.shop_expire_order(p_order_id uuid, p_session_id text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_status text;
begin
  update public.shop_orders
     set status = 'expired', updated_at = now()
   where id = p_order_id
     and stripe_session_id = p_session_id
     and status = 'pending'
  returning status into v_status;
  if v_status is null then
    select status into v_status from public.shop_orders where id = p_order_id;
  end if;
  return v_status;
end $function$;

revoke all on function public.shop_expire_order(uuid, text) from public, anon, authenticated;
grant execute on function public.shop_expire_order(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- The member's side. Orders that never got paid for (cancelled, expired) are left
-- out of the list; a pending one shows while its checkout can still complete.
-- ---------------------------------------------------------------------------
create or replace function public.get_my_orders(p_limit integer default 20, p_offset integer default 0)
returns table (
  id               uuid,
  status           text,
  created_at       timestamptz,
  paid_at          timestamptz,
  currency         text,
  subtotal_cents   integer,
  total_cents      integer,
  item_count       integer,
  first_item_name  text,
  first_image_path text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    o.id, o.status, o.created_at, o.paid_at, o.currency, o.subtotal_cents, o.total_cents, o.item_count,
    fi.product_name, fi.image_path
  from public.shop_orders o
  left join lateral (
    select oi.product_name, oi.image_path
      from public.shop_order_items oi
     where oi.order_id = o.id
     order by oi.id
     limit 1
  ) fi on true
  where o.user_id = (select auth.uid())
    and (o.status in ('paid', 'fulfilled', 'needs_review')
         or (o.status = 'pending' and o.expires_at > now()))
  order by o.created_at desc
  limit greatest(1, least(100, coalesce(p_limit, 20)))
  offset greatest(0, coalesce(p_offset, 0));
$function$;

revoke all on function public.get_my_orders(integer, integer) from public, anon;
grant execute on function public.get_my_orders(integer, integer) to authenticated, service_role;

create or replace function public.get_my_order(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id',               o.id,
    'status',           case when o.status = 'pending' and o.expires_at <= now() then 'expired' else o.status end,
    'created_at',       o.created_at,
    'paid_at',          o.paid_at,
    'currency',         o.currency,
    'subtotal_cents',   o.subtotal_cents,
    'shipping_cents',   o.shipping_cents,
    'tax_cents',        o.tax_cents,
    'total_cents',      o.total_cents,
    'item_count',       o.item_count,
    'email',            o.email,
    'shipping_name',    o.shipping_name,
    'shipping_address', o.shipping_address,
    'shipping_method',  o.shipping_method,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'variant_id',       oi.variant_id,
               'product_slug',     oi.product_slug,
               'product_name',     oi.product_name,
               'colorway_name',    oi.colorway_name,
               'size',             oi.size,
               'image_path',       oi.image_path,
               'unit_price_cents', oi.unit_price_cents,
               'quantity',         oi.quantity,
               'line_total_cents', oi.line_total_cents
             ) order by oi.id)
        from public.shop_order_items oi
       where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.shop_orders o
  where o.id = p_order_id
    and o.user_id = (select auth.uid());
$function$;

revoke all on function public.get_my_order(uuid) from public, anon;
grant execute on function public.get_my_order(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

-- Verification (pg_temp probes; see MIGRATION_ORDER.md for the run):
--   as service_role, for an adult member A and two units of stock:
--     create_pending_order(A, 2 units)            → order X pending
--     create_pending_order(B, 1 unit)             → SHOP_OUT_OF_STOCK (A's reservation counts)
--     create_pending_order(A, 1 unit)             → X cancelled, new order Y (A supersedes A)
--     attach(Y, 'cs_test'), mark_paid(Y, 'cs_test', …)   → paid; stock 2 → 1
--     mark_paid(Y, 'cs_test', …) again            → already = true; stock still 1
--   a member without profile_private            → SHOP_ACCOUNT_SETUP; a teen → SHOP_ADULTS_ONLY
--   as a member: shop_create_pending_order / shop_mark_order_paid → permission denied
--   as a member: get_my_orders() lists Y; another member's get_my_order(Y) is null
