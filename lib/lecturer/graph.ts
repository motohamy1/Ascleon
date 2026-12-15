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
  const itemNodeMap = new Map<string, FlowNodeSpec>();

  items.forEach((item, idx) => {
    const col = Math.floor(idx / 2);
    const isLowerRow = idx % 2 === 1;
    const defaultPos = { x: col * 470, y: isLowerRow ? 520 : 0 };
    const pos = item.position ? { x: item.position.x, y: item.position.y } : defaultPos;
    const isActive = activeArtifactId === item.id || (!activeArtifactId && idx === items.length - 1);

    let nodeType: FlowNodeSpec["type"] = "liveClinicalCard";
    if (item.kind === "whiteboard") nodeType = "whiteboard";
    else if (item.kind === "infographic_chart") nodeType = "infographicChart";
    else if (item.kind === "visual_sketch") nodeType = "visualSketchComic";
    else if (item.kind === "anatomy_3d") nodeType = "anatomy3d";
    else if (item.kind === "quiz") nodeType = "quiz";

    const node: FlowNodeSpec = {
      id: item.id,
      type: nodeType,
      position: pos,
      data: {
        artifact: item,
        index: idx,
        isActive,
      },
    };
    nodes.push(node);
    itemNodeMap.set(item.id, node);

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

  const noteCountByAnchor = new Map<string, number>();
  const fallbackAnchor =
    (activeArtifactId ? itemNodeMap.get(activeArtifactId) : undefined) ||
    nodes[nodes.length - 1];

  for (const ann of annotations) {
    if (ann.dismissed) continue;

    let anchorNode: FlowNodeSpec | undefined;
    if (ann.canvasNodeId) {
      anchorNode = itemNodeMap.get(ann.canvasNodeId);
    }
    if (!anchorNode && ann.pageNumber && items.length > 0) {
      const matchedItem = items.find((it) => it.pageAnchor === ann.pageNumber);
      if (matchedItem) {
        anchorNode = itemNodeMap.get(matchedItem.id);
      }
    }
    if (!anchorNode) {
      anchorNode = fallbackAnchor;
    }

    const anchorKey = anchorNode ? anchorNode.id : "__root__";
    const rowOffset = noteCountByAnchor.get(anchorKey) || 0;
    noteCountByAnchor.set(anchorKey, rowOffset + 1);

    const hasUpperCardAbove = Boolean(
      anchorNode &&
        anchorNode.position.y >= 460 &&
        nodes.some(
          (n) =>
            n.id !== anchorNode!.id &&
            Math.abs(n.position.x - anchorNode!.position.x) < 120 &&
            n.position.y < anchorNode!.position.y - 260
        )
    );

    const baseX = anchorNode ? anchorNode.position.x : 0;
    const baseY = anchorNode
      ? hasUpperCardAbove
        ? anchorNode.position.y + 430
        : anchorNode.position.y - 215
      : -rowOffset * 165;

    const noteId = `note-${ann._id}`;
    nodes.push({
      id: noteId,
      type: "note",
      position: {
        x: anchorNode ? baseX + rowOffset * 245 : 0,
        y: baseY,
      },
      data: { annotation: ann },
    });

    if (anchorNode) {
      edges.push({
        id: `live-note-edge-${ann._id}`,
        source: anchorNode.id,
        sourceHandle: hasUpperCardAbove ? "bottom" : "top",
        target: noteId,
        style: { strokeDasharray: "3 3" },
      });
    }
  }

  return { nodes, edges };
}
