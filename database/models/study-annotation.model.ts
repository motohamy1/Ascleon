import { Document, model, models, Schema } from "mongoose";

export interface IStudyAnnotationDocument extends Document {
  clerkId: string;
  bookId: Schema.Types.ObjectId;
  bookSlug: string;
  anchorType: "pdf_page" | "canvas_node";
  pageNumber?: number;
  canvasNodeId?: string;
  quote?: string;
  content: string;
  extractedPearls?: string[];
  imageUrl?: string;
  author: "user" | "ai";
  lectureSessionId?: Schema.Types.ObjectId;
  dismissed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const StudyAnnotationSchema = new Schema<IStudyAnnotationDocument>(
  {
    clerkId: { type: String, required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: "Book", required: true, index: true },
    bookSlug: { type: String, required: true },
    anchorType: {
      type: String,
      enum: ["pdf_page", "canvas_node"],
      required: true,
    },
    pageNumber: { type: Number },
    canvasNodeId: { type: String },
    quote: { type: String },
    content: { type: String, required: true },
    extractedPearls: { type: [String], default: [] },
    imageUrl: { type: String },
    author: {
      type: String,
      enum: ["user", "ai"],
      default: "user",
      required: true,
    },
    lectureSessionId: { type: Schema.Types.ObjectId, ref: "LectureSession" },
    dismissed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

StudyAnnotationSchema.index({ clerkId: 1, bookSlug: 1, pageNumber: 1 });
StudyAnnotationSchema.index({ clerkId: 1, lectureSessionId: 1 });

const StudyAnnotation =
  models.StudyAnnotation ||
  model<IStudyAnnotationDocument>("StudyAnnotation", StudyAnnotationSchema);

export default StudyAnnotation;
