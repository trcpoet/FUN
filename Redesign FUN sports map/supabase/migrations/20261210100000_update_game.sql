-- Hosts edit a game after posting.
--
-- `create_game` was the only way to set a game's time, size, name, description
-- and who could join. A host who got the time wrong had to delete the game — and
-- with it the chat and everyone who had joined — and post it again. This changes
-- those fields in place, for the host only, under the rules `create_game` already
-- enforces, and tells the people who are in when the time, the length or the
-- place moves.
--
-- What it will not do:
--   * move the pin. Coordinates stay where players agreed to come; the place's
--     *name* can change.
--   * move the start of a game that is already live. Its start is history; its
--     length can still change, measured from when it actually started.
--   * shrink the roster below the host and players already in. Nobody is bumped
--     to the waitlist by an edit.
--   * edit a finished (completed / cancelled / ended) game.
--
-- Raising the roster promotes waiting substitutes in the order they joined —
-- the same order `leave_game` promotes them in — and then recomputes open/full.
--
-- `ends_at` is still derived by `trg_games_set_ends_at`. That trigger fires on
-- any UPDATE whose SET list names `starts_at` or `duration_minutes`, so those
-- two columns are only written when they change: naming them unchanged on a
-- live game would recompute its end from the scheduled start instead of from
-- when the host pressed Start.

create or replace function public.update_game(
  p_game_id uuid,
  p_title text,
  p_description text,
  p_starts_at timestamp with time zone,
  p_duration_minutes integer,
  p_spots_needed integer,
  p_visibility text,
  p_requirements jsonb,
  p_location_label text
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  g public.games%rowtype;
  v_players int;
  v_dur int;
  v_vis text;
  v_spots int;
  v_starts timestamptz;
  v_label text;
  v_title text;
  v_changed text[] := '{}';
  v_free int;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into g from public.games where id = p_game_id for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0002';
  end if;
  if g.created_by is distinct from v_uid then
    raise exception 'not_host' using errcode = '42501', hint = 'Only the host can edit this game';
  end if;
  if g.status in ('completed', 'cancelled') or g.ended_at is not null then
    raise exception 'game_ended' using errcode = '22023', hint = 'A finished game cannot be edited';
  end if;

  v_dur := coalesce(p_duration_minutes, g.duration_minutes, 90);
  if v_dur < 15 or v_dur > 480 then
    raise exception 'duration_out_of_range'
      using errcode = '22023', hint = 'duration_minutes must be between 15 and 480';
  end if;

  v_vis := coalesce(nullif(trim(p_visibility), ''), g.visibility, 'public');
  if v_vis not in ('public', 'friends_only', 'invite_only') then
    raise exception 'invalid_visibility' using errcode = '22023';
  end if;

  if g.status = 'live' then
    v_starts := g.starts_at;
  else
    v_starts := coalesce(p_starts_at, g.starts_at);
    if v_starts is distinct from g.starts_at and v_starts < now() then
      raise exception 'start_in_past' using errcode = '22023', hint = 'Pick a start time in the future';
    end if;
  end if;

  -- A real spot is the host or a confirmed player; the waitlist does not count.
  select count(*) into v_players
    from public.game_participants
   where game_id = g.id and role <> 'substitute';

  v_spots := coalesce(p_spots_needed, g.spots_needed);
  if v_spots < 2 then
    raise exception 'spots_out_of_range' using errcode = '22023', hint = 'A game needs at least 2 spots';
  end if;
  if v_spots < v_players then
    raise exception 'spots_below_players'
      using errcode = '22023',
            hint = format('%s players are already in, so the game needs at least %s spots', v_players, v_players);
  end if;

  v_title := coalesce(nullif(trim(p_title), ''), g.title);
  -- An empty name keeps the old one; the name is not optional once a game has players.
  v_label := coalesce(nullif(trim(coalesce(p_location_label, '')), ''), g.location_label);

  if v_starts is distinct from g.starts_at then v_changed := v_changed || 'time'::text; end if;
  if v_dur is distinct from g.duration_minutes then v_changed := v_changed || 'duration'::text; end if;
  if v_label is distinct from g.location_label then v_changed := v_changed || 'place'::text; end if;

  update public.games
     set title          = v_title,
         description    = nullif(trim(coalesce(p_description, '')), ''),
         spots_needed   = v_spots,
         visibility     = v_vis,
         requirements   = coalesce(p_requirements, g.requirements),
         location_label = v_label,
         updated_at     = now()
   where id = g.id;

  if g.status = 'live' then
    if v_dur is distinct from g.duration_minutes then
      -- Written together with ends_at, which the trigger then leaves alone.
      update public.games
         set duration_minutes = v_dur,
             ends_at          = coalesce(g.live_started_at, now()) + make_interval(mins => v_dur)
       where id = g.id;
    end if;
  elsif v_starts is distinct from g.starts_at or v_dur is distinct from g.duration_minutes then
    -- The trigger recomputes ends_at from these.
    update public.games
       set starts_at = v_starts,
           duration_minutes = v_dur
     where id = g.id;
  end if;

  -- More room: the longest-waiting substitutes take it, as `leave_game` would give it.
  if v_spots > g.spots_needed then
    v_free := v_spots - v_players;
    if v_free > 0 then
      update public.game_participants gp
         set role = 'player'
        from (
          select user_id
            from public.game_participants
           where game_id = g.id and role = 'substitute'
           order by joined_at asc nulls last
           limit v_free
        ) nxt
       where gp.game_id = g.id and gp.user_id = nxt.user_id;
    end if;
  end if;

  if g.status in ('open', 'full') then
    select count(*) into v_players
      from public.game_participants
     where game_id = g.id and role <> 'substitute';
    update public.games
       set status = case when v_players >= v_spots then 'full' else 'open' end
     where id = g.id
       and status is distinct from (case when v_players >= v_spots then 'full' else 'open' end);
  end if;

  -- Everyone else who is in hears about a new time, length or place.
  if coalesce(array_length(v_changed, 1), 0) > 0 then
    perform public.enqueue_notification(
      gp.user_id,
      'game_updated',
      jsonb_build_object(
        'game_id', g.id,
        'title', v_title,
        'starts_at', v_starts,
        'duration_minutes', v_dur,
        'location_label', v_label,
        'changed', to_jsonb(v_changed)
      )
    )
    from public.game_participants gp
    where gp.game_id = g.id and gp.user_id <> v_uid;
  end if;
end
$function$;

revoke all on function public.update_game(uuid, text, text, timestamp with time zone, integer, integer, text, jsonb, text)
  from public, anon;
grant execute on function public.update_game(uuid, text, text, timestamp with time zone, integer, integer, text, jsonb, text)
  to authenticated, service_role;
