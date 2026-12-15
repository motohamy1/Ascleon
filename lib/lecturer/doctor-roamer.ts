import type { DoctorMood } from "@/types/lecturer";

export interface RoamRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type RoamAnchor =
  | { kind: "node"; selector: string; u: number; v: number }
  | { kind: "point"; x: number; y: number };

export type RoamMove = "leap" | "walk" | "climb";

export interface RoamSegment {
  move: RoamMove;
  from: RoamAnchor;
  to: RoamAnchor;
  startAt: number;
  duration: number;
  side: -1 | 1;
}

export interface RoamPose {
  x: number;
  y: number;
  roll: number;
  yaw: number;
  squash: number;
  lift: number;
  moving: boolean;
}

export type RoamResolver = (anchor: RoamAnchor) => { x: number; y: number } | null;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const easeInOut = (t: number) => t * t * (3 - 2 * t);

export function nodeSelector(nodeId: string): string {
  return `.react-flow__node[data-id="${nodeId.replace(/"/g, '\\"')}"]`;
}

export function nodeAnchor(nodeId: string, u: number, v: number): RoamAnchor {
  return { kind: "node", selector: nodeSelector(nodeId), u, v };
}

export function selectorAnchor(selector: string, u: number, v: number): RoamAnchor {
  return { kind: "node", selector, u, v };
}

export function pointAnchor(x: number, y: number): RoamAnchor {
  return { kind: "point", x, y };
}

export function leapDuration(distance: number): number {
  return clamp(0.55 + distance / 900, 0.55, 1.25);
}

export function planLeap(from: RoamAnchor, to: RoamAnchor, now: number, distance: number): RoamSegment {
  return {
    move: "leap",
    from,
    to,
    startAt: now,
    duration: leapDuration(distance),
    side: 1,
  };
}

/**
 * A walk along the top edge, a climb down one side edge, a pause, a climb back up, and a return
 * to the perch. Anchors are node-relative so the whole tour follows the card while the canvas moves.
 */
export function planEdgeTour(selector: string, side: -1 | 1, now: number, perchU = 0.5): RoamSegment[] {
  const edgeU = side === -1 ? 0.0 : 1.0;
  const perch = selectorAnchor(selector, perchU, 0);
  const corner = selectorAnchor(selector, edgeU, 0);
  const low = selectorAnchor(selector, edgeU, 0.62);
  const segments: RoamSegment[] = [];
  let t = now;
  const push = (move: RoamMove, from: RoamAnchor, to: RoamAnchor, duration: number, gap = 0) => {
    segments.push({ move, from, to, startAt: t, duration, side });
    t += duration + gap;
  };
  push("walk", perch, corner, 1.1);
  push("climb", corner, low, 1.7, 0.5);
  push("climb", low, corner, 1.5);
  push("walk", corner, perch, 1.1);
  return segments;
}

export function isSegmentDone(seg: RoamSegment, now: number): boolean {
  return now >= seg.startAt + seg.duration;
}

export function sampleSegment(seg: RoamSegment, now: number, resolve: RoamResolver): RoamPose | null {
  const a = resolve(seg.from);
  const b = resolve(seg.to);
  if (!a || !b) return null;
  const raw = clamp((now - seg.startAt) / seg.duration, 0, 1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const dir = dx === 0 ? seg.side : Math.sign(dx);

  if (seg.move === "leap") {
    const crouch = 0.14;
    const land = 0.12;
    let p = 0;
    let squash = 1;
    if (raw < crouch) {
      squash = 1 - 0.16 * Math.sin((raw / crouch) * Math.PI * 0.5);
    } else {
      p = clamp((raw - crouch) / (1 - crouch - land), 0, 1);
      squash = raw < 1 - land ? 1 + 0.1 * Math.sin(p * Math.PI) : 1 - 0.1 * Math.sin(((raw - (1 - land)) / land) * Math.PI);
    }
    const e = easeInOut(p);
    const arcHeight = clamp(dist * 0.28, 36, 190);
    const lift = 4 * arcHeight * p * (1 - p);
    return {
      x: a.x + dx * e,
      y: a.y + dy * e - lift,
      roll: -clamp(dx / 900, -0.35, 0.35) * Math.sin(p * Math.PI),
      yaw: dir * 0.55 * Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5),
      squash,
      lift,
      moving: raw < 1,
    };
  }

  if (seg.move === "walk") {
    const e = easeInOut(raw);
    const steps = Math.max(2, dist / 38);
    const hop = Math.abs(Math.sin(raw * steps * Math.PI)) * 7 * Math.sin(raw * Math.PI);
    return {
      x: a.x + dx * e,
      y: a.y + dy * e - hop,
      roll: Math.sin(raw * steps * Math.PI) * 0.06,
      yaw: dir * 0.8,
      squash: 1 + (hop / 7) * 0.03,
      lift: hop,
      moving: raw < 1,
    };
  }

  const e = easeInOut(raw);
  const grip = Math.sin(raw * Math.PI * 6);
  return {
    x: a.x + dx * e + seg.side * -4,
    y: a.y + dy * e + Math.abs(grip) * -5,
    roll: seg.side * 0.32 + grip * 0.05,
    yaw: seg.side * -1.25,
    squash: 1 + Math.abs(grip) * 0.025,
    lift: 0,
    moving: raw < 1,
  };
}

export interface IdlePoseInput {
  timeSec: number;
  speaking: boolean;
  level: number;
  energy: number;
  paused: boolean;
}

export function idlePose(input: IdlePoseInput): Pick<RoamPose, "roll" | "yaw" | "squash" | "lift"> {
  const { timeSec, speaking, level, energy, paused } = input;
  const breath = Math.sin(timeSec * 1.7) * 0.012;
  if (paused) return { roll: 0, yaw: 0, squash: 1 + breath * 0.5, lift: 0 };
  const talk = speaking ? clamp(level * 5, 0, 1) : 0;
  return {
    roll: Math.sin(timeSec * 0.9) * 0.03 + (speaking ? Math.sin(timeSec * 5.2) * 0.025 * talk * energy : 0),
    yaw: Math.sin(timeSec * 0.55) * 0.28 + (speaking ? Math.sin(timeSec * 3.1) * 0.16 * energy : 0),
    squash: 1 + breath + talk * 0.035 * energy,
    lift: speaking ? Math.abs(Math.sin(timeSec * 4.4)) * 3 * talk * energy : 0,
  };
}

export function moodEnergy(mood: DoctorMood): number {
  switch (mood) {
    case "emphasizing":
    case "storytelling":
      return 1.5;
    case "listening":
    case "thinking":
    case "questioning":
      return 0.7;
    default:
      return 1;
  }
}

export function nearestPerch(
  point: { x: number; y: number },
  rects: { selector: string; rect: RoamRect }[],
  maxDistance: number
): { selector: string; u: number } | null {
  let best: { selector: string; u: number; d: number } | null = null;
  for (const { selector, rect } of rects) {
    const cx = clamp(point.x, rect.left + 12, rect.left + rect.width - 12);
    const d = Math.hypot(point.x - cx, point.y - rect.top);
    if (d <= maxDistance && (!best || d < best.d)) {
      best = { selector, u: clamp((cx - rect.left) / Math.max(1, rect.width), 0.06, 0.94), d };
    }
  }
  return best ? { selector: best.selector, u: best.u } : null;
}
