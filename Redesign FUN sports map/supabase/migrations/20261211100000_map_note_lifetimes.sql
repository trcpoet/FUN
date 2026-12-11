-- Map notes: the author picks how long a note stays up, and ended notes stay with their people.
--
-- Depends on: 20261210140000_map_notes_expire_after_72h.sql (map_note_lifetime(), and the
-- read paths it made check a note's age). Bodies taken from schema.sql as of 68eea92.
--
-- #39 gave every note the same 72 hours and then hid it from everyone, its author included.
-- Now:
--
--   * A note's end is its own: map_notes.expires_at, chosen when posting — 3 hours, 24 (the
--     default) or 72 — and never more than map_note_lifetime() (72 hours) after posting, a
--     CHECK constraint. create_map_note takes p_lifetime_hours; the author can end a note
--     early or keep it up longer within that ceiling (set_map_note_expiry). Existing notes
--     keep created_at + 72h, so nothing live today changes.
--   * Ended notes leave every list at the same moment — map, feed, live list, inbox, unread
--     badges — but stay readable, read-only, by their author and by anyone who replied
--     (the map_notes read policy, through map_note_has_replied, which is SECURITY DEFINER so
--     the policy doesn't recurse into map_note_comments' own). get_my_past_notes() lists them.
--     Replies and likes stay live-only, in add_note_comment and in all three insert policies.
--   * venue_id (the venue a note was posted at, kept only if it exists and is within 250 m)
--     and keep_in_history (default on) are recorded now for the place's recent history,
--     which a later migration adds; set_map_note_history lets the author turn it off.
--   * Direct writes to map_notes are narrowed to the plain columns, so the end, the venue and
--     the history flag change only through these functions.
--
-- get_notes_nearby, get_note_by_id, their guest wrappers and get_my_note_inbox gain
-- expires_at / venue_id / keep_in_history columns, so they are dropped and recreated and
-- re-granted exactly as before. create_map_note gains three defaulted arguments, so today's
-- client calls still resolve. Additive for the client — ships before it.

alter table public.map_notes add column if not exists expires_at timestamptz;
alter table public.map_notes add column if not exists venue_id text;
alter table public.map_notes add column if not exists keep_in_history boolean not null default true;
update public.map_notes set expires_at = created_at + public.map_note_lifetime() where expires_at is null;
alter table public.map_notes alter column expires_at set default (now() + interval '24 hours');
alter table public.map_notes alter column expires_at set not null;
alter table public.map_notes drop constraint if exists map_notes_expiry_within_lifetime;
alter table public.map_notes add constraint map_notes_expiry_within_lifetime
  check (expires_at <= created_at + public.map_note_lifetime());
create index if not exists map_notes_expires_at_idx on public.map_notes (expires_at);
create index if not exists map_note_comments_note_user_idx on public.map_note_comments (note_id, user_id);

comment on column public.map_notes.expires_at is
  'When the note leaves the map and every list. Chosen by its author, at most map_note_lifetime() after created_at.';
comment on column public.map_notes.venue_id is
  'The osm_sports_venues id the note was posted at (within 250 m), or null for a dropped pin.';
comment on column public.map_notes.keep_in_history is
  'Whether, once ended, a public note at a venue may appear in that venue''s recent history.';
comment on function public.map_note_lifetime() is
  'The longest a map note can stay up after it is posted (its author picks up to this). Mirrored in src/lib/noteLifetime.ts.';

-- Direct writes: only the plain columns. The end, the venue and the history flag change
-- through create_map_note / set_map_note_expiry / set_map_note_history.
revoke insert, update on public.map_notes from anon, authenticated;
grant insert (created_by, lat, lng, body, visibility, place_name) on public.map_notes to authenticated;
grant update (body, visibility, place_name) on public.map_notes to authenticated;

create or replace function public.map_note_has_replied(p_note_id uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_uid is not null
     and exists (select 1 from public.map_note_comments c where c.note_id = p_note_id and c.user_id = p_uid)
$$;
comment on function public.map_note_has_replied(uuid, uuid) is
  'Whether p_uid has replied to the note. SECURITY DEFINER so the map_notes read policy can ask without recursing into map_note_comments'' own policy.';
revoke all on function public.map_note_has_replied(uuid, uuid) from public, anon, authenticated;
grant execute on function public.map_note_has_replied(uuid, uuid) to authenticated, service_role;

-- Live notes as before; ended ones only for their author and the people who replied.
drop policy if exists "map_notes: read visible" on public.map_notes;
create policy "map_notes: read visible" on public.map_notes
  as permissive for select to authenticated
  using (
    (
      expires_at > now()
      and (
        visibility = 'public'
        or ((select auth.uid()) is not null and created_by = (select auth.uid()))
        or (
          visibility = 'friends'
          and (select auth.uid()) is not null
          and (
            exists (select 1 from public.user_follows
                     where user_follows.follower_id = (select auth.uid())
                       and user_follows.followed_id = map_notes.created_by)
            or exists (select 1 from public.user_follows
                        where user_follows.follower_id = map_notes.created_by
                          and user_follows.followed_id = (select auth.uid()))
          )
        )
      )
    )
    or ((select auth.uid()) is not null and created_by = (select auth.uid()))
    or public.map_note_has_replied(id, (select auth.uid()))
  );

-- Writes stay live-only: an ended thread is read-only for everyone.
drop policy if exists "map_note_comments: insert own if can see note" on public.map_note_comments;
create policy "map_note_comments: insert own if can see note" on public.map_note_comments
  as permissive for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.map_notes n where n.id = map_note_comments.note_id and n.expires_at > now())
  );

drop policy if exists "map_note_likes: insert own if can see note" on public.map_note_likes;
create policy "map_note_likes: insert own if can see note" on public.map_note_likes
  as permissive for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.map_notes n where n.id = map_note_likes.note_id and n.expires_at > now())
  );

drop policy if exists "map_note_comment_likes: insert own" on public.map_note_comment_likes;
drop policy if exists "map_note_comment_likes: insert own on a live note" on public.map_note_comment_likes;
create policy "map_note_comment_likes: insert own on a live note" on public.map_note_comment_likes
  as permissive for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
        from public.map_note_comments c
        join public.map_notes n on n.id = c.note_id
       where c.id = map_note_comment_likes.comment_id
         and n.expires_at > now()
    )
  );

drop function if exists public.create_map_note(double precision, double precision, text, text, text);
create or replace function public.create_map_note(
  p_lat double precision,
  p_lng double precision,
  p_body text,
  p_visibility text,
  p_place_name text default null,
  p_lifetime_hours integer default 24,
  p_venue_id text default null,
  p_keep_in_history boolean default true
)
returns public.map_notes
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_note public.map_notes;
  v_vis text := coalesce(nullif(trim(p_visibility), ''), 'public');
  v_body text := coalesce(p_body, '');
  v_hours integer := coalesce(p_lifetime_hours, 24);
  v_venue text := nullif(trim(coalesce(p_venue_id, '')), '');
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  v_body := trim(v_body);
  if v_body = '' then
    raise exception 'empty_body' using errcode = '22023';
  end if;
  if length(v_body) > 2000 then
    v_body := left(v_body, 2000);
  end if;
  if v_vis not in ('public','friends','private') then
    raise exception 'invalid_visibility' using errcode = '22023';
  end if;
  if v_hours not in (3, 24, 72) then
    raise exception 'invalid_lifetime' using errcode = '22023';
  end if;

  -- A note is "at" a venue only if the venue exists and is right there: the id comes from
  -- the client, and a place's history must not collect notes posted elsewhere.
  if v_venue is not null and not exists (
    select 1 from public.osm_sports_venues v
     where v.id = v_venue
       and public.haversine_km(p_lat, p_lng, v.lat, v.lng) <= 0.25
  ) then
    v_venue := null;
  end if;

  insert into public.map_notes (created_by, lat, lng, body, visibility, place_name, expires_at, venue_id, keep_in_history)
  values (v_uid, p_lat, p_lng, v_body, v_vis, nullif(trim(p_place_name), ''),
          now() + make_interval(hours => v_hours), v_venue, coalesce(p_keep_in_history, true))
  returning * into v_note;

  return v_note;
end $function$;
revoke all on function public.create_map_note(double precision, double precision, text, text, text, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.create_map_note(double precision, double precision, text, text, text, integer, text, boolean) to authenticated, service_role;

-- The author ends a note now (p_hours_from_now <= 0) or keeps it up longer — never past
-- map_note_lifetime() after it was posted. Returns the new end.
create or replace function public.set_map_note_expiry(p_note_id uuid, p_hours_from_now numeric)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_note public.map_notes;
  v_end timestamptz;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select * into v_note from public.map_notes where id = p_note_id and created_by = v_uid for update;
  if not found then
    raise exception 'note_not_found' using errcode = '42501';
  end if;
  if p_hours_from_now is null or p_hours_from_now <= 0 then
    v_end := now();
  else
    v_end := least(v_note.created_at + public.map_note_lifetime(),
                   now() + make_interval(secs => (p_hours_from_now * 3600)::double precision));
  end if;
  -- Past its ceiling it stays ended where it is.
  if v_end < now() then
    v_end := least(v_note.expires_at, now());
  end if;
  update public.map_notes set expires_at = v_end where id = p_note_id;
  return v_end;
end $function$;
revoke all on function public.set_map_note_expiry(uuid, numeric) from public, anon, authenticated;
grant execute on function public.set_map_note_expiry(uuid, numeric) to authenticated, service_role;

-- The author keeps a note out of (or back in) its venue's recent history.
create or replace function public.set_map_note_history(p_note_id uuid, p_keep boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  update public.map_notes set keep_in_history = coalesce(p_keep, true)
   where id = p_note_id and created_by = v_uid;
  if not found then
    raise exception 'note_not_found' using errcode = '42501';
  end if;
  return coalesce(p_keep, true);
end $function$;
revoke all on function public.set_map_note_history(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_map_note_history(uuid, boolean) to authenticated, service_role;


drop function if exists public.get_guest_notes_nearby(double precision, double precision, double precision, integer);
drop function if exists public.get_notes_nearby(double precision, double precision, double precision, integer);
drop function if exists public.get_guest_note_by_id(uuid, double precision, double precision);
drop function if exists public.get_note_by_id(uuid, double precision, double precision);
drop function if exists public.get_my_note_inbox();

CREATE OR REPLACE FUNCTION public.get_notes_nearby(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 10, p_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean, expires_at timestamp with time zone, venue_id text, keep_in_history boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  with bounds as (
    select
      greatest(0.5, least(100.0, coalesce(p_radius_km, 10.0))) as rkm,
      coalesce(p_lat, 0.0) as qlat,
      coalesce(p_lng, 0.0) as qlng
  ),
  box as (
    select
      rkm,
      qlat,
      qlng,
      (rkm / 111.0) as dlat,
      (rkm / (111.0 * greatest(0.2, cos(radians(qlat))))) as dlng
    from bounds
  ),
  comments as (
    select note_id, count(*)::int as cnt
      from public.map_note_comments
     group by note_id
  ),
  -- One pass for both the public count and the viewer's own state. `bool_or`
  -- is null for an anonymous viewer (uid is null, so every comparison is
  -- null), which coalesces to false below.
  likes as (
    select
      note_id,
      count(*)::int as cnt,
      bool_or(user_id = (select auth.uid())) as mine
      from public.map_note_likes
     group by note_id
  )
  select
    n.id,
    n.created_at,
    n.created_by,
    n.lat,
    n.lng,
    n.body,
    n.visibility,
    n.place_name,
    public.haversine_km((select qlat from box), (select qlng from box), n.lat, n.lng) as distance_km,
    coalesce(c.cnt, 0) as comment_count,
    coalesce(l.cnt, 0) as like_count,
    coalesce(l.mine, false) as liked_by_me,
    n.expires_at,
    n.venue_id,
    n.keep_in_history
  from public.map_notes n
  left join comments c on c.note_id = n.id
  left join likes l on l.note_id = n.id
  where
    n.lat between (select qlat - dlat from box) and (select qlat + dlat from box)
    and n.lng between (select qlng - dlng from box) and (select qlng + dlng from box)
    and public.haversine_km((select qlat from box), (select qlng from box), n.lat, n.lng) <= (select rkm from box)
    -- Live notes only. Explicit, not left to RLS: the author and repliers may read ended
    -- notes, and get_guest_notes_nearby calls this as its owner.
    and n.expires_at > now()
  order by n.created_at desc
  limit greatest(1, least(200, coalesce(p_limit, 50)));
$function$;

CREATE OR REPLACE FUNCTION public.get_guest_notes_nearby(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 10, p_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean, expires_at timestamp with time zone, venue_id text, keep_in_history boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    n.id,
    n.created_at,
    null::uuid as created_by,
    n.lat,
    n.lng,
    n.body,
    n.visibility,
    n.place_name,
    n.distance_km,
    n.comment_count,
    n.like_count,
    false as liked_by_me,
    n.expires_at,
    n.venue_id,
    n.keep_in_history
  from public.get_notes_nearby(p_lat, p_lng, p_radius_km, p_limit) n
  where n.visibility = 'public';
$function$;

CREATE OR REPLACE FUNCTION public.get_note_by_id(p_note_id uuid, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean, expires_at timestamp with time zone, venue_id text, keep_in_history boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select
    n.id,
    n.created_at,
    n.created_by,
    n.lat,
    n.lng,
    n.body,
    n.visibility,
    n.place_name,
    case
      when p_lat is null or p_lng is null then null::double precision
      else public.haversine_km(p_lat, p_lng, n.lat, n.lng)
    end as distance_km,
    (select count(*)::int from public.map_note_comments c where c.note_id = n.id) as comment_count,
    (select count(*)::int from public.map_note_likes l where l.note_id = n.id) as like_count,
    exists (
      select 1
        from public.map_note_likes ml
       where ml.note_id = n.id
         and ml.user_id = (select auth.uid())
    ) as liked_by_me,
    n.expires_at,
    n.venue_id,
    n.keep_in_history
  from public.map_notes n
  where n.id = p_note_id
    -- Live, or ended and yours or replied to (read-only). For a guest — get_guest_note_by_id
    -- calls this as its owner — auth.uid() is null, so live only.
    and (
      n.expires_at > now()
      or ((select auth.uid()) is not null
          and (n.created_by = (select auth.uid()) or public.map_note_has_replied(n.id, (select auth.uid()))))
    );
$function$;

CREATE OR REPLACE FUNCTION public.get_guest_note_by_id(p_note_id uuid, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean, expires_at timestamp with time zone, venue_id text, keep_in_history boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    n.id,
    n.created_at,
    null::uuid as created_by,
    n.lat,
    n.lng,
    n.body,
    n.visibility,
    n.place_name,
    n.distance_km,
    n.comment_count,
    n.like_count,
    false as liked_by_me,
    n.expires_at,
    n.venue_id,
    n.keep_in_history
  from public.get_note_by_id(p_note_id, p_lat, p_lng) n
  where n.visibility = 'public'
    and n.expires_at > now();
$function$;

CREATE OR REPLACE FUNCTION public.get_my_note_inbox()
 RETURNS TABLE(id uuid, body text, visibility text, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, place_name text, comment_count integer, last_comment_body text, last_comment_at timestamp with time zone, is_author boolean, expires_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with mine as (
    -- Notes I authored.
    select n.id from public.map_notes n where n.created_by = auth.uid()
    union
    -- Notes I commented on.
    select c.note_id from public.map_note_comments c where c.user_id = auth.uid()
  ),
  counts as (
    select c.note_id, count(*)::int as cnt
      from public.map_note_comments c
     where c.note_id in (select id from mine)
     group by c.note_id
  ),
  last_c as (
    select distinct on (c.note_id)
           c.note_id, c.body, c.created_at
      from public.map_note_comments c
     where c.note_id in (select id from mine)
     order by c.note_id, c.created_at desc
  )
  select n.id,
         n.body,
         n.visibility,
         n.created_at,
         n.created_by,
         n.lat,
         n.lng,
         n.place_name,
         coalesce(c.cnt, 0) as comment_count,
         lc.body  as last_comment_body,
         lc.created_at as last_comment_at,
         (n.created_by = auth.uid()) as is_author,
         n.expires_at
    from public.map_notes n
    join mine on mine.id = n.id
    left join counts c on c.note_id = n.id
    left join last_c lc on lc.note_id = n.id
   -- A note's thread goes when the note does.
   where n.expires_at > now()
   order by greatest(
              coalesce(lc.created_at, 'epoch'::timestamptz),
              coalesce(n.created_at,  'epoch'::timestamptz)
            ) desc nulls last;
$function$;

revoke all on function public.get_notes_nearby(double precision, double precision, double precision, integer) from public, anon, authenticated;
grant execute on function public.get_notes_nearby(double precision, double precision, double precision, integer) to authenticated, service_role;
revoke all on function public.get_guest_notes_nearby(double precision, double precision, double precision, integer) from public, anon, authenticated;
grant execute on function public.get_guest_notes_nearby(double precision, double precision, double precision, integer) to anon, authenticated, service_role;
revoke all on function public.get_note_by_id(uuid, double precision, double precision) from public, anon, authenticated;
grant execute on function public.get_note_by_id(uuid, double precision, double precision) to authenticated, service_role;
revoke all on function public.get_guest_note_by_id(uuid, double precision, double precision) from public, anon, authenticated;
grant execute on function public.get_guest_note_by_id(uuid, double precision, double precision) to anon, authenticated, service_role;
revoke all on function public.get_my_note_inbox() from public, anon, authenticated;
grant execute on function public.get_my_note_inbox() to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_unread_counts()
 RETURNS TABLE(thread_kind text, thread_id uuid, unread_count integer, unread_capped boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (select auth.uid() as uid),
  watermark as (
    select r.thread_kind, r.thread_id, r.last_read_at
    from public.chat_reads r, me
    where r.user_id = me.uid
  ),
  games as (
    select gp.game_id as tid from public.game_participants gp, me where gp.user_id = me.uid
  ),
  dms as (
    select tm.thread_id as tid from public.dm_thread_members tm, me where tm.user_id = me.uid
  ),
  -- Threads on notes that are still up: an expired note's thread can't be opened,
  -- so it mustn't keep a badge lit.
  notes as (
    select x.tid
      from (
        select n.id as tid from public.map_notes n, me where n.created_by = me.uid
        union
        select c.note_id from public.map_note_comments c, me where c.user_id = me.uid
      ) x
      join public.map_notes n on n.id = x.tid
     where n.expires_at > now()
  )
  select 'game'::text, g.tid, x.n::int, x.n >= 100
  from games g, me
  cross join lateral (
    select count(*) as n from (
      select 1 from public.game_messages m
      where m.game_id = g.tid
        and m.user_id is distinct from me.uid
        and m.created_at > coalesce(
          (select w.last_read_at from watermark w where w.thread_kind = 'game' and w.thread_id = g.tid),
          '-infinity'::timestamptz)
      order by m.created_at desc limit 100
    ) s
  ) x
  where x.n > 0
  union all
  select 'dm'::text, d.tid, x.n::int, x.n >= 100
  from dms d, me
  cross join lateral (
    select count(*) as n from (
      select 1 from public.dm_messages m
      where m.thread_id = d.tid
        and m.user_id is distinct from me.uid
        and m.created_at > coalesce(
          (select w.last_read_at from watermark w where w.thread_kind = 'dm' and w.thread_id = d.tid),
          '-infinity'::timestamptz)
      order by m.created_at desc limit 100
    ) s
  ) x
  where x.n > 0
  union all
  select 'note'::text, nt.tid, x.n::int, x.n >= 100
  from notes nt, me
  cross join lateral (
    select count(*) as n from (
      select 1 from public.map_note_comments c
      where c.note_id = nt.tid
        and c.user_id is distinct from me.uid
        and c.created_at > coalesce(
          (select w.last_read_at from watermark w where w.thread_kind = 'note' and w.thread_id = nt.tid),
          '-infinity'::timestamptz)
      order by c.created_at desc limit 100
    ) s
  ) x
  where x.n > 0;
$function$;

CREATE OR REPLACE FUNCTION public.map_note_visible_to(p_note_id uuid, p_viewer uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.map_notes n
    where n.id = p_note_id
      and n.expires_at > now()
      and (
        n.visibility = 'public'
        or (p_viewer is not null and n.created_by = p_viewer)
        or (n.visibility = 'friends' and p_viewer is not null and (
              exists (select 1 from public.user_follows f
                       where f.follower_id = p_viewer and f.followed_id = n.created_by)
           or exists (select 1 from public.user_follows f
                       where f.follower_id = n.created_by and f.followed_id = p_viewer)))
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.get_live_nearby(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 25, p_limit integer DEFAULT 40)
 RETURNS TABLE(kind text, id text, created_at timestamp with time zone, lat double precision, lng double precision, title text, body text, sport text, visibility text, comment_count integer, created_by uuid, like_count integer, liked_by_me boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  with cfg as (
    select
      coalesce(p_lat, 0.0) as qlat,
      coalesce(p_lng, 0.0) as qlng,
      greatest(0.5, least(100.0, coalesce(p_radius_km, 25.0))) as rkm,
      greatest(1, least(200, coalesce(p_limit, 40))) as lim
  ),
  viewer as (
    select p.gender from public.profiles p where p.id = auth.uid()
  ),
  note_likes as (
    select
      l.note_id,
      count(*)::int as cnt,
      bool_or(l.user_id = (select auth.uid())) as mine
      from public.map_note_likes l
     group by l.note_id
  ),
  note_comments as (
    select c.note_id, count(*)::int as cnt from public.map_note_comments c group by c.note_id
  ),
  notes as (
    select
      'note'::text as kind,
      n.id::text as id,
      n.created_at,
      n.lat,
      n.lng,
      null::text as title,
      n.body,
      null::text as sport,
      n.visibility,
      coalesce(nc.cnt, 0) as comment_count,
      n.created_by,
      coalesce(nl.cnt, 0) as like_count,
      coalesce(nl.mine, false) as liked_by_me
    from public.map_notes n
    left join note_likes nl on nl.note_id = n.id
    left join note_comments nc on nc.note_id = n.id
    -- Keep strict boundary behavior for Live: notes at exactly radius are excluded.
    where public.haversine_km((select qlat from cfg), (select qlng from cfg), n.lat, n.lng) < (select rkm from cfg)
      -- Live notes only, for everyone — an ended note is readable by its people, not listed.
      and n.expires_at > now()
  ),
  games as (
    select
      'game'::text as kind,
      g.id::text as id,
      g.created_at,
      g.lat,
      g.lng,
      g.title as title,
      g.description as body,
      g.sport,
      g.visibility::text as visibility,
      0::int as comment_count,
      g.created_by,
      0::int as like_count,
      -- Games have no like feature; false is the honest answer, not a placeholder.
      false as liked_by_me
    from public.games g
    left join public.profiles host on host.id = g.created_by
    where public.haversine_km((select qlat from cfg), (select qlng from cfg), g.lat, g.lng) <= (select rkm from cfg)
      and coalesce(g.status::text, '') not in ('completed','cancelled')
      -- Scheduled games expire at ends_at; unscheduled ones age out on the map TTL.
      and (
            (g.ends_at is not null and g.ends_at > now())
         or (g.ends_at is null and g.created_at > now() - interval '3 days')
      )
      -- A host-started game is over once its duration has run from the press.
      and (
            g.live_started_at is null
         or g.live_started_at + make_interval(mins => coalesce(g.duration_minutes, 90)) > now()
      )
      and public.can_view_game_for_gender(
        (select gender from viewer),
        host.gender,
        g.requirements->>'matchType'
      )
  )
  select * from (
    select * from notes
    union all
    select * from games
  ) u
  order by u.created_at desc
  limit (select lim from cfg);
$function$;

CREATE OR REPLACE FUNCTION public.get_unified_feed(p_lat double precision, p_lng double precision, p_map_radius_km double precision DEFAULT 120, p_limit integer DEFAULT 80)
 RETURNS TABLE(kind text, id text, created_at timestamp with time zone, lat double precision, lng double precision, title text, body text, sport text, visibility text, comment_count integer, created_by uuid, like_count integer, liked_by_me boolean, game jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  with cfg as (
    select
      coalesce(p_lat, 0.0) as qlat,
      coalesce(p_lng, 0.0) as qlng,
      greatest(1.0, least(300.0, coalesce(p_map_radius_km, 120.0))) as rkm,
      greatest(1, least(200, coalesce(p_limit, 80))) as lim
  ),
  viewer as (
    select p.gender from public.profiles p where p.id = auth.uid()
  ),
  note_likes as (
    select
      l.note_id,
      count(*)::int as cnt,
      bool_or(l.user_id = (select auth.uid())) as mine
      from public.map_note_likes l
     group by l.note_id
  ),
  note_comments as (
    select c.note_id, count(*)::int as cnt from public.map_note_comments c group by c.note_id
  ),
  status_likes_c as (
    select
      l.status_id,
      count(*)::int as cnt,
      bool_or(l.user_id = (select auth.uid())) as mine
      from public.status_likes l
     group by l.status_id
  ),
  status_comments_c as (
    select c.status_id, count(*)::int as cnt from public.status_comments c group by c.status_id
  ),
  game_likes_c as (
    select
      l.game_id,
      count(*)::int as cnt,
      bool_or(l.user_id = (select auth.uid())) as mine
      from public.game_likes l
     group by l.game_id
  ),
  game_comments_c as (
    select c.game_id, count(*)::int as cnt from public.game_comments c group by c.game_id
  ),
  notes as (
    select
      'note'::text as kind,
      n.id::text as id,
      n.created_at,
      n.lat,
      n.lng,
      null::text as title,
      n.body,
      null::text as sport,
      n.visibility,
      coalesce(nc.cnt, 0) as comment_count,
      n.created_by,
      coalesce(nl.cnt, 0) as like_count,
      coalesce(nl.mine, false) as liked_by_me,
      null::jsonb as game
    from public.map_notes n
    left join note_likes nl on nl.note_id = n.id
    left join note_comments nc on nc.note_id = n.id
    where public.haversine_km((select qlat from cfg), (select qlng from cfg), n.lat, n.lng) <= (select rkm from cfg)
      -- Live notes only, for everyone — an ended note is readable by its people, not listed.
      and n.expires_at > now()
  ),
  games as (
    select
      'game'::text as kind,
      g.id::text as id,
      g.created_at,
      g.lat,
      g.lng,
      g.title as title,
      g.description as body,
      g.sport,
      g.visibility::text as visibility,
      coalesce(gc.cnt, 0) as comment_count,
      g.created_by,
      coalesce(gl.cnt, 0) as like_count,
      coalesce(gl.mine, false) as liked_by_me,
      jsonb_build_object(
        'starts_at',         g.starts_at,
        'ends_at',           g.ends_at,
        'ended_at',          g.ended_at,
        'live_started_at',   g.live_started_at,
        'duration_minutes',  g.duration_minutes,
        'status',            g.status,
        'location_label',    g.location_label,
        'spots_needed',      g.spots_needed,
        'participant_count', coalesce(part.player_cnt, 0),
        'substitute_count',  coalesce(part.sub_cnt, 0),
        'spots_remaining',   greatest(g.spots_needed - coalesce(part.player_cnt, 0), 0),
        'distance_km',       public.haversine_km((select qlat from cfg), (select qlng from cfg), g.lat, g.lng),
        'requirements',      coalesce(g.requirements, '{}'::jsonb),
        'joined_by_me',      exists (
                               select 1 from public.game_participants gp
                                where gp.game_id = g.id and gp.user_id = (select auth.uid())
                             )
      ) as game
    from public.games g
    left join lateral (
      select
        count(*) filter (where gp.role != 'substitute')::int as player_cnt,
        count(*) filter (where gp.role  = 'substitute')::int as sub_cnt
      from public.game_participants gp
      where gp.game_id = g.id
    ) part on true
    left join public.profiles host on host.id = g.created_by
    left join game_likes_c gl on gl.game_id = g.id
    left join game_comments_c gc on gc.game_id = g.id
    where public.haversine_km((select qlat from cfg), (select qlng from cfg), g.lat, g.lng) <= (select rkm from cfg)
      and coalesce(g.status::text, '') not in ('completed','cancelled')
      and (g.ends_at is null or g.ends_at > now())
      and (g.ends_at is not null or g.created_at > now() - interval '3 days')
      and public.can_view_game_for_gender(
        (select gender from viewer),
        host.gender,
        g.requirements->>'matchType'
      )
  ),
  statuses as (
    select
      'status'::text as kind,
      s.id::text as id,
      s.created_at,
      null::double precision as lat,
      null::double precision as lng,
      null::text as title,
      s.body,
      null::text as sport,
      'public'::text as visibility,
      coalesce(sc.cnt, 0) as comment_count,
      s.user_id as created_by,
      coalesce(slc.cnt, 0) as like_count,
      coalesce(slc.mine, false) as liked_by_me,
      null::jsonb as game
    from public.get_recent_statuses(80) s
    left join status_likes_c slc on slc.status_id = s.id
    left join status_comments_c sc on sc.status_id = s.id
  )
  select *
    from (
      select * from notes
      union all
      select * from games
      union all
      select * from statuses
    ) u
   order by u.created_at desc
   limit (select lim from cfg);
$function$;

-- Ended notes I wrote or replied to, newest ending first: the private archive.
create or replace function public.get_my_past_notes(p_limit integer default 50)
returns table (
  id uuid,
  body text,
  visibility text,
  created_at timestamptz,
  expires_at timestamptz,
  created_by uuid,
  lat double precision,
  lng double precision,
  place_name text,
  venue_id text,
  keep_in_history boolean,
  comment_count integer,
  last_comment_body text,
  last_comment_at timestamptz,
  is_author boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select n.id from public.map_notes n
     where n.created_by = auth.uid() and n.expires_at <= now()
    union
    select c.note_id from public.map_note_comments c
      join public.map_notes n on n.id = c.note_id
     where c.user_id = auth.uid() and n.expires_at <= now()
  )
  select n.id, n.body, n.visibility, n.created_at, n.expires_at, n.created_by, n.lat, n.lng,
         n.place_name, n.venue_id, n.keep_in_history,
         (select count(*)::int from public.map_note_comments c where c.note_id = n.id) as comment_count,
         lc.body as last_comment_body,
         lc.created_at as last_comment_at,
         (n.created_by = auth.uid()) as is_author
    from public.map_notes n
    join mine on mine.id = n.id
    left join lateral (
      select c.body, c.created_at from public.map_note_comments c
       where c.note_id = n.id
       order by c.created_at desc
       limit 1
    ) lc on true
   where auth.uid() is not null
   order by n.expires_at desc
   limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;
revoke all on function public.get_my_past_notes(integer) from public, anon, authenticated;
grant execute on function public.get_my_past_notes(integer) to authenticated, service_role;

NOTIFY pgrst, 'reload schema';

