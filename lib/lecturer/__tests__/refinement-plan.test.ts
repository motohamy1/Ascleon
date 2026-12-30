import { describe, expect, it } from "vitest";
import { mergeClientScopedPages } from "@/lib/lecturer/live-director";
import {
  gradeMultipleChoiceAnswer,
  normalizeMultipleChoiceIndex,
  sanitizeQuizCheckpointSpec,
  sanitizeSocraticCheckInSpec,
} from "@/lib/lecturer/professor/grading";
import {
  buildBilingualLanguageDirective,
  getOpeningAngleForBeat,
  OPENING_ANGLE_POOL,
} from "@/lib/lecturer/professor-voices";
import { stripLecturerBoilerplate } from "@/lib/lecturer/professor/speech";
import { normalizeWavLoudness, validateWavBuffer } from "@/lib/lecturer/voice-provider";
import {
  buildSpatialStageGraph,
  getReferencedBeatAssets,
} from "@/lib/lecturer/spatial-stage";
import { resolveProfessorPerformance } from "@/lib/lecturer/professor/performance";
import { buildLayeredExhibitForBeat } from "@/lib/lecturer/layered-exhibits";
import { reduceCheckInInteraction } from "@/components/lecturer/stage/ProfessorQuestion";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

function makeTestWav(amplitude: number, spikeAt = -1): Buffer {
  const sampleRate = 24000;
  const samples = 2400; // 100ms
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    let val = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude + 0.08;
    if (i === spikeAt) val = 0.98;
    const clamped = Math.max(-1, Math.min(1, val));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

describe("Ascleon AI Professor Refinement Plan — End-to-End Guardrails", () => {
  it("1. Strictly strips out-of-scope DB segments when merging client PDF pages", () => {
    const merged = mergeClientScopedPages(
      [
        { pageNumber: 5, content: "OUT OF SCOPE EARLIER" },
        { pageNumber: 12, content: "Stale DB page 12" },
        { pageNumber: 30, content: "OUT OF SCOPE LATER" },
      ],
      [{ pageNumber: 12, content: "Fresh live PDF text on page 12" }],
      10,
      24,
      true
    );
    expect(merged.map((m) => m.pageNumber)).toEqual([12]);
    expect(merged[0].content).toBe("Fresh live PDF text on page 12");
  });

  it("2. Grades quiz and check-in choices deterministically without defaulting invalid keys to 0", () => {
    expect(normalizeMultipleChoiceIndex(undefined, 3)).toBeUndefined();
    expect(normalizeMultipleChoiceIndex(3, 3)).toBeUndefined();
    expect(normalizeMultipleChoiceIndex(-1, 3)).toBeUndefined();
    expect(normalizeMultipleChoiceIndex(2, 3)).toBe(2);

    const ungraded = gradeMultipleChoiceAnswer({
      selectedIndex: 0,
      correctIndex: undefined,
      optionsLength: 3,
    });
    expect(ungraded.isGraded).toBe(false);
    expect(ungraded.status).toBe("ungraded");
    expect(ungraded.isCorrect).toBe(false);

    const outOfRange = sanitizeQuizCheckpointSpec({
      question: "Test?",
      options: ["A", "B"],
      correctIndex: 3,
      rationale: "Why",
    });
    expect(outOfRange).toBeUndefined();

    const safeCheckIn = sanitizeSocraticCheckInSpec({
      prompt: "What next?",
      options: ["Order ECG", "Wait"],
      correctIndex: 2,
    });
    expect(safeCheckIn?.correctIndex).toBeUndefined();

    const checkInRes = reduceCheckInInteraction(
      { cueKey: "0:c1", selectedIndex: null, outcome: "idle", attemptCount: 0, recordedAttempt: false },
      { type: "select", optionIndex: 0, correctIndex: undefined, optionsLength: 2 }
    );
    expect(checkInRes.next.outcome).toBe("recorded");
    expect(checkInRes.shouldRecordAttempt).toBe(false);
  });

  it("3. Rotates opening angles and strips repetitive 'imagine/picture this/تخيل معايا' openers", () => {
    expect(OPENING_ANGLE_POOL.length).toBeGreaterThanOrEqual(6);
    expect(getOpeningAngleForBeat(0)).not.toBe(getOpeningAngleForBeat(1));
    expect(getOpeningAngleForBeat(1)).not.toBe(getOpeningAngleForBeat(2));

    const mixedDirective = buildBilingualLanguageDirective("mixed", "egyptian");
    expect(mixedDirective).not.toContain('("علشان كده", "خد بالك بقى", "تخيل معايا"');
    expect(mixedDirective).not.toContain('Authentic style example: "تخيل معايا');

    expect(
      stripLecturerBoilerplate("Imagine this: the serum potassium falls below 3.3 mEq/L.", {
        sectionIndex: 1,
        isFinalBeat: false,
      })
    ).toBe("The serum potassium falls below 3.3 mEq/L.");

    expect(
      stripLecturerBoilerplate("تخيل معايا: المريض بيدخل في acidosis شديدة بسرعة.", {
        sectionIndex: 2,
        isFinalBeat: false,
      })
    ).toBe("المريض بيدخل في acidosis شديدة بسرعة.");
  });

  it("4. Normalizes audio loudness consistently even when a beat has a loud plosive spike", () => {
    const quietClean = makeTestWav(0.05);
    const quietWithSpike = makeTestWav(0.05, 400);

    const normClean = validateWavBuffer(normalizeWavLoudness(quietClean));
    const normSpike = validateWavBuffer(normalizeWavLoudness(quietWithSpike));

    expect(normClean.valid).toBe(true);
    expect(normSpike.valid).toBe(true);
    // Active RMS should stay within 1.5 dB across clean vs plosive beats
    expect(Math.abs(normClean.rmsDb - normSpike.rmsDb)).toBeLessThan(1.5);
  });

  it("5. Prunes unreferenced exhibit, chart, and quiz assets from the canvas graph", () => {
    const outline: LectureOutlineItem[] = [
      { sectionIndex: 0, title: "Beat 1", clinicalPhase: "mechanism", pageAnchor: 10 },
    ];
    const sec: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Beat 1",
      clinicalPhase: "mechanism",
      pageAnchor: 10,
      narrationScript: "Focused explanation.",
      explanationCard: { summary: "S", bullets: ["B1"] },
      boardOps: [{ t: "title", text: "Beat 1" }],
      layeredExhibit: {
        kind: "concept_infographic",
        title: "Unused Exhibit",
        callouts: [{ id: "c1", xPct: 50, yPct: 50, label: "Pin", tone: "normal" }],
      },
      chartSpec: {
        chartType: "bar",
        series: [
          { label: "A", value: 10 },
          { label: "B", value: 20 },
        ],
      },
      quizSpec: {
        question: "Unused Quiz?",
        options: ["A", "B"],
        correctIndex: 0,
        rationale: "R",
      },
      teachingCues: [
        {
          id: "c0",
          spokenText: "Walk strictly through the board.",
          stageMode: "board_mode",
          gesture: "point_board",
          focusTarget: "board-0",
          startMs: 0,
          endMs: 4000,
        },
      ],
      highYieldSuggestions: [],
    };

    const refs = getReferencedBeatAssets({ section: sec, sectionIndex: 0 });
    expect(refs).toEqual({ showExhibit: false, showChart: false, showQuiz: false });

    const graph = buildSpatialStageGraph({
      outline,
      sections: [sec],
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.5,
      isPlaying: true,
    });
    expect(graph.nodes.find((n) => n.id === "board-0")).toBeDefined();
    expect(graph.nodes.find((n) => n.id === "exhibit-0")).toBeUndefined();
    expect(graph.nodes.find((n) => n.id === "chart-0")).toBeUndefined();
    expect(graph.nodes.find((n) => n.id === "quiz-0")).toBeUndefined();
  });

  it("6. Removes the pointer stick and selects expressive hand gestures cleanly", () => {
    const perf = resolveProfessorPerformance({
      stageMode: "comparing",
      cue: null,
      activeMarkId: "mark-1",
      sourcePage: 10,
      prevSourcePage: 10,
      prevFlipCount: 0,
      timingConfidence: "aligned",
      isPaused: false,
      isLiveActive: false,
    });
    expect(perf.stickVisible).toBe(false);
    expect(perf.stickPose).toBe("none");
    expect(perf.handGesture).toBe("compare");
  });

  it("7. Builds vector illustrated comics and infographics when raster Gemini image quota is unavailable", async () => {
    const comic = await buildLayeredExhibitForBeat({
      scopeHash: "test-scope",
      sectionIndex: 0,
      title: "Insulin Lock & Key",
      exhibitKind: "analogy_comic",
      visualPrompt: "A key opening the cell door so glucose enters smoothly.",
      callouts: [
        { id: "p1", xPct: 20, yPct: 40, label: "Insulin Key", detail: "Binds receptor", tone: "normal" },
        { id: "p2", xPct: 50, yPct: 40, label: "Door Opens", detail: "GLUT4 moves", tone: "pearl" },
        { id: "p3", xPct: 80, yPct: 40, label: "Glucose Enters", detail: "No ketones", tone: "normal" },
      ],
      sourceText: "Insulin binds receptor to allow glucose uptake.",
    });
    expect(comic?.generationStatus).toBe("vector_illustrated");
    expect(comic?.comicSpec?.panels).toHaveLength(3);

    const infographic = await buildLayeredExhibitForBeat({
      scopeHash: "test-scope",
      sectionIndex: 1,
      title: "DKA Potassium Thresholds",
      exhibitKind: "concept_infographic",
      visualPrompt: "Hold insulin when potassium drops under 3.3 mEq/L.",
      callouts: [
        { id: "n1", xPct: 30, yPct: 50, label: "K+ < 3.3", detail: "Replace K+ first", tone: "pathology" },
        { id: "n2", xPct: 70, yPct: 50, label: "K+ >= 3.3", detail: "Start insulin", tone: "normal" },
      ],
      sourceText: "Hold insulin if serum K+ < 3.3 mEq/L.",
    });
    expect(infographic?.generationStatus).toBe("vector_illustrated");
    expect(infographic?.infographicSpec?.nodes).toHaveLength(2);
  });
});
