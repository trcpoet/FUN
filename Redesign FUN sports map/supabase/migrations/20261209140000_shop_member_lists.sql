-- Shop, part 3 of 4: the member's wishlist and cart.
--
-- Depends on: 20261209120000_shop_schema.sql, 20261209130000_shop_catalog_reads.sql
--
-- Both are server-side for the same reason saved venues are: a list that lives in
-- localStorage is gone the moment someone opens FUN on another phone — exactly
-- when they would want it. A guest still gets a cart (in the browser; nothing about
-- it names anyone), and it is merged in here the moment they sign in.
--
--   shop_toggle_wishlist   returns the state AFTER the toggle (the LikeButton shape)
--   get_my_wishlist        saved products as cards, newest first
--   get_my_wishlist_ids    which products are saved, for hearts on a grid
--   shop_set_cart_item     set one line's quantity; 0 removes it
--   shop_merge_cart        fold a guest cart in at sign-in, never lowering a quantity
--   get_my_cart            the cart as lines ready to render
--
-- Members only: every function is revoked from public and anon.
-- Additive. Ships before the client that reads it.

create or replace function public.shop_toggle_wishlist(p_product_id uuid)
returns boolean
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_n   int;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_product_id is null then raise exception 'missing_product' using errcode = '22023'; end if;

  delete from public.shop_wishlist
   where user_id = v_uid and product_id = p_product_id;
  get diagnostics v_n = row_count;
  if v_n > 0 then return false; end if;

  -- RLS on shop_products already hides unpublished rows from the caller.
  if not exists (select 1 from public.shop_products p where p.id = p_product_id) then
    raise exception 'SHOP_PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.shop_wishlist (user_id, product_id)
  values (v_uid, p_product_id)
  on conflict do nothing;
  return true;
end $function$;

revoke execute on function public.shop_toggle_wishlist(uuid) from public, anon;
grant execute on function public.shop_toggle_wishlist(uuid) to authenticated, service_role;

create or replace function public.get_my_wishlist()
returns table (
  id                  uuid,
  slug                text,
  name                text,
  subtitle            text,
  brand_name          text,
  category_id         text,
  gender              text,
  sports              text[],
  price_cents         integer,
  sale_price_cents    integer,
  effective_min_cents integer,
  in_stock            boolean,
  colorway_count      integer,
  image_path          text,
  image_alt           text,
  swatches            jsonb,
  is_featured         boolean,
  created_at          timestamptz,
  saved_at            timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    c.id, c.slug, c.name, c.subtitle, c.brand_name, c.category_id, c.gender, c.sports,
    c.price_cents, c.sale_price_cents, c.effective_min_cents, c.in_stock, c.colorway_count,
    c.image_path, c.image_alt, c.swatches, c.is_featured, c.created_at,
    w.created_at as saved_at
  from public.shop_wishlist w
  join public.shop_product_cards c on c.id = w.product_id
  where w.user_id = (select auth.uid())
  order by w.created_at desc
  limit 200;
$function$;

revoke execute on function public.get_my_wishlist() from public, anon;
grant execute on function public.get_my_wishlist() to authenticated, service_role;

create or replace function public.get_my_wishlist_ids()
returns uuid[]
language sql
stable
security invoker
set search_path to 'public'
as $function$
  select coalesce(array_agg(w.product_id order by w.created_at desc), '{}')
    from public.shop_wishlist w
   where w.user_id = (select auth.uid());
$function$;

revoke execute on function public.get_my_wishlist_ids() from public, anon;
grant execute on function public.get_my_wishlist_ids() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cart
-- ---------------------------------------------------------------------------

create or replace function public.shop_set_cart_item(p_variant_id uuid, p_quantity integer)
returns void
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_variant_id is null then raise exception 'missing_variant' using errcode = '22023'; end if;

  if coalesce(p_quantity, 0) <= 0 then
    delete from public.shop_cart_items where user_id = v_uid and variant_id = p_variant_id;
    return;
  end if;

  -- RLS hides variants of unpublished products.
  if not exists (select 1 from public.shop_variants v where v.id = p_variant_id) then
    raise exception 'SHOP_VARIANT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not exists (select 1 from public.shop_cart_items c where c.user_id = v_uid and c.variant_id = p_variant_id)
     and (select count(*) from public.shop_cart_items c where c.user_id = v_uid) >= 30 then
    raise exception 'SHOP_CART_FULL' using errcode = 'P0001';
  end if;

  insert into public.shop_cart_items (user_id, variant_id, quantity, updated_at)
  values (v_uid, p_variant_id, least(p_quantity, 10), now())
  on conflict (user_id, variant_id)
  do update set quantity = excluded.quantity, updated_at = now();
end $function$;

revoke execute on function public.shop_set_cart_item(uuid, integer) from public, anon;
grant execute on function public.shop_set_cart_item(uuid, integer) to authenticated, service_role;

-- p_items: [{ "variant_id": "<uuid>", "quantity": 2 }, …]. Malformed or unknown lines
-- are skipped rather than failing the sign-in that triggered the merge.
create or replace function public.shop_merge_cart(p_items jsonb)
returns void
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then return; end if;

  insert into public.shop_cart_items (user_id, variant_id, quantity, updated_at)
  select v_uid, x.variant_id, x.quantity, now()
    from (
      select (e ->> 'variant_id')::uuid as variant_id,
             least(10, max(greatest(1, (e ->> 'quantity')::int))) as quantity
        from jsonb_array_elements(p_items) e
       where jsonb_typeof(e) = 'object'
         and (e ->> 'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         and (e ->> 'quantity') ~ '^[0-9]{1,3}$'
       group by 1
       limit 30
    ) x
   where exists (select 1 from public.shop_variants v where v.id = x.variant_id)
  on conflict (user_id, variant_id)
  -- Never lower what the member already had on another device.
  do update set quantity   = greatest(public.shop_cart_items.quantity, excluded.quantity),
                updated_at = now();
end $function$;

revoke execute on function public.shop_merge_cart(jsonb) from public, anon;
grant execute on function public.shop_merge_cart(jsonb) to authenticated, service_role;

create or replace function public.get_my_cart()
returns table (
  variant_id       uuid,
  quantity         integer,
  product_id       uuid,
  slug             text,
  product_name     text,
  colorway_id      uuid,
  colorway_name    text,
  swatch_hex       text,
  size             text,
  price_cents      integer,
  sale_price_cents integer,
  available        integer,
  image_path       text,
  image_alt        text,
  updated_at       timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    c.variant_id, c.quantity::integer,
    l.product_id, l.slug, l.product_name, l.colorway_id, l.colorway_name, l.swatch_hex,
    l.size, l.price_cents, l.sale_price_cents, l.available, l.image_path, l.image_alt,
    c.updated_at
  from public.shop_cart_items c
  join public._shop_variant_lines(
         array(select ci.variant_id from public.shop_cart_items ci
                where ci.user_id = (select auth.uid()))
       ) l on l.variant_id = c.variant_id
  where c.user_id = (select auth.uid())
  order by c.updated_at desc;
$function$;

revoke execute on function public.get_my_cart() from public, anon;
grant execute on function public.get_my_cart() to authenticated, service_role;

notify pgrst, 'reload schema';

-- Verification (as a member, then as another member, then as anon):
--   select shop_toggle_wishlist('<product id>');   -- true, then false, then true
--   select get_my_wishlist_ids();                  -- {<product id>}
--   select shop_set_cart_item('<variant id>', 2);  select * from get_my_cart();  -- one line, qty 2
--   select shop_merge_cart('[{"variant_id":"<variant id>","quantity":1}]');      -- stays 2
--   select shop_set_cart_item('<variant id>', 0);  -- removed
--   -- another member: get_my_cart() and get_my_wishlist() return none of the first member's rows
--   -- anon: every function above is 42501 (permission denied for function)
