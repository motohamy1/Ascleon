import { model, Schema, models } from "mongoose";
import { IBookSegment, PersistedSegmentChunk } from "@/types";

const PersistedSegmentChunkSchema = new Schema<PersistedSegmentChunk>(
  {
    chunkId: { type: String, required: true },
    chunkIndex: { type: Number, required: true },
    text: { type: String, required: true },
    wordCount: { type: Number, required: true },
    headingHint: { type: String },
    embedding: { type: [Number], default: undefined },
  },
  { _id: false }
);

const BookSegmentSchema = new Schema<IBookSegment>(
  {
    clerkId: { type: String, required: true },
    bookId: {
      type: Schema.Types.ObjectId,
      ref: "Book",
      required: true,
      index: true,
    },
    content: { type: String, required: true },
    segmentIndex: { type: Number, required: true, index: true },
    pageNumber: { type: Number, index: true },
    wordCount: { type: Number, required: true },
    headings: { type: [String], default: [] },
    keyTerms: { type: [String], default: [] },
    clinicalEntities: { type: [String], default: [] },
    goldStandards: { type: [String], default: [] },
    summary: { type: String, default: "" },
    chunks: { type: [PersistedSegmentChunkSchema], default: [] },
    embeddingModel: { type: String },
  },
  { timestamps: true },
);

BookSegmentSchema.index({ bookId: 1, segmentIndex: 1 }, { unique: true });
BookSegmentSchema.index({ bookId: 1, pageNumber: 1 });

BookSegmentSchema.index({ bookId: 1, content: "text" });

const BookSegment =
  models.BookSegment || model<IBookSegment>("BookSegment", BookSegmentSchema);

export default BookSegment;
