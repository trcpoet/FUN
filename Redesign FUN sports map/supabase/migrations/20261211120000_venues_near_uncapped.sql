-- Every venue within the radius, not the nearest 1,000.
--
-- `get_venues_in_bbox` returns a set of rows, and PostgREST cuts every set-returning
-- response at `max_rows` (1,000 on this project, on every Supabase plan). Measured against
-- production on 2026-12-10, a 25 km circle holds far more eligible venues than that:
--
--   Grapevine TX   3,964        Houston   4,649        LA Westside   7,817
--
-- so the map, its sport filter and Popular Venues were all working from the nearest 1,000
-- and silently dropping the rest. Postgres itself is not the constraint: the 4,729 venues
-- of Grapevine's 25 km box come back in ~50 ms.
--
-- This function returns ONE json document, so `max_rows` has nothing to cut. Its own
-- ceiling (20,000, nearest first) is the safety limit instead, and `total` says how many
-- matched before it, so a client can tell a complete answer from a truncated one.
--
-- Shape — row tuples under a declared column list, so no key is repeated per venue
-- (well under half the bytes of an array of objects):
--
--   { "total": 3959, "radius_km": 25, "min_radius_km": 0,
--     "columns": ["id","lat","lng","name","sport","leisure","access"],
--     "rows": [["way/461237079", 32.727304, -97.117295, null, "soccer", "pitch", null], …] }
--
-- `osm_type` and `osm_id` are not sent: `id` is always "<osm_type>/<osm_id>" (checked
-- against every production row), so the client splits it rather than downloading both
-- halves twice.
--
-- Semantics, kept identical to `get_venues_in_bbox` (20261210110000):
--   · the same two access rules (private / residential pools never leave the database);
--   · the same columns the map draws with, with `venue_overrides` applied to name and sport;
--   · the same equirectangular distance from the centre — now also the filter, so the
--     area is a true circle rather than a square whose corners reached ~35 km.
-- `p_min_radius_km` turns the circle into a ring (min, max], so a list that looks further
-- out fetches only the new ground.
--
-- Additive: `get_venues_in_bbox` is untouched, so a client still on the old bundle keeps
-- working while the new one rolls out.

-- ---------------------------------------------------------------------------
-- An index over only the venues anyone can be shown.
--
-- Half the table is unnamed backyard pools. Around LA a 25 km box holds 29,768 rows, of
-- which 20,514 are filtered out one by one — 175–500 ms of CPU on this instance, measured
-- with every page already in memory. Indexing only the rows that pass both access rules
-- takes that scan to 4–10 ms (rehearsed on production in a rolled-back transaction).
-- The predicate is the two rules exactly as both venue reads write them, which is what
-- lets the planner prove it applies; `get_venues_in_bbox` picks it up as well.
-- Plain CREATE INDEX: the table is ~25 MB and builds in about a second.
-- ---------------------------------------------------------------------------

create index if not exists osm_sports_venues_listable_lat_lng_idx
  on public.osm_sports_venues (lat, lng)
  where coalesce(lower(btrim(access)) not in ('private', 'no'), true)
    and not coalesce(
      lower(btrim(leisure)) = 'swimming_pool'
      and btrim(coalesce(name, '')) = ''
      and (
        access is null
        or lower(btrim(access)) not in
             ('yes', 'public', 'permissive', 'customers', 'members', 'membership', 'permit')
      ),
      false
    );

-- ---------------------------------------------------------------------------
-- The read.
-- ---------------------------------------------------------------------------

create or replace function public.get_venues_near(
  p_lat           double precision,
  p_lng           double precision,
  p_radius_km     double precision,
  p_min_radius_km double precision default 0,
  p_limit         int default 20000
)
returns json
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select
      p_lat as clat,
      p_lng as clng,
      greatest(0.05, least(coalesce(p_radius_km, 25), 100)) as r,
      greatest(0, coalesce(p_min_radius_km, 0)) as r_min,
      greatest(1, least(coalesce(p_limit, 20000), 20000)) as lim,
      -- Clamped so a request near a pole stays finite instead of dividing by ~zero.
      greatest(cos(radians(p_lat)), 0.01) as coslat
  ),
  hits as (
    select
      v.id, v.lat, v.lng, v.name, v.sport, v.leisure, v.access,
      111.32 * sqrt(((v.lng - p.clng) * p.coslat) ^ 2 + (v.lat - p.clat) ^ 2) as d_km
    from public.osm_sports_venues v, params p
    -- The bbox around the circle is what reaches `osm_sports_venues_lat_lng_idx`.
    where v.lat between p.clat - p.r / 111.32 and p.clat + p.r / 111.32
      and v.lng between p.clng - p.r / (111.32 * p.coslat) and p.clng + p.r / (111.32 * p.coslat)
      -- Rule 1: the venue says the public is not welcome. Trust it.
      and coalesce(lower(btrim(v.access)) not in ('private', 'no'), true)
      -- Rule 2: an unnamed pool claiming no access is somebody's back garden.
      -- Both rules are copied verbatim from get_venues_in_bbox and match the partial index
      -- above; change all three together, or the index silently stops applying.
      and not coalesce(
        lower(btrim(v.leisure)) = 'swimming_pool'
        and btrim(coalesce(v.name, '')) = ''
        and (
          v.access is null
          or lower(btrim(v.access)) not in
               ('yes', 'public', 'permissive', 'customers', 'members', 'membership', 'permit')
        ),
        false
      )
  ),
  kept as (
    -- The window count runs before LIMIT, so `total` is everything in the circle or ring.
    select h.*, count(*) over () as total
    from hits h, params p
    where h.d_km <= p.r
      and (p.r_min = 0 or h.d_km > p.r_min)
    order by h.d_km, h.id
    limit (select lim from params)
  ),
  overrides as (
    -- Members' agreed fixes (20261210110000). A handful of rows; one hash join.
    select
      vo.venue_id,
      max(vo.value) filter (where vo.field = 'name')  as name,
      max(vo.value) filter (where vo.field = 'sport') as sport
    from public.venue_overrides vo
    where vo.field in ('name', 'sport')
    group by vo.venue_id
  )
  select json_build_object(
    'total', coalesce((select max(k.total) from kept k), 0),
    'radius_km', (select r from params),
    'min_radius_km', (select r_min from params),
    'columns', json_build_array('id', 'lat', 'lng', 'name', 'sport', 'leisure', 'access'),
    'rows', coalesce(
      (
        select json_agg(
          json_build_array(
            k.id,
            -- Six decimals is ~0.1 m: plenty for a pin, and half the digits of a double.
            round(k.lat::numeric, 6),
            round(k.lng::numeric, 6),
            coalesce(o.name, k.name),
            coalesce(o.sport, k.sport),
            k.leisure,
            k.access
          )
          order by k.d_km, k.id
        )
        from kept k
        left join overrides o on o.venue_id = k.id
      ),
      '[]'::json
    )
  );
$$;

comment on function public.get_venues_near(double precision, double precision, double precision, double precision, int) is
  'Every venue within p_radius_km of a point (or in the ring above p_min_radius_km), nearest '
  'first, private and residential excluded, venue_overrides applied — as ONE json document, '
  'so PostgREST''s 1,000-row max_rows does not apply. Own ceiling: 20,000 rows; "total" counts '
  'before it. Columns are the ones the map draws with (osm_type/osm_id are the two halves '
  'of id); do not widen it: every column is multiplied by thousands of venues per read.';

revoke execute on function public.get_venues_near(double precision, double precision, double precision, double precision, int) from public;
grant execute on function public.get_venues_near(double precision, double precision, double precision, double precision, int) to anon, authenticated;

notify pgrst, 'reload schema';

-- Verification:
--   select (j->>'total')::int as total, json_array_length(j->'rows') as rows
--   from public.get_venues_near(32.934, -97.078, 25) j;              -- ≈ 3,964, rows = total
--   select json_array_length(public.get_venues_near(32.934, -97.078, 50, 25) -> 'rows');  -- the ring only
--   -- over /rest/v1/rpc/get_venues_near as anon: 200, more than 1,000 rows in one response.
