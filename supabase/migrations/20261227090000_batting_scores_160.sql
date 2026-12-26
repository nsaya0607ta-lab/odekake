-- =============================================================
-- わんこバッティングセンター：160km/h の打席（オーロラ打席）の記録も、フレンドとくらべられるようにする
-- =============================================================
-- ・20261226140000_batting_scores.sql のあとに流す。変わるのは、受けとる板（board）の名前に c160 が入ることだけ。
-- ・まえの記録は、そのまま残る。何度流しても同じ。
-- ・アプリ側の src/lib/games/batting/friends.ts（CAGES）と同じにする。
begin;

alter table public.batting_scores drop constraint if exists batting_scores_board_format;
alter table public.batting_scores add constraint batting_scores_board_format check (
  board in ('c70', 'c90', 'c110', 'c130', 'c150', 'c160', 'cany', 'derby') or board ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
);

commit;
