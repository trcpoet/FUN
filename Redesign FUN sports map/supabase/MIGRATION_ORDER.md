# Migration order

## The rule

**`schema.sql` is the baseline. Migrations apply on top of it, in filename order.**

```
supabase/schema.sql            <- full production snapshot (tables, RLS, policies,
                                  functions, triggers, indexes, grants, realtime)
supabase/migrations/*.sql      <- incremental changes, applied in filename order
```

To rebuild from nothing:

```bash
psql "$DATABASE_URL" -f supabase/schema.sql
for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -f "$f"; done
```

## Why schema.sql exists

The migration folder contains **only incremental patches**. No migration creates
`public.games`, `public.profiles`, or `public.game_participants` — those tables (and
`game_results`, `user_stats`, `athlete_endorsements`, `status_updates`, `dm_*`,
`game_messages`, …) came from ad-hoc SQL Editor runs during early development and were
never captured as migrations.

Between 2026-07-23 and 2026-08-10 `schema.sql` was an empty 0-byte file, which meant the
repo could not rebuild the database at all. It was regenerated from production on
2026-08-10.

## Regenerating schema.sql

`supabase db dump` requires Docker, which is not installed on this machine. Use the
Docker-free equivalent instead — it pulls the same objects through the Management API:

```bash
node scripts/dump-schema.mjs > supabase/schema.sql
```

Requires a linked project (`supabase link --project-ref <ref>`). No DB password needed.
The link lives in the gitignored `supabase/.temp/`, so a fresh git worktree has to be
linked (or have that folder copied in) before the dump can reach production.

Regenerate it whenever you apply a batch of migrations to production, so the baseline
never drifts far from live.

Privileges are dumped exactly, not just added. Supabase's default privileges give
`anon`, `authenticated` and `service_role` ALL on every new table and EXECUTE on every new
function, so a replay that only granted would quietly undo every migration that revoked
something. Each table and function is therefore reset for those roles (and PUBLIC) and
then granted what production has, including column-level grants. Checked on 2026-10-01 by
replaying the statements on a local Postgres that starts from those grant-everything
defaults: all 45 privilege checks (`games`, `games.invite_token`, `chat_reads`, four RPCs,
three roles) matched production.

## Applying migrations to production

> **Do not run `supabase db push` casually.** It applies *every* pending migration,
> including any a teammate added since you last looked.
>
> As of 2026-08-10, **no migration is deliberately held back** — every file in
> `migrations/` is live in production. Applied that day:
> `20260808010000_games_nearby_untimed_ttl`, `20260809120000_note_likes_read_path`,
> `20260810000000_drop_legacy_create_game_overload`,
> `20260810120000_unified_feed_gender_gate`.
>
> Applied on 2026-08-11: `20260811000000_game_chat_archive` — verified live
> (archive → thread leaves `get_my_game_inbox`, undo → it returns, other 23
> threads untouched, test row restored to `chat_hidden_at = null`). The
> "game must have ended" guard could not be exercised at the time — every game
> in `games` was already past its window — and was confirmed by hand on
> 2026-08-12: a game created for the future refused archiving until it ended.
>
> Regenerate `schema.sql` after applying anything, and re-check before trusting it:
> work merging in from another branch can add migrations under you. `venue_coverage`
> landed this way on 2026-08-10 (`20260810130000_venue_coverage.sql`, arriving with the
> venue-pipeline merge) between two dumps taken minutes apart.

To apply a single migration deliberately, pass the **file** — do not inline it — and then
record it in the ledger, which `db query` does not write:

```bash
supabase db query --linked -f supabase/migrations/<file>.sql
supabase migration repair --linked --status applied <version>
```

Inlining with `"$(cat …)"` fails: every migration here opens with a `--` comment, and the
CLI parses that leading `--` as a flag (`Unrecognized flag: -- Drop the legacy …`).

Then confirm PostgREST picked up any signature change:

```sql
notify pgrst, 'reload schema';
```

### The migration ledger

`supabase_migrations.schema_migrations` matches the folder as of 2026-10-01: all 63 files,
each under its own filename version, and `supabase migration list --linked` shows no
local-only or remote-only rows. Before that it had drifted two ways. Files applied by hand
through the SQL editor or `db query` left no row at all (the seven August files from
`20260809120000` to `20260813090000`, plus `spatial_ref_sys_read_only` and
`account_setup_and_legal`). Files applied through the Supabase MCP's `apply_migration` were
recorded under the time they ran rather than their own version
(`20260927144918 guest_browse_read_paths` for `20260922130000_guest_browse_read_paths.sql`).

It was repaired with `migration repair` alone, which writes only that history table and
runs no migration SQL: 27 versions recorded as applied, each one's objects confirmed live
first, and 19 mislabelled rows removed. What those 19 rows recorded is archived verbatim in
`snapshots/2026-10-01-ledger-rows-replaced.sql`, since six of the files had been edited
after they ran (see `SCHEMA_CHANGELOG.md`, 2026-10-01).

To keep it matching, apply with `db query -f` and record with `migration repair`, as above.
If something is applied through the MCP's `apply_migration`, its row carries the wrong
version: revert that version and record the file's own. A complete ledger still is not
proof — confirm the objects exist before trusting it.

## Verifying a migration before applying it

Never wrap a check in `begin; … rollback;` through the CLI — the CLI does not hold the
transaction across statements. Instead create the candidate object into `pg_temp`, which
gives you Postgres's full parse and return-type check against real production types with
zero net change:

```sql
create function pg_temp.probe(...) returns ... language sql as $$ ... $$;
```

A whole rehearsal *can* run as one transaction when it is a single file:
`supabase db query --linked -f rehearsal.sql` where the file itself opens with `begin;`
and ends with `rollback;` sends it as one request. Verified 2026-12-09 — the shop
rehearsal created 10 tables inside it and production had 0 afterwards. To probe as
other roles inside it, a `pg_temp` helper can `set local role` and
`set_config('request.jwt.claims', …)` around a dynamic statement and catch the error.

For a `drop`, verify the target resolves to exactly one object first:

```sql
select oid::regprocedure from pg_proc
where proname = '<name>' and pronargs = <n> and pronamespace = 'public'::regnamespace;
```

## Pending — apply in this order

### The short version (verified against production 2026-09-27: none of these are applied)

Nine files, three steps. The reason it is not one step: two of them deliberately
remove something the **currently deployed** client still asks for, and one adds
something the **new** client needs before it ships. So: add first, swap the client,
remove last.

**Step 1 — before the deploy. ✅ APPLIED TO PRODUCTION 2026-09-27.** All additive;
the live client ignores every one of them and behaves exactly as it did.

```
20260922130000_guest_browse_read_paths.sql    ✅ applied + verified
20260927120000_game_lifecycle_fixes.sql       ✅ applied + verified
20260927130000_game_social.sql                ✅ applied + verified
20260927140000_unified_feed_games_v2.sql      ✅ applied + verified
20260927150000_suggested_games.sql            ✅ applied + verified
20260927160000_post_game_loop.sql             ✅ applied + verified
```

Applied through the Supabase MCP, each in its own transaction, each verified against
its own checks before the next was applied. What the verification actually exercised,
on temporary rows inside transactions that were rolled back:

- the gender rule across all six viewer/host combinations;
- a guest read returning a public Co-ed game with `created_by` null, while the
  invite-only and Same-gender games at the same coordinates did not come back;
- a game started 90 minutes late coming out **live with 90 minutes left** rather than
  born ended, and End closing `status`, `ended_at` and `ends_at` together — the
  before/after being `live, ends_at +70min` then `completed, ends_at now`;
- rescheduling a completed game leaving it completed and over;
- a member commenting, liking and reading back `liked_by_me = true`, while the guest
  wrapper returned the same text with the author stripped;
- the feed returning a populated `game` object, and dropping a 5-day-old untimed game
  that the old TTL-less predicate would have kept forever;
- the scorer ranking basketball-soon > volleyball-soon > basketball-in-3-days >
  tennis-soon for a basketball player, excluding the viewer's own games, and
  returning nothing at all to a guest;
- the full post-game loop: outcome recorded (and `confirmed_result` finally written),
  a teammate rated 5, the poll created twice yielding one poll, two In votes counted,
  and a **non-host blocked by RLS** from opening a poll.

Two live consequences of Step 1, both intended:

- `mark_ended_games_completed` is now scheduled under pg_cron every 5 minutes. On its
  first two runs it moved the 34 games whose windows had long expired from
  `open`/`live` to `completed`. They were already invisible on the map; the stored
  status now agrees with that.
- `get_unified_feed` lost its `anon` EXECUTE grant (it had one; `20260922140000` was
  going to remove it anyway). Verified safe: the only caller is `Feed.tsx`, behind
  `RequireMember`.

**Step 2 — merge and deploy. ✅ DONE 2026-09-27 15:10 UTC.** Merged as `5f49a11`;
Vercel served the new build on `fun-trcpoet.vercel.app` 50 seconds later. Confirmed
by fingerprint rather than by assumption — `theme-color` `#0B0C10`→`#0A0F1C`, the
cold-boot loader core `#10b981`→`#00F2FE`, and `/og-card.png` 404→200 — then by
driving the deployed page: map canvas rendered, Outfit loaded, `--primary` resolving
to `#00f2fe`, and **zero JS errors**.

Note PR #31 had already merged only the *first* commit of the branch six days
earlier; the merge brought the remaining 15.

**Step 3 — after the deploy. ✅ APPLIED 2026-09-27.** These break the *old* client,
which is why they waited until it was gone.

```
20260926120000_venues_in_bbox_slim.sql                      ✅ applied + verified
20260922120000_game_read_visibility_and_invite_tokens.sql   ✅ applied + verified
20260922140000_guest_browse_lock_anon_tables.sql            ✅ applied + verified
```

The precondition for the last one was checked against the live site before applying
it, not assumed: a full network capture of the deployed guest session showed
**zero direct table reads** — every call went through `get_guest_games_nearby`,
`get_guest_notes_nearby` and `get_venues_in_bbox`. That is exactly what the lockdown
requires, so it could not break what nothing was calling.

What Step 3 verification exercised:

- `get_venues_in_bbox` still returns 1000 rows for the same bbox, now 9 columns and
  **96 bytes per row** instead of 20 columns, and `anon` can still execute it;
- `games.invite_token` unreadable by `anon` and `authenticated` while every other
  column stays readable; a direct `select invite_token` refused with permission
  denied; `get_game_invite_token` returning the uuid to the host and `null` to an
  outsider — no error, no oracle;
- after the lockdown, a guest reading `profiles`, `map_notes`, `user_follows`,
  `venue_reviews` and `games` directly gets **0 rows from each**, while
  `get_venues_in_bbox` still returns venues. The table-level SELECT grant is
  deliberately retained (so the SECURITY INVOKER feed RPCs return an empty list
  rather than raising) — it is the *policies* that no longer name `anon`;
- the live site re-checked afterwards: same three RPCs at 200, still zero direct
  table reads, still zero JS errors.

The two guest RPCs return 0 rows in production right now. That is the data, not a
regression: there are **0 map notes in the database**, and all 45 games are
`completed` (the newest expired the day before, and the new pg_cron sweep tidied
their status).

### Follow-up

**✅ Done 2026-09-28.** `schema.sql` was regenerated from production in `422e2c9`
(04:34 UTC, after `20260928170000`), and a second dump taken afterwards matched it
line for line apart from the timestamp. It covers every migration through
`20260928170000`, not just these nine: every table (28), function (100) and added
column (23) that any file in `migrations/` creates is present in it.

That dump did not capture column-level grants, and it only ever added privileges, never
revoked them. This note said on 2026-09-28 that the gap "fails closed". It did not:
Supabase's default privileges grant every new table to `anon`, so a database built from
that `schema.sql` would have let a guest read `games.invite_token` again (reproduced on a
local Postgres on 2026-10-01). **Fixed 2026-10-01:** the dump now records exact
privileges, column-level included — see "Regenerating schema.sql".

Run each file on its own, in a single transaction, and stop on the first error —
three of them drop and recreate a function, and without a transaction there is a
window where that function does not exist:

```bash
psql "$DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1 -f supabase/migrations/<file>.sql
```

Every file ends with its own verification queries. Run them before moving to the
next one. Regenerate `schema.sql` (`node scripts/dump-schema.mjs`) once the batch
is done.

### Per-file detail

- **`20260922130000_guest_browse_read_paths.sql` — apply BEFORE deploying guest mode.**
  Additive: relaxes `can_view_game_for_gender` (no gender on file now means "Co-ed
  only" rather than "nothing at all") and adds the six `get_guest_*` wrappers,
  granted to `anon`. Safe with the current client, which never calls them. Applying
  it early simply lets members with no gender see Co-ed games.

- **`20260922140000_guest_browse_lock_anon_tables.sql` — apply AFTER that client is live.**
  Restrictive: moves every identity-bearing read policy from `public`/`anon` to
  `authenticated` and revokes `anon` (and PUBLIC) EXECUTE on the member read RPCs.
  A client that still reads `profiles`, `map_notes` or `get_venue_reviews` as a
  guest gets empty results or 42501 afterwards, so this one waits for the deploy.
  Guests keep `osm_sports_venues`, `venue_coverage`, the badge catalogue and the
  `get_guest_*` functions — nothing else.


- **`20260922120000_game_read_visibility_and_invite_tokens.sql` — deploy the client FIRST.**
  It revokes client privilege on `games.invite_token`, and the currently deployed
  `fetchMyGameInbox` still names that column in its select, so applying this first
  breaks every signed-in user's chat inbox with `permission denied`. The build that
  drops it also adds `getGameInviteToken()`, which is how the host's share link is
  read afterwards. Verified against a local Postgres reproduction of the policies:
  a man no longer reads a woman-hosted "Same gender" game, a non-participant reads
  no `invite_token`, and friends-only / invite-only games still reach the people
  who follow the host or hold an approved invite.

- **`20260926120000_venues_in_bbox_slim.sql` — deploy the client FIRST.**
  Drop + create: the map projection narrows from 20 columns to the nine the map
  actually draws. A client that still reads `opening_hours` or `hero_image_url` off
  a map row is not broken by it — the venue card refetches the full row on open —
  it simply shows hours and hero a few hundred milliseconds later. Deploying first
  removes even that.

- **`20260927120000_game_lifecycle_fixes.sql` — safe in either order.**
  Two function bodies get strictly more correct against the shipped client
  (`games_set_ends_at` stops clobbering `start_game`'s `ends_at`; `end_game` closes
  `ends_at` as well as `status`), and `get_my_game_inbox` only gains columns
  (`ended_at`, `live_started_at`) — it is a drop + create because the return type
  changes, so re-run `notify pgrst, 'reload schema';` after. The client build that
  reads the two new columns ships alongside. Schedules
  `mark_ended_games_completed` under pg_cron when the extension is present; when it
  is not, the migration raises a notice instead of failing, and the sweep stays
  unscheduled (no read path depends on it).

- **`20260927130000_game_social.sql` — apply before the client that reads it.**
  Additive: three new tables (`game_comments`, `game_comment_likes`, `game_likes`),
  their RLS, and the RPCs the feed card calls. Every policy delegates to the games
  read policy, so nothing here decides visibility on its own. `anon` holds no table
  privilege at all — a guest reads comments only through `get_guest_game_comments`,
  which projects no `user_id`. The client tolerates its absence (a game simply shows
  no conversation), so the order is a preference, not a requirement.

- **`20260927140000_unified_feed_games_v2.sql` — apply WITH or after the client.**
  Drop + create: `get_unified_feed` gains a `game` jsonb column and real social
  counts for games. The shipped client ignores the extra column, so applying it
  early is safe; applying it late means feed game cards render without a schedule
  or spots until it lands (`feedItemToGameRow` handles a null `game`). Depends on
  `game_social` for the two tables it counts. Re-run
  `notify pgrst, 'reload schema';` after.

- **`20260927150000_suggested_games.sql` — apply any time.**
  Purely additive: `get_suggested_games` (the one scorer behind the map's nudge
  and Explore's shelf) plus `get_games_at_venue` / `get_guest_games_at_venue` for
  a venue's "played here" history. Both callers treat a missing function as
  "nothing to suggest", so the client is safe either side of it. `get_suggested_games`
  is SECURITY DEFINER but returns nothing without `auth.uid()`, and enforces the
  same gender, liveness and TTL rules as `get_games_nearby` — a suggestion is
  always a game the map would draw.

- **`20260927160000_post_game_loop.sql` — apply after `game_lifecycle_fixes`.**
  Additive: `game_outcome_reports`, `game_polls`, `game_poll_votes`, their RLS and
  RPCs, plus the SELECT policy `athlete_endorsements` never had (RLS is enabled on
  it with INSERT and UPDATE policies and no SELECT policy, so every client read of
  it has silently returned nothing — the trigger-maintained
  `profiles.sportsmanship_avg` masked it, because the number showed while the rows
  behind it did not). It restates `viewer_is_game_participant` so it does not
  depend on apply order. The client treats every function here as optional: an
  un-migrated database shows a finished game with no prompt rather than an error.
  Ordered after the lifecycle fixes because the prompt keys off an honest
  "this game is over", which is what those give it.

- **`20260928100000_game_host_summary.sql` — ✅ APPLIED 2026-09-28.** Additive:
  `get_games_nearby`, `get_guest_games_nearby` and `get_suggested_games` gain
  `host_name` / `host_avatar_url` / `host_sportsmanship`. Drop + create, ACLs
  re-granted. The guest wrapper projects all three as NULL, so "a guest never
  learns who hosts" stays a schema property. Verified: member sees the name and
  4.6, anon sees null, null, null.

- **`20260928110000_saved_venues.sql` — ✅ APPLIED 2026-09-28.** Additive:
  `saved_venues` (text `venue_id`, no FK — the OSM importer replaces rows and a
  cascade would erase people's saves), own-row RLS, `toggle_saved_venue`,
  `get_my_saved_venues`, `get_saved_venue_ids`. Verified: toggle on/off/on,
  another member reads zero of mine, anon refused.

- **`20260928120000_chat_reads.sql` — ✅ APPLIED 2026-09-28.** Additive: `chat_reads`
  (`thread_kind` + `thread_id` + `user_id`, no FK on `thread_id` because it points at
  three tables), five RLS policies, `viewer_is_dm_thread_member`, `mark_thread_read`,
  `get_thread_read_receipts`, `get_my_unread_counts`, three sender triggers, a backfill
  seeding everyone at `now()`, and the table added to `supabase_realtime`.

  Read state got its own table rather than a `last_read_at` column on the membership
  tables for two reasons found while designing it: `game_participants` SELECT is
  `to public using (true)`, so a column there would publish "when was this person last
  on their phone" to anon; and `dm_thread_members` SELECT is self-only, so while a
  definer RPC could read a peer's watermark, **Realtime cannot** — it evaluates RLS with
  the subscriber's own JWT and cannot route through a definer function, so "Seen" could
  never have updated live from there.

  Verified in a rolled-back transaction before applying: a backward mark and an equal
  mark both leave the row's `ctid` at `(0,1)` — no write, therefore no WAL, therefore no
  realtime fan-out — while a forward mark moves it to `(0,2)`. Also verified: a future
  timestamp is clamped to `now()`, a non-participant is refused, an unknown thread kind
  is refused, a member sees a peer's row in a shared game, nobody sees a peer's *note*
  row (notes have no audience, so they are own-row only), and `anon` is refused on both
  the table and the function. Backfill wrote 45 game rows and 6 dm rows; `map_notes` is
  empty so the note backfill correctly wrote none. Row counts unchanged.

  One correction applied on top (`chat_reads_tighten_grants`): Supabase's schema-wide
  default hands `authenticated` DELETE, TRUNCATE, REFERENCES and TRIGGER on every public
  table — `games` has them too, so this is not new — but nothing ever deletes a read
  watermark, so they are revoked here.

- **`20260928130000_chat_message_client_id.sql` — ✅ APPLIED 2026-09-28.** Additive:
  nullable `client_id` / `edited_at` / `deleted_at` on `game_messages`, `dm_messages`
  and `map_note_comments`, plus three partial unique indexes on `(user_id, client_id)`.
  The index is what makes retry safe: a resend raises `23505`, which the client treats
  as success instead of posting the message twice.

- **`20260928140000_chat_realtime_publication.sql` — ✅ APPLIED 2026-09-28.** One line:
  `notifications` added to `supabase_realtime`. **The bell has never worked.** The
  publication has held exactly `dm_messages` and `game_messages` since it was created
  and no migration ever added to it, so `subscribeToNotifications` has never fired an
  event in production or anywhere. Safe unfiltered, because the table's only SELECT
  policy is `auth.uid() = user_id` and Realtime evaluates it with the subscriber's JWT.
  Publication now: `chat_reads, dm_messages, game_messages, notifications`.

  Advisors after all three: the only flagged objects are `st_estimatedextent` and
  `spatial_ref_sys` (PostGIS) and `push_notifications_sent` (RLS on, no policy, so it
  denies everyone — service-role only). Nothing added here is flagged.

- **`20260928150000_note_comment_write_visibility.sql` — ✅ APPLIED 2026-09-28.** Adds
  `map_note_visible_to(note, viewer)` and makes `add_note_comment` call it.

  **This corrects a finding that was wrong.** The plan for the chat work recorded that
  `map_note_comments: read if can see note` "ignores `map_notes.visibility`, so every note
  comment is readable by anon". Tested against production, it is not: the policy delegates
  to `exists (select 1 from map_notes n where n.id = note_id)`, and Postgres applies
  `map_notes`' own RLS to that subquery, so an invisible note makes the EXISTS false. The
  visibility check is inherited, not missing. A member who cannot see a private note reads
  **zero** of its comments; so does anon, which is additionally excluded because the policy
  is `to authenticated`. The positive control passed in the same transaction — the same
  member reads a public note's comment fine — so the zeroes mean what they say.

  **The real bug was the opposite: a write hole, not a read leak.** `add_note_comment` is
  SECURITY DEFINER, so it runs as the table owner and does not inherit that check, and it
  validated nothing. A member who could neither read A's private note nor insert into it
  directly could call the RPC and land a comment in A's private thread.

  Verified after applying, six cases: non-owner into a private note refused; non-follower
  into a friends-only note refused; nonexistent note refused with the *same* error, so the
  RPC cannot be used to probe which ids exist; owner into their own private note allowed;
  mutual follower into a friends-only note allowed; anyone into a public note allowed.

  Note: one intermediate run appeared to show a non-follower posting to a friends-only
  note. That was a bad fixture, not a bug — the two test accounts follow each other in
  production, so the "stranger" was a friend. Re-run with a genuine non-follower, it is
  refused.

- **`20260928160000_note_comment_authors_and_paging.sql` — ✅ APPLIED 2026-09-28.**
  DROP + CREATE of `get_note_comments_with_likes` (gains `author_name`,
  `author_avatar_url`, a `p_limit` cap and a `p_before` cursor) and of
  `add_note_comment` (gains `p_client_id`).

  Note replies were the last surface where you could not tell who wrote what — the
  function returned a bare `user_id`. Safe to widen: it is granted to `authenticated`
  only, so no identity reaches a guest, and it is SECURITY INVOKER so the `profiles`
  join resolves under the caller's own RLS.

  **Both are drop+create, and dropping a function drops its grants.** Verified after
  applying with `has_function_privilege`: `authenticated` can execute both, `anon`
  cannot, and no stale overload survived that PostgREST could resolve ambiguously.
  Also probed through PostgREST itself with the publishable key — both return
  `42501 permission denied`, not `PGRST202 could not find the function`, which proves
  the schema cache picked up the new parameter names *and* that anon is refused.

  Paging verified on a five-comment fixture with distinct timestamps: the full thread
  returns `c1..c5` in reading order, `p_limit => 2` returns the newest two, and a
  `p_before` cursor on c4 returns `c3,c4` — inclusive, as designed, with the caller
  dropping the repeated boundary row by id. An earlier run of this test was
  meaningless because `generate_series` gave all five rows the same `created_at`,
  leaving the order to a random uuid tiebreak; it was redone with distinct times.

- **`20260928170000_spatial_ref_sys_read_only.sql` — ✅ APPLIED 2026-09-28.** A
  statement-level trigger that refuses INSERT/UPDATE/DELETE/TRUNCATE on
  `public.spatial_ref_sys` from `anon` and `authenticated`.

  Found in the pre-launch security pass: the table is PostGIS's, sits in `public` with
  RLS off, and supabase_admin had granted the API roles every privilege on it. Before
  applying, a PATCH through PostgREST with the publishable key returned **200**; one
  `DELETE ?srid=eq.4326` would have broken every geography query in the app. RLS and
  REVOKE are both unavailable to `postgres` (not owner, not grantor); TRIGGER is.

  Dry-run first inside `begin; … rollback;` (owner write passes, `set local role anon`
  write raises, `authenticated` reads 4326), then confirmed nothing persisted. After
  applying, probed through PostgREST as a guest: PATCH and DELETE both return
  `401 42501 spatial_ref_sys is read-only`, a read of 4326 returns 200, and
  `get_guest_games_at_venue` still computes geography distances (52 m to a real game).
  The `rls_disabled_in_public` lint on this table stays — only the owner can clear it.

- **`20260928180000_account_setup_and_legal.sql` — ✅ APPLIED 2026-09-28.** Birthdate,
  country, gender and legal acceptance, collected before an account exists (phase 1 of
  the teen/adult split). New tables `profile_private` (owner-read, no write policy),
  `legal_acceptances`, `legal_documents`, `min_age_by_country`, `app_flags`
  (`teen_signups_open = false`); `handle_new_user` now applies the rules at insert and
  strips the answers from auth metadata; RPCs `get_guest_signup_rules`,
  `get_my_account_status`, `complete_account_setup`.

  Applied **before** the client that sends the fields, deliberately: the old client sends
  no birthdate, which takes the "created but setup incomplete" path, so sign-ups kept
  working in between.

  Dry-run inside `begin; … rollback;` through the MCP (which holds the transaction),
  inserting real `auth.users` rows: an adult with full metadata gets a private row, 3
  acceptances, gender, `setup complete = true`, and metadata reduced to its unrelated
  keys. Refused with no `auth.users` row left: 12 in US (`FUN_UNDER_MIN_AGE`), 15 in US
  (`FUN_TEEN_SIGNUPS_CLOSED`), 15 in AU and DE (min 16), a future date, a malformed
  date, a 3-letter country, a stale terms version. A metadata-less sign-up is created
  incomplete, cannot insert into `profile_private` directly (42501), completes via the
  RPC, and a later attempt to change its birthdate is ignored. Guests can call only
  `get_guest_signup_rules`. Verified afterwards that the rollback left no objects.

  `min_age_by_country` values are GDPR Art. 8 national ages plus AU 16, KR 14, CN 14 —
  **to be confirmed by counsel** before teens are admitted outside the US.
  `legal_documents.current_version` must equal `LEGAL_VERSION` in `src/lib/legal.ts`.

- **`20260929120000_invite_preview.sql` — ✅ APPLIED 2026-09-29.** Adds
  `get_invite_preview(uuid)`, the data behind a real share-link unfurl. Read by
  `api/invite-preview.ts`, which rewrites six meta tags into the served
  `index.html` for `/g/<token>`.

  **The projection is the point.** Ten columns, none of which can name a person:
  no `created_by`, no host, no participant names, no `id`, no coordinates, no
  `description`. What, where, when, how many — the same four things the map already
  shows a signed-out visitor, now on the share card. Verified over HTTP in
  production with the publishable key: the response carries exactly those ten
  fields and nothing else.

  Granted to `anon` because crawlers are unauthenticated. Enumeration is not a
  concern (`invite_token` is a v4 uuid) and the token is already the credential —
  whoever holds it can redeem and join. The endpoint reads with the **anon** key
  rather than the service role specifically so it cannot exceed a guest.

  Verified end to end on production: a crawler UA gets per-game `<title>`,
  `og:title`, `og:url` and the twitter pair; a well-formed but unknown token
  degrades to the generic shell; a non-uuid token is rejected at the edge with a
  400; and a real visitor still boots the SPA, reaches `RedeemInvite`, and
  bounces to sign-in with `?redirect=/g/<token>` intact.

  Note for whoever edits that route next: the `/g/:token` rewrite must stay
  **above** the SPA catch-all in `vercel.json`, and that file takes no comments.
  An extra key such as `"//"` fails Vercel's schema validation, and a failed
  build leaves the *previous* deployment serving — which is indistinguishable
  from the rewrite quietly not working. That cost one deploy cycle to diagnose.

- **`20261002120000_chat_reads_revoke_internal_rpcs.sql` — ✅ APPLIED 2026-10-02.**
  Takes two helpers from `20260928120000_chat_reads.sql` back off the REST surface.

  `chat_reads_touch_sender()` is a **trigger function** and was reachable at
  `/rest/v1/rpc/chat_reads_touch_sender`. Calling a trigger function directly
  raises rather than doing damage, so this is less a hole closed than an endpoint
  that should never have existed. Revoked from everyone including `authenticated`,
  because PostgreSQL checks EXECUTE when a trigger is *created*, not when it
  fires — verified in a rolled-back transaction: with EXECUTE revoked from
  public, anon and authenticated, inserting a game message still advanced the
  sender's watermark.

  `viewer_is_dm_thread_member(uuid)` kept the default PUBLIC execute, so `anon`
  could call it. Harmless on its own — it answers "is auth.uid() in this thread",
  always false for anon — but the guest surface is meant to be exactly the
  `get_guest_*` functions. `authenticated` keeps it, because the
  `chat_reads: read your dm thread` policy calls it and a policy's function runs
  with the querying role's privileges; verified the policy still evaluates.

  Grant matrix after, confirmed with `has_function_privilege`:

  | function | anon | authenticated |
  |---|---|---|
  | `chat_reads_touch_sender` | ✗ | ✗ (trigger only) |
  | `viewer_is_dm_thread_member` | ✗ | ✓ (policy needs it) |
  | `mark_thread_read`, `get_my_unread_counts`, `get_thread_read_receipts`, `map_note_visible_to` | ✗ | ✓ |
  | `get_invite_preview` | ✓ | ✓ (crawlers are unauthenticated — intended) |

  Ledger note: `apply_migration` records under its own timestamp, which left an
  orphan row (`20261002043655`) and an unrecorded file. Repaired both ways, so
  the ledger is 64 rows against 64 files with zero mismatches.

- **`20261002140000_search_profiles_browse_all.sql` — ✅ APPLIED 2026-10-02.**
  `search_profiles` gains a browse mode so the feed's search button can open on
  the full list of players.

  It previously hard-filtered on `length(q) >= 2`, so an empty query returned
  nothing. A second "list everyone" function would have duplicated the
  eligibility rules — not anonymous, email or phone confirmed, never yourself —
  and those are exactly the rules you do not want in two places, so the existing
  function gained two modes instead: **no query** lists everyone eligible
  (nearest first, then alphabetical), **one character** uses a plain substring
  match because trigram similarity needs two and returning nothing while someone
  types the first letter reads as broken, and **two or more** is unchanged.

  `rank_score` is 0 in the first two modes, so the ORDER BY falls through to
  distance then name. The result ceiling moves 25 → 100; `searchPeople` caps
  itself at 25 before calling, so the map's search bar is unaffected.

  Still `to authenticated` only — verified in production that `anon` gets
  `401 permission denied for function search_profiles`.

- **`20261209120000_shop_schema.sql` — ✅ APPLIED 2026-12-09.**
  The shop's tables: catalog (`shop_categories`, `shop_brands`, `shop_products`,
  `shop_colorways`, `shop_variants`, `shop_images`), member lists (`shop_wishlist`,
  `shop_cart_items`) and orders (`shop_orders`, `shop_order_items`), plus the public
  `shop` storage bucket (written only by service_role; `avatars` untouched).

  Money is integer cents and stock is on-hand units. A pending order's lines *reserve*
  stock until `expires_at`; `shop_variant_availability` subtracts live reservations, so
  an abandoned checkout frees its stock with nothing having to run. The two views are
  `security_invoker` and granted to service_role only — the definer RPCs read them.

  | object | anon | authenticated |
  |---|---|---|
  | catalog tables (published rows) | select | select |
  | `shop_wishlist` (own rows) | — | select, insert, delete |
  | `shop_cart_items` (own rows) | — | select, insert, update, delete |
  | `shop_orders`, `shop_order_items` (own rows) | — | select |
  | `shop_variant_availability`, `shop_product_cards` | — | — |

- **`20261209130000_shop_catalog_reads.sql` — ✅ APPLIED 2026-12-09.**
  `shop_search_products`, `get_shop_product`, `get_shop_home`, `get_shop_facets`,
  `get_shop_variants` — `anon, authenticated`. SECURITY DEFINER because "in stock"
  subtracts reservations held on orders a guest cannot read; they return availability
  per variant and no identity, so there is no `get_guest_*` split. The advisor's
  `anon_security_definer_function_executable` warnings on these five are intended.
  `_shop_variant_lines` is internal (service_role only).

- **`20261209140000_shop_member_lists.sql` — ✅ APPLIED 2026-12-09.**
  `shop_toggle_wishlist` (state after the toggle), `get_my_wishlist`,
  `get_my_wishlist_ids`, `shop_set_cart_item`, `shop_merge_cart` (a guest cart folded
  in at sign-in; never lowers a quantity), `get_my_cart` — `authenticated` only.

- **`20261209150000_shop_checkout.sql` — ✅ APPLIED 2026-12-09.**
  The order lifecycle, executable by **service_role only** (the `/api/shop-*` routes):
  `shop_create_pending_order` (adults only via `fun_age_tier`; locks variants in id
  order, checks stock minus other live reservations, prices lines from the database,
  supersedes the member's earlier pending checkout), `shop_attach_checkout_session`,
  `shop_release_order`, `shop_mark_order_paid` (idempotent; takes stock; a payment
  after the reservation lapsed takes only what is left, else `needs_review`),
  `shop_expire_order`. Members read through `get_my_orders` / `get_my_order`.

  Verified before applying, as anon / two real adult members / service_role inside one
  rolled-back transaction (43 of 43 probes): guests browse but cannot read orders,
  the cards view, or call any member/order function; a second shopper is refused the
  units another holds; superseding releases the old reservation; paying twice is a
  no-op and a wrong session is refused; stock goes 2 → 1 → 0 and never below; a lapsed
  reservation frees stock; a late payment with no stock lands in `needs_review`; no
  account setup → `SHOP_ACCOUNT_SETUP`; a teen → `SHOP_ADULTS_ONLY`. After applying:
  10 tables, 2 views, 20 functions, 12 policies live; over `/rest/v1` a guest gets the
  storefront and `42501` on `shop_orders` and `shop_create_pending_order`.

- **`20261209160000_shop_search_typos.sql` — ✅ APPLIED 2026-12-09.**
  `shop_search_products` again, same signature (grants kept). Found by querying the
  seeded catalog as a guest: "basketbal" returned only the ball, because the typo
  stems to `'basketb'` while the word stems to `'basketbal'`, and the trigram fallback
  only read the name. The fallback is now `word_similarity` over name + subtitle +
  sports at 0.6, and relevance weighs name/subtitle above the sport tag. Checked after:
  "basketbal" → ball, shoe, then the rest of the basketball gear; "runing shoe" → both
  running shoes; "hat" → nothing.

- **`20261210130000_shop_guest_saves.sql` — ✅ APPLIED 2026-12-10.**
  Guests save shop products on their device; `get_shop_cards(uuid[])` (anon + authenticated)
  renders those saves, `shop_merge_wishlist(uuid[])` (authenticated only) folds them into the
  account at sign-in. Rehearsed in a rolled-back transaction, 13/13 probes: order kept,
  duplicates / unknown / unpublished / past-100 ids dropped, anon refused the merge (42501),
  a member's merge adds 2 of 4 and then 0, newest device save listed first, no other user's
  rows touched. Then checked over `/rest/v1` as a guest: cards come back, merge is refused.

- **`20261210120000_shop_card_swatch_images.sql` — ✅ APPLIED 2026-12-10.**
  `shop_product_cards.swatches` gains each colorway's first image (`[{name, hex, image}]`)
  so a grid card's color dots can switch its picture. Same columns and types, so
  `create or replace view` left every dependent function alone. Rehearsed in a
  rolled-back transaction (57/57 swatches carry an image, search unchanged, the view still
  hidden from anon), then confirmed over `/rest/v1` as a guest. The images are the
  illustrated `art:` paths the seed now writes until product photos exist.

- **`20261210100000_update_game.sql` — ✅ APPLIED 2026-12-10.**
  Adds `public.update_game(...)`: the host changes a game's name, description, start,
  length, roster size, visibility, preferences and place name in place. Host only; refused
  once the game has finished; a new start must be in the future and a live game's start
  never moves; the roster never drops below the host and players already in, and raising it
  promotes substitutes in join order (as `leave_game` does) before open/full is recomputed.
  A change of time, length or place enqueues a `game_updated` notification for everyone in
  the game but the host. `ends_at` stays derived by `trg_games_set_ends_at`, which is why
  `starts_at`/`duration_minutes` are only written when they change. EXECUTE for
  `authenticated` and `service_role` only.

  Tested on a local Postgres 18 with the real `games_set_ends_at` and
  `enqueue_notification` bodies: outsider refused, past start refused, duration out of
  range refused, roster below players refused, substitutes promoted in join order with
  open/full recomputed, notifications only for time/length/place and never to the host, a
  live game's end runs from `live_started_at`, finished games refused, and `anon` has no
  EXECUTE.

  Rehearsed on production before applying, inside a rolled-back transaction on a throwaway
  game made by `create_game`: a non-host, a past start and a 1-spot roster were refused; a
  new time, length, place and roster saved with `ends_at` recomputed, the earliest
  substitute promoted and the game full, and the 3 others in it notified but not the host; a
  roster-only edit notified nobody. After applying: EXECUTE for `authenticated` and
  `service_role` only, and over `/rest/v1` a guest gets `42501` on `update_game`.

- **`20261210110000_venue_edit_suggestions.sql` — ✅ APPLIED 2026-12-10.**
  Members suggest a venue's name, sports, surface, lights, hours or website; a value shows
  once two different members agree (most supporters wins, newest breaks a tie, a withdrawal
  below two removes it). Adds `venue_edit_suggestions` (identity-bearing: RLS, members read
  only their own rows, writes only through the functions), `venue_overrides` (the agreed
  value per field, no user ids, readable by guests, kept by a trigger),
  `normalize_venue_edit_value`, `suggest_venue_edit` (30 a day per member),
  `withdraw_venue_edit` and `get_venue_suggestions` (counts and `mine`, never who) — all
  `authenticated`/`service_role` only. `get_venues_in_bbox` is replaced in place (same
  signature, same nine columns, same filters/order/cap) so `name` and `sport` prefer an
  agreed value; the override join runs after the distance sort and the cap. `access` is not
  editable and the bbox filter still reads OSM's, so suggestions cannot hide a venue.
  OSM imports never write the new tables.

  Tested on a local Postgres 18: one suggestion stays pending; two agreeing members change
  the map read; spellings normalise so agreement counts; bad values are refused; a
  withdrawal restores the OSM value; ties go to the newest; a private venue cannot be
  surfaced; the 31st suggestion in a day is refused; members cannot write either table or
  see others' rows; `anon` reads only `venue_overrides` and the map.

  Rehearsed on production before applying, inside a rolled-back transaction: the map read
  returned the same rows in the same order (1,000 and 3,850 rows around Arlington, md5 of
  id/name/sport/access/position unchanged); one suggestion stayed pending and a second
  member's identical one put the name on the map; "Lit" and "Basketball, table tennis"
  normalised. After applying: the same fingerprint, and over `/rest/v1` a guest reads
  `venue_overrides` (empty) and the map, and gets `42501` on `venue_edit_suggestions`,
  `suggest_venue_edit` and `get_venue_suggestions`.

- **`20261210140000_map_notes_expire_after_72h.sql` — ✅ APPLIED 2026-12-10.**
  Map notes disappear 72 hours after they are posted (posts, comments and reviews still
  last). The window is one function, `map_note_lifetime()` (`interval '72 hours'`, granted
  to anon/authenticated/service_role), mirrored by `NOTE_LIFETIME_HOURS` in
  `src/lib/noteLifetime.ts`. Checked by: the `map_notes` "read visible" policy (direct
  reads and the invoker functions — `get_unified_feed`, `get_live_nearby`, the comment and
  like policies' `exists`); explicitly by `get_notes_nearby` and `get_note_by_id`, because
  the guest wrappers call them as their owner; and by the SECURITY DEFINER
  `get_my_note_inbox`, `get_my_unread_counts` and `map_note_visible_to` (so
  `add_note_comment` answers `note_not_found`). The like insert policy now also needs a
  note the member can see. Expired notes are hidden, not deleted — rows, comments and likes
  stay. Same signatures and return shapes, so grants carry over.

  Rehearsed on production in a rolled-back transaction (20/20 probes): with one 1-hour-old
  and one 80-hour-old note, guests and members see only the fresh one on the map, by id, in
  the feed and live lists; the author's table read, inbox and unread badges drop the old
  one; its comments are hidden, a reply is refused (`note_not_found`) and a like is refused
  by RLS, while both work on the fresh note; the rows are still in the table. Production
  then held 1 note, older than 72 hours. After applying: every object and grant checked,
  the ledger records it, that note is hidden (1 total, 0 live), and over `/rest/v1` a guest
  still gets 200 from `get_guest_notes_nearby` and 42501 from `get_notes_nearby`.

- **`20261211090000_venue_edit_reports.sql` — ✅ APPLIED 2026-12-11.**
  Members report a venue fix (shown or pending) as wrong, offensive, spam or other. Adds
  `venue_edit_reports` (identity-bearing: RLS, members read only their own rows, writes only
  through `report_venue_edit`) and `venue_edit_rejections` (no user ids, no grants). A value
  is taken down once its reports reach max(3, its supporters) — by `trg_venue_edit_report_applied`,
  which then recomputes the override — and is hidden from `get_venue_suggestions` and refused by
  `suggest_venue_edit` (`value_rejected`). Reporting your own suggestion withdraws it instead;
  only a value someone suggested can be reported (`nothing_to_report`); 30 reports a day per
  member (`too_many_reports`). `venue_overrides_recompute`, `suggest_venue_edit` and
  `get_venue_suggestions` are replaced in place — same signatures and columns, grants kept —
  each differing from 20261210110000 only by the rejection check.

  For moderators (service role, Supabase Studio's SQL editor):
  `select * from venue_edit_moderation_queue;` lists every reported or taken-down value with
  its supporters, reports, reasons, whether it shows and who took it down; then
  `select moderate_venue_edit('<venue_id>', '<field>', '<value>', 'reject' | 'restore');` takes
  one down or brings it back (a restore clears its reports so they can't take it straight back
  down). Neither is reachable by anon or authenticated.

  Tested on a local Postgres 18 with 20261210110000 applied first (10/10): two agreeing members
  show a fix; one report does nothing and repeating it is a no-op; a third takes a two-supporter
  fix down and the OSM name returns; the list hides it and re-suggesting it is refused; a fix
  five members back survives four reports; reporting your own suggestion withdraws it; nothing
  to report / an invalid value / a guest are refused; members read only their own reports and
  cannot read rejections or the queue, write either table, or moderate; the queue, reject and
  restore work for the service role; the 31st report in a day is refused. Applying twice is a
  no-op.

  Rehearsed on production in a rolled-back transaction first: the three replaced bodies matched
  20261210110000; two real members' suggestion showed, three reports took it down
  (`community`) and the map read went back to the OSM name; the list hid it, re-suggesting
  was refused (`value_rejected`), and `restore` brought it back. After applying: every object,
  policy, trigger and grant checked, the three bodies carry the rejection check, the ledger
  records it, and over `/rest/v1` a guest gets 200 from the map read and `venue_overrides` and
  42501 from `venue_edit_reports`, `venue_edit_rejections`, the queue, `report_venue_edit` and
  `moderate_venue_edit`.

- **`20261211100000_map_note_lifetimes.sql` — ✅ APPLIED 2026-12-11.**
  A note's author picks how long it stays up — 3, 24 (default) or 72 hours — and can end it
  early or keep it up longer within 72 hours of posting. Adds `map_notes.expires_at`
  (backfilled `created_at + 72h`, so nothing live changes; CHECK `<= created_at +
  map_note_lifetime()`), `venue_id` (kept by `create_map_note` only if that
  `osm_sports_venues` row is within 250 m) and `keep_in_history` (default true, for the
  venue history that follows). `create_map_note` gains `p_lifetime_hours`, `p_venue_id`,
  `p_keep_in_history` (defaulted, so old calls resolve; dropped and re-granted). New:
  `set_map_note_expiry` and `set_map_note_history` (author only), `get_my_past_notes` (ended
  notes you wrote or replied to), `map_note_has_replied` (SECURITY DEFINER, so the read policy
  can ask without recursing). The `map_notes` read policy now also lets the author and
  repliers read ended notes; so every list — `get_notes_nearby`, `get_unified_feed`,
  `get_live_nearby`, `get_my_note_inbox`, `get_my_unread_counts` — filters `expires_at >
  now()` itself, and `get_note_by_id` returns an ended note only to them (live-only for
  guests). The three insert policies (comments, likes, comment likes) and
  `map_note_visible_to` stay live-only. `get_notes_nearby`, `get_note_by_id`, both guest
  wrappers and `get_my_note_inbox` gain `expires_at` / `venue_id` / `keep_in_history` and are
  dropped, recreated and re-granted as before. Direct INSERT/UPDATE on `map_notes` is narrowed
  to the text columns for `authenticated` (and revoked for `anon`).

  Rehearsed on production in a rolled-back transaction (44/44 probes): a 5-argument call
  still creates a note (24 h); 3 h is honoured and 5 h refused; a venue id is kept at the
  venue and dropped 250 m+ away; existing notes got `created_at + 72h`; guest and member maps,
  feed, live list and inbox show live notes only; the author and a replier open an ended note
  and read its thread, a stranger and a guest cannot; replies, direct comment inserts, likes
  and comment likes on it are refused; both archives list it, the stranger's doesn't; only
  the author ends, extends (capped at 72 h after posting) or opts a note out of history;
  direct edits of `expires_at` / `created_at` and inserts with an end are refused, the 72 h
  CHECK holds for service_role; grants are as listed; one `create_map_note` remains.
  After applying: columns, CHECK, functions and grants as above, the ledger records it, the
  one existing note got `created_at + 72h` (ended), and over `/rest/v1` a guest gets 200 from
  `get_guest_notes_nearby` and 42501 from `get_my_past_notes` and `set_map_note_expiry`.

- **`20261211110000_venue_note_history.sql` — ✅ APPLIED 2026-12-11.**
  A venue keeps its recent notes. Once a note ends, if it was public, posted at a venue
  (`venue_id`) and its author left `keep_in_history` on (the composer's default, stated
  before posting), it stays readable — read-only — in that venue's "Earlier at" list for
  `map_note_history_window()` (30 days). `map_note_in_place_history(expires_at, visibility,
  venue_id, keep)` is the one test; `get_venue_note_history` (members, names the author) and
  `get_guest_venue_note_history` (guests, names no one) list them, SECURITY DEFINER, newest
  ending first, max 50. The `map_notes` read policy, `get_note_by_id` and
  `get_guest_note_by_id` also allow a history note, so it opens and its replies can be read
  under the existing comment policies; replies, likes and comment likes stay live-only.
  Partial index `map_notes_venue_history_idx`. Return shapes unchanged.

  Rehearsed on production in a rolled-back transaction (26/26 probes, with three distinct
  real accounts): of seven notes, only the public, kept, venue note that ended 2 days ago is
  in the guest and member lists (no author for guests; reply/like counts right); guests and
  a stranger open it and read its replies; opted-out, Friends, dropped-pin and 40-day-old
  notes stay closed, the author still has the opted-out one; history notes aren't on the map
  or in the feed; replies, direct inserts and likes on it are refused; when the author takes
  it out of history it leaves the list and strangers lose it, the replier keeps it; grants
  as listed.
  After applying: functions, grants, the policy and the index as above, the ledger records
  it, and over `/rest/v1` a guest gets 200 from `get_guest_venue_note_history` and 42501 from
  `get_venue_note_history`.

- **`20261211120000_venues_near_uncapped.sql` — ✅ APPLIED 2026-12-11.** Additive: a new function and an index, nothing dropped or changed.
  `get_venues_near(p_lat, p_lng, p_radius_km, p_min_radius_km default 0, p_limit default
  20000)` returns every venue in a true circle (or the ring above `p_min_radius_km`) as ONE
  json document — `{total, radius_km, min_radius_km, columns, rows}`, row tuples, osm_type/osm_id
  left to `id` — so PostgREST's `max_rows = 1000` does not apply. Same access rules,
  `venue_overrides` and equirectangular distance as `get_venues_in_bbox`; its own ceiling is
  20,000 (`total` counts before it). Granted to `anon, authenticated`; exposes no identity.
  Also `osm_sports_venues_listable_lat_lng_idx`: `(lat, lng)` over only the rows that pass both
  access rules (half the table is unnamed backyard pools), which both venue reads use.
  `get_venues_in_bbox` is untouched, so the deployed client keeps working; the new client
  falls back to it if this file is missing.

  Rehearsed on production in a rolled-back transaction, as `anon`: Grapevine 25 km 3,959
  venues in 31 ms (305 KB before gzip), Houston 4,645 in 37 ms, LA Westside 7,794 in 62 ms; the
  Grapevine 25–50 km ring 5,768, which with the 25 km circle makes exactly the 9,727 of the
  50 km circle; an empty area returns `total: 0` and `rows: []`. Before the index the LA scan
  alone took 175–500 ms (20,514 of 29,768 rows filtered out one by one); with it, 4–10 ms.
  After applying: the function, its grants (`anon`, `authenticated` EXECUTE only), the index
  (valid) and the ledger row are in place; `get_venues_in_bbox` still answers (4,736 rows for
  Grapevine's 25 km box); over `/rest/v1/rpc/get_venues_near` a guest gets 200 with all 3,959
  Grapevine venues in one response (76 KB gzipped) and all 7,794 for LA Westside.

- **`20261213100000_feed_saves.sql` — ✅ APPLIED 2026-12-13** (after Tahsin's explicit OK). Additive:
  a table, two policies, three functions. `feed_saves (user_id, item_kind in ('media','game'),
  item_id text, created_at)` — the photos/reels and games a member saved from the feed; RLS: read
  and write own rows only, `anon` revoked. `toggle_feed_save(p_kind, p_id)` (security invoker:
  only an item the caller can see can be saved; notes and statuses refused) and
  `get_my_saved_feed(p_before, p_limit)` (inner-joins under the caller's RLS, so a deleted or
  now-private item drops out). Execute: `authenticated`, `service_role`. Apply **before** the next.
  Rehearsed on Homebrew Postgres 18 over `schema.sql`: save/unsave, saved_by_me, the saved list,
  an invisible post and a note refused, another member reads none of the saves.
  Dry-run on production in a rolled-back transaction, then applied and ledgered. After applying:
  table with RLS on, both policies, both functions security invoker; `authenticated` may
  execute, `anon` may not (and cannot read the table); over `/rest/v1` a guest gets 401/42501.

- **`20261213110000_get_feed_page.sql` — ✅ APPLIED 2026-12-13** (after Tahsin's explicit OK).
  Additive: one function. `get_feed_page(p_lat, p_lng, p_scope, p_before, p_before_id, p_limit)`
  — notes, games, statuses and photos/reels, newest first, keyset-paged on `(created_at, id)`,
  with author name/avatar, like/comment counts, liked_by_me, saved_by_me, a note's expires_at, and
  `get_unified_feed`'s `game` jsonb. Scopes: `for_you`, `following` (accepted follows, decided
  server-side), `notes` (live notes within 25 km). Security invoker: visibility is each table's
  RLS; the game rules (not completed/cancelled, not ended, untimed 3 days, gender gate) are
  copied from `get_unified_feed`. Execute: `authenticated`, `service_role`. `get_unified_feed`
  stays for older clients, and the new client falls back to it while this file is missing.
  Rehearsed on Homebrew Postgres 18 over `schema.sql` with seeded private/friends/expired/far
  rows: non-media rows identical to `get_unified_feed`; media identical to what RLS shows;
  paging two at a time reproduces the full order with no repeats; following = accepted only;
  notes = live within 25 km; counts and authors right; `anon` refused.
  Dry-run on production in a rolled-back transaction as a signed-in stand-in with no follows
  (Hoboken and Grapevine): it runs under RLS, paging 10 at a time equals one 50-row call, and
  its non-media rows equal `get_unified_feed`'s for the same window (both were nearly empty that
  day: no live public notes, games or statuses); first page 80–370 ms. Applied and ledgered.
  After applying: one overload, security invoker, `authenticated` execute only,
  `get_unified_feed` unchanged; over `/rest/v1` a guest gets 401/42501.

- **`20261214090000_follows_accepted_only.sql` — ✅ APPLIED 2026-12-14** (after Tahsin's explicit OK).
  **Follows.** Every "are these two connected?" check except `is_squad` read `user_follows`
  without `status`. So a follow request nobody had approved already opened:
  - friends-only map notes (the read policy and `map_note_visible_to`)
  - friends-only games, seen and joinable (`is_eligible_to_join_game`, which the games read policy
    uses)
  - a close-friends player's live location (`get_profiles_nearby`)
  - DMs (`can_dm`)

  And approval could be skipped. The insert policy checked only `follower_id`, and `status`
  defaults to `'accepted'`, so a member could insert an accepted follow of a private player
  directly. The app's own legacy import did exactly that at every sign-in; it is removed in the
  same PR. Now all five checks require `status = 'accepted'`, and every write on `user_follows`
  except unfollowing your own is revoked, so a follow is made only by `request_follow` (security
  definer). `request_follow` also returns the stored relationship.

  **Replies.** A reply keeps a note readable after it ends: a public note always, a friends-only
  note only while the two are friends, a private note never (its author excepted).

  **DMs, checked where they are written.**
  - `get_or_create_dm_thread` refuses a *new* thread without `can_dm`; an existing thread is still
    returned, so history stays readable.
  - Every new message needs `dm_thread_allows_send` (security definer, since a member can't see the
    other member's row).
  - The policy that let a member add themselves to any thread is dropped.
  - A DM thread must be just its two people: a thread someone joined uninvited takes no new
    messages, and the pair gets a fresh thread.
  - Threads and memberships lose every direct write, and messages lose update, delete and truncate.

  **Games listed by place.** `get_games_nearby` (the map and Nearby), `get_suggested_games` (the
  feed's shelf and rail) and `check_nearby_similar_games` (the create sheet) are security definer,
  and returned games of every visibility; the client only hid them. Each now returns what the games
  read policy would: public, your own, ones you're in, or ones you're eligible for.

  Policies change with `alter policy`, so reads are never without one. Ship the client first or
  with it; either order is safe.

  **Before applying, decide two things the schema can't settle** (read-only audits; nothing
  records who approved a follow):
  ```sql
  -- Accepted follows of players who are private now: approved, public when followed, or bypassed?
  select f.follower_id, f.followed_id, f.created_at
    from public.user_follows f join public.profiles p on p.id = f.followed_id
   where f.status = 'accepted' and coalesce((p.athlete_profile->>'is_private')::boolean, false);
  -- Seats in friends-only games still to be played, backed by neither an accepted follow nor an
  -- approved invite (taken through a request).
  select g.id, g.title, gp.user_id
    from public.games g join public.game_participants gp on gp.game_id = g.id
   where g.visibility = 'friends_only' and gp.user_id <> g.created_by
     and g.status not in ('completed', 'cancelled') and (g.ends_at is null or g.ends_at > now())
     and not exists (select 1 from public.user_follows f where f.status = 'accepted'
           and ((f.follower_id = gp.user_id and f.followed_id = g.created_by)
             or (f.follower_id = g.created_by and f.followed_id = gp.user_id)))
     and not exists (select 1 from public.game_chat_invites i where i.game_id = g.id
           and i.invitee_user_id = gp.user_id and i.status = 'approved');
  ```
  ```sql
  -- DM threads with more than two members: someone added themselves (the old policy allowed it).
  -- The originals were inserted with the thread, so their joined_at equals the thread's created_at.
  select m.thread_id, m.user_id, m.joined_at, (m.joined_at = t.created_at) as original
    from public.dm_thread_members m join public.dm_threads t on t.id = m.thread_id
   where m.thread_id in (select thread_id from public.dm_thread_members group by thread_id having count(*) > 2)
   order by m.thread_id, m.joined_at;
  ```
  The options for the first are: keep the follows, set them back to `pending` for the private
  player to re-approve, or ask each player. For the second: keep the seats or remove them. For
  the third: no new messages reach those threads after the migration. Removing the extra members
  also ends their read of the history.

  **Rehearsed** on Homebrew Postgres 18 (the `fun` copy).
  - Before: with only a pending request, Alex read Dee's friends-only note and game, could join it,
    and could DM her.
  - After: none of those until Dee accepts, then all of them. An accepted follow (Bea) is
    unchanged.
  - Writes: a direct follow insert, a self-accepting update and truncates are refused. Unfollow
    works, a public follow is accepted at once, and a repeat request after approval returns
    "accepted".
  - Replies: a reply under a pending request grants no read, and an ended public note stays
    readable to its replier.
  - DMs: no new thread without a relationship or on a pending request. An old thread keeps its
    history and refuses new messages until Dee accepts, then sends again. Nobody can join another
    thread, and messages can't be edited or truncated. A thread with an uninvited third member takes
    no new messages, and the pair gets a fresh two-person thread.
  - Not run: `get_profiles_nearby` needs PostGIS, so it was checked by its body only.

  **On production, 2026-12-14.** A dry run in a rolled-back transaction, as a signed-in stand-in,
  applied cleanly. The map's game lists returned the same counts before and after (none open in
  the sampled areas that day), and a direct follow insert and a truncate were refused. The audits
  found 0 pending follows, 0 live friends-only notes, 0 friends-only seats without a basis and 0
  DM threads with a third member, plus **2 accepted follows of players who are now private**.
  On Tahsin's decision those 2 were set back to `pending` for the players to re-approve; none
  remain. Then applied and ledgered.

  After applying: `user_follows` keeps "read public" and "delete own", with `authenticated`
  holding select/delete only. The note policy and the five functions require an accepted follow,
  and `request_follow` returns the stored status. `dm_thread_allows_send` is executable by
  `authenticated` only, the message insert policy uses it, and the self-add policy is gone. The
  three game lists check eligibility and kept their execute grants. Over `/rest/v1` a guest gets
  401/42501 from the new functions and from a direct follow insert, while
  `get_guest_games_nearby` still answers 200.

- **`20261214100000_feed_saves_hardening.sql` — ✅ APPLIED 2026-12-14** (after Tahsin's explicit OK).
  From CodeRabbit's review of #49. (1) Grants: Supabase's default privileges had left
  `authenticated` with update, truncate, references, trigger and maintain on `feed_saves`, and the
  `for all` write policy let a member repoint a save at any id; now select/insert/delete only, and
  the policy is split into insert own / delete own. (2) A `before insert` trigger
  (`feed_saves_check_visible`, security invoker) refuses a save of a post or game the inserting
  member can't see — direct inserts included, not only the RPCs. (3) `set_feed_save(p_kind, p_id,
  p_saved)`: the state asked for, idempotent, so "Remove from saved" can't save it again on a retry.
  (4) `get_my_saved_feed` is dropped and made again with `duration_minutes` (a new column changes
  the return type). The client works before and after: it falls back to `toggle_feed_save` while
  `set_feed_save` is missing and shows a game's start alone without a duration.
  Rehearsed on Homebrew Postgres 18 (the `fun` copy used for the two files above): set true/false
  twice each leaves one/zero rows; an invisible post refused by direct insert and by the RPC; a
  visible one inserts; update and truncate refused; the toggle still works; the read carries
  `duration_minutes`; `anon` can neither call it nor read the table.
  Dry-run on production in a rolled-back transaction, as a signed-in stand-in with no rows: the
  Saved read answers; saving an unknown game and inserting an unknown post are both refused
  (`not_found`); update and truncate refused. Production held 0 saves. Applied and ledgered.
  After applying: `authenticated` has select/insert/delete only and `anon` nothing; policies read
  own / insert own / delete own; the trigger is in place; `set_feed_save` and `get_my_saved_feed`
  (one overload, with `duration_minutes`) are executable by `authenticated` only; over `/rest/v1`
  a guest gets 401/42501 from both.

## Resolved 2026-09-28 — anonymous sign-ins were enabled

**Resolved.** Re-checked 2026-09-28: `GET /auth/v1/settings` reports
`anonymous_users: false` (email is the only provider, confirmation required), and the
advisors no longer raise the anonymous-access lint.

Turning the provider off stops only *new* anonymous sign-ins; an existing session keeps
refreshing. 2 of the 4 dormant accounts still held one, so those 2 rows were deleted from
`auth.sessions` on 2026-09-28 (their refresh tokens went with them). Verified after: 0
sessions and 0 unrevoked refresh tokens belong to anonymous users. The 4 accounts, their
profiles, 6 participant rows and 7 expired games were left as they were.

The original finding is kept below for the record.

Not a migration, and not introduced by this work, but it interacts badly with it.

`auth.users` holds 4 anonymous accounts out of 13 (last sign-in 2026-03-25, so they are
dormant test accounts). Anonymous sign-in being **enabled** means anyone holding the
publishable anon key can mint a JWT whose role is `authenticated` — and the entire
guest model draws its line exactly there: `anon` browses, `authenticated` acts. Every
`to authenticated` policy in the schema, old and new, admits such a user.

Supabase's own linter flags this on 42 tables, 36 of which predate today.

The app no longer needs it: guest browsing replaced anonymous sign-in, which is why
the "In Supabase enable: Authentication → Providers → Anonymous" error copy was
removed from Create Game. Recommended: turn the Anonymous provider **off** at
Authentication → Providers. Before doing so, note those 4 accounts host 7 games and
hold 6 participant rows — all expired — so decide whether to reassign or leave them.

## Known gaps

- The SQL Editor snippets in the Supabase dashboard are **historical scratch**, not a
  source of truth. Production is ahead of them. See `SCHEMA_CHANGELOG.md`.
