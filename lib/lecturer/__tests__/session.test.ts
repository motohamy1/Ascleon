import { describe, expect, it } from "vitest";
import {
  buildLecturerFlowGraph,
  parseLecturerNdjsonChunk,
} from "@/lib/lecturer/graph";
import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureSectionSpec,
  StudyAnnotationRecord,
} from "@/types/lecturer";

describe("Phase 4: Lecturer NDJSON Stream & Canvas Graph Layout", () => {
  it("parses partial and multi-line NDJSON chunks accurately", () => {
    const line1 = JSON.stringify({
      type: "section_ready",
      sectionIndex: 0,
      section: { sectionIndex: 0, title: "Intro" },
    });
    const line2 = JSON.stringify({ type: "error", error: "Test error" });

    const firstPass = parseLecturerNdjsonChunk("", line1 + "\n" + line2.slice(0, 10));
    expect(firstPass.events).toHaveLength(1);
    expect(firstPass.events[0].type).toBe("section_ready");
    expect(firstPass.rest).toBe(line2.slice(0, 10));

    const secondPass = parseLecturerNdjsonChunk(
      firstPass.rest,
      line2.slice(10) + "\n"
    );
    expect(secondPass.events).toHaveLength(1);
    expect(secondPass.events[0]).toEqual({ type: "error", error: "Test error" });
    expect(secondPass.rest).toBe("");
  });

  it("lays out beats horizontally, stacks detours vertically without overlap, and filters dismissed annotations", () => {
    const outline: LectureOutlineItem[] = [
      { sectionIndex: 0, title: "Beat 1", clinicalPhase: "case_hook", pageAnchor: 312 },
      { sectionIndex: 1, title: "Beat 2", clinicalPhase: "mechanism", pageAnchor: 314 },
    ];

    const sections: Array<LectureSectionSpec | undefined> = [
      {
        sectionIndex: 0,
        title: "Beat 1",
        clinicalPhase: "case_hook",
        pageAnchor: 312,
        narrationScript: "Hook",
        explanationCard: { summary: "Summary", bullets: ["B1"] },
        boardOps: [{ t: "title", text: "Beat 1" }],
        quizSpec: {
          question: "Q1?",
          options: ["A", "B"],
          correctIndex: 0,
          rationale: "R",
        },
        highYieldSuggestions: [],
      },
      undefined,
    ];

    const detourNodes: DetourNodeRecord[] = [
      {
        id: "det-1",
        parentSectionIndex: 0,
        question: "Why K+?",
        title: "Potassium Shift",
        summary: "Insulin shifts K+",
        createdAt: "2026-12-09T00:00:00Z",
      },
      {
        id: "det-2",
        parentSectionIndex: 0,
        question: "Bicarbonate?",
        title: "Bicarb Threshold",
        summary: "pH < 6.9",
        createdAt: "2026-12-09T00:01:00Z",
      },
    ];

    const annotations: StudyAnnotationRecord[] = [
      {
        _id: "ann-keep",
        clerkId: "u1",
        bookId: "b1",
        bookSlug: "med",
        anchorType: "pdf_page",
        pageNumber: 312,
        content: "Keep me",
        author: "ai",
        dismissed: false,
        createdAt: "2026-12-09T00:00:00Z",
        updatedAt: "2026-12-09T00:00:00Z",
      },
      {
        _id: "ann-dismissed",
        clerkId: "u1",
        bookId: "b1",
        bookSlug: "med",
        anchorType: "pdf_page",
        pageNumber: 312,
        content: "Hidden",
        author: "ai",
        dismissed: true,
        createdAt: "2026-12-09T00:00:00Z",
        updatedAt: "2026-12-09T00:00:00Z",
      },
    ];

    const { nodes } = buildLecturerFlowGraph({
      outline,
      sections,
      detourNodes,
      annotations,
      activeSectionIndex: 0,
    });

    const beat0 = nodes.find((n) => n.id === "beat-0");
    const beat1 = nodes.find((n) => n.id === "beat-1");
    expect(beat0?.position).toEqual({ x: 0, y: 0 });
    expect(beat1?.position).toEqual({ x: 460, y: 0 });

    const det1 = nodes.find((n) => n.id === "det-1");
    const det2 = nodes.find((n) => n.id === "det-2");
    expect(det1?.position).toEqual({ x: 0, y: 380 });
    expect(det2?.position).toEqual({ x: 0, y: 700 });

    expect(nodes.some((n) => n.id === "note-ann-keep")).toBe(true);
    expect(nodes.some((n) => n.id === "note-ann-dismissed")).toBe(false);
  });
});
