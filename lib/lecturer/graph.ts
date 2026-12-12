import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureScope,
  LectureSectionSpec,
  LecturerPermissions,
  LecturerViewport,
  LiveCanvasArtifact,
  StudyAnnotationRecord,
} from "@/types/lecturer";

export type LecturerStreamEvent =
  | {
      type: "outline_ready";
      sessionId: string;
      lessonBoardId: string;
      scope: LectureScope;
      scopeHash: string;
      outline: LectureOutlineItem[];
      permissions: LecturerPermissions;
      viewport: LecturerViewport;
      detourNodes: DetourNodeRecord[];
      currentSectionIndex: number;
      currentOffsetMs: number;
      isFreeTrial: boolean;
    }
  | {
      type: "section_ready";
      sectionIndex: number;
      section: LectureSectionSpec;
      pinnedTtsModel?: string;
    }
  | {
      type: "error";
      error: string;
    };

export function parseLecturerNdjsonChunk(
  pendingBuffer: string,
  chunk: string
): { events: LecturerStreamEvent[]; rest: string } {
  const combined = pendingBuffer + chunk;
  const lines = combined.split("\n");
  const rest = lines.pop() ?? "";
  const events: LecturerStreamEvent[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as LecturerStreamEvent;
      if (parsed && typeof parsed === "object" && "type" in parsed) {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed line
    }
  }

  return { events, rest };
}

export interface FlowNodeSpec {
  id: string;
  type:
    | "explanationCard"
    | "liveClinicalCard"
    | "infographicChart"
    | "visualSketchComic"
    | "anatomy3d"
    | "whiteboard"
    | "visualArtifact"
    | "quiz"
    | "note"
    | "detour";
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface FlowEdgeSpec {
  id: string;
  source: string;
  sourceHandle?: string;
  target: string;
  animated?: boolean;
  style?: Record<string, unknown>;
}

export function buildLecturerFlowGraph(params: {
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  detourNodes: DetourNodeRecord[];
  annotations: StudyAnnotationRecord[];
  activeSectionIndex: number;
}): { nodes: FlowNodeSpec[]; edges: FlowEdgeSpec[] } {
  const { outline, sections, detourNodes, annotations, activeSectionIndex } = params;
  const nodes: FlowNodeSpec[] = [];
  const edges: FlowEdgeSpec[] = [];

  for (let i = 0; i < outline.length; i++) {
    const item = outline[i];
    const compiled = sections[i];
    const x = i * 460;
    const isActive = i === activeSectionIndex;
    const mainId = `beat-${i}`;

    nodes.push({
      id: mainId,
      type: "explanationCard",
      position: { x, y: 0 },
      data: {
        sectionIndex: i,
        outlineItem: item,
        section: compiled,
        isActive,
      },
    });

    if (i > 0) {
      edges.push({
        id: `rail-${i - 1}-${i}`,
        source: `beat-${i - 1}`,
        target: mainId,
        animated: isActive,
      });
    }

    if (compiled) {
      const wbId = `wb-${i}`;
      nodes.push({
        id: wbId,
        type: "whiteboard",
        position: { x, y: 240 },
        data: {
          sectionIndex: i,
          section: compiled,
          isActive,
        },
      });
      edges.push({
        id: `edge-wb-${i}`,
        source: mainId,
        sourceHandle: "bottom",
        target: wbId,
      });

      if (compiled.figureRef) {
        const figId = `fig-${i}`;
        nodes.push({
          id: figId,
          type: "visualArtifact",
          position: { x: x + 220, y: -240 },
          data: {
            sectionIndex: i,
            section: compiled,
            isActive,
          },
        });
        edges.push({
          id: `edge-fig-${i}`,
          source: mainId,
          sourceHandle: "top",
          target: figId,
        });
      }

      if (compiled.quizSpec) {
        const quizId = `quiz-${i}`;
        nodes.push({
          id: quizId,
          type: "quiz",
          position: { x: x + 220, y: 240 },
          data: {
            sectionIndex: i,
            section: compiled,
            isActive,
          },
        });
        edges.push({
          id: `edge-quiz-${i}`,
          source: mainId,
          sourceHandle: "bottom",
          target: quizId,
        });
      }
    }
  }

  // Stack detours vertically per parent beat to prevent collisions
  const detourCountByParent = new Map<number, number>();
  for (const detour of detourNodes) {
    const idx = detourCountByParent.get(detour.parentSectionIndex) || 0;
    detourCountByParent.set(detour.parentSectionIndex, idx + 1);
    const parentX = detour.parentSectionIndex * 460;
    const y = 380 + idx * 320;

    nodes.push({
      id: detour.id,
      type: "detour",
      position: { x: parentX, y },
      data: { detour },
    });
    edges.push({
      id: `edge-detour-${detour.id}`,
      source: `beat-${detour.parentSectionIndex}`,
      sourceHandle: "bottom",
      target: detour.id,
      animated: true,
      style: { strokeDasharray: "6 4" },
    });
  }

  // Place active (non-dismissed) canvas notes above their parent beat
  const noteCountBySection = new Map<number, number>();
  for (const ann of annotations) {
    if (ann.dismissed) continue;
    let parentIdx = 0;
    if (ann.canvasNodeId && ann.canvasNodeId.startsWith("beat-")) {
      const parsedIdx = Number(ann.canvasNodeId.replace("beat-", ""));
      if (Number.isFinite(parsedIdx)) parentIdx = parsedIdx;
    } else if (ann.pageNumber) {
      const matchingBeat = outline.findIndex((o) => o.pageAnchor >= ann.pageNumber!);
      if (matchingBeat >= 0) parentIdx = matchingBeat;
    }

    const offsetIdx = noteCountBySection.get(parentIdx) || 0;
    noteCountBySection.set(parentIdx, offsetIdx + 1);

    nodes.push({
      id: `note-${ann._id}`,
      type: "note",
      position: { x: parentIdx * 460 + offsetIdx * 240, y: -240 },
      data: { annotation: ann },
    });
    edges.push({
      id: `edge-note-${ann._id}`,
      source: `beat-${parentIdx}`,
      sourceHandle: "top",
      target: `note-${ann._id}`,
      style: { strokeDasharray: "3 3" },
    });
  }

  return { nodes, edges };
}

export function buildLiveCanvasFlowGraph(params: {
  items: LiveCanvasArtifact[];
  annotations: StudyAnnotationRecord[];
  activeArtifactId: string | null;
}): { nodes: FlowNodeSpec[]; edges: FlowEdgeSpec[] } {
  const { items, annotations, activeArtifactId } = params;
  const nodes: FlowNodeSpec[] = [];
  const edges: FlowEdgeSpec[] = [];

  items.forEach((item, idx) => {
    const col = Math.floor(idx / 2);
    const isLowerRow = idx % 2 === 1;
    const x = col * 470;
    const y = isLowerRow ? 340 : 0;
    const isActive = activeArtifactId === item.id || (!activeArtifactId && idx === items.length - 1);

    let nodeType: FlowNodeSpec["type"] = "liveClinicalCard";
    if (item.kind === "whiteboard") nodeType = "whiteboard";
    else if (item.kind === "infographic_chart") nodeType = "infographicChart";
    else if (item.kind === "visual_sketch") nodeType = "visualSketchComic";
    else if (item.kind === "anatomy_3d") nodeType = "anatomy3d";
    else if (item.kind === "quiz") nodeType = "quiz";

    nodes.push({
      id: item.id,
      type: nodeType,
      position: { x, y },
      data: {
        artifact: item,
        index: idx,
        isActive,
      },
    });

    if (idx > 0) {
      const prev = items[idx - 1];
      edges.push({
        id: `live-edge-${prev.id}-${item.id}`,
        source: prev.id,
        target: item.id,
        animated: isActive,
      });
    }
  });

  // Render active (non-dismissed) notes above matching artifacts (or above first slot)
  const noteCountByCol = new Map<number, number>();
  for (const ann of annotations) {
    if (ann.dismissed) continue;
    let colIdx = 0;
    if (ann.pageNumber && items.length > 0) {
      const matchIdx = items.findIndex((it) => it.pageAnchor === ann.pageNumber);
      if (matchIdx >= 0) colIdx = Math.floor(matchIdx / 2);
    }
    const rowOffset = noteCountByCol.get(colIdx) || 0;
    noteCountByCol.set(colIdx, rowOffset + 1);

    const noteId = `note-${ann._id}`;
    nodes.push({
      id: noteId,
      type: "note",
      position: { x: colIdx * 470 + rowOffset * 240, y: -250 },
      data: { annotation: ann },
    });

    const anchorItem = items[colIdx * 2] || items[0];
    if (anchorItem) {
      edges.push({
        id: `live-note-edge-${ann._id}`,
        source: anchorItem.id,
        sourceHandle: "top",
        target: noteId,
        style: { strokeDasharray: "3 3" },
      });
    }
  }

  return { nodes, edges };
}
