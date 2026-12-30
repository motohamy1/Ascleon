import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProfessorReview } from "@/components/lecturer/stage/ProfessorReview";
import type { ProfessorRecapModel } from "@/lib/lecturer/professor/recap";

vi.mock("@/components/reader/StudyWorkspaceContext", () => ({
  useStudyWorkspace: () => ({
    recordQuizAttempt: vi.fn(),
  }),
}));

/**
 * Failure mode that crashed the dev server log:
 * ProfessorReview accessed recap.distinctions.length / recap.topicNodes.map on incomplete payloads.
 */
describe("ProfessorReview malformed recap crash guard", () => {
  it("renders gracefully even when distinctions or topicNodes are missing at runtime", () => {
    const partialRecap = {
      sessionComplete: false,
      totalSectionCount: 2,
      readySectionCount: 1,
      quarantinedCount: 0,
    } as unknown as ProfessorRecapModel;

    const html = renderToStaticMarkup(
      React.createElement(ProfessorReview, {
        recap: partialRecap,
        sessionId: "sess-1",
        topicTitle: "Heart Failure",
        onReplayLesson: () => {},
        onExploreConceptMap: () => {},
        onChangeScope: () => {},
        onRevisitSection: () => {},
        onJumpToSourcePage: () => {},
      })
    );

    expect(html).toContain("Key Distinctions Taught (0)");
    expect(html).toContain("1/2 beats ready");
  });
});
