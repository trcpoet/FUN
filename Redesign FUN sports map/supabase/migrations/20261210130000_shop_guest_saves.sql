-- Guests can save shop products on their device; signing in folds them into the account.
--
-- Depends on: 20261209120000_shop_schema.sql, 20261209130000_shop_catalog_reads.sql
--
-- Saving a product used to ask a guest for an account. Like the bag, a guest's saves now
-- live in their browser (src/lib/shop/savedStore.ts) and are merged into shop_wishlist
-- at sign-in. Two functions:
--
--   get_shop_cards(p_ids uuid[])        anon + authenticated
--     The grid cards for a list of product ids, in the order given — how a guest's
--     /shop/saved page shows what is stored on the device. Catalog data only: a card
--     names no one. At most 100 ids; unknown or unpublished products are left out.
--
--   shop_merge_wishlist(p_ids uuid[])   authenticated
--     Adds those products to the caller's own wishlist (RLS: user_id = auth.uid()),
--     skipping unknown and unpublished ones, keeping what is already saved. The list is
--     newest first, as stored on the device, and keeps that order. Returns how many
--     were added.
--
-- Guests still write nothing to the database: the guest's list never leaves the device
-- until it becomes a member's. Additive; ships before the client.

create or replace function public.get_shop_cards(p_ids uuid[])
returns table (
  id uuid,
  slug text,
  name text,
  subtitle text,
  brand_name text,
  category_id text,
  gender text,
  sports text[],
  price_cents integer,
  sale_price_cents integer,
  effective_min_cents integer,
  in_stock boolean,
  colorway_count integer,
  image_path text,
  image_alt text,
  swatches jsonb,
  is_featured boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with wanted as (
    select w.id, min(w.ord) as ord
      from unnest((coalesce(p_ids, '{}'::uuid[]))[1:100]) with ordinality as w (id, ord)
     where w.id is not null
     group by w.id
  )
  select c.id, c.slug, c.name, c.subtitle, c.brand_name, c.category_id, c.gender, c.sports,
         c.price_cents, c.sale_price_cents, c.effective_min_cents, c.in_stock, c.colorway_count,
         c.image_path, c.image_alt, c.swatches, c.is_featured, c.created_at
    from wanted
    join public.shop_product_cards c on c.id = wanted.id
   order by wanted.ord;
$$;

comment on function public.get_shop_cards(uuid[]) is
  'Grid cards for up to 100 product ids, in the order given (a guest''s on-device saves). Catalog data only.';

create or replace function public.shop_merge_wishlist(p_ids uuid[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_n   int;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  -- Oldest first, each row a moment later than the last, so the newest device save is
  -- also the newest in the account (get_my_wishlist lists by created_at desc).
  -- RLS on shop_products hides unpublished rows from the caller.
  insert into public.shop_wishlist (user_id, product_id, created_at)
  select v_uid, p.id, clock_timestamp()
    from unnest((coalesce(p_ids, '{}'::uuid[]))[1:100]) with ordinality as w (id, ord)
    join public.shop_products p on p.id = w.id
   order by w.ord desc
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

comment on function public.shop_merge_wishlist(uuid[]) is
  'Fold a guest''s on-device saves (newest first, at most 100) into the caller''s wishlist at sign-in. Returns rows added.';

-- Supabase's default privileges grant EXECUTE to anon and authenticated; say exactly who.
revoke all on function public.get_shop_cards(uuid[]) from public, anon, authenticated;
grant execute on function public.get_shop_cards(uuid[]) to anon, authenticated, service_role;

revoke all on function public.shop_merge_wishlist(uuid[]) from public, anon, authenticated;
grant execute on function public.shop_merge_wishlist(uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';

-- Verification (rolled-back rehearsal, see MIGRATION_ORDER.md):
--   anon: get_shop_cards keeps the given order, drops duplicates, unknown and unpublished
--         ids and anything past the 100th; shop_merge_wishlist → permission denied
--   member: merge adds 2 of [published, published, unpublished, unknown], again adds 0,
--           and get_my_wishlist lists the newest device save first
