import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  buildCuesFromNarration,
  buildInitialBeatOutlineFromSegments,
  buildLecturerTopicCandidates,
  compileLectureSection,
  MAX_DETOURS_PER_SESSION,
  MAX_HIGH_YIELD_PER_SECTION,
  resolveLectureScope,
} from "@/lib/lecturer/compiler";

const {
  mockCallStructuredJson,
  mockSynthesizeLecturerBeatAudio,
  mockAuth,
  mockConnectToDatabase,
  mockFindSessionById,
  mockUpdateOneSession,
  mockGetLecturerAccess,
} = vi.hoisted(() => ({
  mockCallStructuredJson: vi.fn(),
  mockSynthesizeLecturerBeatAudio: vi.fn(),
  mockAuth: vi.fn(),
  mockConnectToDatabase: vi.fn().mockResolvedValue(undefined),
  mockFindSessionById: vi.fn(),
  mockUpdateOneSession: vi.fn(),
  mockGetLecturerAccess: vi.fn().mockResolvedValue({ allowed: true, mode: "admin-preview" }),
}));

vi.mock("@/lib/whiteboard/ai-client", () => ({
  callStructuredJson: mockCallStructuredJson,
  callGeminiTtsAudioWithMeta: vi.fn(),
}));

vi.mock("@/lib/lecturer/bilingual-voice", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lecturer/bilingual-voice")>(
    "@/lib/lecturer/bilingual-voice"
  );
  return {
    ...actual,
    synthesizeLecturerBeatAudio: mockSynthesizeLecturerBeatAudio,
  };
});

vi.mock("@/lib/ai/rag/book-rag-retriever", () => ({
  retrieveFromBookRAG: vi.fn().mockResolvedValue({ combinedContext: "" }),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
}));

vi.mock("@/lib/lecturer/feature-gate", () => ({
  getLecturerAccess: mockGetLecturerAccess,
}));

vi.mock("@/database/mongoose", () => ({
  connectToDatabase: mockConnectToDatabase,
}));

vi.mock("@/database/models/lecture-session.model", () => ({
  default: {
    findById: mockFindSessionById,
    updateOne: mockUpdateOneSession,
  },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: {
    findOne: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ content: "DKA insulin starts if K >= 3.3" }),
      }),
    }),
  },
}));

describe("Phase 2: Scope Resolution, Compiler & Detour Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves 10-25 page topics from blueprint without splitting at 12 pages and falls back to 12p for unindexed books", () => {
    const multiChapterBook = {
      title: "Internal Medicine",
      totalPages: 600,
      blueprint: {
        topicMap: {
          topics: [
            { title: "DKA Management", startPage: 310, endPage: 330 }, // 21 pages
          ],
        },
      },
    };

    const topicScope = resolveLectureScope({
      book: multiChapterBook,
      currentPage: 315,
      totalPages: 600,
    });
    expect(topicScope).toEqual({
      type: "topic",
      topicTitle: "DKA Management",
      startPage: 310,
      endPage: 330,
    });

    const unindexedScope = resolveLectureScope({
      book: { title: "Raw PDF", totalPages: 40 },
      currentPage: 10,
      totalPages: 40,
    });
    expect(unindexedScope).toEqual({
      type: "range",
      topicTitle: "Raw PDF (pp. 10-21)",
      startPage: 10,
      endPage: 21,
    });
  });

  it("builds monotonic cues spanning [0, durationMs]", () => {
    const cues = buildCuesFromNarration(
      0,
      "First sentence explains DKA. Second sentence covers potassium. Third checks insulin.",
      9000
    );
    expect(cues).toHaveLength(3);
    expect(cues[0].startMs).toBe(0);
    expect(cues[2].endMs).toBe(9000);
    expect(cues[0].endMs).toBe(cues[1].startMs);
    expect(cues[1].endMs).toBe(cues[2].startMs);
  });

  it("clamps highYieldSuggestions to max 2 and degrades gracefully on TTS failure", async () => {
    mockCallStructuredJson.mockImplementation(async ({ validate }) => {
      const raw = {
        narrationScript: "Check potassium before giving insulin in DKA.",
        explanationCard: {
          summary: "Check K+ >= 3.3 first.",
          bullets: ["Hold insulin if K+ < 3.3"],
        },
        boardOps: [{ t: "title", text: "DKA Potassium Rule" }],
        highYieldSuggestions: [
          { pageNumber: 316, quote: "q1", noteText: "n1" },
          { pageNumber: 316, quote: "q2", noteText: "n2" },
          { pageNumber: 317, quote: "q3", noteText: "n3" },
          { pageNumber: 318, quote: "q4", noteText: "n4" },
        ],
      };
      return { data: validate(raw), model: "gemini-4-hydrogen" };
    });

    mockSynthesizeLecturerBeatAudio.mockRejectedValue(new Error("TTS rate limit"));

    const result = await compileLectureSection({
      lessonBoardId: "board_1",
      sectionIndex: 0,
      outlineItem: {
        sectionIndex: 0,
        title: "Potassium Rule",
        clinicalPhase: "clinical_pearl",
        pageAnchor: 316,
      },
      bookTitle: "Medicine",
      scope: { type: "topic", topicTitle: "DKA", startPage: 310, endPage: 330 },
      language: "en",
      voiceId: "Kore",
      segments: [{ pageNumber: 316, content: "Check K+ < 3.3", goldStandards: ["K+ < 3.3"] }],
    });

    expect(result.section.highYieldSuggestions).toHaveLength(MAX_HIGH_YIELD_PER_SECTION);
    expect(result.section.audioUrl).toBeUndefined();
    expect(result.section.audioDurationMs).toBeGreaterThanOrEqual(6000);
    expect(result.section.status).toBe("ready");
  });

  it("enforces auth (401) and max 10 detours (429) on POST /detour", async () => {
    const { POST } = await import("@/app/api/lecturer/sessions/[sessionId]/detour/route");

    mockAuth.mockResolvedValueOnce({ userId: null });
    const req401 = new NextRequest("http://localhost/api/lecturer/sessions/s1/detour", {
      method: "POST",
      body: JSON.stringify({ parentSectionIndex: 0, question: "Why?" }),
    });
    const res401 = await POST(req401, { params: Promise.resolve({ sessionId: "s1" }) });
    expect(res401.status).toBe(401);

    mockAuth.mockResolvedValueOnce({ userId: "user_1" });
    mockFindSessionById.mockReturnValueOnce({
      lean: vi.fn().mockResolvedValue({
        _id: "s1",
        clerkId: "user_1",
        detourNodes: new Array(MAX_DETOURS_PER_SESSION).fill({ id: "d" }),
      }),
    });
    const req429 = new NextRequest("http://localhost/api/lecturer/sessions/s1/detour", {
      method: "POST",
      body: JSON.stringify({ parentSectionIndex: 0, question: "Why?" }),
    });
    const res429 = await POST(req429, { params: Promise.resolve({ sessionId: "s1" }) });
    expect(res429.status).toBe(429);
  });

  it("clamps lecture ranges to MAX_LECTURER_PAGE_SPAN (25) to prevent topic drift", () => {
    const scope = resolveLectureScope({
      book: { title: "Long Lecture Deck", totalPages: 80 },
      currentPage: 1,
      totalPages: 80,
      requestedScope: {
        type: "range",
        topicTitle: "Full Deck",
        startPage: 1,
        endPage: 45,
      },
    });
    expect(scope.startPage).toBe(1);
    expect(scope.endPage).toBe(25);
  });

  it("deduplicates overlapping blueprint topics and falls back to segment headings", () => {
    const fromBlueprint = buildLecturerTopicCandidates({
      blueprint: {
        topicMap: {
          topics: [
            { title: "Heart Failure", startPage: 10, endPage: 20 },
            { title: "Heart Failure Duplicate", startPage: 10, endPage: 20 },
          ],
        },
        chapterMap: [{ title: "Heart Failure", startPage: 10, endPage: 20 }],
      },
      totalPages: 50,
    });
    expect(fromBlueprint).toHaveLength(1);
    expect(fromBlueprint[0].title).toBe("Heart Failure");

    const fromSegments = buildLecturerTopicCandidates({
      blueprint: null,
      segments: [
        { pageNumber: 1, headings: ["Shock Pathophysiology"] },
        { pageNumber: 2, headings: ["Shock Pathophysiology"] },
        { pageNumber: 3, headings: ["Sepsis Resuscitation"] },
      ],
      totalPages: 10,
    });
    expect(fromSegments).toHaveLength(2);
    expect(fromSegments[0]).toEqual({
      title: "Shock Pathophysiology",
      startPage: 1,
      endPage: 2,
    });
  });

  it("builds at least 5 ordered beats covering the requested scope", () => {
    const outline = buildInitialBeatOutlineFromSegments(
      [
        { pageNumber: 10, headings: ["Intro"], clinicalEntities: ["DKA"] },
        { pageNumber: 14, headings: ["Insulin Shift"], clinicalEntities: ["Potassium"] },
        { pageNumber: 19, headings: ["Bicarbonate Rules"] },
      ],
      { type: "range", topicTitle: "DKA", startPage: 10, endPage: 20 }
    );
    expect(outline.length).toBeGreaterThanOrEqual(5);
    expect(outline[0].pageAnchor).toBe(10);
    expect(outline[outline.length - 1].pageAnchor).toBe(20);
    expect(outline[outline.length - 1].clinicalPhase).toBe("recall_check");
  });
});
