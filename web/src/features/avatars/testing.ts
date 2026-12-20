import type { SessionStatus } from "@oriel/shared";
import { sessionStatus } from "../../testing/events-socket";
import { avatarIdentity, type Character } from "./identity";
import { stepSocial } from "./social";
import { createWorld, stepWorld, syncWorld, type Avatar, type World } from "./world";

/** A session id whose avatar is `character`, found by trying ids in turn. */
export function idFor(character: Character, skip = 0): string {
  let found = 0;
  for (let n = 0; ; n += 1) {
    const id = `session-${n}`;
    if (avatarIdentity(id).character === character && found++ === skip) return id;
  }
}

/** A world 600 px wide whose dice always roll `roll`, holding one avatar per status given. */
export function worldOf(statuses: SessionStatus[], options: { roll?: number; reduced?: boolean } = {}): World {
  const roll = options.roll ?? 0.9;
  const world = createWorld({ width: 600, reduced: options.reduced, random: () => roll });
  syncWorld(world, statuses, 0);
  return world;
}

export function avatar(world: World, id: string): Avatar {
  const found = world.avatars.get(id);
  if (!found) throw new Error(`no avatar for ${id}`);
  return found;
}

/** Runs the world from `from` to `to` ms in 16 ms frames, as the page's loop does. */
export function run(world: World, from: number, to: number): number {
  for (let now = from + 16; now <= to; now += 16) {
    stepWorld(world, now, 16);
    stepSocial(world, now, 16);
  }
  return to;
}

export function status(id: string, extra: Partial<SessionStatus> = {}): SessionStatus {
  return sessionStatus(id, extra);
}
