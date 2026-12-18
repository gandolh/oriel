import { describe, expect, it } from "vitest";
import { poseOf } from "./pose";
import { HEAD_HEIGHT, MEET_MS, PAIR_COOLDOWN_MS, PERSONAL_SPACE, RIDE_MS, stepSocial } from "./social";
import { avatar, idFor, run, status, worldOf } from "./testing";
import { syncWorld, type World } from "./world";

const [one, two, three] = [idFor("walker"), idFor("walker", 1), idFor("walker", 2)];
const flyer = idFor("flyer");

/** Stands an avatar still at `x` on the floor until moved, so a test decides where everyone is. */
function place(world: World, id: string, x: number, alt = 0): void {
  const placed = avatar(world, id);
  placed.x = x;
  placed.alt = alt;
  placed.activity = { kind: "pause", until: Number.POSITIVE_INFINITY, landed: alt === 0 };
}

describe("meeting each other", () => {
  it("two wanderers that meet stop, face each other and show a heart", () => {
    const world = worldOf([status(one), status(two)]);
    place(world, one, 100);
    place(world, two, 130);
    stepSocial(world, 1000, 16);
    expect(avatar(world, one).activity).toMatchObject({ kind: "meet", with: two });
    expect(poseOf(avatar(world, one), 1000, false)).toMatchObject({ mark: "heart", facing: 1 });
    expect(poseOf(avatar(world, two), 1000, false)).toMatchObject({ mark: "heart", facing: -1 });
  });

  it("a pair waits 60 seconds before meeting again", () => {
    const world = worldOf([status(one), status(two)]);
    place(world, one, 100);
    place(world, two, 130);
    stepSocial(world, 1000, 16);
    const ended = 1000 + MEET_MS;
    run(world, 1000, ended + 16);
    expect(avatar(world, one).activity.kind).not.toBe("meet");
    place(world, one, 100);
    place(world, two, 130);
    stepSocial(world, ended + PAIR_COOLDOWN_MS - 100, 16);
    expect(avatar(world, one).activity.kind).toBe("pause");
    stepSocial(world, ended + PAIR_COOLDOWN_MS, 16);
    expect(avatar(world, one).activity.kind).toBe("meet");
  });

  it("an avatar is in one meeting at a time", () => {
    const world = worldOf([status(one), status(two), status(three)]);
    place(world, one, 100);
    place(world, two, 120);
    place(world, three, 130);
    stepSocial(world, 1000, 16);
    const meeting = [one, two, three].filter((id) => avatar(world, id).activity.kind === "meet");
    expect(meeting).toHaveLength(2);
  });

  it("only wanderers meet: a working avatar walks on", () => {
    const world = worldOf([status(one, { state: "working" }), status(two)]);
    place(world, one, 100);
    place(world, two, 120);
    stepSocial(world, 1000, 16);
    expect(avatar(world, two).activity.kind).toBe("pause");
  });

  it("when one becomes done, the others within 160 px hop once", () => {
    const world = worldOf([status(one, { state: "working" }), status(two), status(three)]);
    place(world, one, 100);
    place(world, two, 250);
    place(world, three, 300);
    syncWorld(world, [status(one, { state: "done", unseen: true }), status(two), status(three)], 1000);
    expect(avatar(world, one).hop).not.toBeNull();
    expect(avatar(world, two).hop).not.toBeNull();
    expect(avatar(world, three).hop).toBeNull();
  });

  it("a flyer near an idle walker may land on its head for a few seconds", () => {
    const world = worldOf([status(flyer), status(one)], { roll: 0.1 });
    place(world, flyer, 100, 15);
    place(world, one, 110);
    stepSocial(world, 1000, 16);
    expect(avatar(world, flyer).activity).toMatchObject({ kind: "ride", on: one });
    stepSocial(world, 1016, 16);
    expect(avatar(world, flyer)).toMatchObject({ x: 110, alt: HEAD_HEIGHT });
    stepSocial(world, 1000 + RIDE_MS, 16);
    expect(avatar(world, flyer).activity.kind).not.toBe("ride");
  });

  it("and when it doesn't, it doesn't try again with that walker for 60 seconds", () => {
    const world = worldOf([status(flyer), status(one)], { roll: 0.9 });
    place(world, flyer, 100, 15);
    place(world, one, 110);
    stepSocial(world, 1000, 16);
    expect(avatar(world, flyer).activity.kind).toBe("pause");
    expect(world.pairs.size).toBe(1);
  });

  it("avatars standing on each other push gently apart", () => {
    const world = worldOf([status(one, { state: "blocked" }), status(two, { state: "blocked" })]);
    place(world, one, 200);
    place(world, two, 205);
    run(world, 0, 1000);
    expect(avatar(world, two).x - avatar(world, one).x).toBeGreaterThanOrEqual(PERSONAL_SPACE - 1);
    expect(avatar(world, one).x).toBeGreaterThan(170);
  });
});
