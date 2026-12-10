-- Shop, part 1 of 4: the tables.
--
-- FUN grows a second pillar: a store for sports equipment and clothing, inside the
-- same app and account as the map. This file is only structure — catalog, member
-- lists (wishlist, cart) and orders — plus the two internal views every shop read
-- builds on. The functions come in the next three files, in dependency order:
--   20261209130000_shop_catalog_reads.sql   what a guest and a member can browse
--   20261209140000_shop_member_lists.sql    wishlist + cart, members only
--   20261209150000_shop_checkout.sql        orders, written only by the server
--
-- The rules this follows, same as the rest of the schema:
--   * Guests browse; members act. The catalog carries no identity, so anon may read
--     it. Wishlist, cart and orders are `to authenticated`, own rows only.
--   * Money is integer cents. Prices are never taken from a client: an order line is
--     priced from shop_variants inside the database when the order is created.
--   * Stock is physical on-hand units. A pending order *reserves* its lines until it
--     expires; available = stock - live reservations (see shop_variant_availability).
--     Nothing has to run to release a reservation — an expired one simply stops
--     counting — so a missed webhook can never strand stock.
--   * Orders and stock are written only by service_role (the /api checkout routes).
--     No client grant can create, price or mark an order paid.
--
-- Additive: new tables, views, one function, one storage bucket. Nothing existing
-- changes. Ships before the client that reads it.

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

create table if not exists public.shop_categories (
  id        text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name      text not null,
  -- Two levels: apparel > tops. A filter on a parent includes its children.
  parent_id text references public.shop_categories (id) on delete restrict,
  sort      smallint not null default 0
);

create table if not exists public.shop_brands (
  id      text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name    text not null,
  tagline text
);

-- The searchable document for a product. Immutable so it can back a generated
-- column; array_to_string over text[] is stable in practice.
create or replace function public.shop_product_search_doc(
  p_name text,
  p_subtitle text,
  p_description text,
  p_sports text[]
)
returns tsvector
language sql
immutable
parallel safe
set search_path = ''
as $function$
  select setweight(to_tsvector('english'::regconfig, coalesce(p_name, '')), 'A')
      || setweight(to_tsvector('english'::regconfig,
           coalesce(p_subtitle, '') || ' ' || coalesce(array_to_string(p_sports, ' '), '')), 'B')
      || setweight(to_tsvector('english'::regconfig, coalesce(p_description, '')), 'C');
$function$;

revoke all on function public.shop_product_search_doc(text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.shop_product_search_doc(text, text, text, text[]) to service_role;

create table if not exists public.shop_products (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name         text not null check (length(btrim(name)) between 1 and 120),
  subtitle     text,
  description  text not null default '',
  details      text[] not null default '{}',
  category_id  text not null references public.shop_categories (id),
  brand_id     text not null references public.shop_brands (id),
  gender       text not null default 'unisex' check (gender in ('men', 'women', 'unisex', 'kids')),
  -- SportDef ids from src/lib/sportsCatalog.ts ('Basketball', 'Soccer', …), the same
  -- values games.sport stores, so "gear for this game" is a plain = any(sports).
  sports       text[] not null default '{}',
  is_published boolean not null default true,
  is_featured  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  search       tsvector generated always as (
                 public.shop_product_search_doc(name, subtitle, description, sports)
               ) stored
);

create index if not exists shop_products_search_idx   on public.shop_products using gin (search);
create index if not exists shop_products_name_trgm_idx on public.shop_products using gin (name gin_trgm_ops);
create index if not exists shop_products_sports_idx   on public.shop_products using gin (sports);
create index if not exists shop_products_category_idx on public.shop_products (category_id);

-- A colorway is one color of a product: its own images, its own sizes.
create table if not exists public.shop_colorways (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.shop_products (id) on delete cascade,
  name         text not null,
  -- The filter key. The swatch is the exact color; the family is what a shopper picks.
  color_family text not null check (color_family in (
                 'black', 'white', 'grey', 'blue', 'cyan', 'green', 'red', 'orange',
                 'yellow', 'purple', 'pink', 'brown', 'multi')),
  swatch_hex   text not null check (swatch_hex ~ '^#[0-9a-fA-F]{6}$'),
  sort         smallint not null default 0,
  unique (product_id, name),
  -- Target of shop_variants' composite FK, so a variant cannot point at another
  -- product's colorway.
  unique (id, product_id)
);

create index if not exists shop_colorways_product_idx on public.shop_colorways (product_id, sort);

-- A variant is one sellable unit: colorway x size. The SKU.
create table if not exists public.shop_variants (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null,
  colorway_id      uuid not null,
  size             text not null,
  -- Sizes are not alphabetical (XS < S, 9.5 < 10, "4 1/4" < "4 3/8"); the seed sets this.
  size_sort        smallint not null default 0,
  sku              text not null unique,
  price_cents      integer not null check (price_cents between 1 and 10000000),
  sale_price_cents integer check (sale_price_cents is null or (sale_price_cents > 0 and sale_price_cents < price_cents)),
  stock            integer not null default 0 check (stock >= 0),
  foreign key (colorway_id, product_id) references public.shop_colorways (id, product_id) on delete cascade,
  unique (colorway_id, size)
);

create index if not exists shop_variants_product_idx on public.shop_variants (product_id);

-- Images belong to a colorway; a product-level image (colorway_id null) shows for all.
-- `path` is an object path in the public `shop` bucket, or an absolute https URL.
create table if not exists public.shop_images (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.shop_products (id) on delete cascade,
  colorway_id uuid references public.shop_colorways (id) on delete cascade,
  path        text not null,
  alt         text not null default '',
  sort        smallint not null default 0,
  unique (product_id, path)
);

create index if not exists shop_images_product_idx on public.shop_images (product_id, colorway_id, sort);

-- ---------------------------------------------------------------------------
-- Member lists
-- ---------------------------------------------------------------------------

create table if not exists public.shop_wishlist (
  user_id    uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.shop_products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- The member's cart, so it follows them across devices. A guest's cart lives in the
-- browser and is merged in here when they sign in (shop_merge_cart).
create table if not exists public.shop_cart_items (
  user_id    uuid not null references auth.users (id) on delete cascade,
  variant_id uuid not null references public.shop_variants (id) on delete cascade,
  quantity   smallint not null check (quantity between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (user_id, variant_id)
);

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

create table if not exists public.shop_orders (
  id                    uuid primary key default gen_random_uuid(),
  -- set null, not cascade: an order is a financial record and outlives the account.
  user_id               uuid references auth.users (id) on delete set null,
  status                text not null default 'pending' check (status in (
                          'pending',      -- reserved, awaiting payment
                          'paid',         -- paid, stock taken
                          'fulfilled',    -- shipped (set by hand for now)
                          'cancelled',    -- superseded by a newer checkout, or Stripe never opened
                          'expired',      -- checkout timed out; reservation released
                          'needs_review'  -- paid, but stock or amount did not line up
                        )),
  currency              text not null default 'usd',
  subtotal_cents        integer not null check (subtotal_cents >= 0),
  shipping_cents        integer not null default 0 check (shipping_cents >= 0),
  tax_cents             integer not null default 0 check (tax_cents >= 0),
  total_cents           integer not null default 0 check (total_cents >= 0),
  item_count            integer not null check (item_count > 0),
  email                 text,
  shipping_name         text,
  shipping_address      jsonb,
  shipping_method       text,
  stripe_session_id     text unique,
  stripe_payment_intent text,
  expires_at            timestamptz not null,
  paid_at               timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists shop_orders_user_idx    on public.shop_orders (user_id, created_at desc);
create index if not exists shop_orders_pending_idx on public.shop_orders (expires_at) where status = 'pending';

-- Each line is a snapshot: what was bought, at what price, even if the product
-- is later renamed, repriced or removed.
create table if not exists public.shop_order_items (
  id               bigint generated always as identity primary key,
  order_id         uuid not null references public.shop_orders (id) on delete cascade,
  variant_id       uuid references public.shop_variants (id) on delete set null,
  product_id       uuid references public.shop_products (id) on delete set null,
  product_slug     text not null,
  product_name     text not null,
  colorway_name    text not null,
  size             text not null,
  image_path       text,
  unit_price_cents integer not null check (unit_price_cents > 0),
  quantity         smallint not null check (quantity between 1 and 10),
  line_total_cents integer not null check (line_total_cents > 0)
);

create index if not exists shop_order_items_order_idx   on public.shop_order_items (order_id);
create index if not exists shop_order_items_variant_idx on public.shop_order_items (variant_id);

comment on table public.shop_products is
  'Shop catalog. Prices live on shop_variants (integer cents); sports holds SportDef ids.';
comment on table public.shop_variants is
  'One sellable unit (colorway x size). stock is on-hand units; see shop_variant_availability for what can be sold.';
comment on table public.shop_orders is
  'Orders. Written only by service_role via the /api checkout routes; members read their own.';

-- ---------------------------------------------------------------------------
-- Row level security and grants. Supabase's default privileges hand anon and
-- authenticated ALL on every new table, so each table is reset and granted exactly.
-- ---------------------------------------------------------------------------

alter table public.shop_categories  enable row level security;
alter table public.shop_brands      enable row level security;
alter table public.shop_products    enable row level security;
alter table public.shop_colorways   enable row level security;
alter table public.shop_variants    enable row level security;
alter table public.shop_images      enable row level security;
alter table public.shop_wishlist    enable row level security;
alter table public.shop_cart_items  enable row level security;
alter table public.shop_orders      enable row level security;
alter table public.shop_order_items enable row level security;

-- Catalog: everyone reads what is published. Nothing in it names a person.
drop policy if exists "shop_categories: everyone reads" on public.shop_categories;
create policy "shop_categories: everyone reads"
  on public.shop_categories as permissive for select to anon, authenticated
  using (true);

drop policy if exists "shop_brands: everyone reads" on public.shop_brands;
create policy "shop_brands: everyone reads"
  on public.shop_brands as permissive for select to anon, authenticated
  using (true);

drop policy if exists "shop_products: everyone reads published" on public.shop_products;
create policy "shop_products: everyone reads published"
  on public.shop_products as permissive for select to anon, authenticated
  using (is_published);

drop policy if exists "shop_colorways: everyone reads published" on public.shop_colorways;
create policy "shop_colorways: everyone reads published"
  on public.shop_colorways as permissive for select to anon, authenticated
  using (exists (select 1 from public.shop_products p
                  where p.id = shop_colorways.product_id and p.is_published));

drop policy if exists "shop_variants: everyone reads published" on public.shop_variants;
create policy "shop_variants: everyone reads published"
  on public.shop_variants as permissive for select to anon, authenticated
  using (exists (select 1 from public.shop_products p
                  where p.id = shop_variants.product_id and p.is_published));

drop policy if exists "shop_images: everyone reads published" on public.shop_images;
create policy "shop_images: everyone reads published"
  on public.shop_images as permissive for select to anon, authenticated
  using (exists (select 1 from public.shop_products p
                  where p.id = shop_images.product_id and p.is_published));

revoke all on public.shop_categories, public.shop_brands, public.shop_products,
              public.shop_colorways, public.shop_variants, public.shop_images
  from public, anon, authenticated;
grant select on public.shop_categories, public.shop_brands, public.shop_products,
                public.shop_colorways, public.shop_variants, public.shop_images
  to anon, authenticated;
grant all on public.shop_categories, public.shop_brands, public.shop_products,
             public.shop_colorways, public.shop_variants, public.shop_images
  to service_role;

-- Wishlist and cart: your rows are yours; nobody else reads them, not even to count.
drop policy if exists "shop_wishlist: read own"  on public.shop_wishlist;
drop policy if exists "shop_wishlist: write own" on public.shop_wishlist;
create policy "shop_wishlist: read own"
  on public.shop_wishlist as permissive for select to authenticated
  using (user_id = (select auth.uid()));
create policy "shop_wishlist: write own"
  on public.shop_wishlist as permissive for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "shop_cart_items: read own"  on public.shop_cart_items;
drop policy if exists "shop_cart_items: write own" on public.shop_cart_items;
create policy "shop_cart_items: read own"
  on public.shop_cart_items as permissive for select to authenticated
  using (user_id = (select auth.uid()));
create policy "shop_cart_items: write own"
  on public.shop_cart_items as permissive for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.shop_wishlist, public.shop_cart_items from public, anon, authenticated;
grant select, insert, delete on public.shop_wishlist to authenticated;
grant select, insert, update, delete on public.shop_cart_items to authenticated;
grant all on public.shop_wishlist, public.shop_cart_items to service_role;

-- Orders: read your own. No insert/update/delete grant at all — only the server writes.
drop policy if exists "shop_orders: read own" on public.shop_orders;
create policy "shop_orders: read own"
  on public.shop_orders as permissive for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "shop_order_items: read own" on public.shop_order_items;
create policy "shop_order_items: read own"
  on public.shop_order_items as permissive for select to authenticated
  using (exists (select 1 from public.shop_orders o
                  where o.id = shop_order_items.order_id
                    and o.user_id = (select auth.uid())));

revoke all on public.shop_orders, public.shop_order_items from public, anon, authenticated;
grant select on public.shop_orders, public.shop_order_items to authenticated;
grant all on public.shop_orders, public.shop_order_items to service_role;

-- ---------------------------------------------------------------------------
-- Internal views. security_invoker, and granted to nobody but service_role: the
-- shop's SECURITY DEFINER functions (owned by postgres) are the only readers, so a
-- guest sees aggregate availability without ever being able to read an order.
-- ---------------------------------------------------------------------------

-- What can be sold right now: on-hand minus live reservations.
create or replace view public.shop_variant_availability
with (security_invoker = true) as
select
  v.id          as variant_id,
  v.product_id,
  v.colorway_id,
  greatest(0, v.stock - coalesce(r.reserved, 0))::integer as available
from public.shop_variants v
left join (
  select oi.variant_id, sum(oi.quantity)::integer as reserved
    from public.shop_order_items oi
    join public.shop_orders o on o.id = oi.order_id
   where o.status = 'pending'
     and o.expires_at > now()
   group by oi.variant_id
) r on r.variant_id = v.id;

-- One row per published product, shaped for a grid card. Every list in the shop
-- (search, home shelves, related, wishlist) selects from this, so a card looks the
-- same everywhere.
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
  select jsonb_agg(jsonb_build_object('name', cw.name, 'hex', cw.swatch_hex) order by cw.sort) as swatches
    from public.shop_colorways cw
   where cw.product_id = p.id
) sw on true
where p.is_published
  and agg.price_cents is not null;

revoke all on public.shop_variant_availability, public.shop_product_cards from public, anon, authenticated;
grant select on public.shop_variant_availability, public.shop_product_cards to service_role;

-- ---------------------------------------------------------------------------
-- Product images: a public bucket of its own. Public buckets serve objects by URL
-- without a storage policy; with no insert/update/delete policy on storage.objects
-- for this bucket, only service_role (the seed script) can write to it. The strict
-- path allowlist on `avatars` is left exactly as it is.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop', 'shop', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';

-- Verification:
--   as anon:           select count(*) from shop_products;          -- published rows
--                      select * from shop_orders;                   -- permission denied
--                      select * from shop_product_cards;            -- permission denied
--   as a member:       select * from shop_cart_items;               -- own rows only
--                      insert into shop_orders (...)                -- permission denied
--   as service_role:   everything.
