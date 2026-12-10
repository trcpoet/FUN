-- Shop search tolerates typos across a product's name, kind and sport.
--
-- Depends on: 20261209130000_shop_catalog_reads.sql
--
-- Found right after seeding: "basketbal" returned only the ball. Postgres stems the
-- typo to 'basketb' and the word to 'basketbal', so full-text missed the Courtline 1
-- ("Basketball Shoe") and everything tagged Basketball, and the trigram fallback only
-- looked at the name. The fallback now uses word_similarity over name + subtitle +
-- sports (threshold 0.6, checked against the seeded catalog: "basketbal" → the nine
-- basketball items, "runing shoe" → both running shoes, "hat" → nothing).
--
-- Relevance now weighs a match in the name or subtitle above a match in the sport tags.
--
-- Same signature, so CREATE OR REPLACE keeps the existing grants (anon, authenticated).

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
        -- What the product IS outranks what sport it is tagged with: for "basketbal"
        -- the ball and the shoe come before the hoodie that is also worn to games.
        else ts_rank(p.search, params.tsq)
           + word_similarity(params.q, p.name || ' ' || coalesce(p.subtitle, ''))
           + 0.5 * word_similarity(params.q, array_to_string(p.sports, ' '))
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
           -- A typo stems differently ("basketbal" → 'basketb', the word → 'basketbal'),
           -- so full-text alone misses it. Trigram word similarity over the words a
           -- shopper types — name, kind, sport — catches it; 0.6 keeps "hat" from
           -- matching everything.
           or word_similarity(params.q, p.name || ' ' || coalesce(p.subtitle, '') || ' ' || array_to_string(p.sports, ' ')) >= 0.6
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

notify pgrst, 'reload schema';
