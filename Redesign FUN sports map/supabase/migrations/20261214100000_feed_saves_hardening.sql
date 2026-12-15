-- Saves: only the grants `feed_saves` meant to give, eligibility checked at the write itself,
-- a "set" that is safe to send twice, and each saved game's real length.
--
-- From CodeRabbit's review of #49:
--
-- 1. Grants. `20261213100000_feed_saves.sql` revoked from public and anon and granted
--    select/insert/delete to authenticated — but Supabase's default privileges had already
--    given authenticated everything on the new table: update, truncate, references, trigger,
--    maintain. Row policies don't apply to TRUNCATE. With UPDATE and the `for all` write policy,
--    a member could also repoint one of their own saves at any id, past the visibility check.
-- 2. Eligibility. `toggle_feed_save` checks the post or game is visible to the caller, but a
--    direct insert into the table (which the grant allows) checked nothing. A trigger now checks
--    every insert, under the inserting member's own RLS, whichever way it arrives.
-- 3. Contract. "Remove from saved" sent a toggle: a retry after a lost reply, or a removal of
--    something another device had already removed, saved it again. `set_feed_save` takes the
--    state wanted, and sending it twice changes nothing.
-- 4. The Saved page guessed every game's length as 90 minutes; the read now returns it.
--
-- Safe for the client either way: it falls back to the toggle while `set_feed_save` is missing,
-- and shows a saved game's start alone until `duration_minutes` arrives.
--
-- NOT APPLIED. Rehearsed on a local copy; apply only with an explicit OK.

-- 1. Grants and policies: exactly what the client uses ---------------------------------------

revoke all on public.feed_saves from public, anon, authenticated;
grant select, insert, delete on public.feed_saves to authenticated;
grant all on public.feed_saves to service_role;

-- The `for all` policy covered UPDATE, which nothing should do; say insert and delete instead.
drop policy if exists "feed_saves: write own"  on public.feed_saves;
drop policy if exists "feed_saves: insert own" on public.feed_saves;
drop policy if exists "feed_saves: delete own" on public.feed_saves;

create policy "feed_saves: insert own"
  on public.feed_saves as permissive for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "feed_saves: delete own"
  on public.feed_saves as permissive for delete to authenticated
  using (user_id = (select auth.uid()));

-- 2. Eligibility at the write --------------------------------------------------------------
-- Security invoker on purpose: the lookup runs under the inserting member's RLS, so only a post
-- or a game they can see can be saved. (service_role bypasses RLS and may save anything that
-- exists, as before.)

create or replace function public.feed_saves_check_visible()
returns trigger
language plpgsql
security invoker
set search_path to 'public'
as $function$
begin
  if new.item_kind = 'media' then
    perform 1 from public.feed_media_posts m where m.id::text = new.item_id;
  else
    perform 1 from public.games g where g.id::text = new.item_id;
  end if;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return new;
end $function$;

revoke execute on function public.feed_saves_check_visible() from public, anon, authenticated;

drop trigger if exists feed_saves_visible on public.feed_saves;
create trigger feed_saves_visible
  before insert on public.feed_saves
  for each row execute function public.feed_saves_check_visible();

comment on function public.feed_saves_check_visible() is
  'Before insert on feed_saves: the post or game must exist and be visible to the inserting '
  'member (their own RLS). Holds for direct inserts as well as the RPCs.';

-- 3. Set, not toggle -----------------------------------------------------------------------

create or replace function public.set_feed_save(p_kind text, p_id text, p_saved boolean)
returns boolean
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_kind not in ('media', 'game') then
    raise exception 'unsupported_kind' using errcode = '22023';
  end if;
  if coalesce(btrim(p_id), '') = '' then
    raise exception 'missing_item' using errcode = '22023';
  end if;
  if p_saved is null then
    raise exception 'missing_state' using errcode = '22023';
  end if;

  if not p_saved then
    delete from public.feed_saves
     where user_id = v_uid and item_kind = p_kind and item_id = p_id;
    return false;
  end if;

  -- Saved already: nothing to write. (A post that has since turned private stays saved, and
  -- the Saved read leaves it out, rather than "save" failing on something already saved.)
  perform 1 from public.feed_saves
   where user_id = v_uid and item_kind = p_kind and item_id = p_id;
  if found then return true; end if;

  insert into public.feed_saves (user_id, item_kind, item_id)
  values (v_uid, p_kind, p_id)
  on conflict do nothing;
  return true;
end $function$;

revoke execute on function public.set_feed_save(text, text, boolean) from public, anon;
grant execute on function public.set_feed_save(text, text, boolean) to authenticated, service_role;

comment on function public.set_feed_save(text, text, boolean) is
  'Make a photo/reel (media) or a game saved or not, whatever it was; returns the state now. '
  'Idempotent, so a retry is harmless. Only items visible to the caller can be saved.';

-- 4. The Saved read carries each game's length ------------------------------------------------
-- A new column changes the return type, so the function is dropped and made again.

drop function if exists public.get_my_saved_feed(timestamptz, int);

create function public.get_my_saved_feed(p_before timestamptz default null, p_limit int default 24)
returns table (
  item_kind         text,
  item_id           text,
  saved_at          timestamptz,
  created_at        timestamptz,
  title             text,
  body              text,
  sport             text,
  storage_path      text,
  starts_at         timestamptz,
  location_label    text,
  created_by        uuid,
  author_name       text,
  author_avatar_url text,
  duration_minutes  integer
)
language sql
stable
security invoker
set search_path to 'public'
as $function$
  select *
    from (
      select
        s.item_kind,
        s.item_id,
        s.created_at as saved_at,
        m.created_at,
        null::text   as title,
        m.body,
        null::text   as sport,
        m.storage_path,
        null::timestamptz as starts_at,
        null::text   as location_label,
        m.user_id    as created_by,
        p.display_name as author_name,
        p.avatar_url   as author_avatar_url,
        null::integer  as duration_minutes
      from public.feed_saves s
      join public.feed_media_posts m on m.id::text = s.item_id
      left join public.profiles p on p.id = m.user_id
      where s.user_id = (select auth.uid())
        and s.item_kind = 'media'
        and (p_before is null or s.created_at < p_before)
      union all
      select
        s.item_kind,
        s.item_id,
        s.created_at as saved_at,
        g.created_at,
        g.title,
        g.description as body,
        g.sport,
        null::text   as storage_path,
        g.starts_at,
        g.location_label,
        g.created_by,
        p.display_name as author_name,
        p.avatar_url   as author_avatar_url,
        g.duration_minutes
      from public.feed_saves s
      join public.games g on g.id::text = s.item_id
      left join public.profiles p on p.id = g.created_by
      where s.user_id = (select auth.uid())
        and s.item_kind = 'game'
        and (p_before is null or s.created_at < p_before)
    ) saved
   order by saved.saved_at desc, saved.item_id desc
   limit greatest(1, least(60, coalesce(p_limit, 24)));
$function$;

revoke execute on function public.get_my_saved_feed(timestamptz, int) from public, anon;
grant execute on function public.get_my_saved_feed(timestamptz, int) to authenticated, service_role;

comment on function public.get_my_saved_feed(timestamptz, int) is
  'The caller''s saved photos/reels and games, newest save first, keyset-paged on saved_at; '
  'games carry their duration. Items the caller can no longer see (deleted, private) are left out.';

notify pgrst, 'reload schema';
