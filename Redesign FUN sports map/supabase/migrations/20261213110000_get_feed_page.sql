-- One page of the feed: notes, games, statuses and photos, newest first, with who posted them.
--
-- The redesigned feed scrolls without end and leads every post with its author. Today it reads
-- `get_unified_feed` (80 rows, no author, no photos), then `feed_media_posts` separately, then a
-- profiles lookup, then three queries per photo for its likes and comments — and "Following"
-- is filtered in the browser out of that one window. This function returns all of it, a page at
-- a time:
--
--   * kinds: note, game, status, media (photos and reels) in one stream;
--   * scope: 'for_you' (everything near you), 'following' (people you follow, decided here, not
--     in the browser), 'notes' (live map notes within 25 km);
--   * keyset paging on (created_at, id): pass the last row's pair as p_before / p_before_id;
--   * author_name / author_avatar_url, like and comment counts, liked_by_me, saved_by_me.
--
-- SECURITY INVOKER, like `get_unified_feed`: every table is read under the caller's own RLS, so
-- squad and private notes, private profiles' photos and friends-only games stay exactly as
-- visible as they are everywhere else. The game rules `get_unified_feed` adds on top — not
-- completed or cancelled, not ended, untimed games for 3 days, the gender gate — are copied
-- from it verbatim, and live notes only (`expires_at > now()`), as every list of notes must.
--
-- Each branch takes its own top `lim` rows in the page's order before the union, which is
-- exactly the union's top `lim`, so no branch reads a whole table. Counts and the game card's
-- jsonb are computed for the page's rows only, not for every row in range.
--
-- Additive: a new function. `get_unified_feed` stays for clients that have not updated.
-- Needs `20261213100000_feed_saves.sql` (saved_by_me).

-- New in this migration; the drop only makes a re-run (local rehearsal) replace the return type.
drop function if exists public.get_feed_page(double precision, double precision, text, timestamptz, text, integer);

create or replace function public.get_feed_page(
  p_lat       double precision,
  p_lng       double precision,
  p_scope     text        default 'for_you',
  p_before    timestamptz default null,
  p_before_id text        default null,
  p_limit     integer     default 20
)
returns table (
  kind              text,
  id                text,
  created_at        timestamptz,
  lat               double precision,
  lng               double precision,
  title             text,
  body              text,
  sport             text,
  visibility        text,
  comment_count     integer,
  created_by        uuid,
  like_count        integer,
  liked_by_me       boolean,
  game              jsonb,
  storage_path      text,
  author_name       text,
  author_avatar_url text,
  saved_by_me       boolean,
  -- Notes only: when it ends, so an open feed drops it on time (`src/lib/noteLifetime.ts`).
  expires_at        timestamptz
)
language sql
stable
security invoker
set search_path to 'public', 'extensions'
as $function$
  with cfg as (
    select
      coalesce(p_lat, 0.0) as qlat,
      coalesce(p_lng, 0.0) as qlng,
      case when p_scope = 'notes' then 25.0 else 120.0 end as rkm,
      greatest(1, least(50, coalesce(p_limit, 20))) as lim,
      case when p_scope in ('following', 'notes') then p_scope else 'for_you' end as scope,
      (select auth.uid()) as me
  ),
  viewer as (
    select p.gender from public.profiles p where p.id = (select me from cfg)
  ),
  followed as (
    select f.followed_id
      from public.user_follows f
     where f.follower_id = (select me from cfg)
       and f.status = 'accepted'
  ),
  notes as (
    select 'note'::text as kind, n.id::text as id, n.created_at, n.lat, n.lng,
           null::text as title, n.body, null::text as sport, n.visibility::text as visibility,
           n.created_by, null::text as storage_path, n.expires_at
      from public.map_notes n
     where n.expires_at > now()
       and public.haversine_km((select qlat from cfg), (select qlng from cfg), n.lat, n.lng) <= (select rkm from cfg)
       and ((select scope from cfg) <> 'following' or n.created_by in (select followed_id from followed))
       and (p_before is null or (n.created_at, n.id::text) < (p_before, coalesce(p_before_id, '')))
     order by n.created_at desc, n.id::text desc
     limit (select lim from cfg)
  ),
  games as (
    select 'game'::text as kind, g.id::text as id, g.created_at, g.lat, g.lng,
           g.title, g.description as body, g.sport, g.visibility::text as visibility,
           g.created_by, null::text as storage_path, null::timestamptz as expires_at
      from public.games g
      left join public.profiles host on host.id = g.created_by
     where (select scope from cfg) <> 'notes'
       and public.haversine_km((select qlat from cfg), (select qlng from cfg), g.lat, g.lng) <= (select rkm from cfg)
       and coalesce(g.status::text, '') not in ('completed', 'cancelled')
       and (g.ends_at is null or g.ends_at > now())
       and (g.ends_at is not null or g.created_at > now() - interval '3 days')
       and public.can_view_game_for_gender((select gender from viewer), host.gender, g.requirements->>'matchType')
       and ((select scope from cfg) <> 'following' or g.created_by in (select followed_id from followed))
       and (p_before is null or (g.created_at, g.id::text) < (p_before, coalesce(p_before_id, '')))
     order by g.created_at desc, g.id::text desc
     limit (select lim from cfg)
  ),
  statuses as (
    select 'status'::text as kind, s.id::text as id, s.created_at,
           null::double precision as lat, null::double precision as lng,
           null::text as title, s.body, null::text as sport, 'public'::text as visibility,
           s.user_id as created_by, null::text as storage_path, null::timestamptz as expires_at
      from public.user_statuses s
     where (select scope from cfg) <> 'notes'
       and s.expires_at > now()
       and ((select scope from cfg) <> 'following' or s.user_id in (select followed_id from followed))
       and (p_before is null or (s.created_at, s.id::text) < (p_before, coalesce(p_before_id, '')))
     order by s.created_at desc, s.id::text desc
     limit (select lim from cfg)
  ),
  media as (
    select 'media'::text as kind, m.id::text as id, m.created_at,
           null::double precision as lat, null::double precision as lng,
           null::text as title, m.body, null::text as sport, m.visibility,
           m.user_id as created_by, m.storage_path, null::timestamptz as expires_at
      from public.feed_media_posts m
     where (select scope from cfg) <> 'notes'
       and ((select scope from cfg) <> 'following' or m.user_id in (select followed_id from followed))
       and (p_before is null or (m.created_at, m.id::text) < (p_before, coalesce(p_before_id, '')))
     order by m.created_at desc, m.id::text desc
     limit (select lim from cfg)
  ),
  page as (
    select u.*
      from (
        select * from notes
        union all select * from games
        union all select * from statuses
        union all select * from media
      ) u
     order by u.created_at desc, u.id desc
     limit (select lim from cfg)
  )
  select
    p.kind,
    p.id,
    p.created_at,
    p.lat,
    p.lng,
    p.title,
    p.body,
    p.sport,
    p.visibility,
    coalesce(e.comment_count, 0) as comment_count,
    p.created_by,
    coalesce(e.like_count, 0) as like_count,
    coalesce(e.liked_by_me, false) as liked_by_me,
    gm.game,
    p.storage_path,
    au.display_name as author_name,
    au.avatar_url as author_avatar_url,
    exists (
      select 1 from public.feed_saves fs
       where fs.user_id = (select me from cfg)
         and fs.item_kind = p.kind
         and fs.item_id = p.id
    ) as saved_by_me,
    p.expires_at
  from page p
  left join public.profiles au on au.id = p.created_by
  left join lateral (
    select
      case p.kind
        when 'note'   then (select count(*)::int from public.map_note_comments c where c.note_id = p.id::uuid)
        when 'game'   then (select count(*)::int from public.game_comments c where c.game_id = p.id::uuid)
        when 'status' then (select count(*)::int from public.status_comments c where c.status_id = p.id::uuid)
        when 'media'  then (select count(*)::int from public.feed_media_post_comments c where c.post_id = p.id::uuid)
      end as comment_count,
      case p.kind
        when 'note'   then (select count(*)::int from public.map_note_likes l where l.note_id = p.id::uuid)
        when 'game'   then (select count(*)::int from public.game_likes l where l.game_id = p.id::uuid)
        when 'status' then (select count(*)::int from public.status_likes l where l.status_id = p.id::uuid)
        when 'media'  then (select count(*)::int from public.feed_media_post_likes l where l.post_id = p.id::uuid)
      end as like_count,
      case p.kind
        when 'note'   then exists (select 1 from public.map_note_likes l where l.note_id = p.id::uuid and l.user_id = (select me from cfg))
        when 'game'   then exists (select 1 from public.game_likes l where l.game_id = p.id::uuid and l.user_id = (select me from cfg))
        when 'status' then exists (select 1 from public.status_likes l where l.status_id = p.id::uuid and l.user_id = (select me from cfg))
        when 'media'  then exists (select 1 from public.feed_media_post_likes l where l.post_id = p.id::uuid and l.user_id = (select me from cfg))
      end as liked_by_me
  ) e on true
  -- The card a joinable game renders: the same keys as `get_unified_feed`'s `game` column.
  left join lateral (
    select jsonb_build_object(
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
                              where gp.game_id = g.id and gp.user_id = (select me from cfg)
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
     where p.kind = 'game'
       and g.id = p.id::uuid
  ) gm on true
  order by p.created_at desc, p.id desc;
$function$;

revoke all on function public.get_feed_page(double precision, double precision, text, timestamptz, text, integer) from public, anon;
grant execute on function public.get_feed_page(double precision, double precision, text, timestamptz, text, integer) to authenticated, service_role;

comment on function public.get_feed_page(double precision, double precision, text, timestamptz, text, integer) is
  'One page of the feed — notes, games, statuses and photos/reels — newest first, keyset-paged '
  'on (created_at, id). p_scope: for_you | following | notes. Carries the author''s name and '
  'avatar, like/comment counts, liked_by_me, saved_by_me, and for games the same `game` jsonb as '
  'get_unified_feed. Security invoker: visibility is each table''s own RLS.';

notify pgrst, 'reload schema';
