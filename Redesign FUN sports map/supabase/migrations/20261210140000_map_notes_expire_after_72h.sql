-- Map notes disappear 72 hours after they are posted.
--
-- Depends on: 20260501130000_map_notes_and_unified_feed.sql and the later note
-- functions it replaces (get_notes_nearby, get_note_by_id, get_my_note_inbox,
-- get_my_unread_counts, map_note_visible_to — bodies taken from schema.sql as of bb632da).
--
-- Posts, comments and reviews last; a note is "what's going on at this spot right now",
-- so it ages out. The rule lives in one place, map_note_lifetime(), and every way a note
-- is read checks it:
--
--   map_notes RLS ("read visible")        direct table reads, and the invoker functions
--                                         members call: get_unified_feed, get_live_nearby,
--                                         get_note_comments*, the comment/like policies'
--                                         EXISTS checks
--   get_notes_nearby, get_note_by_id      explicit filter — guests reach both through the
--                                         SECURITY DEFINER wrappers get_guest_*, which
--                                         bypass RLS
--   get_my_note_inbox, get_my_unread_counts, map_note_visible_to
--                                         SECURITY DEFINER: explicit filter. Through
--                                         map_note_visible_to, add_note_comment refuses a
--                                         comment on an expired note ('note_not_found')
--   map_note_likes insert policy          now also needs a note the member can see (it
--                                         checked only the user before), so an expired
--                                         note can't be liked either
--
-- Expired notes are hidden, not deleted: the rows, their comments and likes stay in the
-- table, invisible to everyone including the author, so the window can change later
-- without losing anything. The client mirrors the 72 hours (src/lib/noteLifetime.ts)
-- so an open map drops a note on time. Signatures and return shapes are unchanged, so
-- every existing grant carries over; additive for the client — ships before it.

create or replace function public.map_note_lifetime()
returns interval
language sql
immutable
parallel safe
set search_path = ''
as $$ select interval '72 hours' $$;

comment on function public.map_note_lifetime() is
  'How long a map note stays visible after it is posted. Mirrored in src/lib/noteLifetime.ts.';

revoke all on function public.map_note_lifetime() from public, anon, authenticated;
grant execute on function public.map_note_lifetime() to anon, authenticated, service_role;

-- Direct reads. Same rule as before, plus the lifetime.
drop policy if exists "map_notes: read visible" on public.map_notes;
create policy "map_notes: read visible" on public.map_notes
  as permissive for select to authenticated
  using (
    created_at > now() - public.map_note_lifetime()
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
  );

-- A like needs a note you can see — the same test comments already had.
drop policy if exists "map_note_likes: insert own" on public.map_note_likes;
drop policy if exists "map_note_likes: insert own if can see note" on public.map_note_likes;
create policy "map_note_likes: insert own if can see note" on public.map_note_likes
  as permissive for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.map_notes n where n.id = map_note_likes.note_id)
  );

CREATE OR REPLACE FUNCTION public.get_notes_nearby(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 10, p_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean)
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
    coalesce(l.mine, false) as liked_by_me
  from public.map_notes n
  left join comments c on c.note_id = n.id
  left join likes l on l.note_id = n.id
  where
    n.lat between (select qlat - dlat from box) and (select qlat + dlat from box)
    and n.lng between (select qlng - dlng from box) and (select qlng + dlng from box)
    and public.haversine_km((select qlat from box), (select qlng from box), n.lat, n.lng) <= (select rkm from box)
    -- Explicit as well as in RLS: get_guest_notes_nearby calls this as its owner.
    and n.created_at > now() - public.map_note_lifetime()
  order by n.created_at desc
  limit greatest(1, least(200, coalesce(p_limit, 50)));
$function$;

CREATE OR REPLACE FUNCTION public.get_note_by_id(p_note_id uuid, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, body text, visibility text, place_name text, distance_km double precision, comment_count integer, like_count integer, liked_by_me boolean)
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
    ) as liked_by_me
  from public.map_notes n
  where n.id = p_note_id
    -- Explicit as well as in RLS: get_guest_note_by_id calls this as its owner.
    and n.created_at > now() - public.map_note_lifetime();
$function$;

CREATE OR REPLACE FUNCTION public.get_my_note_inbox()
 RETURNS TABLE(id uuid, body text, visibility text, created_at timestamp with time zone, created_by uuid, lat double precision, lng double precision, place_name text, comment_count integer, last_comment_body text, last_comment_at timestamp with time zone, is_author boolean)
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
         (n.created_by = auth.uid()) as is_author
    from public.map_notes n
    join mine on mine.id = n.id
    left join counts c on c.note_id = n.id
    left join last_c lc on lc.note_id = n.id
   -- A note's thread goes when the note does.
   where n.created_at > now() - public.map_note_lifetime()
   order by greatest(
              coalesce(lc.created_at, 'epoch'::timestamptz),
              coalesce(n.created_at,  'epoch'::timestamptz)
            ) desc nulls last;
$function$;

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
     where n.created_at > now() - public.map_note_lifetime()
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
      and n.created_at > now() - public.map_note_lifetime()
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

NOTIFY pgrst, 'reload schema';
