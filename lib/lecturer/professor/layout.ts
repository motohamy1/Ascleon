import { computeAvatarHeightPx } from "./reach";
import type { CssRect } from "./targets";

export interface StageInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export function computeSafeStageRect(
  hostWidth: number,
  hostHeight: number,
  insets?: StageInsets
): CssRect {
  const top = Math.max(0, insets?.top ?? 0);
  const right = Math.max(0, insets?.right ?? 0);
  const bottom = Math.max(0, insets?.bottom ?? 0);
  const left = Math.max(0, insets?.left ?? 0);
  return {
    left,
    top,
    width: Math.max(0, hostWidth - left - right),
    height: Math.max(0, hostHeight - top - bottom),
  };
}

export function computeAvatarBudget(usableHeight: number): {
  maxHeightPx: number;
  recommendedHeightPx: number;
  heightRatio: number;
} {
  const safeH = Math.max(1, usableHeight);
  const maxHeightPx = Math.floor(safeH * 0.2);
  const recommendedHeightPx = Math.min(maxHeightPx, computeAvatarHeightPx(safeH));
  return {
    maxHeightPx,
    recommendedHeightPx,
    heightRatio: recommendedHeightPx / safeH,
  };
}

function rectsOverlapArea(a: CssRect, b: CssRect): number {
  const xOverlap = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

export function checkAvatarOcclusion(
  avatarRect: CssRect,
  contentRects: Array<{ id: string; rect: CssRect }>
): {
  occluded: boolean;
  overlappingIds: string[];
  maxOverlapAreaPx: number;
} {
  const overlappingIds: string[] = [];
  let maxOverlapAreaPx = 0;
  for (const item of contentRects) {
    const area = rectsOverlapArea(avatarRect, item.rect);
    if (area > 0) {
      overlappingIds.push(item.id);
      if (area > maxOverlapAreaPx) maxOverlapAreaPx = area;
    }
  }
  return {
    occluded: overlappingIds.length > 0,
    overlappingIds,
    maxOverlapAreaPx,
  };
}

export function verifyTypographyFloor(params: {
  bodyFontPx: number;
  secondaryFontPx: number;
}): {
  ok: boolean;
  bodyOk: boolean;
  secondaryOk: boolean;
  violations: string[];
} {
  const bodyOk = params.bodyFontPx >= 16;
  const secondaryOk = params.secondaryFontPx >= 14;
  const violations: string[] = [];
  if (!bodyOk) violations.push(`Body text ${params.bodyFontPx}px is below 16px floor.`);
  if (!secondaryOk) violations.push(`Secondary text ${params.secondaryFontPx}px is below 14px floor.`);
  return {
    ok: bodyOk && secondaryOk,
    bodyOk,
    secondaryOk,
    violations,
  };
}
