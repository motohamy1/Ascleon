import { Document, model, models, Schema } from "mongoose";

export interface IQuizAttemptDocument extends Document {
  clerkId: string;
  bookId: Schema.Types.ObjectId;
  bookSlug: string;
  topicTitle: string;
  questionHash: string;
  selectedIndex: number;
  isCorrect: boolean;
  source: "studio" | "lecturer";
  lectureSessionId?: Schema.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const QuizAttemptSchema = new Schema<IQuizAttemptDocument>(
  {
    clerkId: { type: String, required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: "Book", required: true, index: true },
    bookSlug: { type: String, required: true },
    topicTitle: { type: String, default: "" },
    questionHash: { type: String, required: true },
    selectedIndex: { type: Number, required: true },
    isCorrect: { type: Boolean, required: true },
    source: {
      type: String,
      enum: ["studio", "lecturer"],
      required: true,
    },
    lectureSessionId: { type: Schema.Types.ObjectId, ref: "LectureSession" },
  },
  { timestamps: true }
);

QuizAttemptSchema.index({ clerkId: 1, bookId: 1, createdAt: -1 });
QuizAttemptSchema.index({ clerkId: 1, bookId: 1, isCorrect: 1 });

const QuizAttempt =
  models.QuizAttempt ||
  model<IQuizAttemptDocument>("QuizAttempt", QuizAttemptSchema);

export default QuizAttempt;
