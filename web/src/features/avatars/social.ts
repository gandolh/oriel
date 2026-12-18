import { clampX, hopHeight, leaveMeeting, type Avatar, type World } from "./world";

/** Two wanderers this close meet. */
const MEET_DISTANCE = 36;
export const MEET_MS = 2500;
/** A pair waits this long after a meeting, or a flyer's look at a walker, before the next. */
export const PAIR_COOLDOWN_MS = 60_000;
/** A flyer this close above an idle walker may land on its head. */
const RIDE_DISTANCE = 40;
export const RIDE_MS = 4000;
const RIDE_CHANCE = 0.5;
/** Where a rider's feet are: on top of the walker's head. */
export const HEAD_HEIGHT = 42;
/** Closer than this on the floor, two avatars push apart. */
export const PERSONAL_SPACE = 34;
const PUSH_SPEED = 30;

function pairKey(a: Avatar, b: Avatar): string {
  return a.id < b.id ? `${a.id}\n${b.id}` : `${b.id}\n${a.id}`;
}

function grounded(avatar: Avatar, now: number): boolean {
  return avatar.alt < 1 && hopHeight(avatar, now) === 0;
}

/** Ids already in a meeting, a ride's rider and its walker alike: an avatar is in one meeting at a time. */
function busy(world: World): Set<string> {
  const ids = new Set<string>();
  for (const avatar of world.avatars.values()) {
    const { activity } = avatar;
    if (activity.kind === "meet") ids.add(avatar.id).add(activity.with);
    if (activity.kind === "ride") ids.add(avatar.id).add(activity.on);
  }
  return ids;
}

function wandering(avatar: Avatar): boolean {
  return avatar.mood === "wander" && (avatar.activity.kind === "walk" || avatar.activity.kind === "pause");
}

function cooled(world: World, a: Avatar, b: Avatar, now: number): boolean {
  return (world.pairs.get(pairKey(a, b)) ?? Number.NEGATIVE_INFINITY) <= now;
}

function meet(world: World, a: Avatar, b: Avatar, now: number): void {
  const until = now + MEET_MS;
  a.activity = { kind: "meet", with: b.id, until };
  b.activity = { kind: "meet", with: a.id, until };
  a.facing = b.x >= a.x ? 1 : -1;
  b.facing = a.x > b.x ? 1 : -1;
  world.pairs.set(pairKey(a, b), until + PAIR_COOLDOWN_MS);
}

function tryRide(world: World, flyer: Avatar, walker: Avatar, now: number): void {
  world.pairs.set(pairKey(flyer, walker), now + RIDE_MS + PAIR_COOLDOWN_MS);
  if (world.random() < RIDE_CHANCE) flyer.activity = { kind: "ride", on: walker.id, until: now + RIDE_MS };
}

/** The flyer and the walker of a pair, when one of each; null otherwise. */
function flyerAndWalker(a: Avatar, b: Avatar): [Avatar, Avatar] | null {
  if (a.character === "flyer" && b.character === "walker") return [a, b];
  if (b.character === "flyer" && a.character === "walker") return [b, a];
  return null;
}

function startMeetings(world: World, now: number): void {
  const taken = busy(world);
  const avatars = [...world.avatars.values()];
  for (const [i, a] of avatars.entries()) {
    for (const b of avatars.slice(i + 1)) {
      if (taken.has(a.id) || taken.has(b.id) || !wandering(a) || !wandering(b) || !cooled(world, a, b, now)) continue;
      const pair = flyerAndWalker(a, b);
      if (grounded(a, now) && grounded(b, now)) {
        if (Math.abs(a.x - b.x) > MEET_DISTANCE) continue;
        meet(world, a, b, now);
      } else if (pair && !grounded(pair[0], now) && grounded(pair[1], now)) {
        if (Math.abs(a.x - b.x) > RIDE_DISTANCE) continue;
        tryRide(world, pair[0], pair[1], now);
      } else continue;
      taken.add(a.id).add(b.id);
    }
  }
}

/** A rider sits on its walker's head and turns with it, until its time is up or the walker stops wandering. */
function carryRiders(world: World, now: number): void {
  for (const rider of world.avatars.values()) {
    const { activity } = rider;
    if (activity.kind !== "ride") continue;
    const walker = world.avatars.get(activity.on);
    if (!walker || now >= activity.until || walker.mood !== "wander" || !wandering(walker)) {
      leaveMeeting(world, rider, now);
      continue;
    }
    rider.x = walker.x;
    rider.alt = walker.alt + HEAD_HEIGHT;
    rider.facing = walker.facing;
  }
}

/** Avatars standing too close on the floor step apart, gently. */
function pushApart(world: World, seconds: number, now: number): void {
  const standing = [...world.avatars.values()].filter(
    (avatar) => avatar.alt < 4 && avatar.activity.kind !== "held" && avatar.activity.kind !== "fall",
  );
  for (const [i, a] of standing.entries()) {
    for (const b of standing.slice(i + 1)) {
      const gap = b.x - a.x;
      if (Math.abs(gap) >= PERSONAL_SPACE || !grounded(a, now) || !grounded(b, now)) continue;
      const away = (gap === 0 ? (a.id < b.id ? 1 : -1) : Math.sign(gap)) * PUSH_SPEED * seconds;
      a.x = clampX(world, a.x - away);
      b.x = clampX(world, b.x + away);
    }
  }
}

/** Meetings, riders and personal space, after `stepWorld` has moved everyone. Nothing under reduced motion. */
export function stepSocial(world: World, now: number, dt: number): void {
  if (world.reduced) return;
  carryRiders(world, now);
  startMeetings(world, now);
  pushApart(world, Math.min(dt, 100) / 1000, now);
}
