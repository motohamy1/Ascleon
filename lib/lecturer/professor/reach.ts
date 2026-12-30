import { POINTER_STICK_CALIBRATION, clampJointEuler } from "./rig";
import type { CssPoint, CssRect } from "./targets";

export const POINTER_ACCURACY_MARGIN_PX = 12;
const MODEL_HEIGHT_UNITS = 0.98;
const STICK_MOUNT_SCALE = 0.95;

export function computeRigidStickLengthPx(avatarHeightPx: number): number {
  return ((POINTER_STICK_CALIBRATION.tipOffsetY * STICK_MOUNT_SCALE) / MODEL_HEIGHT_UNITS) * avatarHeightPx;
}

export type ReachStance = "right_edge" | "left_edge" | "lower_right" | "lower_left";

export interface ReachSolution {
  reachable: boolean;
  mode: "physical_pointer" | "anchored_fallback";
  stance: ReachStance;
  avatarHeightPx: number;
  anchorX: number;
  anchorY: number;
  shoulderWorld: CssPoint;
  elbowWorld: CssPoint;
  handWorld: CssPoint;
  stickTip: CssPoint;
  rigidStickLengthPx: number;
  upperArmAngle: number;
  foreArmAngle: number;
  handAngle: number;
  accuracyErrorPx: number;
  occludedHead: boolean;
  occludedProtectedContent: boolean;
  reason?: string;
}

function pointInRect(p: CssPoint, r: CssRect): boolean {
  return (
    p.x >= r.left &&
    p.x <= r.left + r.width &&
    p.y >= r.top &&
    p.y <= r.top + r.height
  );
}

function rectsOverlap(a: CssRect, b: CssRect): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

function orientation(a: CssPoint, b: CssPoint, c: CssPoint): number {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
}

function onSegment(a: CssPoint, b: CssPoint, p: CssPoint): boolean {
  return (
    p.x >= Math.min(a.x, b.x) - 1e-6 &&
    p.x <= Math.max(a.x, b.x) + 1e-6 &&
    p.y >= Math.min(a.y, b.y) - 1e-6 &&
    p.y <= Math.max(a.y, b.y) + 1e-6
  );
}

function segmentsIntersect(a1: CssPoint, a2: CssPoint, b1: CssPoint, b2: CssPoint): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  if ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) {
    if ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0)) return true;
  }
  if (Math.abs(o1) <= 1e-6 && onSegment(a1, a2, b1)) return true;
  if (Math.abs(o2) <= 1e-6 && onSegment(a1, a2, b2)) return true;
  if (Math.abs(o3) <= 1e-6 && onSegment(b1, b2, a1)) return true;
  if (Math.abs(o4) <= 1e-6 && onSegment(b1, b2, a2)) return true;
  return false;
}

export function segmentIntersectsRect(a: CssPoint, b: CssPoint, rect: CssRect): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (pointInRect(a, rect) || pointInRect(b, rect)) return true;
  const tl = { x: rect.left, y: rect.top };
  const tr = { x: rect.left + rect.width, y: rect.top };
  const br = { x: rect.left + rect.width, y: rect.top + rect.height };
  const bl = { x: rect.left, y: rect.top + rect.height };
  return (
    segmentsIntersect(a, b, tl, tr) ||
    segmentsIntersect(a, b, tr, br) ||
    segmentsIntersect(a, b, br, bl) ||
    segmentsIntersect(a, b, bl, tl)
  );
}

export function computeAvatarHeightPx(hostHeight: number): number {
  const safeH = Math.max(200, hostHeight);
  const maxTwentyPct = Math.floor(safeH * 0.2);
  if (maxTwentyPct < 76) return Math.max(48, maxTwentyPct);
  return Math.min(176, maxTwentyPct);
}

export function computeSafePeripheralStance(params: {
  hostWidth: number;
  hostHeight: number;
  targetPoint: CssPoint;
  targetRect?: CssRect | null;
  stanceOverride?: ReachStance;
}): {
  stance: ReachStance;
  avatarHeightPx: number;
  anchorX: number;
  anchorY: number;
  avatarRect: CssRect;
  headRect: CssRect;
} {
  const { hostWidth, hostHeight, targetPoint, targetRect, stanceOverride } = params;
  const avatarHeightPx = computeAvatarHeightPx(hostHeight);
  const halfW = avatarHeightPx * 0.28;
  const padX = Math.max(12, Math.round(halfW + 6));
  const padRight = Math.max(padX, Math.round(avatarHeightPx * 0.64));
  const padBottom = 10;
  const rigidStickLen = computeRigidStickLengthPx(avatarHeightPx);
  const armMax = avatarHeightPx * 0.4;
  const idealGapX = Math.max(halfW + 24, rigidStickLen + armMax * 0.9 + avatarHeightPx * 0.16);

  let stance: ReachStance = stanceOverride ?? "right_edge";
  if (!stanceOverride) {
    stance = targetPoint.x <= hostWidth * 0.55 ? "right_edge" : "left_edge";
  }

  let anchorX: number;
  let anchorY: number;

  switch (stance) {
    case "left_edge": {
      const desired = targetPoint.x - idealGapX;
      const maxClear = targetRect ? targetRect.left - halfW - 10 : desired;
      anchorX = Math.max(padX, Math.min(hostWidth - padX, Math.min(desired, maxClear)));
      anchorY = Math.max(
        avatarHeightPx + 12,
        Math.min(hostHeight - padBottom, targetPoint.y + avatarHeightPx * 0.72)
      );
      break;
    }
    case "lower_left":
      anchorX = Math.min(hostWidth - padX, padX);
      anchorY = hostHeight - padBottom;
      break;
    case "lower_right":
      anchorX = Math.max(padX, hostWidth - padRight);
      anchorY = hostHeight - padBottom;
      break;
    default: {
      const desired = targetPoint.x + idealGapX;
      const minClear = targetRect ? targetRect.left + targetRect.width + halfW + 10 : desired;
      anchorX = Math.max(padX, Math.min(hostWidth - padRight, Math.max(desired, minClear)));
      anchorY = Math.max(
        avatarHeightPx + 12,
        Math.min(hostHeight - padBottom, targetPoint.y + avatarHeightPx * 0.72)
      );
      break;
    }
  }

  const avatarRect: CssRect = {
    left: anchorX - halfW,
    top: anchorY - avatarHeightPx,
    width: halfW * 2,
    height: avatarHeightPx,
  };

  const headSize = avatarHeightPx * 0.3;
  const headRect: CssRect = {
    left: anchorX - headSize * 0.5,
    top: anchorY - avatarHeightPx * 0.9,
    width: headSize,
    height: headSize,
  };

  return { stance, avatarHeightPx, anchorX, anchorY, avatarRect, headRect };
}

function attemptReachFromStance(params: {
  hostWidth: number;
  hostHeight: number;
  targetPoint: CssPoint;
  targetRect?: CssRect | null;
  stance: ReachStance;
  protectedRects: CssRect[];
}): ReachSolution {
  const { hostWidth, hostHeight, targetPoint, targetRect, stance, protectedRects } = params;
  const peripheral = computeSafePeripheralStance({
    hostWidth,
    hostHeight,
    targetPoint,
    targetRect,
    stanceOverride: stance,
  });
  const { avatarHeightPx, anchorX, anchorY, avatarRect, headRect } = peripheral;
  const isRightSide = stance === "right_edge" || stance === "lower_right";
  const sideSign = isRightSide ? -1 : 1;

  const shoulderWorld: CssPoint = {
    x: anchorX + sideSign * avatarHeightPx * 0.16,
    y: anchorY - avatarHeightPx * 0.63,
  };

  const upperLen = avatarHeightPx * 0.19;
  const foreLen = avatarHeightPx * 0.21;
  const armMax = upperLen + foreLen;
  const armMin = Math.abs(upperLen - foreLen) + 1;
  const rigidStickLen = computeRigidStickLengthPx(avatarHeightPx);

  const dx = targetPoint.x - shoulderWorld.x;
  const dy = targetPoint.y - shoulderWorld.y;
  const dist = Math.hypot(dx, dy);
  const maxReach = armMax + rigidStickLen;
  const approachAngle = Math.atan2(dy, dx);

  // Place the wrist at exactly rigidStickLen from the target along the shoulder-target ray,
  // keeping the stick strictly rigid (ZERO telescoping).
  const rawShoulderToHand = dist - rigidStickLen;
  const clampedShoulderToHand = Math.max(armMin, Math.min(armMax, rawShoulderToHand));

  const elbowBendCos = Math.max(
    -1,
    Math.min(
      1,
      (upperLen * upperLen + foreLen * foreLen - clampedShoulderToHand * clampedShoulderToHand) /
        (2 * upperLen * foreLen)
    )
  );
  const shoulderOffsetCos = Math.max(
    -1,
    Math.min(
      1,
      (upperLen * upperLen + clampedShoulderToHand * clampedShoulderToHand - foreLen * foreLen) /
        (2 * upperLen * clampedShoulderToHand)
    )
  );
  const elbowSide = isRightSide ? -1 : 1;
  const rawUpperDelta = Math.acos(shoulderOffsetCos) * elbowSide;
  const clampedUpper = clampJointEuler("leftArm", { x: 0, y: 0, z: rawUpperDelta });
  const upperArmAngle = approachAngle + clampedUpper.z;

  const elbowWorld: CssPoint = {
    x: shoulderWorld.x + Math.cos(upperArmAngle) * upperLen,
    y: shoulderWorld.y + Math.sin(upperArmAngle) * upperLen,
  };

  const rawForeDelta = (Math.PI - Math.acos(elbowBendCos)) * -elbowSide;
  const clampedFore = clampJointEuler("leftForeArm", { x: 0, y: 0, z: rawForeDelta });
  const foreArmAngle = upperArmAngle + clampedFore.z;

  const handWorld: CssPoint = {
    x: elbowWorld.x + Math.cos(foreArmAngle) * foreLen,
    y: elbowWorld.y + Math.sin(foreArmAngle) * foreLen,
  };

  const stickAngle = Math.atan2(targetPoint.y - handWorld.y, targetPoint.x - handWorld.x);
  const clampedHand = clampJointEuler("leftHand", {
    x: 0,
    y: 0,
    z: Math.max(-0.5, Math.min(0.5, stickAngle - foreArmAngle)),
  });

  // Rigid fixed stick length matching the 3D mesh (never stretched or shrunk)
  const stickTip: CssPoint = {
    x: handWorld.x + Math.cos(stickAngle) * rigidStickLen,
    y: handWorld.y + Math.sin(stickAngle) * rigidStickLen,
  };

  const accuracyErrorPx = Math.hypot(targetPoint.x - stickTip.x, targetPoint.y - stickTip.y);
  const occludedHead = segmentIntersectsRect(handWorld, stickTip, headRect);
  const occludedTargetBox = targetRect ? rectsOverlap(avatarRect, targetRect) : false;
  const occludedProtectedAvatar = protectedRects.some((r) => rectsOverlap(avatarRect, r));
  const occludedProtectedRod = protectedRects.some((r) =>
    segmentIntersectsRect(handWorld, stickTip, r)
  );
  const occludedProtectedContent = occludedProtectedAvatar || occludedProtectedRod;

  const reachable =
    dist <= maxReach + POINTER_ACCURACY_MARGIN_PX &&
    accuracyErrorPx <= POINTER_ACCURACY_MARGIN_PX &&
    !occludedHead &&
    !occludedTargetBox &&
    !occludedProtectedAvatar;

  return {
    reachable,
    mode: reachable ? "physical_pointer" : "anchored_fallback",
    stance,
    avatarHeightPx,
    anchorX,
    anchorY,
    shoulderWorld,
    elbowWorld,
    handWorld,
    stickTip,
    rigidStickLengthPx: rigidStickLen,
    upperArmAngle,
    foreArmAngle,
    handAngle: clampedHand.z,
    accuracyErrorPx,
    occludedHead,
    occludedProtectedContent,
    reason: reachable
      ? undefined
      : occludedHead
        ? "stick_crosses_head"
        : occludedTargetBox
          ? "avatar_overlaps_target"
          : occludedProtectedAvatar
            ? "avatar_overlaps_protected_content"
            : "beyond_rigid_stick_reach",
  };
}

export function solveConstrainedPointerReach(params: {
  hostWidth: number;
  hostHeight: number;
  targetPoint: CssPoint | null;
  targetRect?: CssRect | null;
  protectedRects?: CssRect[];
  precisionGesturesAllowed?: boolean;
  preferredStance?: ReachStance;
}): ReachSolution {
  const {
    hostWidth,
    hostHeight,
    targetPoint,
    targetRect = null,
    protectedRects = [],
    precisionGesturesAllowed = true,
    preferredStance,
  } = params;

  const safeW = Math.max(200, hostWidth);
  const safeH = Math.max(200, hostHeight);

  if (!targetPoint) {
    const base = computeSafePeripheralStance({
      hostWidth: safeW,
      hostHeight: safeH,
      targetPoint: { x: safeW * 0.5, y: safeH * 0.5 },
      stanceOverride: preferredStance ?? "lower_right",
    });
    const rigidStickLen = computeRigidStickLengthPx(base.avatarHeightPx);
    return {
      reachable: false,
      mode: "anchored_fallback",
      stance: base.stance,
      avatarHeightPx: base.avatarHeightPx,
      anchorX: base.anchorX,
      anchorY: base.anchorY,
      shoulderWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.63 },
      elbowWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.48 },
      handWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.42 },
      stickTip: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.42 - rigidStickLen },
      rigidStickLengthPx: rigidStickLen,
      upperArmAngle: 0,
      foreArmAngle: 0,
      handAngle: 0,
      accuracyErrorPx: Number.POSITIVE_INFINITY,
      occludedHead: false,
      occludedProtectedContent: false,
      reason: "no_target_point",
    };
  }

  const outOfPanel =
    targetPoint.x < -8 ||
    targetPoint.x > safeW + 8 ||
    targetPoint.y < -8 ||
    targetPoint.y > safeH + 8;

  if (!precisionGesturesAllowed || outOfPanel) {
    const base = computeSafePeripheralStance({
      hostWidth: safeW,
      hostHeight: safeH,
      targetPoint,
      stanceOverride: preferredStance ?? "lower_right",
    });
    const rigidStickLen = computeRigidStickLengthPx(base.avatarHeightPx);
    return {
      reachable: false,
      mode: "anchored_fallback",
      stance: base.stance,
      avatarHeightPx: base.avatarHeightPx,
      anchorX: base.anchorX,
      anchorY: base.anchorY,
      shoulderWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.63 },
      elbowWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.48 },
      handWorld: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.42 },
      stickTip: { x: base.anchorX, y: base.anchorY - base.avatarHeightPx * 0.42 - rigidStickLen },
      rigidStickLengthPx: rigidStickLen,
      upperArmAngle: 0,
      foreArmAngle: 0,
      handAngle: 0,
      accuracyErrorPx: Number.POSITIVE_INFINITY,
      occludedHead: false,
      occludedProtectedContent: false,
      reason: outOfPanel ? "target_out_of_panel" : "timing_confidence_disallows_precision",
    };
  }

  const firstStance: ReachStance =
    preferredStance ?? (targetPoint.x <= safeW * 0.55 ? "right_edge" : "left_edge");
  const primary = attemptReachFromStance({
    hostWidth: safeW,
    hostHeight: safeH,
    targetPoint,
    targetRect,
    stance: firstStance,
    protectedRects,
  });
  if (primary.reachable) return primary;

  const altStance: ReachStance =
    firstStance === "right_edge" || firstStance === "lower_right"
      ? "left_edge"
      : "right_edge";
  const alternate = attemptReachFromStance({
    hostWidth: safeW,
    hostHeight: safeH,
    targetPoint,
    targetRect,
    stance: altStance,
    protectedRects,
  });
  if (alternate.reachable) return alternate;

  return {
    ...primary,
    mode: "anchored_fallback",
    reachable: false,
    reason: primary.reason ?? alternate.reason ?? "unreachable_after_retry",
  };
}
