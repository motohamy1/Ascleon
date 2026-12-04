import type { LessonTone } from "@/types/lesson-board";

export interface LabelAnchorInput {
  id: string;
  label: string;
  tone: LessonTone;
  ax: number;
  ay: number;
  visible: boolean;
}

export interface SolvedLabelPosition {
  id: string;
  label: string;
  tone: LessonTone;
  /** Original projected 3D anchor point in viewport pixels */
  ax: number;
  ay: number;
  /** Collision-resolved pill center in viewport pixels */
  px: number;
  py: number;
  w: number;
  h: number;
  visible: boolean;
  leaderDist: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return lo > hi ? (lo + hi) * 0.5 : Math.max(lo, Math.min(hi, v));
}

function estimatePillSize(label: string): { w: number; h: number } {
  const cleanLen = Math.min(28, Math.max(3, label.trim().length));
  return {
    w: clamp(Math.round(cleanLen * 6.8 + 26), 68, 206),
    h: 26,
  };
}

/**
 * Pure pixel-space 2D AABB repulsion solver that eliminates overlapping 3D pins
 * while keeping crisp leader-line tethers back to each structure's exact 3D anchor.
 */
export function solveLabelLayout(
  anchors: LabelAnchorInput[],
  viewportW: number,
  viewportH: number
): SolvedLabelPosition[] {
  const w = Math.max(240, viewportW);
  const h = Math.max(180, viewportH);
  const topSafe = 18;
  const bottomSafe = 44;
  const sidePad = 10;

  const solved: SolvedLabelPosition[] = anchors.map((a) => {
    const size = estimatePillSize(a.label);
    const halfW = size.w / 2;
    const halfH = size.h / 2;
    const cx = clamp(a.ax, sidePad + halfW, w - sidePad - halfW);
    const cy = clamp(a.ay, topSafe + halfH, h - bottomSafe - halfH);
    return {
      id: a.id,
      label: a.label,
      tone: a.tone,
      ax: a.ax,
      ay: a.ay,
      px: cx,
      py: cy,
      w: size.w,
      h: size.h,
      visible: a.visible,
      leaderDist: Math.hypot(cx - a.ax, cy - a.ay),
    };
  });

  const visibleList = solved.filter((s) => s.visible);
  const gapX = 10;
  const gapY = 8;

  for (let pass = 0; pass < 22; pass++) {
    let moved = false;
    for (let i = 0; i < visibleList.length; i++) {
      const a = visibleList[i];
      for (let j = i + 1; j < visibleList.length; j++) {
        const b = visibleList[j];
        const minSepX = (a.w + b.w) * 0.5 + gapX;
        const minSepY = (a.h + b.h) * 0.5 + gapY;

        const dx = b.px - a.px;
        const dy = b.py - a.py;
        const overlapX = minSepX - Math.abs(dx);
        const overlapY = minSepY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX * 0.85) {
            const dirY = dy === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dy);
            const stepY = overlapY * 0.54 + 0.5;
            a.py -= dirY * stepY;
            b.py += dirY * stepY;
          } else {
            const dirX = dx === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dx);
            const stepX = overlapX * 0.52 + 0.5;
            a.px -= dirX * stepX;
            b.px += dirX * stepX;
            const nudgeY = (j % 2 === 0 ? 1 : -1) * Math.min(overlapY * 0.25, 4);
            a.py -= nudgeY;
            b.py += nudgeY;
          }

          a.px = clamp(a.px, sidePad + a.w / 2, w - sidePad - a.w / 2);
          a.py = clamp(a.py, topSafe + a.h / 2, h - bottomSafe - a.h / 2);
          b.px = clamp(b.px, sidePad + b.w / 2, w - sidePad - b.w / 2);
          b.py = clamp(b.py, topSafe + b.h / 2, h - bottomSafe - b.h / 2);
        }
      }
    }
    if (!moved) break;
  }

  for (const s of solved) {
    s.leaderDist = Math.hypot(s.px - s.ax, s.py - s.ay);
  }

  return solved;
}
