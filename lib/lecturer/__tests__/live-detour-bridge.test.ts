import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resolveProfessorVoiceId } from "@/lib/lecturer/bilingual-voice";
import { buildSpatialStageGraph } from "@/lib/lecturer/spatial-stage";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

const {
  mockAuth,
  mockGetLecturerAccess,
  mockFindSessionById,
  mockUpdateOneSession,
  mockCompileTextDetour,
} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockGetLecturerAccess: vi.fn().mockResolvedValue({ allowed: true, mode: "admin-preview" }),
  mockFindSessionById: vi.fn(),
  mockUpdateOneSession: vi.fn(),
  mockCompileTextDetour: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
}));

vi.mock("@/lib/lecturer/feature-gate", () => ({
  getLecturerAccess: mockGetLecturerAccess,
}));

vi.mock("@/database/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/database/models/lecture-session.model", () => ({
  default: {
    findById: mockFindSessionById,
    updateOne: mockUpdateOneSession,
  },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: { findOne: vi.fn() },
}));

vi.mock("@/lib/lecturer/compiler", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lecturer/compiler")>(
    "@/lib/lecturer/compiler"
  );
  return {
    ...actual,
    compileTextDetour: mockCompileTextDetour,
  };
});

describe("Phase 4: Same-Voice Pinning, Adaptive Quiz Hook & Live Detour Persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pins live voice strictly to Charon (Prof. Kareem) or Sulafat (Prof. Salma)", () => {
    expect(resolveProfessorVoiceId("Charon")).toBe("Charon");
    expect(resolveProfessorVoiceId("Sulafat")).toBe("Sulafat");
    expect(resolveProfessorVoiceId("Puck")).toBe("Charon");
    expect(resolveProfessorVoiceId("Aoede")).toBe("Sulafat");
  });

  it("forwards onAnswerSectionQuiz callback into quiz-${i} nodes in buildSpatialStageGraph", () => {
    const onAnswerSectionQuiz = vi.fn();
    const outline: LectureOutlineItem[] = [
      { sectionIndex: 0, title: "DKA Potassium", clinicalPhase: "recall_check", pageAnchor: 316 },
    ];
    const sections: LectureSectionSpec[] = [
      {
        sectionIndex: 0,
        title: "DKA Potassium",
        clinicalPhase: "recall_check",
        pageAnchor: 316,
        narrationScript: "Check potassium first.",
        explanationCard: { summary: "Check K+", bullets: ["Hold if < 3.3"] },
        boardOps: [{ t: "title", text: "DKA" }],
        quizSpec: {
          question: "When to hold insulin?",
          options: ["K+ < 3.3", "K+ > 5.0"],
          correctIndex: 0,
          rationale: "Insulin lowers serum K+.",
        },
        highYieldSuggestions: [],
      },
    ];

    const { nodes } = buildSpatialStageGraph({
      outline,
      sections,
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.9,
      isPlaying: true,
      onAnswerSectionQuiz,
    });

    const quizNode = nodes.find((n) => n.id === "quiz-0");
    expect(quizNode).toBeDefined();
    expect((quizNode?.data as { onAnswerSectionQuiz?: unknown }).onAnswerSectionQuiz).toBe(
      onAnswerSectionQuiz
    );
  });

  it("persists pre-built Live Q&A artifacts on POST /detour without invoking compileTextDetour", async () => {
    const { POST } = await import("@/app/api/lecturer/sessions/[sessionId]/detour/route");

    mockAuth.mockResolvedValueOnce({ userId: "user_1" });
    mockFindSessionById.mockReturnValueOnce({
      lean: vi.fn().mockResolvedValue({
        _id: "sess_1",
        clerkId: "user_1",
        detourNodes: [],
      }),
    });
    mockUpdateOneSession.mockResolvedValueOnce({ modifiedCount: 1 });

    const req = new NextRequest("http://localhost/api/lecturer/sessions/sess_1/detour", {
      method: "POST",
      body: JSON.stringify({
        parentSectionIndex: 1,
        question: "Why does serum K+ look normal?",
        artifact: {
          title: "Live Q&A · Potassium Shift",
          summary: "Insulin deficiency shifts K+ extracellularly despite total body depletion.",
        },
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ sessionId: "sess_1" }) });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.detour).toMatchObject({
      parentSectionIndex: 1,
      question: "Why does serum K+ look normal?",
      title: "Live Q&A · Potassium Shift",
    });
    expect(mockCompileTextDetour).not.toHaveBeenCalled();
  });
});
