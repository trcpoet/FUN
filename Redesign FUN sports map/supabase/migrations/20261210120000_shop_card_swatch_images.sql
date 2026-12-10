-- Shop cards carry each colorway's picture, so a card's color dots can switch it.
--
-- Depends on: 20261209120000_shop_schema.sql
--
-- `shop_product_cards.swatches` was `[{name, hex}]`. It becomes
-- `[{name, hex, image}]`, where `image` is the colorway's first image path (a photo in
-- the `shop` bucket or an `art:` illustration). Hovering a swatch on a grid card shows
-- that color without opening the product. The view keeps exactly the same columns and
-- types, so CREATE OR REPLACE leaves every function built on it untouched.
--
-- Additive in effect: one more key inside a jsonb column. Ships before the client.

create or replace view public.shop_product_cards
with (security_invoker = true) as
select
  p.id,
  p.slug,
  p.name,
  p.subtitle,
  p.brand_id,
  b.name                    as brand_name,
  p.category_id,
  c.parent_id               as category_parent_id,
  p.gender,
  p.sports,
  agg.price_cents,
  agg.sale_price_cents,
  agg.effective_min_cents,
  coalesce(agg.in_stock, false) as in_stock,
  coalesce(agg.colorway_count, 0) as colorway_count,
  img.path                  as image_path,
  img.alt                   as image_alt,
  coalesce(sw.swatches, '[]'::jsonb) as swatches,
  p.is_featured,
  p.created_at
from public.shop_products p
join public.shop_categories c on c.id = p.category_id
join public.shop_brands b     on b.id = p.brand_id
cross join lateral (
  select
    min(v.price_cents)::integer                                    as price_cents,
    min(v.sale_price_cents)::integer                               as sale_price_cents,
    min(coalesce(v.sale_price_cents, v.price_cents))::integer      as effective_min_cents,
    bool_or(a.available > 0)                                       as in_stock,
    count(distinct v.colorway_id)::integer                         as colorway_count
  from public.shop_variants v
  join public.shop_variant_availability a on a.variant_id = v.id
  where v.product_id = p.id
) agg
left join lateral (
  select i.path, i.alt
    from public.shop_images i
    left join public.shop_colorways cw on cw.id = i.colorway_id
   where i.product_id = p.id
   order by coalesce(cw.sort, 0), (i.colorway_id is null), i.sort
   limit 1
) img on true
left join lateral (
  select jsonb_agg(jsonb_build_object(
           'name',  cw.name,
           'hex',   cw.swatch_hex,
           'image', (select i.path from public.shop_images i
                      where i.colorway_id = cw.id
                      order by i.sort
                      limit 1)
         ) order by cw.sort) as swatches
    from public.shop_colorways cw
   where cw.product_id = p.id
) sw on true
where p.is_published
  and agg.price_cents is not null;

-- Replacing a view keeps its grants; restated so the file stands on its own.
revoke all on public.shop_product_cards from public, anon, authenticated;
grant select on public.shop_product_cards to service_role;

notify pgrst, 'reload schema';

-- Verification:
--   select swatches -> 0 ->> 'image' from shop_product_cards where slug = 'courtline-1';  -- 'art:sneaker-high?…'
--   select swatches from shop_search_products(p_q => 'courtline');                          -- every swatch has an image
--   as anon: select * from shop_product_cards → permission denied (unchanged)
