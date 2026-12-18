import { describe, expect, it } from "vitest";
import { SLEEP_AFTER_MS } from "./mood";
import { poseOf, type Pose } from "./pose";
import { stepSocial } from "./social";
import { avatar, idFor, run, status, worldOf } from "./testing";
import { grab, holdAt, release, spotX, stepWorld, syncWorld, type World } from "./world";

const walker = idFor("walker");
const flyer = idFor("flyer");

function pose(world: World, id: string, now: number): Pose {
  return poseOf(avatar(world, id), now, world.reduced);
}

/** The marks shown from `from` to `to`, each change once. */
function marksBetween(world: World, id: string, from: number, to: number): (string | null)[] {
  const seen: (string | null)[] = [];
  for (let now = from; now <= to; now += 16) {
    stepWorld(world, now, 16);
    const mark = pose(world, id, now).mark;
    if (seen.at(-1) !== mark) seen.push(mark);
  }
  return seen;
}

describe("each state's behaviour and mark", () => {
  it("idle: wanders, with no mark", () => {
    const world = worldOf([status(walker)], { roll: 0.1 });
    const from = avatar(world, walker).x;
    run(world, 0, 1800);
    expect(Math.abs(avatar(world, walker).x - from)).toBeGreaterThan(30);
    expect(pose(world, walker, 1800).mark).toBeNull();
    expect(pose(world, walker, 1800).frame).toMatch(/^move/);
  });

  it("idle: after 10 minutes with no change it sits, eyes closed, with z, and stays put", () => {
    const world = worldOf([status(walker)], { roll: 0.1 });
    stepWorld(world, SLEEP_AFTER_MS, 16);
    const x = avatar(world, walker).x;
    run(world, SLEEP_AFTER_MS, SLEEP_AFTER_MS + 5000);
    expect(avatar(world, walker).x).toBe(x);
    expect(pose(world, walker, SLEEP_AFTER_MS + 5000).frame).toBe("idle2");
    expect(new Set(marksBetween(world, walker, SLEEP_AFTER_MS, SLEEP_AFTER_MS + 2000))).toEqual(
      new Set(["sleep1", "sleep2"]),
    );
  });

  it("idle: a change in the status starts the 10 minutes again", () => {
    const world = worldOf([status(walker)]);
    syncWorld(world, [status(walker, { updatedAt: "2026-12-18T10:09:00Z" })], 9 * 60_000);
    stepWorld(world, SLEEP_AFTER_MS, 16);
    expect(avatar(world, walker).mood).toBe("wander");
    stepWorld(world, 19 * 60_000, 16);
    expect(avatar(world, walker).mood).toBe("sleep");
  });

  it("working: walks slowly or stands, the thought bubble's dots growing", () => {
    const world = worldOf([status(walker, { state: "working" })], { roll: 0.1 });
    const { activity } = avatar(world, walker);
    run(world, 0, 2000);
    const now = avatar(world, walker).activity;
    expect(now.kind === "pause" || (now.kind === "walk" && now.speed <= 14)).toBe(true);
    expect(activity.kind === "pause" || (activity.kind === "walk" && activity.speed <= 14)).toBe(true);
    const marks = marksBetween(world, walker, 2000, 4000);
    const start = marks.indexOf("think1");
    expect(marks.slice(start, start + 3)).toEqual(["think1", "think2", "think3"]);
  });

  it("blocked: stops and faces the front, with the mark for what it waits for, until the state changes", () => {
    for (const [kind, mark] of [
      ["permission", "alert"],
      ["question", "ask"],
      ["auth", "key"],
      [null, "alert"],
    ] as const) {
      const world = worldOf([status(walker, { state: "blocked", kind })], { roll: 0.1 });
      const x = avatar(world, walker).x;
      run(world, 0, 5000);
      expect(avatar(world, walker).x).toBe(x);
      expect(pose(world, walker, 5000)).toMatchObject({ frame: "idle", mark, facing: 1 });
    }
    const world = worldOf([status(walker, { state: "blocked", kind: "question" })]);
    syncWorld(world, [status(walker, { state: "working" })], 6000);
    expect(pose(world, walker, 6000).mark).toMatch(/^think/);
  });

  it("blocked: a flyer comes down to the floor", () => {
    const world = worldOf([status(flyer)]);
    run(world, 0, 2000);
    expect(avatar(world, flyer).alt).toBeGreaterThan(5);
    syncWorld(world, [status(flyer, { state: "blocked", kind: "permission" })], 2000);
    run(world, 2000, 4000);
    expect(avatar(world, flyer).alt).toBe(0);
  });

  it("done and unseen: one hop, then a check that stays until the session is opened", () => {
    const world = worldOf([status(walker, { state: "working" })]);
    run(world, 0, 1000);
    syncWorld(world, [status(walker, { state: "done", unseen: true })], 1000);
    expect(pose(world, walker, 1200).alt).toBeGreaterThan(5);
    run(world, 1000, 61_000);
    expect(pose(world, walker, 61_000)).toMatchObject({ alt: 0, mark: "check" });
    syncWorld(world, [status(walker, { state: "done", unseen: false })], 61_000);
    expect(pose(world, walker, 61_000).mark).toBeNull();
  });

  it("error and unseen: the landing frame held, with ×, until the session is opened", () => {
    const world = worldOf([status(walker, { state: "working" })], { roll: 0.1 });
    syncWorld(world, [status(walker, { state: "error", unseen: true })], 500);
    const x = avatar(world, walker).x;
    run(world, 500, 30_000);
    expect(avatar(world, walker).x).toBe(x);
    expect(pose(world, walker, 30_000)).toMatchObject({ frame: "land", mark: "error" });
    syncWorld(world, [status(walker, { state: "error", unseen: false })], 30_000);
    expect(pose(world, walker, 30_016).mark).toBeNull();
  });
});

describe("dragging", () => {
  it("holds a walker in its held frames, then lets it fall back to the floor and land", () => {
    const world = worldOf([status(walker)]);
    grab(world, walker, 100);
    holdAt(world, walker, 250, 300);
    expect(pose(world, walker, 100)).toMatchObject({ x: 250, alt: 300 });
    expect(["held1", "held2"]).toContain(pose(world, walker, 100).frame);
    run(world, 100, 1000);
    expect(avatar(world, walker).alt).toBe(300);
    release(world, walker, 1000);
    const frames = new Set<string>();
    for (let now = 1016; now <= 2000; now += 16) {
      stepWorld(world, now, 16);
      frames.add(pose(world, walker, now).frame);
    }
    expect(avatar(world, walker).alt).toBe(0);
    expect(frames.has("land")).toBe(true);
  });

  it("brings an avatar dropped past the strip's end back onto it", () => {
    const world = worldOf([status(walker)]);
    grab(world, walker, 0);
    holdAt(world, walker, -200, 50);
    release(world, walker, 0);
    run(world, 0, 4000);
    expect(avatar(world, walker).x).toBeGreaterThanOrEqual(24);
    expect(pose(world, walker, 4000).alt).toBe(0);
  });

  it("lets a flyer fly back to its height, not to the floor", () => {
    const world = worldOf([status(flyer)]);
    grab(world, flyer, 0);
    holdAt(world, flyer, 300, 400);
    release(world, flyer, 0);
    run(world, 0, 4000);
    const { alt, cruise } = avatar(world, flyer);
    expect(alt).toBeGreaterThan(5);
    expect(Math.abs(alt - cruise)).toBeLessThan(1);
  });
});

describe("reduced motion", () => {
  const sessions = () => [status(walker), status(flyer, { state: "working" }), status(idFor("hopper"))];

  it("stands every avatar on an evenly spread spot, on the floor", () => {
    const world = worldOf(sessions(), { roll: 0.1, reduced: true });
    run(world, 0, 3000);
    expect([...world.avatars.values()].map((one) => [one.x, one.alt])).toEqual([
      [100, 0],
      [300, 0],
      [500, 0],
    ]);
  });

  it("shows the marks without moving, and nobody hops or meets", () => {
    const world = worldOf(sessions(), { reduced: true });
    expect(marksBetween(world, flyer, 0, 3000)).toEqual(["think3"]);
    syncWorld(world, [status(walker, { state: "done", unseen: true }), ...sessions().slice(1)], 3000);
    expect(pose(world, walker, 3200)).toMatchObject({ alt: 0, mark: "check" });
    stepSocial(world, 3200, 16);
    expect([...world.avatars.values()].some((one) => one.activity.kind === "meet")).toBe(false);
  });

  it("still lets the owner drag one, and puts it back on its spot", () => {
    const world = worldOf(sessions(), { reduced: true });
    grab(world, walker, 0);
    holdAt(world, walker, 420, 200);
    stepWorld(world, 16, 16);
    expect(pose(world, walker, 16)).toMatchObject({ frame: "held1", x: 420, alt: 200 });
    release(world, walker, 32);
    expect(avatar(world, walker)).toMatchObject({ x: spotX(world, walker), alt: 0 });
  });
});
