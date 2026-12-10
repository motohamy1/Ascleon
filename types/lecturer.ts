import z from "zod";
import type { BoardOp } from "./lesson-board";
import type { StudyLanguage } from "@/lib/language";

export const LectureScopeSchema = z.object({
  type: z.enum(["topic", "range"]),
  topicTitle: z.string().trim().min(1).max(240).optional(),
  startPage: z.number().int().min(1),
  endPage: z.number().int().min(1),
});

export type LectureScope = z.infer<typeof LectureScopeSchema>;

export const ClinicalPhaseSchema = z.enum([
  "case_hook",
  "mechanism",
  "clinical_pearl",
  "management",
  "recall_check",
]);

export type ClinicalPhase = z.infer<typeof ClinicalPhaseSchema>;

export const FigureRectPctSchema = z.object({
  xPct: z.number().min(0).max(1),
  yPct: z.number().min(0).max(1),
  widthPct: z.number().gt(0).max(1),
  heightPct: z.number().gt(0).max(1),
});

export type FigureRectPct = z.infer<typeof FigureRectPctSchema>;

export const HighYieldSuggestionSchema = z.object({
  pageNumber: z.number().int().min(1),
  quote: z.string().trim().min(1).max(600),
  noteText: z.string().trim().min(1).max(500),
});

export type HighYieldSuggestion = z.infer<typeof HighYieldSuggestionSchema>;

export const ExplanationCardSpecSchema = z.object({
  summary: z.string().trim().min(1),
  bullets: z.array(z.string().trim().min(1)).max(8),
  katexFormulas: z.array(z.string().trim().min(1)).max(4).optional(),
});

export type ExplanationCardSpec = z.infer<typeof ExplanationCardSpecSchema>;

export const QuizCheckpointSpecSchema = z.object({
  question: z.string().trim().min(1),
  options: z.array(z.string().trim().min(1)).min(2).max(5),
  correctIndex: z.number().int().min(0).max(4),
  rationale: z.string().trim().min(1),
});

export type QuizCheckpointSpec = z.infer<typeof QuizCheckpointSpecSchema>;

export interface LectureCue {
  segmentId: string;
  nodeId: string | null;
  text: string;
  startMs: number;
  endMs: number;
}

export interface LectureSectionSpec {
  sectionIndex: number;
  title: string;
  clinicalPhase: ClinicalPhase;
  pageAnchor: number;
  narrationScript: string;
  explanationCard: ExplanationCardSpec;
  boardOps: BoardOp[];
  figureRef?: {
    pageNumber: number;
    rectPct: FigureRectPct;
  };
  quizSpec?: QuizCheckpointSpec;
  highYieldSuggestions: HighYieldSuggestion[];
  audioUrl?: string;
  audioDurationMs?: number;
  cues?: LectureCue[];
  status?: "planned" | "compiling" | "ready" | "failed";
}

export interface DetourNodeRecord {
  id: string;
  parentSectionIndex: number;
  question: string;
  title: string;
  summary: string;
  boardOps?: BoardOp[];
  createdAt: string;
}

export const LecturerPermissionsSchema = z.object({
  syncPdfPages: z.boolean(),
  allowAiAnnotations: z.boolean(),
});

export type LecturerPermissions = z.infer<typeof LecturerPermissionsSchema>;

export const LecturerViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().min(0.1).max(4),
});

export type LecturerViewport = z.infer<typeof LecturerViewportSchema>;

export interface StudyAnnotationRecord {
  _id: string;
  clerkId: string;
  bookId: string;
  bookSlug: string;
  anchorType: "pdf_page" | "canvas_node";
  pageNumber?: number;
  canvasNodeId?: string;
  quote?: string;
  content: string;
  extractedPearls?: string[];
  imageUrl?: string;
  author: "user" | "ai";
  lectureSessionId?: string;
  dismissed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QuizAttemptRecord {
  _id: string;
  clerkId: string;
  bookId: string;
  bookSlug: string;
  topicTitle: string;
  questionHash: string;
  selectedIndex: number;
  isCorrect: boolean;
  source: "studio" | "lecturer";
  lectureSessionId?: string;
  createdAt: string;
}

export interface LectureOutlineItem {
  sectionIndex: number;
  title: string;
  clinicalPhase: ClinicalPhase;
  pageAnchor: number;
}

export interface LectureSessionDTO {
  _id: string;
  clerkId: string;
  bookId: string;
  bookSlug: string;
  lessonBoardId: string;
  scopeHash: string;
  scope: LectureScope;
  language: StudyLanguage;
  voiceId: string;
  pinnedTtsModel?: string;
  currentSectionIndex: number;
  currentOffsetMs: number;
  viewport: LecturerViewport;
  permissions: LecturerPermissions;
  detourNodes: DetourNodeRecord[];
  isFreeTrial: boolean;
  status: "bootstrapping" | "active" | "completed" | "failed";
  outline: LectureOutlineItem[];
  sections: LectureSectionSpec[];
}

export function buildScopeCanonicalString(
  bookId: string,
  scope: Pick<LectureScope, "type" | "topicTitle" | "startPage" | "endPage">
): string {
  const normalizedTitle = (scope.topicTitle || "").trim().toLowerCase().replace(/\s+/g, " ");
  const start = Math.min(scope.startPage, scope.endPage);
  const end = Math.max(scope.startPage, scope.endPage);
  return `${bookId}|${scope.type}|${start}|${end}|${normalizedTitle}`;
}
