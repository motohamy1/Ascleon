import { Document, model, models, Schema } from "mongoose";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureScope,
  LecturerPermissions,
  LecturerStageMode,
  LecturerViewport,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
} from "@/types/lecturer";

export interface ILectureSessionDocument extends Document {
  clerkId: string;
  bookId: Schema.Types.ObjectId;
  bookSlug: string;
  lessonBoardId?: Schema.Types.ObjectId;
  pipelineVersion?: number;
  scopeHash: string;
  scope: LectureScope;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  voiceId: string;
  pinnedTtsModel?: string;
  outline: LectureOutlineItem[];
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
  createdAt: Date;
  updatedAt: Date;
}

const LectureSessionSchema = new Schema<ILectureSessionDocument>(
  {
    clerkId: { type: String, required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: "Book", required: true, index: true },
    bookSlug: { type: String, required: true },
    lessonBoardId: { type: Schema.Types.ObjectId, ref: "LessonBoard", required: false },
    pipelineVersion: { type: Number, default: 4 },
    scopeHash: { type: String, required: true },
    scope: { type: Schema.Types.Mixed, required: true },
    language: { type: String, enum: ["en", "ar", "mixed"], default: "en" },
    arabicDialect: { type: String, enum: ["egyptian", "msa"], default: "egyptian" },
    voiceId: { type: String, required: true },
    pinnedTtsModel: { type: String },
    outline: { type: Schema.Types.Mixed, default: [] },
    currentSectionIndex: { type: Number, default: 0 },
    currentOffsetMs: { type: Number, default: 0 },
    stageMode: {
      type: String,
      enum: ["doctor_focus", "canvas_focus"],
      default: "doctor_focus",
    },
    canvasItems: { type: Schema.Types.Mixed, default: [] },
    prewarmedAssets: { type: Schema.Types.Mixed, default: null },
    viewport: { type: Schema.Types.Mixed, default: () => ({ x: 0, y: 0, zoom: 1 }) },
    permissions: {
      type: Schema.Types.Mixed,
      default: () => ({ syncPdfPages: false, allowAiAnnotations: false }),
    },
    detourNodes: { type: Schema.Types.Mixed, default: [] },
    isFreeTrial: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["bootstrapping", "active", "completed", "failed"],
      default: "bootstrapping",
    },
  },
  { timestamps: true, minimize: false }
);

LectureSessionSchema.index(
  { clerkId: 1, bookId: 1, scopeHash: 1, language: 1 },
  { unique: true }
);

LectureSessionSchema.index(
  { clerkId: 1 },
  { unique: true, partialFilterExpression: { isFreeTrial: true } }
);

const LectureSession =
  models.LectureSession ||
  model<ILectureSessionDocument>("LectureSession", LectureSessionSchema);

export default LectureSession;
