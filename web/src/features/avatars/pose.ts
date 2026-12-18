import { blockedMark, type MarkName } from "./mood";
import type { CHARACTERS } from "./sprites.generated";
import { hopHeight, type Avatar } from "./world";

export type FrameName = keyof (typeof CHARACTERS)["walker"];

export interface Pose {
  frame: FrameName;
  mark: MarkName | null;
  x: number;
  /** Its feet above the floor, a hop included. */
  alt: number;
  facing: 1 | -1;
}

const MOVES: readonly FrameName[] = ["move1", "move2", "move3", "move4"];
const THINKING: readonly MarkName[] = ["think1", "think2", "think3"];
const HOPPER_STRIDE_MS = 400;
const HOPPER_STRIDE_HEIGHT = 8;

function cycle<T>(items: readonly T[], now: number, everyMs: number): T {
  return items[Math.floor(now / everyMs) % items.length] as T;
}

/** A hopper's stride as it moves: crouch, stretch, fall, land, and its height above the floor. */
function stride(now: number): { frame: FrameName; lift: number } {
  const t = (now % HOPPER_STRIDE_MS) / HOPPER_STRIDE_MS;
  const frame = t < 0.15 ? "move1" : t < 0.5 ? "move2" : t < 0.85 ? "move3" : "move4";
  const lift = t < 0.15 || t >= 0.85 ? 0 : HOPPER_STRIDE_HEIGHT * Math.sin((Math.PI * (t - 0.15)) / 0.7);
  return { frame, lift };
}

function frameOf(avatar: Avatar, now: number, reduced: boolean): { frame: FrameName; lift: number } {
  const { activity, character, mood } = avatar;
  const clock = now + avatar.phase;
  if (activity.kind === "held") return { frame: reduced ? "held1" : cycle(["held1", "held2"], clock, 250), lift: 0 };
  if (activity.kind === "fall") return { frame: character === "flyer" ? cycle(MOVES, clock, 100) : "held1", lift: 0 };
  if (activity.kind === "land" || mood === "error") return { frame: "land", lift: 0 };
  if (mood === "sleep") return { frame: "idle2", lift: 0 };
  if (reduced) return { frame: "idle", lift: 0 };
  const hop = hopHeight(avatar, now);
  if (hop > 0) return { frame: hop < 4 && now - (avatar.hop?.start ?? now) > 200 ? "land" : "move2", lift: hop };
  if (activity.kind === "walk") {
    if (character === "hopper") return stride(clock);
    return { frame: cycle(MOVES, clock, character === "flyer" ? 100 : 140), lift: 0 };
  }
  if (character === "flyer" && avatar.alt >= 1 && activity.kind !== "ride")
    return { frame: cycle(MOVES, clock, 100), lift: 0 };
  return { frame: "idle", lift: 0 };
}

function markOf(avatar: Avatar, now: number, reduced: boolean): MarkName | null {
  if (avatar.activity.kind === "meet") return "heart";
  switch (avatar.mood) {
    case "blocked":
      return blockedMark(avatar.status.kind);
    case "error":
      return "error";
    case "done":
      return "check";
    case "work":
      return reduced ? "think3" : cycle(THINKING, now + avatar.phase, 450);
    case "sleep":
      return reduced ? "sleep1" : cycle(["sleep1", "sleep2"], now + avatar.phase, 800);
    case "wander":
      return null;
  }
}

/** What to draw for an avatar at the world's time `now`. */
export function poseOf(avatar: Avatar, now: number, reduced: boolean): Pose {
  const { frame, lift } = frameOf(avatar, now, reduced);
  return { frame, mark: markOf(avatar, now, reduced), x: avatar.x, alt: avatar.alt + lift, facing: avatar.facing };
}
