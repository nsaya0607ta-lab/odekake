import type { Metadata } from "next";
import { GalaxyGolfGame } from "@/components/games/galaxy-golf/galaxy-golf-game";
import { DOG_POSES, type DogPose } from "@/components/games/galaxy-golf/poses";
import { getCurrentDogSkin } from "@/lib/data/dog-skin";
import { todayInJapan } from "@/lib/date";
import { getFrenchieSrc } from "@/lib/dog-skins";
import { requireUser } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "まんまる銀河ゴルフ | おでかけ記録",
  description: "みかん・すいか・だいふくの星がならぶ銀河で、重力で曲がる球をフレブルのまつ「いぬの星」まで飛ばすゲーム。1打で金平糖をぜんぶ集める「一筆書き」をめざそう。",
};
export const dynamic = "force-dynamic";

export default async function GalaxyGolfPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const { supabase, user } = await requireUser();
  const [{ c }, skin] = await Promise.all([searchParams, getCurrentDogSkin(supabase, user.id)]);
  const dogs = Object.fromEntries(DOG_POSES.map((pose) => [pose, getFrenchieSrc(skin, pose)])) as Record<DogPose, string>;
  return <GalaxyGolfGame userId={user.id} today={todayInJapan()} dogs={dogs} challengeCode={typeof c === "string" ? c.slice(0, 100) : null} />;
}
