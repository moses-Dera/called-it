-- Tiered scoring: reward closeness, not just exact/result binary.
--
-- Exact score:              50 pts (unchanged)
-- Right result + 1 goal off: 25 pts
-- Right result + 2 goals off: 15 pts
-- Correct result only:      10 pts (unchanged)
-- Correct goal difference:   8 pts
-- One team's goals correct:  3 pts
-- Wrong:                     0 pts
--
-- Multipliers (early bird 2x, banker 2x, streak) still stack on top.

create or replace function public.claim_classic(p_seal_id text, p_player text, p_move text, p_salt text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  s public.seals;
  f public.fixtures;
  h int; a int;
  result_ok boolean;
  exact boolean;
  is_banker boolean;
  apply_banker boolean := false;
  wk timestamptz;
  base int;
  total int;
  zec_amt numeric;
  goal_diff_match boolean;
  goals_off int;
  one_team_correct boolean;
begin
  if uid is null then raise exception 'sign in to claim points'; end if;
  select * into s from public.seals where user_id = uid and id = p_seal_id;
  if not found then raise exception 'seal not found on the server (was it synced before kickoff?)'; end if;
  if s.game <> 'classic' then raise exception 'only Classic Call seals can be claimed'; end if;

  perform pg_advisory_xact_lock(hashtext('claim:' || uid::text || ':' || s.round));

  if encode(digest(convert_to('calledit:v1|' || p_player || '|' || s.round || '|' || p_move || '|' || p_salt, 'UTF8'), 'sha256'), 'hex') <> s.commitment then
    raise exception 'the revealed move does not match the sealed hash';
  end if;

  select * into f from public.fixtures where id = s.round;
  if not found then raise exception 'unknown fixture'; end if;
  if s.received_at >= f.kickoff then
    return jsonb_build_object('status', 'late', 'message', 'This seal reached the server after kickoff, so it cannot earn ranked points.');
  end if;
  if f.home_goals is null then
    return jsonb_build_object('status', 'pending', 'message', 'Waiting for the official full-time result.');
  end if;

  h := split_part(split_part(p_move, '|', 1), '-', 1)::int;
  a := split_part(split_part(p_move, '|', 1), '-', 2)::int;
  is_banker := '2X' = any(string_to_array(p_move, '|'));
  wk := date_trunc('week', f.kickoff at time zone 'UTC');

  exact := h = f.home_goals and a = f.away_goals;
  result_ok := sign(h - a) = sign(f.home_goals - f.away_goals);
  goal_diff_match := (h - a) = (f.home_goals - f.away_goals);
  goals_off := abs(h - f.home_goals) + abs(a - f.away_goals);
  one_team_correct := h = f.home_goals or a = f.away_goals;

  -- Tiered base points
  base := case
    when exact then 50
    when result_ok and goals_off = 1 then 25
    when result_ok and goals_off = 2 then 15
    when result_ok then 10
    when goal_diff_match then 8
    when one_team_correct then 3
    else 0
  end;

  -- Early bird: sealed 24h+ before kickoff
  total := base * (case when f.kickoff - s.received_at > interval '24 hours' then 2 else 1 end);

  -- Banker: 2x on first successful call of the week
  if is_banker and total > 0 and not exists (
    select 1 from public.rewards where user_id = uid and banker_week = wk
  ) then
    apply_banker := true;
    total := total * 2;
  end if;

  zec_amt := round(total * public.point_value_zec('classic'), 8);

  perform set_config('calledit.claiming', 'on', true);
  update public.seals set revealed = true where user_id = uid and id = s.id;
  if total > 0 then
    insert into public.rewards (user_id, id, label, points, zec, at, verified, round, banker, banker_week)
    values (uid, 'v_' || s.id, f.home || ' ' || f.home_goals || ' – ' || f.away_goals || ' ' || f.away || ' · Classic Call (verified)' || case when apply_banker then ' ⚡ 2x' else '' end,
            total, zec_amt, now(), true, s.round, apply_banker, case when apply_banker then wk else null end)
    on conflict do nothing;
  end if;
  return jsonb_build_object('status', 'scored', 'points', total, 'zec', zec_amt, 'exact', exact, 'result', result_ok, 'banker', apply_banker,
                            'final', f.home_goals || '-' || f.away_goals, 'id', 'v_' || s.id);
end $$;

-- Update live_fixture_calls to show tiered live points during matches
create or replace function public.live_fixture_calls(p_fixture_id text, p_contest_id text default null)
returns table (name text, avatar int, home_goals int, away_goals int, banker boolean, early boolean, live_points int, me boolean)
language sql stable security definer set search_path = public as $$
  with f as (select * from public.fixtures where id = p_fixture_id and kickoff <= now()),
  cur as (
    select id, kickoff,
      coalesce(home_goals, live_home) as gh,
      coalesce(away_goals, live_away) as ga
    from f
  )
  select
    coalesce(nullif(p.name, ''), '@' || p.handle, 'Player'),
    coalesce(p.avatar, 1),
    fp.home_goals,
    fp.away_goals,
    fp.banker,
    (cur.kickoff - fp.received_at) > interval '24 hours',
    case when cur.gh is null or cur.ga is null then 0 else
      (case
        when fp.home_goals = cur.gh and fp.away_goals = cur.ga then 50
        when sign(fp.home_goals - fp.away_goals) = sign(cur.gh - cur.ga) and abs(fp.home_goals - cur.gh) + abs(fp.away_goals - cur.ga) = 1 then 25
        when sign(fp.home_goals - fp.away_goals) = sign(cur.gh - cur.ga) and abs(fp.home_goals - cur.gh) + abs(fp.away_goals - cur.ga) = 2 then 15
        when sign(fp.home_goals - fp.away_goals) = sign(cur.gh - cur.ga) then 10
        when (fp.home_goals - fp.away_goals) = (cur.gh - cur.ga) then 8
        when fp.home_goals = cur.gh or fp.away_goals = cur.ga then 3
        else 0
      end)
      * (case when (cur.kickoff - fp.received_at) > interval '24 hours' then 2 else 1 end)
      * (case when fp.banker then 2 else 1 end)
    end,
    fp.user_id = auth.uid()
  from cur
  join public.fixture_picks fp on fp.fixture_id = cur.id
  left join public.profiles p on p.id = fp.user_id
  where p_contest_id is null
     or exists (select 1 from public.contest_entries ce where ce.contest_id = p_contest_id and ce.user_id = fp.user_id)
  order by 7 desc, fp.received_at;
$$;
