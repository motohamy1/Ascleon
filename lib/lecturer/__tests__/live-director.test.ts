import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  buildDoctorAscleonCharacter,
  disposeDoctorCharacter,
  updateDoctorCharacterAnimation,
} from "@/lib/lecturer/doctor-character-3d";
import {
  buildDrAscleonSystemInstruction,
  materializeArtifactFromToolCall,
} from "@/lib/lecturer/live-director";
import { buildLiveCanvasFlowGraph } from "@/lib/lecturer/graph";
import type {
  LiveCanvasArtifact,
  PrewarmedAssetBank,
  StudyAnnotationRecord,
} from "@/types/lecturer";

const { mockAuth, mockGetLecturerAccess } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockGetLecturerAccess: vi.fn(),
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
  default: { findOne: vi.fn() },
}));

vi.mock("@/database/models/book.model", () => ({
  default: { findById: vi.fn() },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: { find: vi.fn() },
}));

describe("Live 3D Dr. Ascleon Lecturer Architecture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("constructs 3D Dr. Ascleon rig with great moustache, animates jaw/wings from RMS, and disposes cleanly", () => {
    const rig = buildDoctorAscleonCharacter();
    expect(rig.root.name).toBe("DrAscleonRoot");
    expect(rig.moustacheGroup.name).toBe("GreatMoustache");
    expect(rig.moustacheLeftWing).toBeDefined();
    expect(rig.moustacheRightWing).toBeDefined();
    expect(rig.disposables.geometries.length).toBeGreaterThan(10);

    // Simulate active speech RMS over several frames
    for (let i = 0; i < 6; i++) {
      updateDoctorCharacterAnimation(rig, {
        timeSec: 1.2 + i * 0.05,
        dt: 0.05,
        outputRms: 0.18,
        inputRms: 0,
        mood: "emphasizing",
        isSpeaking: true,
        isListening: false,
        isPaused: false,
      });
    }
    expect(rig.jaw.rotation.x).toBeGreaterThan(0.01);
    expect(Math.abs(rig.moustacheLeftWing.rotation.z)).toBeGreaterThan(0.01);
    expect(Math.abs(rig.moustacheRightWing.rotation.z)).toBeGreaterThan(0.01);

    // Simulate silence decay
    for (let i = 0; i < 30; i++) {
      updateDoctorCharacterAnimation(rig, {
        timeSec: 2 + i * 0.05,
        dt: 0.05,
        outputRms: 0,
        inputRms: 0,
        mood: "explaining",
        isSpeaking: false,
        isListening: false,
        isPaused: false,
      });
    }
    expect(rig.jaw.rotation.x).toBeLessThan(0.01);

    expect(() => disposeDoctorCharacter(rig)).not.toThrow();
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
    expect(instruction).toContain("Mixed - Egyptian Medical Code-Switching");
    expect(instruction).toContain("doctor_focus");
    expect(instruction).toContain('assetId="wb-1"');
    expect(instruction).toContain("allowAiAnnotations: OFF");
  });

  it("materializes prewarmed whiteboards as well as ad-hoc charts, 3D anatomy, analogy comics, and quizzes", () => {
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
    expect(organ?.kind).toBe("anatomy_3d");
    expect(organ?.anatomy3dSpec?.organKey).toBe("pancreas");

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

  it("builds staggered non-overlapping Live Canvas nodes and filters dismissed annotations", () => {
    const items: LiveCanvasArtifact[] = [
      { id: "a1", kind: "whiteboard", title: "WB", pageAnchor: 141, createdAt: "t" },
      { id: "a2", kind: "clinical_card", title: "Card", pageAnchor: 142, createdAt: "t" },
      { id: "a3", kind: "quiz", title: "Quiz", pageAnchor: 143, createdAt: "t" },
    ];
    const annotations: StudyAnnotationRecord[] = [
      {
        _id: "n1",
        clerkId: "u",
        bookId: "b",
        bookSlug: "s",
        anchorType: "pdf_page",
        pageNumber: 141,
        content: "Check K+",
        author: "ai",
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
    expect(nodes.find((n) => n.id === "a2")?.position).toEqual({ x: 0, y: 340 });
    expect(nodes.find((n) => n.id === "a3")?.position).toEqual({ x: 470, y: 0 });
    expect(nodes.some((n) => n.id === "note-n1")).toBe(true);
    expect(nodes.some((n) => n.id === "note-n2")).toBe(false);
    expect(edges.some((e) => e.source === "a2" && e.target === "a3")).toBe(true);
  });

  it("enforces auth (401) and feature gate (403) on POST /live-token", async () => {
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
  });
});
