-- Shop, part 2 of 4: what anyone can browse.
--
-- Depends on: 20261209120000_shop_schema.sql
--
-- Every catalog read is one RPC that returns the screen's whole shape, so a page
-- paints from a single round-trip (the "RPC over table queries" rule). They are
-- SECURITY DEFINER because "in stock" subtracts live reservations, which live on
-- orders a guest must never read; what comes back is an aggregate per variant and
-- carries no identity, so the same function serves guests and members — there is no
-- get_guest_* split to make, unlike the map reads.
--
--   shop_search_products  filters + search + sort + paging, for the browse grid
--   get_shop_product      one product with colorways, images, variants, related
--   get_shop_home         the storefront shelves
--   get_shop_facets       filter options (with counts) for a category
--   get_shop_variants     cart lines by variant id (guest carts live in the browser)
--
-- Additive. Ships before the client that reads it.

-- ---------------------------------------------------------------------------
-- Internal: the line shape a cart needs, for a set of variants. Used by
-- get_shop_variants here and get_my_cart in part 3. Not callable from the API.
-- ---------------------------------------------------------------------------
create or replace function public._shop_variant_lines(p_variant_ids uuid[])
returns table (
  variant_id       uuid,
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
  image_alt        text
)
language sql
stable
security invoker
set search_path to 'public'
as $function$
  select
    v.id,
    p.id,
    p.slug,
    p.name,
    cw.id,
    cw.name,
    cw.swatch_hex,
    v.size,
    v.price_cents,
    v.sale_price_cents,
    a.available,
    img.path,
    img.alt
  from public.shop_variants v
  join public.shop_products p   on p.id = v.product_id and p.is_published
  join public.shop_colorways cw on cw.id = v.colorway_id
  join public.shop_variant_availability a on a.variant_id = v.id
  left join lateral (
    select i.path, i.alt
      from public.shop_images i
     where i.product_id = p.id
       and (i.colorway_id = cw.id or i.colorway_id is null)
     order by (i.colorway_id is null), i.sort
     limit 1
  ) img on true
  where v.id = any (p_variant_ids);
$function$;

revoke all on function public._shop_variant_lines(uuid[]) from public, anon, authenticated;
grant execute on function public._shop_variant_lines(uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- Browse: filters, search, sort, paging. Product-level filters (category, sport,
-- gender, sale) apply to the product; variant-level filters (color, size, price,
-- in stock) match a product when ONE variant satisfies all of them together — a
-- red shoe in size 10 under $100, not "red in some size and size 10 in some color".
-- ---------------------------------------------------------------------------
create or replace function public.shop_search_products(
  p_q         text     default null,
  p_category  text     default null,
  p_sport     text     default null,
  p_genders   text[]   default null,
  p_colors    text[]   default null,
  p_sizes     text[]   default null,
  p_price_min integer  default null,
  p_price_max integer  default null,
  p_on_sale   boolean  default false,
  p_in_stock  boolean  default false,
  p_sort      text     default 'featured',
  p_limit     integer  default 24,
  p_offset    integer  default 0
)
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
  total_count         bigint
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with params as (
    select
      q.q,
      case when q.q is null then null else websearch_to_tsquery('english', q.q) end as tsq
    from (select nullif(btrim(coalesce(p_q, '')), '') as q) q
  ),
  matched as (
    select
      c.*,
      case
        when params.q is null then 0::real
        else ts_rank(p.search, params.tsq) + similarity(p.name, params.q)
      end as rank
    from public.shop_product_cards c
    join public.shop_products p on p.id = c.id
    cross join params
    where (p_category is null or c.category_id = p_category or c.category_parent_id = p_category)
      and (p_sport is null or p_sport = any (c.sports))
      -- Unisex belongs in both the men's and the women's results.
      and (coalesce(cardinality(p_genders), 0) = 0
           or c.gender = any (p_genders)
           or (c.gender = 'unisex' and p_genders && array['men', 'women']))
      and (params.q is null
           or p.search @@ params.tsq
           or p.name % params.q
           or p.name ilike '%' || params.q || '%')
      and (not coalesce(p_on_sale, false) or c.sale_price_cents is not null)
      and exists (
        select 1
          from public.shop_variants v
          join public.shop_colorways cw on cw.id = v.colorway_id
          join public.shop_variant_availability a on a.variant_id = v.id
         where v.product_id = c.id
           and (coalesce(cardinality(p_colors), 0) = 0 or cw.color_family = any (p_colors))
           and (coalesce(cardinality(p_sizes), 0) = 0 or v.size = any (p_sizes))
           and (p_price_min is null or coalesce(v.sale_price_cents, v.price_cents) >= p_price_min)
           and (p_price_max is null or coalesce(v.sale_price_cents, v.price_cents) <= p_price_max)
           and (not coalesce(p_in_stock, false) or a.available > 0)
      )
  )
  select
    m.id, m.slug, m.name, m.subtitle, m.brand_name, m.category_id, m.gender, m.sports,
    m.price_cents, m.sale_price_cents, m.effective_min_cents, m.in_stock, m.colorway_count,
    m.image_path, m.image_alt, m.swatches, m.is_featured, m.created_at,
    count(*) over () as total_count
  from matched m
  order by
    case when p_sort = 'price_asc'  then m.effective_min_cents end asc  nulls last,
    case when p_sort = 'price_desc' then m.effective_min_cents end desc nulls last,
    case when p_sort = 'newest'     then m.created_at          end desc nulls last,
    case when p_sort = 'relevance'  then m.rank                end desc nulls last,
    m.in_stock desc,
    m.is_featured desc,
    m.created_at desc,
    m.id
  limit greatest(1, least(60, coalesce(p_limit, 24)))
  offset greatest(0, coalesce(p_offset, 0));
$function$;

revoke all on function public.shop_search_products(text, text, text, text[], text[], text[], integer, integer, boolean, boolean, text, integer, integer) from public;
grant execute on function public.shop_search_products(text, text, text, text[], text[], text[], integer, integer, boolean, boolean, text, integer, integer) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- One product, everything its page needs: colorways with their images and sizes
-- (each size with price and what is left), plus up to eight related products
-- scored the way the Nike reference did — same category 3, same sport 2, same brand
-- 2, same gender 1. Null when the slug is unknown or unpublished.
-- ---------------------------------------------------------------------------
create or replace function public.get_shop_product(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id',          p.id,
    'slug',        p.slug,
    'name',        p.name,
    'subtitle',    p.subtitle,
    'description', p.description,
    'details',     to_jsonb(p.details),
    'gender',      p.gender,
    'sports',      to_jsonb(p.sports),
    'brand',       jsonb_build_object('id', b.id, 'name', b.name, 'tagline', b.tagline),
    'category',    jsonb_build_object('id', c.id, 'name', c.name,
                                      'parent_id', c.parent_id, 'parent_name', pc.name),
    'images', coalesce((
      select jsonb_agg(jsonb_build_object('path', i.path, 'alt', i.alt) order by i.sort)
        from public.shop_images i
       where i.product_id = p.id and i.colorway_id is null
    ), '[]'::jsonb),
    'colorways', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',           cw.id,
               'name',         cw.name,
               'hex',          cw.swatch_hex,
               'color_family', cw.color_family,
               'images', coalesce((
                 select jsonb_agg(jsonb_build_object('path', i.path, 'alt', i.alt) order by i.sort)
                   from public.shop_images i
                  where i.colorway_id = cw.id
               ), '[]'::jsonb),
               'variants', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id',               v.id,
                          'size',             v.size,
                          'size_sort',        v.size_sort,
                          'sku',              v.sku,
                          'price_cents',      v.price_cents,
                          'sale_price_cents', v.sale_price_cents,
                          'available',        a.available
                        ) order by v.size_sort, v.size)
                   from public.shop_variants v
                   join public.shop_variant_availability a on a.variant_id = v.id
                  where v.colorway_id = cw.id
               ), '[]'::jsonb)
             ) order by cw.sort)
        from public.shop_colorways cw
       where cw.product_id = p.id
    ), '[]'::jsonb),
    'related', coalesce((
      select jsonb_agg(to_jsonb(r) - 'score' order by r.score desc, r.created_at desc)
        from (
          select rc.*,
                 (case when rc.category_id = p.category_id then 3 else 0 end
                + case when rc.sports && p.sports        then 2 else 0 end
                + case when rc.brand_id = p.brand_id      then 2 else 0 end
                + case when rc.gender = p.gender          then 1 else 0 end) as score
            from public.shop_product_cards rc
           where rc.id <> p.id
           order by score desc, rc.in_stock desc, rc.created_at desc
           limit 8
        ) r
    ), '[]'::jsonb)
  )
  from public.shop_products p
  join public.shop_brands b     on b.id = p.brand_id
  join public.shop_categories c on c.id = p.category_id
  left join public.shop_categories pc on pc.id = c.parent_id
  where p.slug = p_slug
    and p.is_published;
$function$;

revoke all on function public.get_shop_product(text) from public;
grant execute on function public.get_shop_product(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The storefront: shelves plus the category and sport entry points. `p_sports` is
-- the member's own sports (from their athlete profile) for a "for you" shelf; a
-- guest passes nothing and gets an empty one.
-- ---------------------------------------------------------------------------
create or replace function public.get_shop_home(p_sports text[] default null)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'featured', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.in_stock desc, x.created_at desc)
        from (select * from public.shop_product_cards
               where is_featured
               order by in_stock desc, created_at desc limit 10) x
    ), '[]'::jsonb),
    'new_arrivals', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc)
        from (select * from public.shop_product_cards
               order by created_at desc limit 10) x
    ), '[]'::jsonb),
    'on_sale', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.in_stock desc, x.created_at desc)
        from (select * from public.shop_product_cards
               where sale_price_cents is not null
               order by in_stock desc, created_at desc limit 10) x
    ), '[]'::jsonb),
    'for_you', case
      when coalesce(cardinality(p_sports), 0) = 0 then '[]'::jsonb
      else coalesce((
        select jsonb_agg(to_jsonb(x) order by x.in_stock desc, x.is_featured desc, x.created_at desc)
          from (select * from public.shop_product_cards
                 where sports && p_sports
                 order by in_stock desc, is_featured desc, created_at desc limit 10) x
      ), '[]'::jsonb)
    end,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', top.id, 'name', top.name, 'count', top.n, 'image_path', top.image_path
             ) order by top.sort)
        from (
          select cat.id, cat.name, cat.sort,
                 count(pc.id) as n,
                 (select pc2.image_path from public.shop_product_cards pc2
                   where (pc2.category_id = cat.id or pc2.category_parent_id = cat.id)
                     and pc2.image_path is not null
                   order by pc2.is_featured desc, pc2.created_at desc limit 1) as image_path
            from public.shop_categories cat
            left join public.shop_product_cards pc
              on pc.category_id = cat.id or pc.category_parent_id = cat.id
           where cat.parent_id is null
           group by cat.id, cat.name, cat.sort
        ) top
       where top.n > 0
    ), '[]'::jsonb),
    'sports', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.sport, 'count', s.n) order by s.n desc, s.sport)
        from (select unnest(sports) as sport, count(*) as n
                from public.shop_product_cards group by 1) s
    ), '[]'::jsonb)
  );
$function$;

revoke all on function public.get_shop_home(text[]) from public;
grant execute on function public.get_shop_home(text[]) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Filter options for a category (or the whole shop), each with how many products
-- it would show. Sizes differ by department — S/M/L, shoe sizes, ball sizes — so
-- they are scoped to the category instead of one long global list.
-- ---------------------------------------------------------------------------
create or replace function public.get_shop_facets(p_category text default null)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with scope as (
    select c.*
      from public.shop_product_cards c
     where p_category is null
        or c.category_id = p_category
        or c.category_parent_id = p_category
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cat.id, 'name', cat.name, 'parent_id', cat.parent_id, 'sort', cat.sort,
               'count', (select count(*) from public.shop_product_cards pc
                          where pc.category_id = cat.id or pc.category_parent_id = cat.id)
             ) order by coalesce(par.sort, cat.sort), cat.parent_id nulls first, cat.sort)
        from public.shop_categories cat
        left join public.shop_categories par on par.id = cat.parent_id
    ), '[]'::jsonb),
    'colors', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.color_family, 'count', x.n) order by x.n desc, x.color_family)
        from (select cw.color_family, count(distinct cw.product_id) as n
                from public.shop_colorways cw join scope s on s.id = cw.product_id
               group by cw.color_family) x
    ), '[]'::jsonb),
    'sizes', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.size, 'sort', x.size_sort, 'count', x.n) order by x.size_sort, x.size)
        from (select v.size, min(v.size_sort) as size_sort, count(distinct v.product_id) as n
                from public.shop_variants v join scope s on s.id = v.product_id
               group by v.size) x
    ), '[]'::jsonb),
    'sports', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.sport, 'count', x.n) order by x.n desc, x.sport)
        from (select unnest(s.sports) as sport, count(*) as n from scope s group by 1) x
    ), '[]'::jsonb),
    'genders', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.gender, 'count', x.n) order by x.n desc)
        from (select s.gender, count(*) as n from scope s group by s.gender) x
    ), '[]'::jsonb),
    'price', (select jsonb_build_object('min', min(s.effective_min_cents), 'max', max(s.price_cents)) from scope s)
  );
$function$;

revoke all on function public.get_shop_facets(text) from public;
grant execute on function public.get_shop_facets(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cart lines by variant id. A guest's cart is a list of ids in the browser; this
-- turns it into names, prices, pictures and what is left, without an account.
-- Unknown or unpublished ids are simply absent, which the cart reads as "gone".
-- ---------------------------------------------------------------------------
create or replace function public.get_shop_variants(p_variant_ids uuid[])
returns table (
  variant_id       uuid,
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
  image_alt        text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select *
    from public._shop_variant_lines(
      (select coalesce(array_agg(x), '{}') from (select unnest(p_variant_ids) limit 50) t(x))
    );
$function$;

revoke all on function public.get_shop_variants(uuid[]) from public;
grant execute on function public.get_shop_variants(uuid[]) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

-- Verification (as anon, then as a member — identical results expected):
--   select count(*) from shop_search_products();                          -- every published product
--   select slug, total_count from shop_search_products(p_q => 'basketbal'); -- typo still matches
--   select slug from shop_search_products(p_colors => array['red'], p_sizes => array['10']);
--   select get_shop_product('<slug>') -> 'colorways' -> 0 -> 'variants';
--   select get_shop_home(array['Basketball']) -> 'for_you';
--   select get_shop_facets('footwear') -> 'sizes';
--   -- as anon: select * from shop_variant_availability → permission denied (aggregate only via RPCs)
