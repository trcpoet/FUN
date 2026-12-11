-- A venue keeps its recent notes: ended public notes posted there stay readable for 30 days.
--
-- Depends on: 20261211100000_map_note_lifetimes.sql (expires_at, venue_id, keep_in_history,
-- map_note_has_replied, and the read paths this extends). Bodies taken from schema.sql as of
-- 6988e39.
--
-- Once a note ends it leaves the map and every list. If it was public, posted at a venue
-- (venue_id — set only when the note is within 250 m of it) and its author left "Keep in
-- <venue>'s history" on (keep_in_history, the composer's default, said before posting), it
-- stays in that venue's recent history for map_note_history_window() — 30 days — read-only:
--
--   get_venue_note_history(p_venue_id, p_limit)        members; names the author
--   get_guest_venue_note_history(p_venue_id, p_limit)  guests; names no one
--
-- Both SECURITY DEFINER, newest ending first. Opening one (get_note_by_id, its guest
-- wrapper, and the map_notes read policy, so its replies can be read under the existing
-- comment policies) is allowed for history notes too. Writes stay live-only, as before: no
-- replies, likes or comment likes on an ended note. Never in history: dropped-pin notes,
-- Friends or Private notes, opted-out notes, anything that ended over 30 days ago.
-- Return shapes are unchanged, so grants carry over. Additive for the client.

create or replace function public.map_note_history_window()
returns interval
language sql
immutable
parallel safe
set search_path = ''
as $$ select interval '30 days' $$;
comment on function public.map_note_history_window() is
  'How long an ended public note posted at a venue stays in that venue''s recent history. Mirrored in src/lib/noteLifetime.ts (NOTE_HISTORY_DAYS).';
revoke all on function public.map_note_history_window() from public, anon, authenticated;
grant execute on function public.map_note_history_window() to anon, authenticated, service_role;

create or replace function public.map_note_in_place_history(
  p_expires_at timestamptz,
  p_visibility text,
  p_venue_id text,
  p_keep boolean
)
returns boolean
language sql
stable
parallel safe
set search_path = ''
as $$
  select p_visibility = 'public'
     and p_venue_id is not null
     and coalesce(p_keep, false)
     and p_expires_at <= now()
     and p_expires_at > now() - public.map_note_history_window()
$$;
comment on function public.map_note_in_place_history(timestamptz, text, text, boolean) is
  'Whether an ended note is in its venue''s recent history: public, posted at a venue, kept there by its author, ended within map_note_history_window().';
revoke all on function public.map_note_in_place_history(timestamptz, text, text, boolean) from public, anon, authenticated;
grant execute on function public.map_note_in_place_history(timestamptz, text, text, boolean) to anon, authenticated, service_role;

create index if not exists map_notes_venue_history_idx
  on public.map_notes (venue_id, expires_at desc)
  where venue_id is not null and visibility = 'public';

-- Live notes as before; ended ones for their author and repliers, and — read-only — for
-- anyone while they are in their venue's recent history.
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
    or public.map_note_in_place_history(expires_at, visibility, venue_id, keep_in_history)
  );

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
    -- Live; or ended and in its venue's recent history; or ended and yours or replied to.
    -- The last two are read-only. For a guest (get_guest_note_by_id calls this as its owner)
    -- auth.uid() is null, so live or in history only.
    and (
      n.expires_at > now()
      or public.map_note_in_place_history(n.expires_at, n.visibility, n.venue_id, n.keep_in_history)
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
    and (n.expires_at > now() or public.map_note_in_place_history(n.expires_at, n.visibility, n.venue_id, n.keep_in_history));
$function$;

create or replace function public.get_venue_note_history(p_venue_id text, p_limit integer default 20)
returns table (
  id uuid,
  created_at timestamptz,
  expires_at timestamptz,
  created_by uuid,
  lat double precision,
  lng double precision,
  body text,
  visibility text,
  place_name text,
  venue_id text,
  keep_in_history boolean,
  comment_count integer,
  like_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.created_at, n.expires_at,
         n.created_by as created_by,
         n.lat, n.lng, n.body, n.visibility, n.place_name, n.venue_id, n.keep_in_history,
         (select count(*)::int from public.map_note_comments c where c.note_id = n.id) as comment_count,
         (select count(*)::int from public.map_note_likes l where l.note_id = n.id) as like_count
    from public.map_notes n
   where n.venue_id = p_venue_id
     and n.visibility = 'public'
     and public.map_note_in_place_history(n.expires_at, n.visibility, n.venue_id, n.keep_in_history)
   order by n.expires_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke all on function public.get_venue_note_history(text, integer) from public, anon, authenticated;
grant execute on function public.get_venue_note_history(text, integer) to authenticated, service_role;

create or replace function public.get_guest_venue_note_history(p_venue_id text, p_limit integer default 20)
returns table (
  id uuid,
  created_at timestamptz,
  expires_at timestamptz,
  created_by uuid,
  lat double precision,
  lng double precision,
  body text,
  visibility text,
  place_name text,
  venue_id text,
  keep_in_history boolean,
  comment_count integer,
  like_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select n.id, n.created_at, n.expires_at,
         null::uuid as created_by,
         n.lat, n.lng, n.body, n.visibility, n.place_name, n.venue_id, n.keep_in_history,
         (select count(*)::int from public.map_note_comments c where c.note_id = n.id) as comment_count,
         (select count(*)::int from public.map_note_likes l where l.note_id = n.id) as like_count
    from public.map_notes n
   where n.venue_id = p_venue_id
     and n.visibility = 'public'
     and public.map_note_in_place_history(n.expires_at, n.visibility, n.venue_id, n.keep_in_history)
   order by n.expires_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke all on function public.get_guest_venue_note_history(text, integer) from public, anon, authenticated;
grant execute on function public.get_guest_venue_note_history(text, integer) to anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
