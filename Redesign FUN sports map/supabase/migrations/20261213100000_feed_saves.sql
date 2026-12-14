-- Save a post or a game from the feed.
--
-- The redesigned feed puts a bookmark on every card, the way Snapgram's PostStats does, and a
-- Saved page behind the game menu. A save has to follow a member across devices, so it is a
-- table, like `saved_venues`, not a list in localStorage.
--
-- Only photos/reels (`feed_media_posts`) and games can be saved. Map notes and statuses end
-- on their own (notes within 72 hours, statuses after 48), and every list of notes must filter
-- `expires_at`; a "saved" list that quietly empties itself would be worse than no button.
--
-- `item_id` is text (the feed's ids are), and there is no foreign key: a save points at one of
-- two tables. A save whose post or game was deleted, or is no longer visible to its owner, is
-- dropped by the read below rather than cascaded — the same choice `saved_venues` made.
--
-- Additive. Ships before the client that reads it; `get_feed_page` (next migration) reads it.

create table if not exists public.feed_saves (
  user_id    uuid not null references auth.users(id) on delete cascade,
  item_kind  text not null check (item_kind in ('media', 'game')),
  item_id    text not null check (btrim(item_id) <> ''),
  created_at timestamptz not null default now(),
  primary key (user_id, item_kind, item_id)
);

-- The Saved page reads newest first; the PK already answers "is this one saved".
create index if not exists feed_saves_user_recent_idx on public.feed_saves (user_id, created_at desc);

comment on table public.feed_saves is
  'Posts (feed_media_posts) and games a member saved from the feed. No FK: item_id points at '
  'one of two tables; the read drops saves whose item is gone or no longer visible.';

alter table public.feed_saves enable row level security;

drop policy if exists "feed_saves: read own"  on public.feed_saves;
drop policy if exists "feed_saves: write own" on public.feed_saves;

-- Your saves are yours. Nobody else reads them, not even to count.
create policy "feed_saves: read own"
  on public.feed_saves as permissive for select to authenticated
  using (user_id = (select auth.uid()));

create policy "feed_saves: write own"
  on public.feed_saves as permissive for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.feed_saves from public, anon;
grant select, insert, delete on public.feed_saves to authenticated;
grant all on public.feed_saves to service_role;

-- ---------------------------------------------------------------------------
-- Toggle, returning the state AFTER the toggle (the shape of toggle_saved_venue).
--
-- Security invoker, so the existence check below runs under the caller's own RLS: you can
-- only save a post or a game you are allowed to see. Without it, any id could be saved and
-- the Saved page would be a way to probe for private posts by id.
-- ---------------------------------------------------------------------------

create or replace function public.toggle_feed_save(p_kind text, p_id text)
returns boolean
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_n   int;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_kind not in ('media', 'game') then
    raise exception 'unsupported_kind' using errcode = '22023';
  end if;
  if coalesce(btrim(p_id), '') = '' then
    raise exception 'missing_item' using errcode = '22023';
  end if;

  delete from public.feed_saves
   where user_id = v_uid and item_kind = p_kind and item_id = p_id;
  get diagnostics v_n = row_count;
  if v_n > 0 then return false; end if;

  if p_kind = 'media' then
    perform 1 from public.feed_media_posts m where m.id::text = p_id;
  else
    perform 1 from public.games g where g.id::text = p_id;
  end if;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  insert into public.feed_saves (user_id, item_kind, item_id)
  values (v_uid, p_kind, p_id)
  on conflict do nothing;
  return true;
end $function$;

revoke execute on function public.toggle_feed_save(text, text) from public, anon;
grant execute on function public.toggle_feed_save(text, text) to authenticated, service_role;

comment on function public.toggle_feed_save(text, text) is
  'Save or unsave a photo/reel (media) or a game from the feed; returns true when it is now '
  'saved. Only items visible to the caller (their own RLS) can be saved.';

-- ---------------------------------------------------------------------------
-- The Saved page: newest save first, joined to what was saved, keyset-paged on saved_at.
-- Inner joins under the caller's RLS: a deleted post, a cancelled-and-removed game or a post
-- that turned private simply stops appearing — the save row stays and costs nothing.
-- ---------------------------------------------------------------------------

create or replace function public.get_my_saved_feed(p_before timestamptz default null, p_limit int default 24)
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
  author_avatar_url text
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
        p.avatar_url   as author_avatar_url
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
        p.avatar_url   as author_avatar_url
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
  'The caller''s saved photos/reels and games, newest save first, keyset-paged on saved_at. '
  'Items the caller can no longer see (deleted, private) are left out.';

notify pgrst, 'reload schema';
