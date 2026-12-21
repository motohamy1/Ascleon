import { describe, expect, it } from "vitest";
import { clampPageToScope, resolveLectureScope } from "@/lib/lecturer/scope";

describe("Lecture Scope Hard Lock", () => {
  it("preserves explicit range 145-154 when caller supplies full PDF totalPages", () => {
    const scope = resolveLectureScope({
      book: { title: "Harrison", totalPages: 121 },
      currentPage: 121,
      totalPages: Math.max(121, 320, 154),
      requestedScope: {
        type: "range",
        startPage: 145,
        endPage: 154,
        topicTitle: "Pages 145-154",
      },
    });

    expect(scope.startPage).toBe(145);
    expect(scope.endPage).toBe(154);
    expect(scope.type).toBe("range");
  });

  it("clamps any out-of-scope pageAnchor strictly into [startPage, endPage]", () => {
    const scope = { startPage: 145, endPage: 154 };
    expect(clampPageToScope(121, scope)).toBe(145);
    expect(clampPageToScope(149, scope)).toBe(149);
    expect(clampPageToScope(199, scope)).toBe(154);
  });
});
