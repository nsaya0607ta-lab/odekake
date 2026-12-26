import { NextResponse } from "next/server";
import { signThumbOrOriginalPaths } from "@/lib/data/photos";
import { todayInJapan } from "@/lib/date";
import { parseScores, parseSent } from "@/lib/games/batting/friends";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/lib/supabase/server";

type RpcResponse = { data: unknown; error: { code?: string; message: string } | null };
type Rpc = {
  (fn: "record_batting_scores", args: { p_scores: unknown }): Promise<RpcResponse>;
  (fn: "get_friend_batting_scores", args: { p_day: string }): Promise<RpcResponse>;
};

// マイグレーション（20261226140000）がまだのときは、エラーではなく「準備中」として返す
const UNAVAILABLE_CODES = new Set(["42P01", "42883", "PGRST202", "PGRST205"]);
/** データベースの決まり（板の名前）に合わない */
const CHECK_VIOLATION = "23514";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const MAX_SCORES = 10;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** きょうと、日をまたいで遊んだときのために、きのう */
function dayFrom(value: unknown): string | null {
  const today = todayInJapan();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return value === today || value === yesterday ? value : null;
}

/**
 * バッティングセンターのベストを送り、自分とフレンドのベストを受けとる。
 * 打球の計算はブラウザで動くので、ここでは「ありえる点か」だけを確かめる（コインは配らない）。
 * 端末にある記録をまとめて送ってくる。データベースでは、前より良いときだけ書きかわる。
 */
export async function POST(request: Request) {
  const { supabase, user } = await requireUser();

  const limit = checkRateLimit(`batting-friends:${user.id}`, 240, 60 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "すこし時間をおいてからお試しください。" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }

  const body: unknown = await request.json().catch(() => null);
  const day = isRecord(body) ? dayFrom(body.day) : null;
  if (!isRecord(body) || !Array.isArray(body.scores) || body.scores.length > MAX_SCORES) {
    return NextResponse.json({ error: "記録が正しくありません。" }, { status: 400 });
  }
  // 画面を開いたまま、何日かたっている
  if (!day) return NextResponse.json({ error: "日づけが変わりました。画面をひらきなおしてください。" }, { status: 409 });
  const scores = body.scores.map(parseSent);
  if (scores.some((s) => s === null || (s.board.startsWith("20") && s.board !== day))) {
    return NextResponse.json({ error: "記録が正しくありません。" }, { status: 400 });
  }

  const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;
  if (scores.length) {
    let { error } = await rpc("record_batting_scores", { p_scores: scores });
    // 160 のマイグレーション（20261227090000）がまだのデータベース：ほかの打席の記録だけでも送る（160 は、つぎに開いたときに、また送る）
    if (error?.code === CHECK_VIOLATION && scores.some((s) => s!.board === "c160")) {
      const rest = scores.filter((s) => s!.board !== "c160");
      error = rest.length ? (await rpc("record_batting_scores", { p_scores: rest })).error : null;
    }
    if (error) {
      if (error.code && UNAVAILABLE_CODES.has(error.code)) return NextResponse.json({ ready: false }, NO_STORE);
      console.error("Failed to record batting scores", { code: error.code, message: error.message });
      return NextResponse.json({ error: "記録を送れませんでした。" }, { status: 500 });
    }
  }

  const { data, error } = await rpc("get_friend_batting_scores", { p_day: day });
  if (error) {
    if (error.code && UNAVAILABLE_CODES.has(error.code)) return NextResponse.json({ ready: false }, NO_STORE);
    console.error("Failed to load friend batting scores", { code: error.code, message: error.message });
    return NextResponse.json({ error: "フレンドの記録を読めませんでした。" }, { status: 500 });
  }

  const rows = (Array.isArray(data) ? (data as unknown[]) : []).filter(isRecord);
  const pathOf = (r: Record<string, unknown>) => (typeof r.profile_image_url === "string" && r.profile_image_url ? r.profile_image_url : null);
  const avatars = await signThumbOrOriginalPaths(supabase, rows.flatMap((r) => pathOf(r) ?? []));
  return NextResponse.json(
    {
      ready: true,
      day,
      people: rows.flatMap((r) => {
        if (typeof r.user_id !== "string" || typeof r.display_name !== "string") return [];
        const path = pathOf(r);
        return [{ id: r.user_id, name: r.display_name, avatar: path ? (avatars.get(path) ?? null) : null, me: r.is_me === true, scores: parseScores(r.scores, day) }];
      }),
    },
    NO_STORE,
  );
}
