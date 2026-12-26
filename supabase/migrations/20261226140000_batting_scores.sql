-- =============================================================
-- わんこバッティングセンター（ミニゲーム08）のベストを、フレンドとくらべる
-- =============================================================
-- ・1人・1つの板（board）に1行だけ。前より良いときだけ、書きかわる（何度送っても同じ）。
--   board は、打席の id（c70・c90・c110・c130・c150・cany）・ホームランダービー（derby）・
--   きょうの20球の日付（2026-12-26 など）。アプリ側の src/lib/games/batting/friends.ts と同じにする。
-- ・score は点（ダービーは、ホームランの本数）。homers はホームランの数、far はいちばん遠い飛距離（m）。
-- ・直接読めるのは自分の行だけ。フレンドのぶんは get_friend_batting_scores からだけ見せる（自分とフレンドだけ）。
-- ・コインは配らない（スコアは、くらべるためだけのもの）。
begin;

create table if not exists public.batting_scores (
  user_id uuid not null references auth.users(id) on delete cascade,
  board text not null,
  score integer not null,
  homers integer not null default 0,
  far numeric(4, 1) not null default 0,
  -- いまのスコアを出したとき
  played_at timestamptz not null default now(),
  primary key (user_id, board),
  constraint batting_scores_board_format check (
    board in ('c70', 'c90', 'c110', 'c130', 'c150', 'cany', 'derby') or board ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
  ),
  constraint batting_scores_homers_range check (homers between 0 and case when board = 'derby' then 2000 else 20 end),
  constraint batting_scores_far_range check (far between 0 and 250)
);

-- 点の上限（あとで変えても、もう一度流せば新しくなるように、表とは別に書く）
alter table public.batting_scores drop constraint if exists batting_scores_score_range;
alter table public.batting_scores add constraint batting_scores_score_range check (
  score > 0 and case when board = 'derby' then score <= 2000 else score <= 1000000 and score % 10 = 0 end
);

alter table public.batting_scores enable row level security;

drop policy if exists batting_scores_select_own on public.batting_scores;
create policy batting_scores_select_own on public.batting_scores
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 書くのは、下の関数からだけ
revoke all on public.batting_scores from public, anon, authenticated;
grant select on public.batting_scores to authenticated;

-- -------------------------------------------------------------
-- ベストを送る
-- -------------------------------------------------------------
-- p_scores は [{"board":"c90","score":114560,"homers":15,"far":131.2}, …]（10こまで）。良くなった板の数を返す。
create or replace function public.record_batting_scores(p_scores jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date := (timezone('Asia/Tokyo', now()))::date;
  v_changed integer;
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'AUTH_REQUIRED';
  end if;
  if p_scores is null or jsonb_typeof(p_scores) <> 'array' or jsonb_array_length(p_scores) > 10 then
    raise exception using errcode = 'P0001', message = 'INVALID_SCORES';
  end if;

  -- きょうの20球は、きょうのぶんだけ（日をまたいで遊んだときのために、きのうまで）
  if exists (
    select 1
      from jsonb_to_recordset(p_scores) as x(board text)
     where x.board ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
       and x.board not in (v_today::text, (v_today - 1)::text)
  ) then
    raise exception using errcode = 'P0001', message = 'INVALID_DAY';
  end if;

  insert into public.batting_scores as b (user_id, board, score, homers, far)
  select v_user_id, x.board, max(x.score), max(coalesce(x.homers, 0)), max(coalesce(x.far, 0))
    from jsonb_to_recordset(p_scores) as x(board text, score integer, homers integer, far numeric)
   group by x.board
  on conflict (user_id, board) do update
    set score = greatest(b.score, excluded.score),
        homers = greatest(b.homers, excluded.homers),
        far = greatest(b.far, excluded.far),
        played_at = case when excluded.score > b.score then now() else b.played_at end
  where excluded.score > b.score or excluded.homers > b.homers or excluded.far > b.far;

  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

revoke all on function public.record_batting_scores(jsonb) from public, anon;
grant execute on function public.record_batting_scores(jsonb) to authenticated;

comment on function public.record_batting_scores(jsonb) is
  'バッティングセンターのベストを送る。前より良いときだけ書きかわる。コインは配らない。';

-- -------------------------------------------------------------
-- 自分とフレンドのベスト
-- -------------------------------------------------------------
-- 1人1行。scores は {"c90":{"score":…,"homers":…,"far":…,"at":…}, …}。きょうの20球は、p_day のぶんだけ。
-- 記録がまだないフレンドは、出てこない（自分は、いつも出る）。
create or replace function public.get_friend_batting_scores(p_day date)
returns table (
  user_id uuid,
  display_name text,
  profile_image_url text,
  is_me boolean,
  scores jsonb
)
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'AUTH_REQUIRED';
  end if;

  return query
  with candidate_users as (
    select v_user_id as candidate_user_id
    union
    select f.friend_user_id
      from public.friendships f
     where f.user_id = v_user_id
  ),
  books as (
    select
      cu.candidate_user_id,
      jsonb_object_agg(s.board, jsonb_build_object('score', s.score, 'homers', s.homers, 'far', s.far, 'at', s.played_at))
        filter (where s.board is not null) as book
    from candidate_users cu
    left join public.batting_scores s
      on s.user_id = cu.candidate_user_id
     and (s.board !~ '^20' or s.board = p_day::text)
    group by cu.candidate_user_id
  )
  select
    k.candidate_user_id,
    coalesce(nullif(btrim(p.display_name), ''), 'ゲスト'),
    p.profile_image_url,
    k.candidate_user_id = v_user_id,
    coalesce(k.book, '{}'::jsonb)
  from books k
  left join public.profiles p on p.user_id = k.candidate_user_id
  where k.book is not null or k.candidate_user_id = v_user_id
  order by k.candidate_user_id;
end;
$$;

revoke all on function public.get_friend_batting_scores(date) from public, anon;
grant execute on function public.get_friend_batting_scores(date) to authenticated;

comment on function public.get_friend_batting_scores(date) is
  '認証ユーザー本人とフレンドだけの、バッティングセンターのベスト。1人1行で、きょうの20球は p_day のぶんだけ。';

commit;

notify pgrst, 'reload schema';
