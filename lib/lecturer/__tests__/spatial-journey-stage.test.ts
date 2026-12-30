import { describe, expect, it } from "vitest";
import {
  buildSpatialStageGraph,
  STAGE_BEAT_STRIDE_X,
} from "@/lib/lecturer/spatial-stage";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

/**
 * Failure modes verified before writing tests:
 * 1. Adjacent stations crowding/overlapping (old stride was 860px with 380px+415px nodes).
 * 2. Inactive stations remaining at full opacity, causing the user to feel lost.
 * 3. Active cue target failing to highlight relative to siblings.
 * 4. Overview mode dimming non-active stations instead of revealing the full journey map.
 */
describe("Environmental journey spatial stage layout & dimming", () => {
  const outline: LectureOutlineItem[] = [
    { sectionIndex: 0, title: "Station 1", clinicalPhase: "case_hook", pageAnchor: 10 },
    { sectionIndex: 1, title: "Station 2", clinicalPhase: "mechanism", pageAnchor: 11 },
  ];

  const makeSec = (idx: number): LectureSectionSpec => ({
    sectionIndex: idx,
    title: `Station ${idx + 1}`,
    clinicalPhase: idx === 0 ? "case_hook" : "mechanism",
    pageAnchor: 10 + idx,
    status: "ready",
    narrationScript: "Mechanism explanation.",
    explanationCard: { summary: "Summary", bullets: ["Point A"] },
    boardOps: [{ t: "title", text: `Board ${idx + 1}` }],
    layeredExhibit: {
      kind: "concept_infographic",
      title: `Infographic ${idx + 1}`,
      callouts: [],
    },
    chartSpec: {
      chartType: "bar",
      series: [
        { label: "A", value: 10 },
        { label: "B", value: 25 },
      ],
    },
    highYieldSuggestions: [],
  });

  it("spaces stations widely so right-column exhibits never collide with the next station", () => {
    expect(STAGE_BEAT_STRIDE_X).toBeGreaterThanOrEqual(1400);
    const graph = buildSpatialStageGraph({
      outline,
      sections: [makeSec(0), makeSec(1)],
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.3,
      activeFocusTarget: "exhibit-0",
      isPlaying: true,
      sessionId: null,
      allowAiAnnotations: true,
    });

    const ex0 = graph.nodes.find((n) => n.id === "exhibit-0")!;
    const wb1 = graph.nodes.find((n) => n.id === "board-1")!;
    expect(wb1.position.x - (ex0.position.x + 420)).toBeGreaterThanOrEqual(450);

    // Journey edge connects station headers directly
    const journeyEdge = graph.edges.find((e) => e.id === "edge-journey-0-1");
    expect(journeyEdge?.source).toBe("station-0");
    expect(journeyEdge?.target).toBe("station-1");
  });

  it("spotlights active target at 1.0, keeps active siblings at 0.78, and dims inactive stations to 0.24", () => {
    const graph = buildSpatialStageGraph({
      outline,
      sections: [makeSec(0), makeSec(1)],
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.5,
      activeFocusTarget: "exhibit-0",
      isPlaying: true,
      sessionId: null,
      allowAiAnnotations: true,
    });

    expect(graph.nodes.find((n) => n.id === "exhibit-0")?.style?.opacity).toBe(1);
    expect(graph.nodes.find((n) => n.id === "board-0")?.style?.opacity).toBe(0.78);
    expect(graph.nodes.find((n) => n.id === "board-1")?.style?.opacity).toBe(0.24);
    expect(graph.nodes.find((n) => n.id === "station-1")?.style?.opacity).toBe(0.24);

    // Overview reveals all stations clearly
    const overviewGraph = buildSpatialStageGraph({
      outline,
      sections: [makeSec(0), makeSec(1)],
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.5,
      isOverview: true,
      isPlaying: false,
      sessionId: null,
      allowAiAnnotations: true,
    });
    expect(overviewGraph.nodes.find((n) => n.id === "board-1")?.style?.opacity).toBe(0.78);
    expect(overviewGraph.nodes.find((n) => n.id === "station-1")?.style?.opacity).toBe(1);
  });
});
