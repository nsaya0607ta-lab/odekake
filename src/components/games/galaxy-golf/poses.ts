/** 銀河で使う犬のポーズ（サーバーのページと、遊ぶ画面の両方から読む） */
export const DOG_POSES = ["sit", "stand-happy", "trot", "walk", "cheer", "wonder", "bark", "smile", "yawn"] as const;
export type DogPose = (typeof DOG_POSES)[number];
