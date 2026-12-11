-- Members report a venue fix; enough reports take it down.
--
-- 20261210110000 let members fix a venue's name, sports, surface, lights, hours and
-- website, shown once two of them agree. Its guards were the two-member bar and a daily
-- cap. This adds the other half, the way venue photos already work
-- (`report_venue_photo` + `trg_venue_photo_report_applied`):
--
--   venue_edit_reports     one row per member per reported value. Identity-bearing:
--                          members read only their own rows (so the panel can say
--                          "Reported"); writes go through `report_venue_edit`.
--   venue_edit_rejections  values taken down, by the community or a moderator. No user
--                          ids and no grants: only the functions below read it.
--
-- A value is taken down once its reports reach max(3, its supporters): three people
-- can bury a fix two agreed on, but not one ten agreed on. A taken-down value stops
-- showing everywhere at once (the venue falls back to the next agreed value, or to
-- OpenStreetMap's), is hidden from the suggestion list, and cannot be suggested again.
--
-- Reporting a value you suggested yourself withdraws your own support instead.
--
-- Moderators (service role, from Supabase Studio): `venue_edit_moderation_queue` lists
-- every reported or taken-down value; `moderate_venue_edit(venue, field, value,
-- 'reject' | 'restore')` takes one down or brings it back (a restore clears its reports).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.venue_edit_reports (
  venue_id   text not null references public.osm_sports_venues(id) on delete cascade,
  field      text not null
             check (field in ('name', 'sport', 'surface', 'lit', 'opening_hours', 'website')),
  value      text not null check (char_length(value) between 1 and 200),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason     text not null default 'other' check (reason in ('wrong', 'offensive', 'spam', 'other')),
  created_at timestamptz not null default now(),
  primary key (venue_id, field, value, user_id)
);

create index if not exists venue_edit_reports_user_created_idx
  on public.venue_edit_reports (user_id, created_at desc);

alter table public.venue_edit_reports enable row level security;

drop policy if exists "venue_edit_reports: read own" on public.venue_edit_reports;
create policy "venue_edit_reports: read own" on public.venue_edit_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.venue_edit_reports from anon, authenticated;
grant select on table public.venue_edit_reports to authenticated;

create table if not exists public.venue_edit_rejections (
  venue_id   text not null references public.osm_sports_venues(id) on delete cascade,
  field      text not null
             check (field in ('name', 'sport', 'surface', 'lit', 'opening_hours', 'website')),
  value      text not null,
  decided_by text not null check (decided_by in ('community', 'moderator')),
  reports    integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (venue_id, field, value)
);

alter table public.venue_edit_rejections enable row level security;
revoke all on table public.venue_edit_rejections from anon, authenticated;

-- ---------------------------------------------------------------------------
-- What shows: taken-down values no longer count (same signature, grants kept)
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
     and not exists (
       select 1 from public.venue_edit_rejections r
        where r.venue_id = s.venue_id and r.field = s.field and r.value = s.value
     )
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

-- A taken-down value cannot come back by being suggested again.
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

  if exists (
    select 1 from public.venue_edit_rejections
     where venue_id = p_venue_id and field = p_field and value = v_value
  ) then
    raise exception 'value_rejected' using errcode = '22023', hint = 'Players flagged that value — suggest a different one';
  end if;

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

-- The suggestion list leaves taken-down values out (same columns, grants kept).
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
     and not exists (
       select 1 from public.venue_edit_rejections r
        where r.venue_id = s.venue_id and r.field = s.field and r.value = s.value
     )
   group by s.venue_id, s.field, s.value
   order by s.field, count(*) desc, max(s.created_at) desc;
$function$;

-- ---------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------

create or replace function public.report_venue_edit(
  p_venue_id text,
  p_field text,
  p_value text,
  p_reason text default 'other'
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_value text;
  v_reason text := lower(coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'other'));
  v_recent int;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.osm_sports_venues where id = p_venue_id) then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;
  if v_reason not in ('wrong', 'offensive', 'spam', 'other') then
    v_reason := 'other';
  end if;

  v_value := public.normalize_venue_edit_value(p_field, p_value);

  -- Your own suggestion: take your support back rather than report yourself.
  if exists (
    select 1 from public.venue_edit_suggestions
     where venue_id = p_venue_id and field = p_field and value = v_value and user_id = v_uid
  ) then
    delete from public.venue_edit_suggestions
     where venue_id = p_venue_id and field = p_field and value = v_value and user_id = v_uid;
    return;
  end if;

  -- Only something a member suggested can be reported: no pre-emptive blocking of values.
  if not exists (
    select 1 from public.venue_edit_suggestions
     where venue_id = p_venue_id and field = p_field and value = v_value
  ) then
    raise exception 'nothing_to_report' using errcode = 'P0002';
  end if;

  select count(*) into v_recent
    from public.venue_edit_reports
   where user_id = v_uid and created_at > now() - interval '1 day';
  if v_recent >= 30 then
    raise exception 'too_many_reports' using errcode = '54000', hint = 'That is 30 reports today — try again tomorrow';
  end if;

  -- Idempotent: reporting the same value twice is a no-op, so the threshold cannot be farmed.
  insert into public.venue_edit_reports (venue_id, field, value, user_id, reason)
  values (p_venue_id, p_field, v_value, v_uid, v_reason)
  on conflict (venue_id, field, value, user_id) do nothing;
end
$function$;

create or replace function public.trg_venue_edit_report_applied()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_reports int;
  v_supporters int;
begin
  select count(*)::int into v_reports
    from public.venue_edit_reports
   where venue_id = new.venue_id and field = new.field and value = new.value;
  select count(*)::int into v_supporters
    from public.venue_edit_suggestions
   where venue_id = new.venue_id and field = new.field and value = new.value;

  if v_reports >= greatest(3, v_supporters) then
    insert into public.venue_edit_rejections (venue_id, field, value, decided_by, reports)
    values (new.venue_id, new.field, new.value, 'community', v_reports)
    on conflict (venue_id, field, value) do nothing;
    perform public.venue_overrides_recompute(new.venue_id, new.field);
  end if;
  return null;
end
$function$;

drop trigger if exists venue_edit_report_applied on public.venue_edit_reports;
create trigger venue_edit_report_applied
  after insert on public.venue_edit_reports
  for each row execute function public.trg_venue_edit_report_applied();

revoke all on function public.report_venue_edit(text, text, text, text) from public, anon;
grant execute on function public.report_venue_edit(text, text, text, text) to authenticated, service_role;
revoke all on function public.trg_venue_edit_report_applied() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Moderators (service role — Supabase Studio)
-- ---------------------------------------------------------------------------

-- Every value that has been reported or taken down, newest activity first.
create or replace view public.venue_edit_moderation_queue
with (security_invoker = true) as
with sug as (
  select venue_id, field, value, count(*)::int as supporters, max(created_at) as last_suggested
    from public.venue_edit_suggestions
   group by venue_id, field, value
),
rep as (
  select venue_id, field, value, count(*)::int as reports,
         array_agg(distinct reason order by reason) as reasons, max(created_at) as last_reported
    from public.venue_edit_reports
   group by venue_id, field, value
),
keys as (
  select venue_id, field, value from rep
  union
  select venue_id, field, value from public.venue_edit_rejections
)
select k.venue_id,
       v.name as osm_name,
       k.field,
       k.value,
       coalesce(s.supporters, 0) as supporters,
       coalesce(r.reports, 0) as reports,
       r.reasons,
       exists (
         select 1 from public.venue_overrides o
          where o.venue_id = k.venue_id and o.field = k.field and o.value = k.value
       ) as shown,
       j.decided_by as rejected_by,
       j.created_at as rejected_at,
       greatest(s.last_suggested, r.last_reported, j.created_at) as last_activity
  from keys k
  left join sug s on s.venue_id = k.venue_id and s.field = k.field and s.value = k.value
  left join rep r on r.venue_id = k.venue_id and r.field = k.field and r.value = k.value
  left join public.venue_edit_rejections j on j.venue_id = k.venue_id and j.field = k.field and j.value = k.value
  left join public.osm_sports_venues v on v.id = k.venue_id
 order by last_activity desc nulls last;

revoke all on table public.venue_edit_moderation_queue from public, anon, authenticated;
grant select on table public.venue_edit_moderation_queue to service_role;

-- Take a value down, or bring one back. The value is the stored one, as the queue shows it.
create or replace function public.moderate_venue_edit(
  p_venue_id text,
  p_field text,
  p_value text,
  p_action text
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_action = 'reject' then
    insert into public.venue_edit_rejections (venue_id, field, value, decided_by, reports)
    values (
      p_venue_id, p_field, p_value, 'moderator',
      (select count(*)::int from public.venue_edit_reports
        where venue_id = p_venue_id and field = p_field and value = p_value)
    )
    on conflict (venue_id, field, value) do update
      set decided_by = 'moderator', created_at = now();
  elsif p_action = 'restore' then
    delete from public.venue_edit_rejections
     where venue_id = p_venue_id and field = p_field and value = p_value;
    -- A clean slate: the old reports must not take it straight back down.
    delete from public.venue_edit_reports
     where venue_id = p_venue_id and field = p_field and value = p_value;
  else
    raise exception 'invalid_action' using errcode = '22023', hint = 'Use reject or restore';
  end if;
  perform public.venue_overrides_recompute(p_venue_id, p_field);
  return case p_action when 'reject' then 'rejected' else 'restored' end;
end
$function$;

revoke all on function public.moderate_venue_edit(text, text, text, text) from public, anon, authenticated;
grant execute on function public.moderate_venue_edit(text, text, text, text) to service_role;

notify pgrst, 'reload schema';
