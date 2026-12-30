import { describe, expect, it } from "vitest";
import {
  detectUserManualPdfMove,
  planProfessorPdfSync,
  resolveEvidenceInScopedPages,
} from "@/lib/lecturer/professor/evidence";

describe("T2: Grounded Book Sync, Deduplication & Manual Override", () => {
  const scope = { startPage: 10, endPage: 15 };
  const pages = [
    {
      physicalPageIndex: 10,
      displayedPageLabel: "10",
      printedPage: "88",
      text: "Check potassium before starting insulin. Hold insulin if K+ < 3.3 mEq/L.",
    },
    {
      physicalPageIndex: 12,
      displayedPageLabel: "12",
      printedPage: "90",
      text: "Add bicarbonate only for severe acidemia pH < 6.9. Hold insulin if K+ < 3.3 mEq/L.",
    },
  ];

  it("navigates once for two consecutive cues on the same verified page", () => {
    const ev1 = resolveEvidenceInScopedPages({
      quote: "Check potassium before starting insulin",
      scope,
      pages,
    });
    const first = planProfessorPdfSync({
      resolvedEvidence: [ev1],
      fallbackSectionAnchor: 11,
      scope,
      syncPdfPages: true,
      currentPdfPage: 11,
      lastAutoSyncedPage: null,
      pdfOwnedByUser: false,
    });
    expect(first.action).toBe("navigate");
    expect(first.targetPage).toBe(10);
    expect(first.evidenceStatus).toBe("verified");
    expect(first.printedPage).toBe("88");

    const second = planProfessorPdfSync({
      resolvedEvidence: [ev1],
      fallbackSectionAnchor: 11,
      scope,
      syncPdfPages: true,
      currentPdfPage: 10,
      lastAutoSyncedPage: 10,
      pdfOwnedByUser: false,
    });
    expect(second.action).toBe("none");
    expect(second.targetPage).toBe(10);
    expect(second.reason).toBe("already_on_verified_page");
  });

  it("transitions to a different verified page cleanly", () => {
    const ev2 = resolveEvidenceInScopedPages({
      quote: "Add bicarbonate only for severe acidemia",
      scope,
      pages,
    });
    const intent = planProfessorPdfSync({
      resolvedEvidence: [ev2],
      fallbackSectionAnchor: 10,
      scope,
      syncPdfPages: true,
      currentPdfPage: 10,
      lastAutoSyncedPage: 10,
      pdfOwnedByUser: false,
    });
    expect(intent.action).toBe("navigate");
    expect(intent.targetPage).toBe(12);
    expect(intent.evidenceStatus).toBe("verified");
  });

  it("refuses auto-jump and section-anchor fallback on ambiguous repeated quotes", () => {
    const ambig = resolveEvidenceInScopedPages({
      quote: "Hold insulin if K+ < 3.3 mEq/L",
      scope,
      pages,
    });
    expect(ambig.status).toBe("ambiguous");

    const intent = planProfessorPdfSync({
      resolvedEvidence: [ambig],
      fallbackSectionAnchor: 10,
      scope,
      syncPdfPages: true,
      currentPdfPage: 11,
      lastAutoSyncedPage: null,
      pdfOwnedByUser: false,
    });
    expect(intent.action).toBe("none");
    expect(intent.targetPage).toBeNull();
    expect(intent.evidenceStatus).toBe("ambiguous");
    expect(intent.candidatePages).toEqual([10, 12]);
  });

  it("reports scanned/no-text pages as unverified without jumping", () => {
    const scanned = resolveEvidenceInScopedPages({
      quote: "Check potassium before starting insulin",
      scope,
      pages: [{ physicalPageIndex: 10, text: "" }],
    });
    const intent = planProfessorPdfSync({
      resolvedEvidence: [scanned],
      fallbackSectionAnchor: 10,
      scope,
      syncPdfPages: true,
      currentPdfPage: 11,
      lastAutoSyncedPage: null,
      pdfOwnedByUser: false,
    });
    expect(intent.action).toBe("none");
    expect(intent.targetPage).toBeNull();
    expect(intent.anchorPage).toBe(10);
    expect(intent.evidenceStatus).toBe("unverified");
    expect(intent.reason).toBe("no_extractable_text");
  });

  it("detects manual user PDF scroll and offers return instead of force-jumping", () => {
    expect(
      detectUserManualPdfMove({
        currentPdfPage: 13,
        lastAutoSyncedPage: 10,
        prevObservedPdfPage: 10,
      })
    ).toBe(true);
    expect(
      detectUserManualPdfMove({
        currentPdfPage: 10,
        lastAutoSyncedPage: 10,
        prevObservedPdfPage: 12,
      })
    ).toBe(false);

    const ev = resolveEvidenceInScopedPages({
      quote: "Add bicarbonate only for severe acidemia",
      scope,
      pages,
    });
    const intent = planProfessorPdfSync({
      resolvedEvidence: [ev],
      scope,
      syncPdfPages: true,
      currentPdfPage: 13,
      lastAutoSyncedPage: 10,
      pdfOwnedByUser: true,
    });
    expect(intent.action).toBe("offer_return");
    expect(intent.targetPage).toBe(12);
    expect(intent.reason).toBe("user_manual_scroll");
  });

  it("respects syncPdfPages: false while still surfacing verified excerpt for manual click", () => {
    const ev = resolveEvidenceInScopedPages({
      quote: "Check potassium before starting insulin",
      scope,
      pages,
    });
    const intent = planProfessorPdfSync({
      resolvedEvidence: [ev],
      scope,
      syncPdfPages: false,
      currentPdfPage: 14,
      lastAutoSyncedPage: null,
      pdfOwnedByUser: false,
    });
    expect(intent.action).toBe("none");
    expect(intent.reason).toBe("sync_disabled");
    expect(intent.targetPage).toBe(10);
    expect(intent.quote).toContain("Check potassium");
  });
});
