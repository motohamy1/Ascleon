import z from "zod";
import type { BoardOp } from "./lesson-board";
import type { BeatVectorData } from "./whiteboard-video";
import type { StudyLanguage } from "@/lib/language";
import type { InkStroke } from "@/lib/board/prng-sketch";

export const LECTURER_LIVE_PIPELINE_VERSION = 5;

export interface ScopedPageDigest {
  pageNumber: number;
  headings?: string[];
  textSnippet?: string;
  hasVisualHint?: boolean;
}

export interface ActiveLecturerQuestion {
  id: string;
  kind: "quiz" | "oral";
  artifactId?: string;
  question: string;
  hint?: string;
  options?: string[];
  correctIndex?: number;
  rationale?: string;
  pageAnchor?: number;
  askedAt: number;
}

export const LecturerStageModeSchema = z.enum(["doctor_focus", "canvas_focus"]);
export type LecturerStageMode = z.infer<typeof LecturerStageModeSchema>;

export type DoctorMood =
  | "explaining"
  | "storytelling"
  | "drawing"
  | "emphasizing"
  | "questioning"
  | "listening"
  | "thinking";

export interface InfographicChartSpec {
  chartType: "bar" | "line";
  yLabel?: string;
  series: Array<{
    label: string;
    value: number;
    tone?: "neutral" | "normal" | "pathology";
  }>;
  takeaway?: string;
}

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

export type CameraShotKind =
  | "doctor_closeup"
  | "thought_idea"
  | "board_focus"
  | "exhibit_spotlight"
  | "checkpoint_stage"
  | "journey_overview";

export const LecturerCueStageModeSchema = z.enum(["direct_talk", "board_mode"]);
export type LecturerCueStageMode = z.infer<typeof LecturerCueStageModeSchema>;

export const DoctorGestureKindSchema = z.enum([
  "podium_talk",
  "thinking_bubble",
  "point_board",
  "perch_card",
  "climb_exhibit",
  "ask_student",
  "celebrate",
]);
export type DoctorGestureKind = z.infer<typeof DoctorGestureKindSchema>;

export type ExhibitKindV3 =
  | "whiteboard"
  | "pdf_figure"
  | "layered_illustration"
  | "analogy_comic"
  | "clinical_chart"
  | "anatomy_3d";

export interface DirectorCueKeyframe {
  atFraction: number;
  shot: CameraShotKind;
  gesture: DoctorGestureKind;
  focusTarget?: string;
  thoughtText?: string;
}

export const ThoughtWidgetSpecSchema = z.object({
  label: z.string().trim().min(1).max(60),
  insight: z.string().trim().min(1).max(240),
  tone: z.enum(["intuition", "trap", "pearl"]).default("intuition"),
});

export type ThoughtWidgetSpec = z.infer<typeof ThoughtWidgetSpecSchema>;

export const SocraticCheckInSpecSchema = z.object({
  prompt: z.string().trim().min(1).max(280),
  options: z.array(z.string().trim().min(1).max(160)).min(2).max(4).optional(),
  correctIndex: z.number().int().min(0).max(3).optional(),
  expectedInsight: z.string().trim().min(1).max(260).optional(),
  feedbackCorrect: z.string().trim().min(1).max(280).optional(),
  feedbackIncorrect: z.string().trim().min(1).max(280).optional(),
  feedbackSkip: z.string().trim().min(1).max(280).optional(),
});

export type SocraticCheckInSpec = z.infer<typeof SocraticCheckInSpecSchema>;

export const TeachingCueSchema = z.object({
  id: z.string().trim().min(1).max(64),
  spokenText: z.string().trim().min(1).max(1200),
  stageMode: LecturerCueStageModeSchema,
  gesture: DoctorGestureKindSchema,
  focusTarget: z.string().trim().max(80).optional(),
  thoughtBubble: ThoughtWidgetSpecSchema.optional(),
  revealOpIndices: z.array(z.number().int().min(0).max(12)).optional(),
  socraticCheckIn: SocraticCheckInSpecSchema.optional(),
  pdfQuote: z.string().trim().max(240).optional(),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
});

export type TeachingCue = z.infer<typeof TeachingCueSchema>;

export const LayeredExhibitCalloutSchema = z.object({
  id: z.string().trim().min(1).max(40),
  xPct: z.number().min(5).max(95),
  yPct: z.number().min(5).max(95),
  label: z.string().trim().min(1).max(60),
  detail: z.string().trim().max(140).optional(),
  tone: z.enum(["normal", "pathology", "pearl"]).default("normal"),
});

export type LayeredExhibitCallout = z.infer<typeof LayeredExhibitCalloutSchema>;

export interface LayeredExhibitPayload {
  kind: ExhibitKindV3;
  title: string;
  caption?: string;
  imageUrl?: string;
  callouts: LayeredExhibitCallout[];
  organKey?: string;
  fallbackMode?: "board_diagram";
}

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
  thoughtWidget?: ThoughtWidgetSpec;
  exhibitKind?: ExhibitKindV3;
  visualPrompt?: string;
  layeredExhibit?: LayeredExhibitPayload;
  directorTrack?: DirectorCueKeyframe[];
  figureRef?: {
    pageNumber: number;
    rectPct: FigureRectPct;
  };
  quizSpec?: QuizCheckpointSpec;
  highYieldSuggestions: HighYieldSuggestion[];
  teachingCues?: TeachingCue[];
  audioUrl?: string;
  audioDurationMs?: number;
  audioStatus?: "ready" | "failed";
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

export interface LiveCanvasArtifact {
  id: string;
  kind:
    | "whiteboard"
    | "clinical_card"
    | "infographic_chart"
    | "visual_sketch"
    | "anatomy_3d"
    | "quiz"
    | "note_prompt";
  title: string;
  pageAnchor?: number;
  createdAt: string;
  status?: "loading" | "ready";
  position?: { x: number; y: number };
  userInkStrokes?: InkStroke[];
  boardOps?: BoardOp[];
  cardVariant?: "summary" | "comparison" | "pearl";
  summary?: string;
  bullets?: string[];
  katexFormulas?: string[];
  leftTitle?: string;
  rightTitle?: string;
  comparisonRows?: Array<{ left: string; right: string }>;
  chartSpec?: InfographicChartSpec;
  visualKind?: "analogy_comic" | "medical_sketch" | "pdf_figure";
  caption?: string;
  comicPanels?: Array<{ badge?: string; caption: string }>;
  sketchPrompt?: string;
  vectorData?: BeatVectorData;
  figureRef?: {
    pageNumber: number;
    rectPct: FigureRectPct;
  };
  anatomy3dSpec?: {
    organKey: string;
    subtitle?: string;
  };
  quizSpec?: QuizCheckpointSpec;
  answeredIndex?: number;
  noteSuggestion?: HighYieldSuggestion;
}

export interface PrewarmedAssetBank {
  roadmap: LectureOutlineItem[];
  assets: LiveCanvasArtifact[];
}

export interface LectureOutlineItem {
  sectionIndex: number;
  title: string;
  clinicalPhase: ClinicalPhase;
  pageAnchor: number;
  mustTeach?: string[];
  forbiddenDuplicates?: string[];
  openingBridge?: string;
  closingHandoff?: string;
}

export interface MasterLecturePlan {
  title: string;
  objective: string;
  caseThread: string;
  outline: LectureOutlineItem[];
}

export interface LectureSessionDTO {
  _id: string;
  clerkId: string;
  bookId: string;
  bookSlug: string;
  lessonBoardId?: string;
  pipelineVersion?: number;
  scopeHash: string;
  scope: LectureScope;
  language: StudyLanguage;
  voiceId: string;
  pinnedTtsModel?: string;
  currentSectionIndex: number;
  currentOffsetMs: number;
  stageMode?: LecturerStageMode;
  canvasItems?: LiveCanvasArtifact[];
  prewarmedAssets?: PrewarmedAssetBank | null;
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
