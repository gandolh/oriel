import type { SessionStatus } from "@oriel/shared";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { chooseAvatars } from "./choose";
import { avatarIdentity } from "./identity";
import { tooltipLines } from "./mood";
import { poseOf } from "./pose";
import { characterSheet, FRAME_ORDER, MARK_ORDER, marksSheet } from "./sheets";
import { stepSocial } from "./social";
import { useReducedMotion } from "./reduced-motion";
import {
  AVATAR_HEIGHT,
  AVATAR_WIDTH,
  createWorld,
  grab,
  holdAt,
  release,
  resizeWorld,
  setReduced,
  stepWorld,
  syncWorld,
  type World,
} from "./world";

/** A press that moves this far, or more, is a drag; less is a click. */
export const DRAG_THRESHOLD = 4;
/** A pointer resting on an avatar this long shows its tooltip. */
export const HOVER_MS = 300;
/** A held avatar hangs from the pointer by the top of its head. */
const GRAB_Y = 8;
const MARK_SIZE = 24;

export interface AvatarLayerProps {
  sessions: readonly SessionStatus[];
  /** The strip the avatars walk on; its bottom edge is their floor. */
  ground: HTMLElement | null;
  onOpen: (sessionId: string) => void;
}

interface Press {
  id: string;
  pointerId: number;
  fromX: number;
  fromY: number;
  dragging: boolean;
}

interface Written {
  transform: string;
  frame: string;
  mark: string;
}

const clock = () => performance.now();

/** Moves a press more than `DRAG_THRESHOLD` px from where it started, in any direction? */
function isDrag(fromX: number, fromY: number, x: number, y: number): boolean {
  return Math.hypot(x - fromX, y - fromY) >= DRAG_THRESHOLD;
}

/**
 * The avatars: one element per session over the page, walking on the strip. The layer ignores the pointer and only
 * the avatars take it; they never take the keyboard's focus. It is hidden from assistive technology: the session list
 * is the way to find and open a session.
 */
export function AvatarLayer({ sessions, ground, onOpen }: AvatarLayerProps) {
  const reduced = useReducedMotion();
  const world = useRef<World>(null);
  world.current ??= createWorld({ width: 0, reduced });
  const shown = useMemo(() => chooseAvatars(sessions), [sessions]);
  const elements = useRef(new Map<string, HTMLDivElement>());
  const written = useRef(new Map<string, Written>());
  const tooltip = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const hovering = useRef<string | null>(null);
  const hoverTimer = useRef(0);
  useEffect(() => {
    hovering.current = hover;
  }, [hover]);

  useEffect(() => {
    if (world.current) syncWorld(world.current, shown, clock());
  }, [shown]);

  useEffect(() => {
    if (world.current) setReduced(world.current, reduced, clock());
  }, [reduced]);

  useEffect(() => {
    const current = world.current;
    if (!current || !ground) return;
    let frame = 0;
    let last = clock();
    const draw = () => {
      const now = clock();
      const box = ground.getBoundingClientRect();
      if (box.width !== current.width) resizeWorld(current, box.width);
      stepWorld(current, now, now - last);
      stepSocial(current, now, now - last);
      last = now;
      for (const avatar of current.avatars.values()) {
        const element = elements.current.get(avatar.id);
        if (!element) continue;
        const pose = poseOf(avatar, now, current.reduced);
        const left = Math.round(box.left + pose.x - AVATAR_WIDTH / 2);
        const top = Math.round(box.bottom - pose.alt - AVATAR_HEIGHT);
        const next = { transform: `translate3d(${left}px, ${top}px, 0)`, frame: pose.frame, mark: pose.mark ?? "" };
        const before = written.current.get(avatar.id);
        if (before?.transform !== next.transform) element.style.transform = next.transform;
        if (
          before?.frame !== next.frame ||
          before.mark !== next.mark ||
          element.dataset.facing !== String(pose.facing)
        ) {
          paintPose(element, pose.frame, pose.mark, pose.facing);
        }
        written.current.set(avatar.id, next);
        if (hovering.current === avatar.id && tooltip.current) {
          tooltip.current.style.transform = `translate3d(${left + AVATAR_WIDTH / 2}px, ${top}px, 0) translate(-50%, -100%)`;
          tooltip.current.style.visibility = "visible";
        }
      }
      frame = requestAnimationFrame(draw);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      last = clock();
      frame = requestAnimationFrame(draw);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") cancelAnimationFrame(frame);
      else start();
    };
    start();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [ground]);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const pointerDown = (id: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = { id, pointerId: event.pointerId, fromX: event.clientX, fromY: event.clientY, dragging: false };
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  };

  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current;
    const current = world.current;
    if (held?.pointerId !== event.pointerId || !current || !ground) return;
    if (!held.dragging && !isDrag(held.fromX, held.fromY, event.clientX, event.clientY)) return;
    if (!held.dragging) {
      held.dragging = true;
      grab(current, held.id, clock());
      event.currentTarget.dataset.held = "";
    }
    const box = ground.getBoundingClientRect();
    holdAt(current, held.id, event.clientX - box.left, box.bottom - (event.clientY - GRAB_Y + AVATAR_HEIGHT));
  };

  const pointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current;
    if (held?.pointerId !== event.pointerId) return;
    press.current = null;
    delete event.currentTarget.dataset.held;
    if (held.dragging) {
      if (world.current) release(world.current, held.id, clock());
    } else if (event.type === "pointerup") onOpen(held.id);
  };

  const pointerEnter = (id: string) => () => {
    if (press.current) return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHover(id), HOVER_MS);
  };

  const pointerLeave = () => {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  };

  const marks = marksSheet();
  const hovered = hover === null ? undefined : shown.find((session) => session.id === hover);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {shown.map((session) => {
        const { character, tint } = avatarIdentity(session.id);
        const sheet = characterSheet(character, tint);
        return (
          <div
            key={session.id}
            ref={(element) => {
              if (element) elements.current.set(session.id, element);
              else {
                elements.current.delete(session.id);
                written.current.delete(session.id);
              }
            }}
            data-avatar={session.id}
            data-character={character}
            className="pointer-events-auto absolute top-0 left-0 cursor-grab touch-none select-none data-held:z-10 data-held:cursor-grabbing"
            style={{ width: AVATAR_WIDTH, height: AVATAR_HEIGHT, transform: "translate3d(-100px, -100px, 0)" }}
            onPointerDown={pointerDown(session.id)}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerCancel={pointerUp}
            onPointerEnter={pointerEnter(session.id)}
            onPointerLeave={pointerLeave}
            onMouseDown={(event) => event.preventDefault()}
          >
            <div
              data-part="body"
              className="size-full bg-no-repeat pixelated"
              style={{
                backgroundImage: sheet ? `url(${sheet})` : undefined,
                backgroundSize: `${AVATAR_WIDTH * FRAME_ORDER.length}px ${AVATAR_WIDTH}px`,
              }}
            />
            <div
              data-part="mark"
              className="absolute top-0 bg-no-repeat pixelated"
              style={{
                width: MARK_SIZE,
                height: MARK_SIZE,
                backgroundImage: marks ? `url(${marks})` : undefined,
                backgroundSize: `${MARK_SIZE * MARK_ORDER.length}px ${MARK_SIZE}px`,
              }}
            />
          </div>
        );
      })}
      {hovered && (
        <div
          ref={tooltip}
          role="tooltip"
          style={{ visibility: "hidden" }}
          className="absolute top-0 left-0 max-w-80 rounded-inner bg-surface px-2 py-1 text-small text-ink shadow-card"
        >
          {tooltipLines(hovered).map((line, index) => (
            <p key={index} className={index === 0 ? "m-0 font-semibold" : "m-0 text-ink-muted"}>
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Shows a pose's frame and mark: a background position in each sheet, and the mark beside the head it faces. */
function paintPose(element: HTMLDivElement, frame: string, mark: string | null, facing: 1 | -1): void {
  const body = element.firstElementChild as HTMLElement | null;
  const badge = element.lastElementChild as HTMLElement | null;
  element.dataset.frame = frame;
  element.dataset.mark = mark ?? "";
  element.dataset.facing = String(facing);
  if (body) {
    body.style.backgroundPosition = `${-AVATAR_WIDTH * FRAME_ORDER.indexOf(frame as (typeof FRAME_ORDER)[number])}px 0`;
    body.style.transform = facing === 1 ? "" : "scaleX(-1)";
  }
  if (badge) {
    const index = mark === null ? -1 : MARK_ORDER.indexOf(mark as (typeof MARK_ORDER)[number]);
    badge.style.visibility = index < 0 ? "hidden" : "visible";
    badge.style.backgroundPosition = `${-MARK_SIZE * Math.max(0, index)}px 0`;
    badge.style.left = facing === 1 ? `${AVATAR_WIDTH - 16}px` : `${-8}px`;
  }
}
