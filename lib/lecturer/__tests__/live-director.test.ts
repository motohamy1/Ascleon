import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  nearestPerch,
  planEdgeTour,
  planLeap,
  pointAnchor,
  sampleSegment,
  type RoamAnchor,
} from "@/lib/lecturer/doctor-roamer";
import {
  buildDrAscleonSystemInstruction,
  formatScopedSegmentsForDirector,
  LECTURER_DIRECTOR_TOOL_DECLARATIONS,
  materializeArtifactFromToolCall,
} from "@/lib/lecturer/live-director";
import { buildLiveCanvasFlowGraph } from "@/lib/lecturer/graph";
import { DEFAULT_LECTURER_VOICE, LECTURER_VOICES } from "@/lib/voice-config";
import { isValidWhiteboardVoice } from "@/lib/whiteboard/voices";
import type {
  LiveCanvasArtifact,
  PrewarmedAssetBank,
  StudyAnnotationRecord,
} from "@/types/lecturer";

const {
  mockAuth,
  mockGetLecturerAccess,
  mockLectureSessionFindOne,
  mockBookFindById,
  mockSegmentFind,
  mockAuthTokensCreate,
} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockGetLecturerAccess: vi.fn(),
  mockLectureSessionFindOne: vi.fn(),
  mockBookFindById: vi.fn(),
  mockSegmentFind: vi.fn(),
  mockAuthTokensCreate: vi.fn(),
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
  default: { findOne: mockLectureSessionFindOne },
}));

vi.mock("@/database/models/book.model", () => ({
  default: { findById: mockBookFindById },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: { find: mockSegmentFind },
}));

vi.mock("@/lib/security/rate-limit", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
}));

vi.mock("@google/genai", async () => {
  const actual = await vi.importActual<typeof import("@google/genai")>("@google/genai");
  return {
    ...actual,
    GoogleGenAI: vi.fn().mockImplementation(() => ({
      authTokens: {
        create: mockAuthTokensCreate,
      },
    })),
  };
});

describe("Live 3D Dr. Ascleon Lecturer Architecture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("samples a leap that starts and ends on its anchors and arcs above the line", () => {
    const resolve = (a: RoamAnchor) => (a.kind === "point" ? { x: a.x, y: a.y } : null);
    const seg = planLeap(pointAnchor(0, 400), pointAnchor(600, 400), 10, 600);
    const start = sampleSegment(seg, 10, resolve)!;
    const mid = sampleSegment(seg, 10 + seg.duration * 0.5, resolve)!;
    const end = sampleSegment(seg, 10 + seg.duration, resolve)!;
    expect(start.x).toBeCloseTo(0, 0);
    expect(end.x).toBeCloseTo(600, 0);
    expect(end.y).toBeCloseTo(400, 0);
    expect(mid.y).toBeLessThan(400);
    expect(mid.lift).toBeGreaterThan(20);
    expect(end.moving).toBe(false);
  });

  it("plans an edge tour that climbs down and back up the card edge", () => {
    const tour = planEdgeTour(".card", -1, 0, 0.3);
    expect(tour.map((s) => s.move)).toEqual(["walk", "climb", "climb", "walk"]);
    expect(tour[1].to).toMatchObject({ kind: "node", u: 0, v: 0.62 });
    expect(tour[3].to).toMatchObject({ kind: "node", u: 0.3, v: 0 });
    expect(tour[2].startAt).toBeGreaterThan(tour[1].startAt);
  });

  it("picks the nearest card top edge to land on after a drop", () => {
    const rects = [
      { selector: "a", rect: { left: 0, top: 300, width: 200, height: 100 } },
      { selector: "b", rect: { left: 500, top: 100, width: 200, height: 100 } },
    ];
    expect(nearestPerch({ x: 520, y: 140 }, rects, 240)?.selector).toBe("b");
    expect(nearestPerch({ x: 2000, y: 2000 }, rects, 240)).toBeNull();
  });

  it("builds mixed Arabic-English Dr. Ascleon instruction enforcing voice-only opening and prewarmed asset manifest", () => {
    const bank: PrewarmedAssetBank = {
      roadmap: [
        {
          sectionIndex: 0,
          title: "DKA Pathophysiology",
          clinicalPhase: "mechanism",
          pageAnchor: 142,
        },
      ],
      assets: [
        {
          id: "wb-1",
          kind: "whiteboard",
          title: "Insulin Deficiency Cascade",
          pageAnchor: 142,
          createdAt: "2026-12-12T00:00:00Z",
          status: "ready",
          boardOps: [{ t: "title", text: "Insulin Deficiency Cascade" }],
        },
      ],
    };

    const instruction = buildDrAscleonSystemInstruction({
      bookTitle: "Davidson Medicine",
      scope: {
        type: "topic",
        topicTitle: "Diabetes Mellitus",
        startPage: 140,
        endPage: 155,
      },
      language: "mixed",
      segmentsText: "--- Page 142 ---\nDKA diagnostic triad.",
      permissions: { syncPdfPages: false, allowAiAnnotations: false },
      prewarmedBank: bank,
    });

    expect(instruction).toContain("Dr. Ascleon");
    expect(instruction).toContain("Mixed - Egyptian Colloquial + English Medical Terms");
    expect(instruction).toContain("doctor_focus");
    expect(instruction).toContain('assetId="wb-1"');
    expect(instruction).toContain("allowAiAnnotations: OFF");
  });

  it("materializes prewarmed whiteboards as well as ad-hoc charts, analogy comics, and quizzes (no 3D in Lecturer)", () => {
    const prewarmed: PrewarmedAssetBank = {
      roadmap: [],
      assets: [
        {
          id: "wb-1",
          kind: "whiteboard",
          title: "Beta Cell Autoimmunity",
          pageAnchor: 141,
          createdAt: "2026-12-12T00:00:00Z",
          status: "ready",
          boardOps: [{ t: "title", text: "Beta Cell Autoimmunity" }],
        },
      ],
    };

    const wb = materializeArtifactFromToolCall(
      "present_whiteboard",
      { assetId: "wb-1", title: "Beta Cell Autoimmunity" },
      prewarmed
    );
    expect(wb?.kind).toBe("whiteboard");
    expect(wb?.boardOps?.[0]).toEqual({ t: "title", text: "Beta Cell Autoimmunity" });

    const chart = materializeArtifactFromToolCall("present_infographic_chart", {
      title: "Diagnostic Glucose Cutoffs",
      yLabel: "mg/dL",
      labels: ["Normal", "Prediabetes", "Diabetes"],
      values: [99, 115, 126],
      tones: ["normal", "neutral", "pathology"],
      pageAnchor: 141,
    });
    expect(chart?.kind).toBe("infographic_chart");
    expect(chart?.chartSpec?.series).toHaveLength(3);
    expect(chart?.chartSpec?.series[2].tone).toBe("pathology");

    const organ = materializeArtifactFromToolCall("present_visual_illustration", {
      visualKind: "anatomy_3d",
      title: "Pancreatic Islet Architecture",
      caption: "Beta cells produce insulin.",
      organKey: "pancreas",
    });
    expect(organ?.kind).toBe("visual_sketch");

    const comic = materializeArtifactFromToolCall("present_visual_illustration", {
      visualKind: "analogy_comic",
      title: "Insulin Key & GLUT4 Lock",
      caption: "Glucose stays stuck outside muscle cells.",
      panel1: "Key missing from lock",
      panel2: "Glucose piles up in bloodstream",
    });
    expect(comic?.kind).toBe("visual_sketch");
    expect(comic?.comicPanels).toHaveLength(2);
    expect(comic?.status).toBe("loading");

    const quiz = materializeArtifactFromToolCall("present_checkpoint_quiz", {
      question: "When must insulin be held in DKA?",
      options: ["K+ < 3.3", "K+ > 5.2"],
      correctIndex: 0,
      rationale: "Insulin drives potassium intracellularly.",
    });
    expect(quiz?.kind).toBe("quiz");
    expect(quiz?.quizSpec?.correctIndex).toBe(0);
  });

  it("preserves dragged artifact positions, anchors notes by canvasNodeId, and filters dismissed annotations", () => {
    const items: LiveCanvasArtifact[] = [
      { id: "a1", kind: "whiteboard", title: "WB", pageAnchor: 141, createdAt: "t" },
      {
        id: "a2",
        kind: "clinical_card",
        title: "Card",
        pageAnchor: 142,
        createdAt: "t",
        position: { x: 185, y: 520 },
      },
      { id: "a3", kind: "quiz", title: "Quiz", pageAnchor: 143, createdAt: "t" },
    ];
    const annotations: StudyAnnotationRecord[] = [
      {
        _id: "n1",
        clerkId: "u",
        bookId: "b",
        bookSlug: "s",
        anchorType: "canvas_node",
        canvasNodeId: "a2",
        pageNumber: 141,
        content: "Card note",
        author: "user",
        dismissed: false,
        createdAt: "t",
        updatedAt: "t",
      },
      {
        _id: "n2",
        clerkId: "u",
        bookId: "b",
        bookSlug: "s",
        anchorType: "pdf_page",
        pageNumber: 141,
        content: "Dismissed",
        author: "ai",
        dismissed: true,
        createdAt: "t",
        updatedAt: "t",
      },
    ];

    const { nodes, edges } = buildLiveCanvasFlowGraph({
      items,
      annotations,
      activeArtifactId: "a3",
    });

    expect(nodes.find((n) => n.id === "a1")?.position).toEqual({ x: 0, y: 0 });
    expect(nodes.find((n) => n.id === "a2")?.position).toEqual({ x: 185, y: 520 });
    expect(nodes.find((n) => n.id === "a3")?.position).toEqual({ x: 470, y: 0 });

    const noteNode = nodes.find((n) => n.id === "note-n1");
    expect(noteNode?.position).toEqual({ x: 185, y: 520 - 215 });
    expect(edges.some((e) => e.source === "a2" && e.target === "note-n1")).toBe(true);
    expect(nodes.some((n) => n.id === "note-n2")).toBe(false);
    expect(edges.some((e) => e.source === "a2" && e.target === "a3")).toBe(true);
  });

  it("enforces auth, filters navigate_and_teach_visual conflict, and returns normalized toolDeclarations on POST /live-token", async () => {
    const { POST } = await import(
      "@/app/api/lecturer/sessions/[sessionId]/live-token/route"
    );

    mockAuth.mockResolvedValueOnce({ userId: null });
    const req401 = new NextRequest(
      "http://localhost/api/lecturer/sessions/507f1f77bcf86cd799439011/live-token",
      { method: "POST" }
    );
    const res401 = await POST(req401, {
      params: Promise.resolve({ sessionId: "507f1f77bcf86cd799439011" }),
    });
    expect(res401.status).toBe(401);

    mockAuth.mockResolvedValueOnce({ userId: "user_1" });
    mockGetLecturerAccess.mockResolvedValueOnce({ allowed: false, mode: "locked" });
    const req403 = new NextRequest(
      "http://localhost/api/lecturer/sessions/507f1f77bcf86cd799439011/live-token",
      { method: "POST" }
    );
    const res403 = await POST(req403, {
      params: Promise.resolve({ sessionId: "507f1f77bcf86cd799439011" }),
    });
    expect(res403.status).toBe(403);

    process.env.GEMINI_API_KEY = "test-gemini-key";
    mockAuth.mockResolvedValueOnce({ userId: "user_1" });
    mockGetLecturerAccess.mockResolvedValueOnce({ allowed: true, mode: "dev" });
    mockLectureSessionFindOne.mockReturnValueOnce({
      lean: vi.fn().mockResolvedValue({
        _id: "507f1f77bcf86cd799439011",
        clerkId: "user_1",
        bookId: "507f1f77bcf86cd799439012",
        bookSlug: "davidson",
        scope: { type: "topic", topicTitle: "DKA", startPage: 140, endPage: 145 },
        language: "mixed",
        voiceId: "Puck",
        permissions: { syncPdfPages: true, allowAiAnnotations: true },
        prewarmedAssets: null,
      }),
    });
    mockBookFindById.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ title: "Davidson Medicine", domain: "Internal Medicine" }),
      }),
    });
    mockSegmentFind.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        sort: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue([
            { pageNumber: 140, content: "DKA triad: hyperglycemia, ketosis, acidosis." },
          ]),
        }),
      }),
    });
    mockAuthTokensCreate.mockResolvedValueOnce({ name: "authTokens/mock-token-123" });

    const reqOk = new NextRequest(
      "http://localhost/api/lecturer/sessions/507f1f77bcf86cd799439011/live-token",
      {
        method: "POST",
        body: JSON.stringify({ language: "mixed", voiceName: "Puck" }),
      }
    );
    const resOk = await POST(reqOk, {
      params: Promise.resolve({ sessionId: "507f1f77bcf86cd799439011" }),
    });
    expect(resOk.status).toBe(200);
    const body = await resOk.json();
    expect(body.token).toBe("authTokens/mock-token-123");
    expect(body.transportMode).toBe("constrained-ephemeral");
    expect(body.systemInstruction).toBeUndefined();
    expect(body.toolDeclarations).toBeUndefined();

    const tokenCall = mockAuthTokensCreate.mock.calls[0]?.[0] as {
      config?: {
        lockAdditionalFields?: string[];
        liveConnectConstraints?: {
          config?: {
            tools?: Array<{ functionDeclarations?: Array<{ name: string }> }>;
          };
        };
      };
    };
    expect(tokenCall?.config?.lockAdditionalFields).toBeUndefined();
    const lockedDecls =
      tokenCall?.config?.liveConnectConstraints?.config?.tools?.[0]?.functionDeclarations || [];
    const declNames = lockedDecls.map((d) => d.name);
    expect(declNames).not.toContain("navigate_and_teach_visual");
    expect(declNames).toContain("control_source_study");
    expect(declNames).toContain("present_whiteboard");
    expect(declNames).toContain("present_clinical_card");
  }, 15_000);

  it("curates strictly 2 professor voices (Charon & Sulafat) defaulting to Charon", () => {
    expect(DEFAULT_LECTURER_VOICE).toBe("Charon");
    expect(LECTURER_VOICES).toHaveLength(2);
    expect(LECTURER_VOICES.map((v) => v.id)).toEqual(["Charon", "Sulafat"]);
    for (const v of LECTURER_VOICES) {
      expect(isValidWhiteboardVoice(v.id)).toBe(true);
    }
  });

  it("formats all pages beyond 12 and tags figure/table pages for visual inspection", () => {
    const pages = Array.from({ length: 25 }, (_, i) => ({
      pageNumber: i + 1,
      content:
        i === 18
          ? "Figure 4.2 shows the pressure-volume loop across preload changes."
          : `Clinical mechanism discussion on page ${i + 1} with sufficient explanatory length for testing.`,
      goldStandards: i === 20 ? ["Hold insulin if K+ < 3.3"] : [],
    }));
    const formatted = formatScopedSegmentsForDirector(pages);
    expect(formatted).toContain("--- Page 19 ---");
    expect(formatted).toContain("--- Page 25 ---");
    expect(formatted).toContain("VISUAL/FIGURE ON PAGE 19");
    expect(formatted).toContain("HIGH-YIELD EXAM ANCHOR");
  });

  it("includes ask_student_question tool and encodes mic-aware deep teaching rules", () => {
    const names = LECTURER_DIRECTOR_TOOL_DECLARATIONS.map((d) => d.name);
    expect(names).toContain("ask_student_question");

    const mutedInstruction = buildDrAscleonSystemInstruction({
      bookTitle: "Davidson",
      scope: { type: "topic", topicTitle: "Shock", startPage: 1, endPage: 15 },
      language: "mixed",
      segmentsText: "--- Page 1 ---\nShock overview.",
      permissions: { syncPdfPages: true, allowAiAnnotations: true },
      isMicMuted: true,
    });
    expect(mutedInstruction).toContain("MUTED");
    expect(mutedInstruction).toContain("4-LAYER DEEP ATTENDING PEDAGOGY");
    expect(mutedInstruction).toContain("ask_student_question");
  });

  it("separates row 0 and row 1 cards without vertical overlap", () => {
    const items: LiveCanvasArtifact[] = [
      { id: "r0", kind: "clinical_card", title: "Top", pageAnchor: 1, createdAt: "t" },
      { id: "r1", kind: "whiteboard", title: "Bottom", pageAnchor: 2, createdAt: "t" },
    ];
    const { nodes } = buildLiveCanvasFlowGraph({
      items,
      annotations: [],
      activeArtifactId: "r1",
    });
    expect(nodes.find((n) => n.id === "r0")?.position).toEqual({ x: 0, y: 0 });
    expect(nodes.find((n) => n.id === "r1")?.position).toEqual({ x: 0, y: 520 });
  });
});
