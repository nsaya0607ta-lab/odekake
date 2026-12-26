/** 使うフレブルの絵（着がえた服にもあわせる） */
export const DOG_POSES = ["stand", "sit", "bark", "trot", "walk", "cheer", "wonder", "smile", "wave", "shake"] as const;
export type DogPose = (typeof DOG_POSES)[number];
export type DogPictures = Record<DogPose, string>;
