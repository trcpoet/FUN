-- A follow counts once it is accepted — and only `request_follow` can make one.
--
-- A private player approves followers (`request_follow` writes 'pending'; `respond_follow_request`
-- accepts). But every check of "are these two connected?" except `is_squad` read `user_follows`
-- without looking at `status`, so a request nobody had approved already unlocked:
--
--   * friends-only map notes        — the `map_notes` read policy and `map_note_visible_to`
--   * friends-only games            — `is_eligible_to_join_game`, which the games read policy
--                                     and joining both use: such a game could be seen and joined
--   * a close-friends live location — `get_profiles_nearby` (the players on the map)
--   * direct messages               — `can_dm`
--
-- And approval itself could be skipped: the insert policy only checked `follower_id`, and
-- `status` defaults to 'accepted', so a member could insert an accepted follow of a private
-- player straight through `/rest/v1/user_follows` (the app's own legacy-follows import did
-- exactly that at every sign-in; the client now goes through `request_follow`).
--
-- Here: every check requires `status = 'accepted'`; direct inserts (and every other write but
-- unfollowing your own) are revoked, so a follow is made only by `request_follow` (security
-- definer); and `request_follow` returns the relationship as stored, so a repeat request to
-- someone who already approved reads "accepted", not "pending" (CodeRabbit, #48).
--
-- Access already granted the old way is closed too, where the schema can tell (CodeRabbit, #50):
-- a reply sent under an unapproved request no longer keeps a friends-only note readable, and DMs
-- are checked where they are written — a new thread and every new message need what `can_dm`
-- allows, which before was only asked by the client. Membership of DM threads is made only by
-- `get_or_create_dm_thread`: the policy that let a member add themselves to any thread is gone.
-- What the schema can't tell apart (accepted follows of private players with no record of who
-- approved them; friends-only game seats taken through a request) is left for a decision; the
-- audit queries are in MIGRATION_ORDER.md.
--
-- Found by CodeRabbit's reviews of #48 and #50 and an audit of every reader of `user_follows`.
-- NOT APPLIED. Rehearsed on a local copy; apply only with an explicit OK.

-- 1. Writes: only through the functions ------------------------------------------------------
-- Reads stay public to members (follower counts, lists) and unfollowing your own stays direct.

drop policy if exists "user_follows: insert own" on public.user_follows;
revoke insert, update, truncate, references, trigger, maintain on public.user_follows from anon, authenticated;
revoke delete on public.user_follows from anon;

-- 2. Friends-only notes ------------------------------------------------------------------------
-- `alter policy` swaps the condition in place: there is no moment without a read policy.

alter policy "map_notes: read visible" on public.map_notes
  using (
    (
      (expires_at > now())
      and (
        (visibility = 'public')
        or (((select auth.uid()) is not null) and (created_by = (select auth.uid())))
        or (
          (visibility = 'friends')
          and ((select auth.uid()) is not null)
          and (
            exists (
              select 1 from public.user_follows
               where user_follows.follower_id = (select auth.uid())
                 and user_follows.followed_id = map_notes.created_by
                 and user_follows.status = 'accepted'
            )
            or exists (
              select 1 from public.user_follows
               where user_follows.follower_id = map_notes.created_by
                 and user_follows.followed_id = (select auth.uid())
                 and user_follows.status = 'accepted'
            )
          )
        )
      )
    )
    or (((select auth.uid()) is not null) and (created_by = (select auth.uid())))
    -- A reply keeps a note readable after it ends: a public note always; a friends-only note only
    -- while the two are friends, so a reply sent under a request nobody approved grants nothing;
    -- a private note never (its author is covered above).
    or (
      map_note_has_replied(id, (select auth.uid()))
      and (
        visibility = 'public'
        or (
          visibility = 'friends'
          and (
            exists (
              select 1 from public.user_follows
               where user_follows.follower_id = (select auth.uid())
                 and user_follows.followed_id = map_notes.created_by
                 and user_follows.status = 'accepted'
            )
            or exists (
              select 1 from public.user_follows
               where user_follows.follower_id = map_notes.created_by
                 and user_follows.followed_id = (select auth.uid())
                 and user_follows.status = 'accepted'
            )
          )
        )
      )
    )
    or map_note_in_place_history(expires_at, visibility, venue_id, keep_in_history)
  );

create or replace function public.map_note_visible_to(p_note_id uuid, p_viewer uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from public.map_notes n
    where n.id = p_note_id
      and n.expires_at > now()
      and (
        n.visibility = 'public'
        or (p_viewer is not null and n.created_by = p_viewer)
        or (n.visibility = 'friends' and p_viewer is not null and (
              exists (select 1 from public.user_follows f
                       where f.follower_id = p_viewer and f.followed_id = n.created_by
                         and f.status = 'accepted')
           or exists (select 1 from public.user_follows f
                       where f.follower_id = n.created_by and f.followed_id = p_viewer
                         and f.status = 'accepted')))
      )
  );
$function$;

-- 3. Friends-only games (seeing them, through the games read policy, and joining) ---------------

create or replace function public.is_eligible_to_join_game(p_game_id uuid, p_user_id uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_visibility text;
  v_host uuid;
  v_is_host_follow boolean;
  v_is_host_followed boolean;
  v_has_invite boolean;
begin
  select visibility, created_by into v_visibility, v_host
    from public.games where id = p_game_id;

  if v_visibility is null then
    return false;
  end if;

  -- Host always eligible.
  if v_host = p_user_id then
    return true;
  end if;

  if v_visibility = 'public' then
    return true;
  end if;

  if v_visibility = 'friends_only' then
    -- Mutuals: host follows user OR user follows host — an accepted follow, not a request.
    select exists(select 1 from public.user_follows
                  where follower_id = v_host and followed_id = p_user_id
                    and status = 'accepted')
      into v_is_host_follow;
    select exists(select 1 from public.user_follows
                  where follower_id = p_user_id and followed_id = v_host
                    and status = 'accepted')
      into v_is_host_followed;

    if v_is_host_follow or v_is_host_followed then
      return true;
    end if;

    -- Approved chat invite from any joined player.
    select exists(select 1 from public.game_chat_invites
                  where game_id = p_game_id
                    and invitee_user_id = p_user_id
                    and status = 'approved')
      into v_has_invite;

    return coalesce(v_has_invite, false);
  end if;

  if v_visibility = 'invite_only' then
    -- Only approved invite (incl. host invites) lets people in.
    select exists(select 1 from public.game_chat_invites
                  where game_id = p_game_id
                    and invitee_user_id = p_user_id
                    and status = 'approved')
      into v_has_invite;
    return coalesce(v_has_invite, false);
  end if;

  return false;
end $function$;

-- 4. Close-friends locations on the map ---------------------------------------------------------

create or replace function public.get_profiles_nearby(lat double precision, lng double precision, radius_km double precision default 5, limit_count integer default 50)
 returns table(profile_id uuid, display_name text, avatar_url text, avatar_id text, sportsmanship double precision, status_body text, status_expires_at timestamp with time zone, lat double precision, lng double precision, distance_km double precision)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  SELECT
    p.id as profile_id,
    p.display_name,
    p.avatar_url,
    p.avatar_id,
    p.sportsmanship_avg as sportsmanship,
    st.body as status_body,
    null::timestamptz as status_expires_at,
    pl.lat,
    pl.lng,
    (st_distance(pl.location_geography, st_point(lng, lat)::geography) / 1000.0) as distance_km
  FROM public.profile_locations pl
  JOIN public.profiles p ON p.id = pl.profile_id
  JOIN auth.users u ON u.id = p.id
  LEFT JOIN LATERAL (
    SELECT s.body
    FROM public.status_updates s
    WHERE s.user_id = p.id
    ORDER BY s.created_at DESC
    LIMIT 1
  ) st ON true
  WHERE st_dwithin(
      pl.location_geography,
      st_point(lng, lat)::geography,
      radius_km * 1000.0
    )
    -- STALE CHECK: others must be active within 45m; self always shown if in radius.
    AND (
      p.id = auth.uid()
      OR
      pl.updated_at > now() - interval '45 minutes'
    )
    -- PRIVACY RULES (onboarding / anonymous)
    AND (
      p.id = auth.uid()
      OR
      (
        NOT coalesce(u.is_anonymous, false)
        AND coalesce(p.onboarding_completed, false) = true
        AND EXISTS (
          SELECT 1
          FROM auth.users caller_u
          JOIN public.profiles caller_p ON caller_p.id = caller_u.id
          WHERE caller_u.id = auth.uid()
            AND NOT coalesce(caller_u.is_anonymous, false)
            AND coalesce(caller_p.onboarding_completed, false) = true
        )
      )
    )
    -- PRESENCE VISIBILITY (Ghost / Close-friends / Public). Close friends: an accepted follow
    -- either way — never a request still waiting for an answer.
    AND (
      p.id = auth.uid()
      OR pl.location_visibility = 'public'
      OR (
        pl.location_visibility = 'close_friends'
        AND EXISTS (
          SELECT 1 FROM public.user_follows uf
          WHERE uf.status = 'accepted'
            AND (
              (uf.follower_id = auth.uid() AND uf.followed_id = p.id)
              OR (uf.follower_id = p.id AND uf.followed_id = auth.uid())
            )
        )
      )
    )
  ORDER BY pl.location_geography <-> st_point(lng, lat)::geography
  LIMIT limit_count;
$function$;

-- 5. Who may message whom: `can_dm` ---------------------------------------------------------------

create or replace function public.can_dm(p_other_user_id uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_is_follow boolean;
  v_shared_game boolean;
begin
  if v_uid is null or p_other_user_id is null or v_uid = p_other_user_id then
    return v_uid is not null and v_uid = p_other_user_id;
  end if;

  -- Mutual-or-one-way follow — accepted, not merely requested.
  select exists(
    select 1 from public.user_follows
     where status = 'accepted'
       and ((follower_id = v_uid and followed_id = p_other_user_id)
         or (follower_id = p_other_user_id and followed_id = v_uid))
  ) into v_is_follow;

  if v_is_follow then
    return true;
  end if;

  -- At least one shared game (any status).
  select exists(
    select 1
      from public.game_participants p1
      join public.game_participants p2 on p1.game_id = p2.game_id
     where p1.user_id = v_uid
       and p2.user_id = p_other_user_id
  ) into v_shared_game;

  return coalesce(v_shared_game, false);
end $function$;

-- 6. DMs, checked where they are written ------------------------------------------------------
-- `can_dm` was asked only by the client before it called `get_or_create_dm_thread`, and the
-- message insert policy checked only that the sender is in the thread.

-- Can the caller send in this thread: a member, writing to someone `can_dm` allows. A definer
-- function because members can read only their own membership row, so a policy alone can't see
-- who the other member is.
create or replace function public.dm_thread_allows_send(p_thread_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
           select 1 from public.dm_thread_members me
            where me.thread_id = p_thread_id and me.user_id = auth.uid()
         )
     and exists (
           select 1 from public.dm_thread_members other
            where other.thread_id = p_thread_id
              and other.user_id <> auth.uid()
              and public.can_dm(other.user_id)
         );
$function$;

revoke execute on function public.dm_thread_allows_send(uuid) from public, anon;
grant execute on function public.dm_thread_allows_send(uuid) to authenticated, service_role;

-- Every new message, however it is sent. Old messages stay readable.
alter policy dm_messages_insert_members on public.dm_messages
  with check (((select auth.uid()) = user_id) and public.dm_thread_allows_send(thread_id));

create or replace function public.get_or_create_dm_thread(p_other uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  me uuid := auth.uid();
  tid uuid;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  if p_other is null or p_other = me then
    raise exception 'Invalid user';
  end if;

  select t.id into tid
  from public.dm_threads t
  join public.dm_thread_members a on a.thread_id = t.id and a.user_id = me
  join public.dm_thread_members b on b.thread_id = t.id and b.user_id = p_other
  limit 1;

  if tid is not null then
    return tid;
  end if;

  -- A new conversation needs what the client always asked for: a follow (accepted) or a game
  -- played together.
  if not public.can_dm(p_other) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  insert into public.dm_threads default values returning id into tid;
  insert into public.dm_thread_members (thread_id, user_id) values (tid, me);
  insert into public.dm_thread_members (thread_id, user_id) values (tid, p_other);
  return tid;
end;
$function$;

-- Threads and memberships are made only by the function above; messages are only read and sent.
drop policy if exists dm_thread_members_insert_self on public.dm_thread_members;
revoke insert, update, delete, truncate, references, trigger, maintain on public.dm_threads from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger, maintain on public.dm_thread_members from anon, authenticated;
revoke update, delete, truncate, references, trigger, maintain on public.dm_messages from anon, authenticated;
revoke insert on public.dm_messages from anon;

-- 7. request_follow says what is stored --------------------------------------------------------

create or replace function public.request_follow(p_target uuid)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_private boolean;
  v_status text;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if v_uid = p_target then raise exception 'cannot_follow_self' using errcode = '22023'; end if;
  select coalesce((athlete_profile->>'is_private')::boolean, false) into v_private
    from public.profiles where id = p_target;
  v_status := case when coalesce(v_private, false) then 'pending' else 'accepted' end;
  insert into public.user_follows (follower_id, followed_id, status)
  values (v_uid, p_target, v_status)
  on conflict (follower_id, followed_id)
    do update set status = excluded.status
    where public.user_follows.status = 'pending';
  -- What is stored now: an accepted follow stays accepted when asked again.
  select status into v_status
    from public.user_follows
   where follower_id = v_uid and followed_id = p_target;
  return v_status;
end $function$;

notify pgrst, 'reload schema';
