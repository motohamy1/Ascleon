import z from "zod";
import type { BoardOp } from "./lesson-board";
import type { BeatVectorData } from "./whiteboard-video";
import type { StudyLanguage } from "@/lib/language";
import type { InkStroke } from "@/lib/board/prng-sketch";

export const LECTURER_LIVE_PIPELINE_VERSION = 5;
export const LECTURER_V2_PIPELINE_VERSION = 6;
export const LECTURER_MIN_PRELOAD_BEATS = 3;
export const LECTURER_LOOKAHEAD_BEATS = 2;
export const LECTURER_VISUAL_TIMEOUT_MS = 20_000;
export const LECTURER_INTERLUDE_SILENCE_MS = 15_000;
export const LECTURER_INTERLUDE_COUNTDOWN_MS = 5_000;
export const LECTURER_MAX_INTERLUDES_PER_SESSION = 10;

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
  cueTimeline?: CueTimelineV2;
  visualExhibit?: VisualExhibitSpecV2;
  groundingSources?: GroundingSourceRef[];
  socraticPrompt?: SocraticCheckinSpec;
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
  scope: Pick<LectureScope, "startPage" | "endPage"> &
    Partial<Pick<LectureScope, "type" | "topicTitle">>
): string {
  const start = Math.min(scope.startPage, scope.endPage);
  const end = Math.max(scope.startPage, scope.endPage);
  return `${bookId}|${start}|${end}`;
}

// ---------------------------------------------------------------------------
// AI Lecturer V2 Contracts (Wayfinder Locked Spec: #10, #11, #12, #15)
// ---------------------------------------------------------------------------

export const LectureLifecycleStateSchema = z.enum([
  "PICKING_SCOPE",
  "PREPARING",
  "PLAYING",
  "PAUSED",
  "INTERLUDE",
  "COMPLETED",
  "ERROR",
]);

export type LectureLifecycleState = z.infer<typeof LectureLifecycleStateSchema>;

export const OculusVisemeSchema = z.enum([
  "viseme_sil",
  "viseme_PP",
  "viseme_FF",
  "viseme_TH",
  "viseme_DD",
  "viseme_kk",
  "viseme_CH",
  "viseme_SS",
  "viseme_nn",
  "viseme_RR",
  "viseme_aa",
  "viseme_E",
  "viseme_I",
  "viseme_O",
  "viseme_U",
]);

export type OculusViseme = z.infer<typeof OculusVisemeSchema>;

export const ProfessorGestureClipSchema = z.enum([
  "idle_breath",
  "explain_gesture",
  "point_board",
  "emphasize_beat",
  "think_chin",
  "leap_tuck",
]);

export type ProfessorGestureClip = z.infer<typeof ProfessorGestureClipSchema>;

export interface VisemeCue {
  startMs: number;
  endMs: number;
  viseme: OculusViseme;
  weight?: number;
}

export interface GestureCue {
  atMs: number;
  clip: ProfessorGestureClip;
  targetExhibitId?: string;
}

export interface ExhibitCue {
  atMs: number;
  exhibitId: string;
  op:
    | "reveal_panel"
    | "draw_stroke"
    | "highlight_pin"
    | "show_bubble"
    | "reveal_curve";
  progressMs: number;
  payloadIndex?: number;
}

export interface CameraCue {
  atMs: number;
  mode: "spotlight" | "podium";
  focusExhibitId?: string;
  zoom: number;
  easeMs: number;
}

export interface InteractiveCue {
  atMs: number;
  type:
    | "note_toast"
    | "checkpoint_quiz"
    | "socratic_checkin"
    | "micro_recap";
  artifactId?: string;
}

export interface CueTimelineV2 {
  visemeTrack: VisemeCue[];
  gestureTrack: GestureCue[];
  exhibitTrack: ExhibitCue[];
  cameraTrack: CameraCue[];
  interactiveTrack: InteractiveCue[];
  sentenceBoundariesMs: number[];
}

export interface InterludeSnapshot {
  beatIndex: number;
  sentenceStartMs: number;
  cameraState: LecturerViewport;
  exhibitProgressIndex: number;
}

export interface InterludeExhibitCard {
  id: string;
  parentBeatIndex: number;
  title: string;
  summary: string;
  bullets?: string[];
  comparisonRows?: Array<{ left: string; right: string }>;
  createdAt: string;
}

export type PreparationLobbyPhase =
  | "analyzing_scope"
  | "grounding_references"
  | "generating_media"
  | "ready";

export interface PreparationLobbyState {
  phase: PreparationLobbyPhase;
  readyBeats: number;
  targetBufferBeats: number;
  totalBeats: number;
  canStart: boolean;
}

export interface GroundingSourceRef {
  title: string;
  source: string;
  year?: string;
  url?: string;
  pmid?: string;
}

export type VisualExhibitKindV2 =
  | "chalk_diagram"
  | "analogy_comic"
  | "medical_illustration"
  | "physiology_curve"
  | "comparison_table"
  | "recap_map";

export interface VisualExhibitSpecV2 {
  id: string;
  kind: VisualExhibitKindV2;
  title: string;
  imageUrl?: string | null;
  fallbackMode?: "chalk_svg";
  calloutPins?: Array<{ xPct: number; yPct: number; label: string }>;
  speechBubbles?: Array<{ panelIndex: number; speaker?: string; text: string }>;
}

export interface SocraticCheckinSpec {
  question: string;
  quickChips: string[];
  idealTakeaway: string;
}
