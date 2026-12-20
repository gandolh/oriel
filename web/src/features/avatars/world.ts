import type { SessionStatus } from "@oriel/shared";
import { avatarIdentity, type Character, type Tint } from "./identity";
import { moodOf, statusSignature, type Mood } from "./mood";

/** An avatar is drawn 48 px wide and 44 px high: its 24 px frames at 2x, down to the row its feet stand on. */
export const AVATAR_WIDTH = 48;
export const AVATAR_HEIGHT = 44;
const HALF = AVATAR_WIDTH / 2;

const WALK_SPEED = [20, 40] as const;
const WORK_SPEED = [8, 14] as const;
const FLIGHT = [10, 22] as const;
const CLIMB = 40;
const GRAVITY = 1800;
const DRIFT = 240;
const RETURN_SPEED = 80;
const LAND_MS = 250;
const HOP_MS = 450;
const HOP_HEIGHT = 14;
/** Others this close hop once when an avatar becomes done. */
const CHEER_DISTANCE = 160;

type Activity =
  | { kind: "walk"; speed: number; until: number }
  | { kind: "pause"; until: number; landed: boolean }
  | { kind: "meet"; with: string; until: number }
  | { kind: "ride"; on: string; until: number }
  | { kind: "held" }
  | { kind: "fall"; vy: number }
  | { kind: "land"; until: number };

export interface Avatar {
  id: string;
  character: Character;
  tint: Tint;
  status: SessionStatus;
  mood: Mood;
  signature: string;
  /** When the page last saw the session's status change, by the world's clock. */
  changedAt: number;
  /** Its centre, in px from the strip's left end. */
  x: number;
  /** Its feet, in px above the floor. */
  alt: number;
  /** Where a flyer flies, in px above the floor. */
  cruise: number;
  /** 1 faces right, as the art is drawn; -1 is mirrored. */
  facing: 1 | -1;
  activity: Activity;
  hop: { start: number } | null;
  /** Offsets its frame cycles, so avatars don't step in time. */
  phase: number;
}

export interface World {
  avatars: Map<string, Avatar>;
  /** The avatars' ids in the feed's order, for the spots under reduced motion. */
  order: string[];
  /** The strip's width in px. */
  width: number;
  reduced: boolean;
  random: () => number;
  /** When each pair may meet again, by the world's clock. */
  pairs: Map<string, number>;
}

export function createWorld(options: { width: number; reduced?: boolean; random?: () => number }): World {
  return {
    avatars: new Map(),
    order: [],
    width: options.width,
    reduced: options.reduced ?? false,
    random: options.random ?? Math.random,
    pairs: new Map(),
  };
}

function between(world: World, [low, high]: readonly [number, number]): number {
  return low + (high - low) * world.random();
}

function lowest(world: World): number {
  return Math.min(HALF, world.width / 2);
}

function highest(world: World): number {
  return Math.max(world.width - HALF, world.width / 2);
}

/** `x` brought onto the strip, its ends less half an avatar. */
export function clampX(world: World, x: number): number {
  return Math.min(highest(world), Math.max(lowest(world), x));
}

/** The spot an avatar stands on under reduced motion: the strip split evenly between them. */
export function spotX(world: World, id: string): number {
  const index = Math.max(0, world.order.indexOf(id));
  return ((index + 0.5) * world.width) / Math.max(1, world.order.length);
}

/** Blocked, in error and asleep: it stays where it is, on the floor. */
function settled(mood: Mood): boolean {
  return mood === "blocked" || mood === "error" || mood === "sleep";
}

function nextActivity(world: World, avatar: Avatar, now: number): Activity {
  if (settled(avatar.mood)) return { kind: "pause", until: Number.POSITIVE_INFINITY, landed: true };
  if (world.random() < 0.55) {
    if (world.random() < 0.4) avatar.facing = avatar.facing === 1 ? -1 : 1;
    if (avatar.character === "flyer") avatar.cruise = between(world, FLIGHT);
    const speed = between(world, avatar.mood === "work" ? WORK_SPEED : WALK_SPEED);
    return { kind: "walk", speed, until: now + 1500 + 3500 * world.random() };
  }
  const landed = avatar.character !== "flyer" || world.random() < 0.35;
  return { kind: "pause", until: now + 1000 + 3000 * world.random(), landed };
}

/** Starts one hop, unless it is held, falling or reduced motion is on. */
function hop(world: World, avatar: Avatar, now: number): void {
  if (world.reduced || avatar.activity.kind === "held" || avatar.activity.kind === "fall") return;
  avatar.hop = { start: now };
}

export function hopHeight(avatar: Avatar, now: number): number {
  if (!avatar.hop) return 0;
  const t = (now - avatar.hop.start) / HOP_MS;
  return t >= 1 ? 0 : HOP_HEIGHT * Math.sin(Math.PI * t);
}

/** Ends whatever meeting the avatar is in, for it and its partner. */
export function leaveMeeting(world: World, avatar: Avatar, now: number): void {
  for (const other of world.avatars.values()) {
    const { activity } = other;
    const partner =
      other === avatar ||
      (activity.kind === "meet" && activity.with === avatar.id) ||
      (activity.kind === "ride" && activity.on === avatar.id);
    if (partner && (activity.kind === "meet" || activity.kind === "ride"))
      other.activity = nextActivity(world, other, now);
  }
}

function changeMood(world: World, avatar: Avatar, mood: Mood, now: number): void {
  const before = avatar.mood;
  avatar.mood = mood;
  if (avatar.activity.kind === "held" || avatar.activity.kind === "fall") return;
  if (mood === "blocked") avatar.facing = 1;
  if (settled(mood) || settled(before) || mood === "work" || before === "work") {
    leaveMeeting(world, avatar, now);
    avatar.activity = nextActivity(world, avatar, now);
  }
  if (mood === "done" && before !== "done") {
    hop(world, avatar, now);
    for (const other of world.avatars.values()) {
      if (other !== avatar && Math.abs(other.x - avatar.x) <= CHEER_DISTANCE) hop(world, other, now);
    }
  }
}

/** Brings the world in line with the sessions that have an avatar: adds, updates and removes them. */
export function syncWorld(world: World, sessions: readonly SessionStatus[], now: number): void {
  const listed = new Set<string>();
  for (const status of sessions) {
    listed.add(status.id);
    const known = world.avatars.get(status.id);
    if (known) {
      known.status = status;
      const signature = statusSignature(status);
      if (signature !== known.signature) {
        known.signature = signature;
        known.changedAt = now;
      }
      const mood = moodOf(status, now - known.changedAt);
      if (mood !== known.mood) changeMood(world, known, mood, now);
      continue;
    }
    const avatar: Avatar = {
      id: status.id,
      ...avatarIdentity(status.id),
      status,
      mood: moodOf(status, 0),
      signature: statusSignature(status),
      changedAt: now,
      x: clampX(world, world.random() * world.width),
      alt: 0,
      cruise: between(world, FLIGHT),
      facing: world.random() < 0.5 ? 1 : -1,
      activity: { kind: "pause", until: now + 1500 * world.random(), landed: true },
      hop: null,
      phase: Math.floor(world.random() * 1000),
    };
    if (avatar.mood === "blocked") avatar.facing = 1;
    if (settled(avatar.mood)) avatar.activity = nextActivity(world, avatar, now);
    world.avatars.set(avatar.id, avatar);
  }
  for (const id of world.avatars.keys()) {
    if (!listed.has(id)) {
      const avatar = world.avatars.get(id);
      if (avatar) leaveMeeting(world, avatar, now);
      world.avatars.delete(id);
    }
  }
  world.order = sessions.map((session) => session.id);
}

/** Reduced motion turned on or off; off, every avatar not held picks something to do again. */
export function setReduced(world: World, reduced: boolean, now: number): void {
  if (world.reduced === reduced) return;
  world.reduced = reduced;
  if (reduced) return;
  for (const avatar of world.avatars.values()) {
    if (avatar.activity.kind !== "held") avatar.activity = nextActivity(world, avatar, now);
  }
}

/** The strip changed width: avatars past its ends step back onto it. */
export function resizeWorld(world: World, width: number): void {
  world.width = width;
  for (const avatar of world.avatars.values()) {
    if (avatar.activity.kind !== "held") avatar.x = clampX(world, avatar.x);
  }
}

/** Picks an avatar up: it leaves any meeting and follows `holdAt` until it's released. */
export function grab(world: World, id: string, now: number): void {
  const avatar = world.avatars.get(id);
  if (!avatar) return;
  leaveMeeting(world, avatar, now);
  avatar.activity = { kind: "held" };
  avatar.hop = null;
}

/** Where a held avatar is: its centre `x` and its feet `alt`, in the strip's coordinates, anywhere on the page. */
export function holdAt(world: World, id: string, x: number, alt: number): void {
  const avatar = world.avatars.get(id);
  if (avatar?.activity.kind !== "held") return;
  avatar.x = x;
  avatar.alt = alt;
}

/** Lets go: walkers and hoppers fall back to the floor and land, flyers fly back. Under reduced motion, back to its spot. */
export function release(world: World, id: string, now: number): void {
  const avatar = world.avatars.get(id);
  if (avatar?.activity.kind !== "held") return;
  if (world.reduced) {
    avatar.x = spotX(world, id);
    avatar.alt = 0;
    avatar.activity = nextActivity(world, avatar, now);
    return;
  }
  avatar.activity = { kind: "fall", vy: 0 };
}

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** Where a flyer's feet want to be for what it's doing now. */
function flightTarget(avatar: Avatar): number {
  if (avatar.character !== "flyer" || settled(avatar.mood)) return 0;
  const { activity } = avatar;
  if (activity.kind === "pause" && activity.landed) return 0;
  if (activity.kind === "meet" || activity.kind === "land") return 0;
  return avatar.cruise;
}

function fall(world: World, avatar: Avatar, vy: number, seconds: number, now: number): void {
  const x = clampX(world, avatar.x);
  avatar.x = approach(avatar.x, x, DRIFT * seconds);
  if (avatar.character === "flyer") {
    const target = settled(avatar.mood) ? 0 : avatar.cruise;
    avatar.alt = approach(avatar.alt, target, 4 * CLIMB * seconds);
    if (avatar.x === x && avatar.alt === target) avatar.activity = nextActivity(world, avatar, now);
    return;
  }
  if (avatar.alt < 0) {
    avatar.alt = Math.min(0, avatar.alt + DRIFT * seconds);
    if (avatar.alt === 0) avatar.activity = { kind: "land", until: now + LAND_MS };
    return;
  }
  const speed = vy + GRAVITY * seconds;
  avatar.alt -= speed * seconds;
  avatar.activity = { kind: "fall", vy: speed };
  if (avatar.alt <= 0) {
    avatar.alt = 0;
    avatar.activity = { kind: "land", until: now + LAND_MS };
  }
}

/** Off the strip's ends, after a drop: walks back onto it, briskly, instead of standing in the air beside it. */
function walkBack(world: World, avatar: Avatar, now: number): void {
  const target = clampX(world, avatar.x);
  const distance = Math.abs(target - avatar.x);
  if (distance < 0.5) return;
  avatar.facing = target > avatar.x ? 1 : -1;
  avatar.activity = { kind: "walk", speed: RETURN_SPEED, until: now + (distance / RETURN_SPEED) * 1000 + 100 };
}

function move(world: World, avatar: Avatar, seconds: number, now: number): void {
  const { activity } = avatar;
  if (activity.kind === "held") return;
  if (activity.kind === "fall") return fall(world, avatar, activity.vy, seconds, now);
  if (activity.kind === "ride") return;
  if (avatar.hop && now - avatar.hop.start >= HOP_MS) avatar.hop = null;
  if ((activity.kind === "pause" || activity.kind === "land" || activity.kind === "meet") && now >= activity.until) {
    avatar.activity = nextActivity(world, avatar, now);
  } else if (activity.kind === "walk") {
    if (now >= activity.until) avatar.activity = nextActivity(world, avatar, now);
    else {
      const onStrip = avatar.x >= lowest(world) && avatar.x <= highest(world);
      avatar.x += avatar.facing * activity.speed * seconds;
      if (avatar.x <= lowest(world)) avatar.facing = 1;
      if (avatar.x >= highest(world)) avatar.facing = -1;
      if (onStrip) avatar.x = clampX(world, avatar.x);
    }
  }
  if (avatar.activity.kind === "pause") walkBack(world, avatar, now);
  avatar.alt = approach(avatar.alt, flightTarget(avatar), CLIMB * seconds);
}

/** Moves every avatar on by `dt` ms, to the world's time `now`. Meetings are `social.ts`'s. */
export function stepWorld(world: World, now: number, dt: number): void {
  const seconds = Math.min(dt, 100) / 1000;
  for (const avatar of world.avatars.values()) {
    const mood = moodOf(avatar.status, now - avatar.changedAt);
    if (mood !== avatar.mood) changeMood(world, avatar, mood, now);
    if (world.reduced && avatar.activity.kind !== "held") {
      avatar.x = spotX(world, avatar.id);
      avatar.alt = 0;
      avatar.facing = 1;
      avatar.hop = null;
      if (avatar.activity.kind !== "pause")
        avatar.activity = { kind: "pause", until: Number.POSITIVE_INFINITY, landed: true };
      continue;
    }
    move(world, avatar, seconds, now);
  }
}
