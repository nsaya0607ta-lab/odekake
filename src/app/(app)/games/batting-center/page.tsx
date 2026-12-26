import type { Metadata } from "next";
import { BattingGame } from "@/components/games/batting/batting-game";
import { DOG_POSES, type DogPictures } from "@/components/games/batting/poses";
import { getCurrentDogSkin } from "@/lib/data/dog-skin";
import { todayInJapan } from "@/lib/date";
import { getFrenchieSrc } from "@/lib/dog-skins";
import { requireUser } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "わんこバッティングセンター | おでかけ記録",
  description: "ピッチングマシンの球を、よく見てカキーン。70km/hから150km/hまでの7つの打席で、大太鼓やつりがね、観覧車の的をねらうバッティングゲーム。ピッチャーになって、どうぶつチームと対戦もできる。",
};
export const dynamic = "force-dynamic";

export default async function BattingCenterPage() {
  const { supabase, user } = await requireUser();
  const skin = await getCurrentDogSkin(supabase, user.id);
  const dogs = Object.fromEntries(DOG_POSES.map((pose) => [pose, getFrenchieSrc(skin, pose)])) as DogPictures;
  return <BattingGame userId={user.id} today={todayInJapan()} dogs={dogs} />;
}
