import { createHash } from "crypto";
import { buildScopeCanonicalString, type LectureScope } from "@/types/lecturer";

export function computeScopeHash(
  bookId: string,
  scope: Pick<LectureScope, "type" | "topicTitle" | "startPage" | "endPage">
): string {
  return createHash("sha256")
    .update(buildScopeCanonicalString(bookId, scope))
    .digest("hex")
    .slice(0, 32);
}

export function computeQuestionHash(question: string): string {
  return createHash("sha256")
    .update(question.trim().toLowerCase().replace(/\s+/g, " "))
    .digest("hex")
    .slice(0, 24);
}
