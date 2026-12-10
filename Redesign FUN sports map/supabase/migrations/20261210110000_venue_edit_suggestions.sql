-- Players suggest venue fixes, Google Maps "Suggest an edit" style.
--
-- A venue's facts come from OpenStreetMap, and the only way to fix a wrong name,
-- a missing sport or unknown hours was to go and edit OSM. Now a member can suggest
-- a value for six fields, and once TWO different members agree on the same value it
-- shows everywhere the venue does — its panel, the map's sport icon, Popular Venues.
--
--   venue_edit_suggestions   one row per member per venue per field (their latest
--                            suggestion). Identity-bearing: members read only their
--                            own rows; writes go through the functions below.
--   venue_overrides          the value currently shown for a field, with how many
--                            members back it. No user ids, so guests may read it.
--                            Kept by a trigger: a value shows once 2 members agree;
--                            most supporters wins, the newest breaks a tie; when a
--                            withdrawal drops it below 2 it stops showing.
--
-- OSM imports write `osm_sports_venues` and never touch these tables, so a
-- re-import cannot erase a fix — and the OSM original stays one join away.
--
-- What a suggestion cannot do: hide a venue. `access` is deliberately not editable,
-- and `get_venues_in_bbox` keeps filtering on the OSM value, so two accounts cannot
-- make a public court disappear from the map.
--
-- Guards: values are validated and normalised per field, a member can make 30
-- suggestions a day, and there is no moderator tooling yet — the two-member bar and
-- the daily cap are the only checks.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.venue_edit_suggestions (
  id         uuid primary key default gen_random_uuid(),
  venue_id   text not null references public.osm_sports_venues(id) on delete cascade,
  field      text not null
             check (field in ('name', 'sport', 'surface', 'lit', 'opening_hours', 'website')),
  value      text not null check (char_length(value) between 1 and 200),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (venue_id, field, user_id)
);

create index if not exists venue_edit_suggestions_venue_field_idx
  on public.venue_edit_suggestions (venue_id, field);
create index if not exists venue_edit_suggestions_user_created_idx
  on public.venue_edit_suggestions (user_id, created_at desc);

alter table public.venue_edit_suggestions enable row level security;

drop policy if exists "venue_edit_suggestions: read own" on public.venue_edit_suggestions;
create policy "venue_edit_suggestions: read own" on public.venue_edit_suggestions
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Identity-bearing: nothing for guests, and members only read (their own rows).
revoke all on table public.venue_edit_suggestions from anon, authenticated;
grant select on table public.venue_edit_suggestions to authenticated;

create table if not exists public.venue_overrides (
  venue_id   text not null references public.osm_sports_venues(id) on delete cascade,
  field      text not null
             check (field in ('name', 'sport', 'surface', 'lit', 'opening_hours', 'website')),
  value      text not null,
  supporters integer not null check (supporters >= 2),
  updated_at timestamptz not null default now(),
  primary key (venue_id, field)
);

alter table public.venue_overrides enable row level security;

drop policy if exists "venue_overrides: public read" on public.venue_overrides;
create policy "venue_overrides: public read" on public.venue_overrides
  for select to anon, authenticated
  using (true);

-- What a venue is called is public, like the venue itself; only the trigger writes it.
revoke all on table public.venue_overrides from anon, authenticated;
grant select on table public.venue_overrides to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keeping venue_overrides in step
-- ---------------------------------------------------------------------------

create or replace function public.venue_overrides_recompute(p_venue_id text, p_field text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_value text;
  v_supporters int;
begin
  select s.value, count(*)::int
    into v_value, v_supporters
    from public.venue_edit_suggestions s
   where s.venue_id = p_venue_id and s.field = p_field
   group by s.value
   order by count(*) desc, max(s.created_at) desc
   limit 1;

  if v_value is null or v_supporters < 2 then
    delete from public.venue_overrides where venue_id = p_venue_id and field = p_field;
  else
    insert into public.venue_overrides (venue_id, field, value, supporters, updated_at)
    values (p_venue_id, p_field, v_value, v_supporters, now())
    on conflict (venue_id, field) do update
      set value = excluded.value,
          supporters = excluded.supporters,
          updated_at = excluded.updated_at
      where public.venue_overrides.value is distinct from excluded.value
         or public.venue_overrides.supporters is distinct from excluded.supporters;
  end if;
end
$function$;

create or replace function public.trg_venue_edit_suggestions_recompute()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.venue_overrides_recompute(new.venue_id, new.field);
  end if;
  if tg_op = 'DELETE'
     or (tg_op = 'UPDATE' and (old.venue_id, old.field) is distinct from (new.venue_id, new.field)) then
    perform public.venue_overrides_recompute(old.venue_id, old.field);
  end if;
  return null;
end
$function$;

drop trigger if exists venue_edit_suggestions_recompute on public.venue_edit_suggestions;
create trigger venue_edit_suggestions_recompute
  after insert or update or delete on public.venue_edit_suggestions
  for each row execute function public.trg_venue_edit_suggestions_recompute();

-- Internal: callable only by the trigger (as its owner) and the service role.
revoke all on function public.venue_overrides_recompute(text, text) from public, anon, authenticated;
grant execute on function public.venue_overrides_recompute(text, text) to service_role;
revoke all on function public.trg_venue_edit_suggestions_recompute() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Normalising a suggested value
-- ---------------------------------------------------------------------------

-- One spelling per meaning, so two members saying the same thing count as agreeing:
-- "lincoln park  courts " and "Lincoln Park Courts" are not the same name, but
-- "Lit" and "yes" are the same lights. Raises `invalid_value` with a hint.
create or replace function public.normalize_venue_edit_value(p_field text, p_value text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  v text := regexp_replace(btrim(coalesce(p_value, '')), '\s+', ' ', 'g');
  tokens text[];
  t text;
  out_tokens text[] := '{}';
begin
  if p_field = 'name' then
    if char_length(v) < 2 or char_length(v) > 80 then
      raise exception 'invalid_value' using errcode = '22023', hint = 'A name is 2 to 80 characters';
    end if;
    return v;

  elsif p_field = 'sport' then
    tokens := regexp_split_to_array(lower(v), '\s*[;,]\s*');
    foreach t in array tokens loop
      t := replace(btrim(t), ' ', '_');
      continue when t = '';
      if t !~ '^[a-z][a-z0-9_]{1,39}$' then
        raise exception 'invalid_value' using errcode = '22023', hint = 'Sports are names like basketball or table_tennis';
      end if;
      if not (t = any (out_tokens)) then
        out_tokens := out_tokens || t;
      end if;
    end loop;
    if array_length(out_tokens, 1) is null or array_length(out_tokens, 1) > 4 then
      raise exception 'invalid_value' using errcode = '22023', hint = 'Pick between 1 and 4 sports';
    end if;
    return array_to_string(out_tokens, ';');

  elsif p_field = 'surface' then
    v := replace(lower(v), ' ', '_');
    if v not in ('asphalt', 'concrete', 'acrylic', 'grass', 'artificial_turf', 'clay', 'sand',
                 'wood', 'tartan', 'rubber', 'dirt', 'gravel', 'paving_stones') then
      raise exception 'invalid_value' using errcode = '22023', hint = 'Pick a surface from the list';
    end if;
    return v;

  elsif p_field = 'lit' then
    v := lower(v);
    if v in ('yes', 'lit', 'true') then return 'yes'; end if;
    if v in ('no', 'unlit', 'false') then return 'no'; end if;
    raise exception 'invalid_value' using errcode = '22023', hint = 'Lights are yes or no';

  elsif p_field = 'opening_hours' then
    if char_length(v) < 2 or char_length(v) > 120 then
      raise exception 'invalid_value' using errcode = '22023', hint = 'Hours are 2 to 120 characters';
    end if;
    return v;

  elsif p_field = 'website' then
    if v !~* '^https?://' then
      v := 'https://' || v;
    end if;
    if char_length(v) > 200 or v !~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]+)?(/[^\s]*)?$' then
      raise exception 'invalid_value' using errcode = '22023', hint = 'That does not look like a web address';
    end if;
    return v;
  end if;

  raise exception 'invalid_field' using errcode = '22023';
end
$function$;

revoke all on function public.normalize_venue_edit_value(text, text) from public, anon;
grant execute on function public.normalize_venue_edit_value(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- What members call
-- ---------------------------------------------------------------------------

-- Suggest a value, or agree with one: suggesting a value someone else already
-- suggested is how you agree. Replaces your own earlier suggestion for the field.
create or replace function public.suggest_venue_edit(p_venue_id text, p_field text, p_value text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_value text;
  v_recent int;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.osm_sports_venues where id = p_venue_id) then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;

  v_value := public.normalize_venue_edit_value(p_field, p_value);

  select count(*) into v_recent
    from public.venue_edit_suggestions
   where user_id = v_uid and created_at > now() - interval '1 day';
  if v_recent >= 30 then
    raise exception 'too_many_suggestions' using errcode = '54000', hint = 'That is 30 suggestions today — try again tomorrow';
  end if;

  insert into public.venue_edit_suggestions (venue_id, field, value, user_id)
  values (p_venue_id, p_field, v_value, v_uid)
  on conflict (venue_id, field, user_id) do update
    set value = excluded.value,
        created_at = now()
    where public.venue_edit_suggestions.value is distinct from excluded.value;
end
$function$;

create or replace function public.withdraw_venue_edit(p_venue_id text, p_field text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  delete from public.venue_edit_suggestions
   where venue_id = p_venue_id and field = p_field and user_id = v_uid;
end
$function$;

-- Every suggestion for a venue, as counts — never who. `mine` marks your own;
-- `shown` marks the value the venue currently displays.
create or replace function public.get_venue_suggestions(p_venue_id text)
returns table (field text, value text, supporters integer, mine boolean, shown boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select s.field,
         s.value,
         count(*)::int as supporters,
         bool_or(s.user_id = auth.uid()) as mine,
         exists (
           select 1 from public.venue_overrides o
            where o.venue_id = s.venue_id and o.field = s.field and o.value = s.value
         ) as shown
    from public.venue_edit_suggestions s
   where s.venue_id = p_venue_id
   group by s.venue_id, s.field, s.value
   order by s.field, count(*) desc, max(s.created_at) desc;
$function$;

revoke all on function public.suggest_venue_edit(text, text, text) from public, anon;
grant execute on function public.suggest_venue_edit(text, text, text) to authenticated, service_role;
revoke all on function public.withdraw_venue_edit(text, text) from public, anon;
grant execute on function public.withdraw_venue_edit(text, text) to authenticated, service_role;
revoke all on function public.get_venue_suggestions(text) from public, anon;
grant execute on function public.get_venue_suggestions(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The map's read shows what members agreed on
-- ---------------------------------------------------------------------------

-- Same signature, same nine columns, same filters, ordering and cap as
-- 20260926120000_venues_in_bbox_slim — only `name` and `sport` now prefer an agreed
-- override. The override join runs after the distance sort and the cap, so it costs
-- at most one primary-key lookup per returned row. Access filtering stays on the OSM
-- value on purpose (see the header).
create or replace function public.get_venues_in_bbox(
  p_min_lat double precision,
  p_min_lng double precision,
  p_max_lat double precision,
  p_max_lng double precision,
  p_limit   int default 1000
)
returns table (
  id       text,
  lat      double precision,
  lng      double precision,
  name     text,
  sport    text,
  leisure  text,
  osm_type text,
  osm_id   bigint,
  access   text
)
language sql
stable
security invoker
set search_path = public
as $$
  with anchor as (
    select
      (p_min_lat + p_max_lat) / 2.0 as clat,
      (p_min_lng + p_max_lng) / 2.0 as clng
  ),
  picked as (
    select
      v.id, v.lat, v.lng, v.name, v.sport, v.leisure, v.osm_type, v.osm_id, v.access,
      ((v.lng - a.clng) * cos(radians(a.clat))) ^ 2 + (v.lat - a.clat) ^ 2 as d2
    from public.osm_sports_venues v, anchor a
    where v.lat between p_min_lat and p_max_lat
      and v.lng between p_min_lng and p_max_lng
      -- Rule 1: the venue says the public is not welcome. Trust it.
      and coalesce(lower(btrim(v.access)) not in ('private', 'no'), true)
      -- Rule 2: an unnamed pool claiming no access is somebody's back garden.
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
    order by d2
    limit greatest(1, least(coalesce(p_limit, 1000), 5000))
  )
  select
    p.id, p.lat, p.lng,
    coalesce(o.name, p.name) as name,
    coalesce(o.sport, p.sport) as sport,
    p.leisure, p.osm_type, p.osm_id, p.access
  from picked p
  left join lateral (
    select
      max(vo.value) filter (where vo.field = 'name')  as name,
      max(vo.value) filter (where vo.field = 'sport') as sport
    from public.venue_overrides vo
    where vo.venue_id = p.id
  ) o on true
  order by p.d2;
$$;

comment on function public.get_venues_in_bbox(double precision, double precision, double precision, double precision, int) is
  'Venues inside a bbox, nearest-first from the bbox centre, private and residential '
  'excluded, name and sport preferring a value members agreed on (venue_overrides). '
  'Projection is deliberately the nine columns the map draws with — do not widen it.';

revoke execute on function public.get_venues_in_bbox(double precision, double precision, double precision, double precision, int) from public;
grant execute on function public.get_venues_in_bbox(double precision, double precision, double precision, double precision, int) to anon, authenticated;

notify pgrst, 'reload schema';
