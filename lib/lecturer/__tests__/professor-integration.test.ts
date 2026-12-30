import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfessorBoard } from "@/components/lecturer/stage/ProfessorBoard";
import {
  INITIAL_SECTION_QUIZ_RESOLUTION,
  reduceSectionQuizInteraction,
} from "@/components/lecturer/stage/ProfessorSectionQuiz";
import { sanitizeBoardOps } from "@/lib/lecturer/compiler";
import { buildAnchorMapFromProviderAlignment } from "@/lib/lecturer/professor/alignment";
import { deriveSectionClaimsAndEvidence } from "@/lib/lecturer/professor/claims";
import { composeProfessorBoard } from "@/lib/lecturer/professor/compose";
import { resolveProfessorPerformance } from "@/lib/lecturer/professor/performance";
import {
  projectProfessorStageState,
  type SectionQuizResolution,
} from "@/lib/lecturer/professor/project";
import { solveConstrainedPointerReach } from "@/lib/lecturer/professor/reach";
import { resolveTeachTargetInHost } from "@/lib/lecturer/professor/targets";
import {
  needsBilingualRewrite,
  validateMixedModeContent,
} from "@/lib/lecturer/professor-voices";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

interface MockEl {
  attrs: Record<string, string>;
  getAttribute: (name: string) => string | null;
  getBoundingClientRect: () => DOMRect;
}

function makeMockHostFromHtml(html: string): ParentNode & { getBoundingClientRect: () => DOMRect } {
  const elements: MockEl[] = [];
  const tagRe = /<div\b[^>]*data-professor-mark-id="([^"]+)"[^>]*>/g;
  let idx = 0;
  for (const m of html.matchAll(tagRe)) {
    const tag = m[0];
    const attrs: Record<string, string> = {
      "data-professor-mark-id": m[1],
    };
    const opMatch = /data-professor-op-id="([^"]+)"/.exec(tag);
    if (opMatch) attrs["data-professor-op-id"] = opMatch[1];
    const top = 120 + idx * 96;
    const rect = {
      left: 80,
      top,
      width: 340,
      height: 72,
      right: 420,
      bottom: top + 72,
      x: 80,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
    elements.push({
      attrs,
      getAttribute: (name: string) => attrs[name] ?? null,
      getBoundingClientRect: () => rect,
    });
    idx += 1;
  }

  const matchSelector = (selector: string): MockEl[] => {
    const markMatch = /^\[data-professor-mark-id="([^"]+)"\]$/.exec(selector);
    if (markMatch) {
      return elements.filter((el) => el.attrs["data-professor-mark-id"] === markMatch[1]);
    }
    const opMatch = /^\[data-professor-op-id="([^"]+)"\]$/.exec(selector);
    if (opMatch) {
      return elements.filter((el) => el.attrs["data-professor-op-id"] === opMatch[1]);
    }
    return [];
  };

  return {
    getBoundingClientRect: () =>
      ({
        left: 0,
        top: 0,
        width: 900,
        height: 720,
        right: 900,
        bottom: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
    querySelector: (selector: string) => matchSelector(selector)[0] ?? null,
    querySelectorAll: (selector: string) => matchSelector(selector),
  } as unknown as ParentNode & { getBoundingClientRect: () => DOMRect };
}

function makeBaseProjectionInput(params: {
  section: LectureSectionSpec;
  outlineItem?: LectureOutlineItem;
  elapsedMs?: number;
  durationMs?: number;
  playbackStatus?: Parameters<typeof projectProfessorStageState>[0]["playbackStatus"];
  activeCheckInCueKey?: string | null;
  handledCheckInKeys?: ReadonlySet<string>;
  detourSnapshot?: Parameters<typeof projectProfessorStageState>[0]["detourSnapshot"];
  sectionQuizResolution?: SectionQuizResolution | null;
}) {
  const outlineItem: LectureOutlineItem = params.outlineItem ?? {
    sectionIndex: params.section.sectionIndex,
    title: params.section.title,
    clinicalPhase: params.section.clinicalPhase,
    pageAnchor: params.section.pageAnchor,
  };
  return {
    sessionId: "sess-int",
    playbackGeneration: 1,
    outline: [outlineItem],
    sections: [params.section],
    activeSectionIndex: 0,
    sectionElapsedMs: params.elapsedMs ?? 2500,
    sectionDurationMs: params.durationMs ?? 10_000,
    playbackStatus: params.playbackStatus ?? ("playing" as const),
    timingConfidence: "measured" as const,
    isPlaying: true,
    isLiveActive: false,
    isOverview: false,
    isFreeRoam: false,
    activeCheckInCueKey: params.activeCheckInCueKey ?? null,
    handledCheckInKeys: params.handledCheckInKeys ?? new Set<string>(),
    detourSnapshot: params.detourSnapshot ?? null,
    sectionQuizResolution: params.sectionQuizResolution ?? null,
    scopedPages: [],
    scope: { type: "range" as const, startPage: 1, endPage: 20 },
    syncPdfPages: true,
    currentPdfPage: outlineItem.pageAnchor,
    lastAutoSyncedPdfPage: outlineItem.pageAnchor,
    pdfOwnedByUser: false,
  };
}

describe("Professor End-to-End Integration Suite", () => {
  it("aligns claims -> project -> compose -> ProfessorBoard HTML -> resolveTeachTargetInHost -> performance -> reach across all layouts and legacy op IDs", () => {
    const cases: Array<{ name: string; section: LectureSectionSpec; elapsedMs: number }> = [
      {
        name: "mechanism_schematic with multi-mark bullets",
        elapsedMs: 4000,
        section: {
          sectionIndex: 0,
          title: "Shock Cascade",
          clinicalPhase: "mechanism",
          pageAnchor: 4,
          narrationScript: "Title. Bullets.",
          explanationCard: { summary: "Cascade summary", bullets: ["Preload falls"] },
          boardOps: [
            { t: "title", text: "Shock Cascade" },
            { t: "bullets", items: ["Preload falls", "CO drops", "Lactate rises"] },
          ],
          teachingCues: [
            {
              id: "c0",
              spokenText: "Title.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0],
              startMs: 0,
              endMs: 3000,
            },
            {
              id: "c1",
              spokenText: "Bullets.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0, 1],
              startMs: 3000,
              endMs: 10_000,
            },
          ],
          audioDurationMs: 10_000,
          highYieldSuggestions: [],
        },
      },
      {
        name: "discrimination_table compare",
        elapsedMs: 4000,
        section: {
          sectionIndex: 0,
          title: "DKA vs HHS",
          clinicalPhase: "mechanism",
          pageAnchor: 8,
          narrationScript: "Compare DKA vs HHS.",
          explanationCard: { summary: "Acidosis vs osmolality", bullets: [] },
          boardOps: [
            { t: "title", text: "DKA vs HHS" },
            {
              t: "compare",
              leftTitle: "DKA",
              rightTitle: "HHS",
              rows: [
                { left: "pH < 7.3", right: "pH > 7.3" },
                { left: "Ketones +++", right: "Ketones minimal" },
              ],
            },
          ],
          teachingCues: [
            {
              id: "c0",
              spokenText: "Open.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0],
              startMs: 0,
              endMs: 2500,
            },
            {
              id: "c1",
              spokenText: "Compare both rows.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0, 1],
              startMs: 2500,
              endMs: 10_000,
            },
          ],
          audioDurationMs: 10_000,
          highYieldSuggestions: [],
        },
      },
      {
        name: "decision_fork with alternatives",
        elapsedMs: 4500,
        section: {
          sectionIndex: 0,
          title: "Hyperkalemia ECG Fork",
          clinicalPhase: "management",
          pageAnchor: 12,
          narrationScript: "Branch on ECG.",
          explanationCard: { summary: "Calcium first if ECG changes", bullets: [] },
          boardOps: [
            { t: "title", text: "Hyperkalemia" },
            { t: "write", text: "ECG changes present" },
            { t: "write", text: "No ECG changes" },
          ],
          professorClaims: [
            {
              id: "cl-fork",
              subject: "ECG changes present?",
              relation: "alternative",
              statement: "Calcium first if ECG changes; insulin-dextrose otherwise.",
              qualifiers: ["confirm K+"],
              alternatives: [
                { condition: "ECG changes", outcome: "IV calcium gluconate" },
                { condition: "No ECG changes", outcome: "Insulin with dextrose" },
              ],
              evidenceIds: ["ev-1"],
              status: "verified",
            },
          ],
          teachingCues: [
            {
              id: "c0",
              spokenText: "Check ECG.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0, 1],
              startMs: 0,
              endMs: 10_000,
            },
          ],
          audioDurationMs: 10_000,
          highYieldSuggestions: [],
        },
      },
      {
        name: "flow with multiple steps",
        elapsedMs: 4000,
        section: {
          sectionIndex: 0,
          title: "Renin Flow",
          clinicalPhase: "mechanism",
          pageAnchor: 14,
          narrationScript: "RAAS cascade.",
          explanationCard: { summary: "Renin to aldosterone", bullets: [] },
          boardOps: [
            { t: "title", text: "RAAS" },
            {
              t: "flow",
              steps: [
                { label: "Renin release" },
                { label: "Angiotensin II" },
                { label: "Aldosterone" },
              ],
            },
          ],
          teachingCues: [
            {
              id: "c0",
              spokenText: "Walk flow.",
              stageMode: "board_mode",
              gesture: "point_board",
              revealOpIndices: [0, 1],
              startMs: 0,
              endMs: 10_000,
            },
          ],
          audioDurationMs: 10_000,
          highYieldSuggestions: [],
        },
      },
    ];

    for (const tc of cases) {
      const derived = deriveSectionClaimsAndEvidence({
        sectionIndex: tc.section.sectionIndex,
        pageAnchor: tc.section.pageAnchor,
        scope: { startPage: 1, endPage: 20 },
        segments: [{ pageNumber: tc.section.pageAnchor, content: "source" }],
        boardOps: tc.section.boardOps,
        explanationCard: tc.section.explanationCard,
        teachingCues: tc.section.teachingCues || [],
        rawClaims: tc.section.professorClaims?.map((c) => ({ ...c })),
        clinicalPhase: tc.section.clinicalPhase,
        layeredExhibit: tc.section.layeredExhibit,
        quizSpec: tc.section.quizSpec,
        title: tc.section.title,
      });

      const enriched: LectureSectionSpec = {
        ...tc.section,
        teachingCues: derived.teachingCues,
        professorClaims: tc.section.professorClaims ?? derived.claims,
      };

      const proj = projectProfessorStageState(
        makeBaseProjectionInput({ section: enriched, elapsedMs: tc.elapsedMs })
      );

      expect(proj.activeMarkId, tc.name).toBe(proj.composedBoard.activeMarkId);
      expect(proj.activeMarkId, tc.name).toMatch(/^sec-0-mark-\d+$/);

      const html = renderToStaticMarkup(
        React.createElement(ProfessorBoard, {
          composed: proj.composedBoard,
          isPlaying: true,
          isPaused: false,
        })
      );
      const host = makeMockHostFromHtml(html);

      const resolved = resolveTeachTargetInHost(host, proj.activeMarkId);
      expect(resolved, `${tc.name} exact mark`).not.toBeNull();
      expect(resolved!.kind).toBe("mark");
      expect(resolved!.fallback).toBe(false);

      const legacyResolved = resolveTeachTargetInHost(host, "sec-0-op-1");
      expect(legacyResolved, `${tc.name} legacy op fallback`).not.toBeNull();
      expect(legacyResolved!.kind).toBe("mark");

      const perf = resolveProfessorPerformance({
        stageMode: proj.mode,
        cue: proj.confirmedCue,
        activeMarkId: proj.activeMarkId,
        sourcePage: tc.section.pageAnchor,
        prevSourcePage: tc.section.pageAnchor,
        prevFlipCount: 0,
        timingConfidence: "measured",
        isPaused: false,
        isLiveActive: false,
      });
      expect(perf.precisionAllowed).toBe(true);

      const reach = solveConstrainedPointerReach({
        hostWidth: 900,
        hostHeight: 720,
        targetPoint: resolved!.point,
        targetRect: resolved!.rect,
        precisionGesturesAllowed: perf.precisionAllowed,
      });
      expect(reach.avatarHeightPx).toBeLessThanOrEqual(720 * 0.2);
    }
  });

  it("enforces zero premature quiz disclosure at 90% elapsed, title-only takeaway reveal, and interactive reducer accounting", () => {
    const recallSection: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Final Recall Check",
      clinicalPhase: "recall_check",
      pageAnchor: 18,
      narrationScript: "Which comes first?",
      explanationCard: { summary: "Check recall", bullets: [] },
      boardOps: [{ t: "title", text: "Recall Check" }],
      quizSpec: {
        question: "Patient has K+ 2.9 mEq/L. First action?",
        options: ["Give potassium repletion", "Start IV insulin bolus"],
        correctIndex: 0,
        rationale: "SECRET_RATIONALE: insulin drives K+ intracellularly.",
      },
      highYieldSuggestions: [],
    };

    // 1. At 90% elapsed with NO submission: actionable=true, hideFutureAnswers=true
    const beforeSubmit = projectProfessorStageState(
      makeBaseProjectionInput({
        section: recallSection,
        elapsedMs: 9000,
        durationMs: 10_000,
      })
    );
    expect(beforeSubmit.quizActionable).toBe(true);
    expect(beforeSubmit.hideFutureAnswers).toBe(true);
    expect(beforeSubmit.composedBoard.marks.some((m) => m.role === "takeaway")).toBe(false);

    const htmlBefore = renderToStaticMarkup(
      React.createElement(ProfessorBoard, {
        composed: beforeSubmit.composedBoard,
        isPlaying: false,
        isPaused: true,
        quizActionable: beforeSubmit.quizActionable,
        sectionQuizResolution: INITIAL_SECTION_QUIZ_RESOLUTION,
        onUpdateSectionQuiz: () => {},
      })
    );
    expect(htmlBefore).toContain("Patient has K+ 2.9 mEq/L. First action?");
    expect(htmlBefore).toContain("Give potassium repletion");
    expect(htmlBefore).toContain("Start IV insulin bolus");
    expect(htmlBefore).not.toContain("SECRET_RATIONALE");

    // 2. Reducer accounting: wrong -> dup wrong -> retry -> correct records exactly once; skip records 0
    const wrong = reduceSectionQuizInteraction(INITIAL_SECTION_QUIZ_RESOLUTION, {
      type: "select",
      optionIndex: 1,
      correctIndex: 0,
    });
    expect(wrong.next.status).toBe("incorrect");
    expect(wrong.shouldRecordAttempt).toBe(true);

    const dup = reduceSectionQuizInteraction(wrong.next, {
      type: "select",
      optionIndex: 1,
      correctIndex: 0,
    });
    expect(dup.shouldRecordAttempt).toBe(false);
    expect(dup.next.attemptCount).toBe(1);

    const retried = reduceSectionQuizInteraction(dup.next, { type: "retry" });
    expect(retried.next.status).toBe("idle");
    expect(retried.next.recordedAttempt).toBe(true);

    const correct = reduceSectionQuizInteraction(retried.next, {
      type: "select",
      optionIndex: 0,
      correctIndex: 0,
    });
    expect(correct.next.status).toBe("correct");
    expect(correct.shouldRecordAttempt).toBe(false);

    const skipped = reduceSectionQuizInteraction(INITIAL_SECTION_QUIZ_RESOLUTION, {
      type: "skip",
    });
    expect(skipped.next.status).toBe("skipped");
    expect(skipped.shouldRecordAttempt).toBe(false);

    // 3. After submission on title-only recall_focus board: takeaway IS visible in marks & visibleMarkIds
    const afterCorrect = projectProfessorStageState(
      makeBaseProjectionInput({
        section: recallSection,
        elapsedMs: 9000,
        durationMs: 10_000,
        sectionQuizResolution: correct.next,
      })
    );
    expect(afterCorrect.hideFutureAnswers).toBe(false);
    const takeaway = afterCorrect.composedBoard.marks.find((m) => m.role === "takeaway");
    expect(takeaway).toBeDefined();
    expect(afterCorrect.composedBoard.visibleMarkIds).toContain(takeaway!.id);

    const htmlAfter = renderToStaticMarkup(
      React.createElement(ProfessorBoard, {
        composed: afterCorrect.composedBoard,
        isPlaying: false,
        isPaused: true,
        quizActionable: afterCorrect.quizActionable,
        sectionQuizResolution: correct.next,
        onUpdateSectionQuiz: () => {},
      })
    );
    expect(htmlAfter).toContain("SECRET_RATIONALE");

    // 4. Non-recall_focus board with quizSpec ALSO renders ProfessorSectionQuiz
    const compareWithQuiz: LectureSectionSpec = {
      ...recallSection,
      clinicalPhase: "mechanism",
      boardOps: [
        { t: "title", text: "Compare" },
        {
          t: "compare",
          leftTitle: "A",
          rightTitle: "B",
          rows: [{ left: "Row A", right: "Row B" }],
        },
      ],
    };
    const cmpProj = projectProfessorStageState(
      makeBaseProjectionInput({
        section: compareWithQuiz,
        elapsedMs: 9000,
        durationMs: 10_000,
      })
    );
    expect(cmpProj.composedBoard.relationKind).toBe("discrimination_table");
    const cmpHtml = renderToStaticMarkup(
      React.createElement(ProfessorBoard, {
        composed: cmpProj.composedBoard,
        isPlaying: false,
        isPaused: true,
        quizActionable: cmpProj.quizActionable,
        sectionQuizResolution: INITIAL_SECTION_QUIZ_RESOLUTION,
        onUpdateSectionQuiz: () => {},
      })
    );
    expect(cmpHtml).toContain('data-professor-section-quiz="true"');
  });

  it("keeps open check-in alive across cue boundary, respects dismissal, and lets completed_recap win", () => {
    const sec: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Check-In Lifecycle",
      clinicalPhase: "clinical_pearl",
      pageAnchor: 5,
      narrationScript: "Question cue. Next cue.",
      explanationCard: { summary: "S", bullets: [] },
      boardOps: [{ t: "title", text: "Check-In" }],
      audioDurationMs: 10_000,
      teachingCues: [
        {
          id: "q0",
          spokenText: "Which drug comes first?",
          stageMode: "direct_talk",
          gesture: "ask_student",
          socraticCheckIn: {
            prompt: "Pick the first drug",
            options: ["Drug A", "Drug B"],
            correctIndex: 0,
          },
          startMs: 0,
          endMs: 4000,
        },
        {
          id: "c1",
          spokenText: "Next explanation cue.",
          stageMode: "board_mode",
          gesture: "point_board",
          startMs: 4000,
          endMs: 10_000,
        },
      ],
      highYieldSuggestions: [],
    };

    // Slightly past q0.endMs into c1 while activeCheckInCueKey is still 0:q0
    const stayedOpen = projectProfessorStageState(
      makeBaseProjectionInput({
        section: sec,
        elapsedMs: 4050,
        activeCheckInCueKey: "0:q0",
      })
    );
    expect(stayedOpen.pendingCheckIn?.cueKey).toBe("0:q0");
    expect(stayedOpen.mode).toBe("checking");

    // Restores from detourSnapshot when unhandled
    const snapshot = {
      id: "snap-1",
      sessionId: "sess-int",
      playbackGeneration: 1,
      sectionIndex: 0,
      cueId: "q0",
      cueIndex: 0,
      lastHeardOffsetMs: 2500,
      clauseResumeOffsetMs: 0,
      lastHeardText: "Which drug comes first?",
      revealedMarkIds: ["sec-0-mark-0"],
      activeTargetId: "sec-0-mark-0",
      pendingQuestionCueKey: "0:q0",
      cameraOwnedByUser: false,
      sourcePage: 5,
      sourceQuote: null,
      createdAtMs: 1,
    };
    const restored = projectProfessorStageState(
      makeBaseProjectionInput({
        section: sec,
        elapsedMs: 2500,
        detourSnapshot: snapshot,
      })
    );
    expect(restored.pendingCheckIn?.cueKey).toBe("0:q0");

    // Stays dismissed once added to handledCheckInKeys
    const dismissed = projectProfessorStageState(
      makeBaseProjectionInput({
        section: sec,
        elapsedMs: 2500,
        detourSnapshot: snapshot,
        handledCheckInKeys: new Set(["0:q0"]),
      })
    );
    expect(dismissed.pendingCheckIn).toBeNull();

    // Never blocks completed_recap when playbackStatus === "completed"
    const completed = projectProfessorStageState(
      makeBaseProjectionInput({
        section: sec,
        elapsedMs: 10_000,
        playbackStatus: "completed",
        activeCheckInCueKey: "0:q0",
        detourSnapshot: snapshot,
      })
    );
    expect(completed.mode).toBe("completed_recap");
  });

  it("normalizes data_chart ops, renders title-only decision_fork, validates MIX calques, and aligns repeated-word cues", () => {
    // 1. data_chart canonical + legacy series normalization
    const canonicalOps = sanitizeBoardOps(
      [
        {
          t: "data_chart",
          title: "CRP Levels",
          chartType: "bar",
          unit: "mg/L",
          items: [
            { label: "Viral", value: 12, tone: "normal" },
            { label: "Bacterial", value: 140, tone: "pathology" },
          ],
        },
      ],
      "CRP"
    );
    const legacyOps = sanitizeBoardOps(
      [
        {
          t: "data_chart",
          title: "Glucose Trend",
          chartType: "bar",
          yUnit: "mg/dL",
          series: [
            {
              name: "Values",
              points: [
                { x: "Normal", y: 90 },
                { x: "DKA", y: 420 },
              ],
            },
          ],
        },
      ],
      "Glucose"
    );

    for (const ops of [canonicalOps, legacyOps]) {
      const board = composeProfessorBoard({
        section: {
          sectionIndex: 0,
          title: "Chart",
          clinicalPhase: "mechanism",
          pageAnchor: 2,
          narrationScript: "",
          explanationCard: { summary: "S", bullets: [] },
          boardOps: ops,
          highYieldSuggestions: [],
        },
        revealedOpIndices: [0],
        activeOpIndex: 0,
      });
      expect(board.relationKind).toBe("magnitude_chart");
      expect(board.fallbackUsed).toBe(false);
    }

    // 2. Title-only decision_fork shows split + both branches in visibleMarkIds
    const forkBoard = composeProfessorBoard({
      section: {
        sectionIndex: 0,
        title: "Single-Op Fork",
        clinicalPhase: "management",
        pageAnchor: 3,
        narrationScript: "",
        explanationCard: { summary: "S", bullets: [] },
        boardOps: [{ t: "title", text: "ECG Branch" }],
        professorClaims: [
          {
            id: "cl-f",
            subject: "ST elevation?",
            relation: "alternative",
            statement: "Cath lab if STEMI; medical if NSTEMI.",
            qualifiers: [],
            alternatives: [
              { condition: "STEMI", outcome: "Immediate PCI" },
              { condition: "NSTEMI", outcome: "Early invasive strategy" },
            ],
            evidenceIds: ["ev-1"],
            status: "verified",
          },
        ],
        highYieldSuggestions: [],
      },
      revealedOpIndices: [0],
      activeOpIndex: 0,
    });
    expect(forkBoard.relationKind).toBe("decision_fork");
    expect(forkBoard.visibleMarkIds).toHaveLength(3);

    // 3. MIX-mode validation catches short English drift, MSA calques, and Arabic-only medical board text
    expect(needsBilingualRewrite("Give ceftriaxone immediately", "mixed")).toBe(true);
    expect(needsBilingualRewrite("اعمل تخطيط كهربية القلب بسرعة للمريض", "mixed")).toBe(true);
    const badMix = validateMixedModeContent({
      narration: "خد بالك من الالتهاب الرئوي المكتسب من المجتمع",
      boardTexts: ["أسباب ارتفاع ضغط الدم الانقباضي في الطوارئ"],
      language: "mixed",
    });
    expect(badMix.valid).toBe(false);
    expect(badMix.issues.length).toBeGreaterThanOrEqual(2);

    const goodMix = validateMixedModeContent({
      narration:
        "خد بالك بقى من الـ community-acquired pneumonia في الحالة دي، ولازم نطلب chest X-ray علشان نقيّم الـ infiltrate ونقيس الـ CRP بدقة.",
      boardTexts: ["Community-acquired pneumonia · CXR infiltrate"],
      language: "mixed",
    });
    expect(goodMix.valid).toBe(true);

    // 4. Repeated-word cue alignment keeps full cue span via lastIndexOf
    const cue0 = "Check the level, then check the level.";
    const spoken = cue0;
    const chars = Array.from(spoken);
    const starts = chars.map((_, i) => i * 0.05);
    const ends = chars.map((_, i) => (i + 1) * 0.05);
    const aligned = buildAnchorMapFromProviderAlignment({
      cueIds: ["c0"],
      cueTexts: ["Check the level then check the level."],
      spokenText: spoken,
      characterAlignment: {
        characters: chars,
        characterStartTimesSeconds: starts,
        characterEndTimesSeconds: ends,
      },
      audioHash: "1111222233334444",
      normalizationVersion: 2,
      totalDurationMs: Math.round(chars.length * 50),
    });
    expect(aligned.provenance).toBe("provider_timestamps");
    expect(aligned.confidence).toBe("measured");
    expect(aligned.cues[0].endMs).toBeGreaterThan(1500);
  });
});
