export interface CssRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CssPoint {
  x: number;
  y: number;
}

export interface ResolvedTeachTarget {
  targetId: string;
  kind: "mark" | "trace_path" | "node";
  rect: CssRect;
  point: CssPoint;
  fallback: boolean;
}

function escapeAttrValue(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function relativeRect(el: Element, hostRect: DOMRect): CssRect | null {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) return null;
  return {
    left: r.left - hostRect.left,
    top: r.top - hostRect.top,
    width: r.width,
    height: r.height,
  };
}

export function sampleContourTracePoint(
  pathEl: SVGGeometryElement,
  progress01: number,
  hostRect: { left: number; top: number }
): CssPoint | null {
  if (
    typeof pathEl.getTotalLength !== "function" ||
    typeof pathEl.getPointAtLength !== "function"
  ) {
    return null;
  }
  const total = pathEl.getTotalLength();
  if (!Number.isFinite(total) || total <= 0) return null;
  const clamped = Math.max(0, Math.min(1, progress01));
  const localPt = pathEl.getPointAtLength(total * clamped);
  const ctm = typeof pathEl.getScreenCTM === "function" ? pathEl.getScreenCTM() : null;
  if (ctm) {
    const screenX = localPt.x * ctm.a + localPt.y * ctm.c + ctm.e;
    const screenY = localPt.x * ctm.b + localPt.y * ctm.d + ctm.f;
    return {
      x: screenX - hostRect.left,
      y: screenY - hostRect.top,
    };
  }
  const bbox = pathEl.getBoundingClientRect();
  return {
    x: bbox.left - hostRect.left + localPt.x,
    y: bbox.top - hostRect.top + localPt.y,
  };
}

export function resolveTeachTargetInHost(
  host: ParentNode & { getBoundingClientRect: () => DOMRect },
  targetId: string | null | undefined,
  opts?: {
    pointerFraction?: number;
    edgeU?: number;
    edgeV?: number;
  }
): ResolvedTeachTarget | null {
  if (!targetId || !targetId.trim()) return null;
  const hostRect = host.getBoundingClientRect();
  const escaped = escapeAttrValue(targetId.trim());
  const edgeU = opts?.edgeU ?? 0.5;
  const edgeV = opts?.edgeV ?? 0.5;

  // 1. Exact ProfessorBoard mark element
  const markEl = host.querySelector(`[data-professor-mark-id="${escaped}"]`);
  if (markEl) {
    const rect = relativeRect(markEl, hostRect);
    if (rect) {
      return {
        targetId,
        kind: "mark",
        rect,
        point: {
          x: rect.left + rect.width * edgeU,
          y: rect.top + rect.height * edgeV,
        },
        fallback: false,
      };
    }
  }

  // 2. Legacy op-ID fallback mapped to the last rendered mark for that op
  const opEls =
    typeof host.querySelectorAll === "function"
      ? Array.from(host.querySelectorAll(`[data-professor-op-id="${escaped}"]`))
      : [];
  for (let i = opEls.length - 1; i >= 0; i -= 1) {
    const el = opEls[i];
    const rect = relativeRect(el, hostRect);
    if (rect) {
      return {
        targetId: el.getAttribute("data-professor-mark-id") || targetId,
        kind: "mark",
        rect,
        point: {
          x: rect.left + rect.width * edgeU,
          y: rect.top + rect.height * edgeV,
        },
        fallback: true,
      };
    }
  }

  // 3. Curved SVG contour trace path
  const pathEl = host.querySelector(`[data-professor-trace-path="${escaped}"]`);
  if (pathEl) {
    const rect = relativeRect(pathEl, hostRect);
    const tracePt = sampleContourTracePoint(
      pathEl as SVGGeometryElement,
      opts?.pointerFraction ?? 0.5,
      hostRect
    );
    if (tracePt && rect) {
      return {
        targetId,
        kind: "trace_path",
        rect,
        point: tracePt,
        fallback: false,
      };
    }
    if (rect) {
      return {
        targetId,
        kind: "trace_path",
        rect,
        point: { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 },
        fallback: true,
      };
    }
  }

  // 4. React Flow node fallback
  const nodeEl = host.querySelector(`.react-flow__node[data-id="${escaped}"]`);
  if (nodeEl) {
    const rect = relativeRect(nodeEl, hostRect);
    if (rect) {
      return {
        targetId,
        kind: "node",
        rect,
        point: {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.25,
        },
        fallback: false,
      };
    }
  }

  return null;
}
