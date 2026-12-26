import type { ThemeId } from "@/lib/games/batting/cages";

/** 打席カードと、見せるカードの空の色（上から、色と場所%） */
export const SKY_STOPS: Record<ThemeId, readonly (readonly [string, number])[]> = {
  hiru: [["#3b97e6", 0], ["#8fd2f7", 62], ["#dff3fb", 100]],
  yuyake: [["#5a63b6", 0], ["#f08f74", 58], ["#ffd98f", 100]],
  sakura: [["#86aeee", 0], ["#f6c9dc", 62], ["#ffe9ee", 100]],
  matsuri: [["#131b52", 0], ["#44398a", 58], ["#a35f9e", 100]],
  yuki: [["#34457f", 0], ["#8593c6", 58], ["#eedbe4", 100]],
  hoshi: [["#060c2c", 0], ["#15306b", 60], ["#2f7a92", 100]],
  aurora: [["#040a22", 0], ["#0f2d54", 36], ["#23a583", 74], ["#8ff0b4", 100]],
  momiji: [["#2a7bcf", 0], ["#9ed0ee", 46], ["#f3a13c", 72], ["#cf4a2b", 100]],
};

export const SKY = Object.fromEntries(Object.entries(SKY_STOPS).map(([id, stops]) => [id, `linear-gradient(${stops.map(([c, at]) => `${c} ${at}%`).join(", ")})`])) as Record<ThemeId, string>;
