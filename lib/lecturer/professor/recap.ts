import type { BeatCompileStatus } from "@/hooks/lecturer/usePreloadQueue";
import type { LessonPlaybackStatus } from "@/hooks/useLessonAudioEngine";
import type {
  LectureOutlineItem,
  LectureSectionSpec,
  ProfessorClaimAlternative,
  ProfessorEvidenceAnchor,
} from "@/types/lecturer";

export interface ProfessorRecapDistinction {
  id: string;
  sectionIndex: number;
  beatTitle: string;
  label: string;
  condition?: string;
  qualifier?: string;
  alternatives?: ProfessorClaimAlternative[];
  sourcePage: number | null;
  evidenceQuote?: string | null;
  claimId?: string;
}

export interface ProfessorTransferQuestion {
  sourceSectionIndex: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  rationale: string;
  sourcePage: number | null;
}

export interface ProfessorRecapTopicNode {
  sectionIndex: number;
  title: string;
  clinicalPhase: string;
  pageAnchor: number;
  status: "ready" | "error" | "pending";
  distinctionCount: number;
}

export interface ProfessorRecapModel {
  sessionComplete: boolean;
  readySectionCount: number;
  totalSectionCount: number;
  quarantinedCount: number;
  distinctions: ProfessorRecapDistinction[];
  transferQuestion: ProfessorTransferQuestion | null;
  topicNodes: ProfessorRecapTopicNode[];
}

function findPrimaryEvidence(
  evidenceIds: string[],
  evidenceList: ProfessorEvidenceAnchor[] | undefined
): ProfessorEvidenceAnchor | null {
  if (!Array.isArray(evidenceList) || evidenceList.length === 0) return null;
  for (const id of evidenceIds) {
    const found = evidenceList.find((e) => e.id === id && e.status === "verified");
    if (found) return found;
  }
  for (const id of evidenceIds) {
    const found = evidenceList.find((e) => e.id === id);
    if (found) return found;
  }
  return null;
}

function mapBeatStatus(
  raw: BeatCompileStatus | undefined,
  sec: LectureSectionSpec | undefined
): "ready" | "error" | "pending" {
  if (raw === "failed" || sec?.status === "failed") return "error";
  if (raw === "ready" || sec?.status === "ready") return "ready";
  return "pending";
}

export function buildProfessorRecap(params: {
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  sectionStatuses?: Record<number, BeatCompileStatus>;
  playbackStatus: LessonPlaybackStatus;
}): ProfessorRecapModel {
  const { outline, sections, sectionStatuses = {}, playbackStatus } = params;

  const totalSectionCount = outline.length;
  let readySectionCount = 0;
  let quarantinedCount = 0;

  const distinctions: ProfessorRecapDistinction[] = [];
  const topicNodes: ProfessorRecapTopicNode[] = [];
  const quarantinedOnlySections = new Set<number>();

  for (let i = 0; i < outline.length; i += 1) {
    const item = outline[i];
    const sec = sections[i];
    const mappedStatus = mapBeatStatus(sectionStatuses[i], sec);
    if (mappedStatus === "ready") readySectionCount += 1;

    let beatDistinctionCount = 0;
    const claims = sec?.professorClaims;
    if (Array.isArray(claims) && claims.length > 0) {
      let activeClaimsInBeat = 0;
      let quarantinedInBeat = 0;
      for (const claim of claims) {
        if (claim.status === "quarantined") {
          quarantinedCount += 1;
          quarantinedInBeat += 1;
          continue;
        }
        activeClaimsInBeat += 1;
        const primaryEv = findPrimaryEvidence(claim.evidenceIds || [], sec?.professorEvidence);
        const qualifierParts: string[] = [];
        if (Array.isArray(claim.qualifiers) && claim.qualifiers.length > 0) {
          qualifierParts.push(...claim.qualifiers);
        }
        if (claim.exception?.trim()) {
          qualifierParts.push(`Exception: ${claim.exception.trim()}`);
        }
        distinctions.push({
          id: `recap-${i}-${claim.id}`,
          sectionIndex: i,
          beatTitle: sec?.title || item.title,
          label: claim.statement,
          condition: claim.negation ? "Negated / rule-out condition" : undefined,
          qualifier: qualifierParts.length > 0 ? qualifierParts.join(" · ") : undefined,
          alternatives:
            Array.isArray(claim.alternatives) && claim.alternatives.length > 0
              ? claim.alternatives.map((alt) => ({
                  condition: alt.condition,
                  outcome: alt.outcome,
                }))
              : undefined,
          sourcePage: primaryEv?.physicalPageIndex ?? sec?.pageAnchor ?? item.pageAnchor ?? null,
          evidenceQuote: primaryEv?.quote ?? null,
          claimId: claim.id,
        });
        beatDistinctionCount += 1;
      }
      if (activeClaimsInBeat === 0 && quarantinedInBeat > 0) {
        quarantinedOnlySections.add(i);
      }
    } else if (sec && mappedStatus === "ready") {
      // Deterministic legacy fallback (zero AI regeneration)
      const compareOp = (sec.boardOps || []).find((op) => op.t === "compare");
      if (compareOp && compareOp.t === "compare" && Array.isArray(compareOp.rows)) {
        compareOp.rows.forEach((row, rIdx) => {
          distinctions.push({
            id: `recap-legacy-${i}-cmp-${rIdx}`,
            sectionIndex: i,
            beatTitle: sec.title || item.title,
            label: `${compareOp.leftTitle || "Option A"}: ${row.left} vs ${compareOp.rightTitle || "Option B"}: ${row.right}`,
            sourcePage: sec.pageAnchor ?? item.pageAnchor ?? null,
          });
          beatDistinctionCount += 1;
        });
      } else if (
        sec.explanationCard?.summary?.trim() &&
        !(sec.clinicalPhase === "recall_check" && sec.quizSpec)
      ) {
        distinctions.push({
          id: `recap-legacy-${i}-sum`,
          sectionIndex: i,
          beatTitle: sec.title || item.title,
          label: sec.explanationCard.summary.trim(),
          sourcePage: sec.pageAnchor ?? item.pageAnchor ?? null,
        });
        beatDistinctionCount += 1;
      }
    }

    topicNodes.push({
      sectionIndex: i,
      title: sec?.title || item.title,
      clinicalPhase: sec?.clinicalPhase || item.clinicalPhase,
      pageAnchor: sec?.pageAnchor ?? item.pageAnchor,
      status: mappedStatus,
      distinctionCount: beatDistinctionCount,
    });
  }

  // Pick transfer question strictly from the last taught non-quarantined section
  let transferQuestion: ProfessorTransferQuestion | null = null;
  for (let i = outline.length - 1; i >= 0; i -= 1) {
    if (quarantinedOnlySections.has(i)) continue;
    const sec = sections[i];
    if (!sec || mapBeatStatus(sectionStatuses[i], sec) !== "ready") continue;

    if (
      sec.quizSpec &&
      Array.isArray(sec.quizSpec.options) &&
      sec.quizSpec.options.length >= 2 &&
      typeof sec.quizSpec.correctIndex === "number"
    ) {
      transferQuestion = {
        sourceSectionIndex: i,
        prompt: sec.quizSpec.question,
        options: sec.quizSpec.options,
        correctIndex: sec.quizSpec.correctIndex,
        rationale: sec.quizSpec.rationale,
        sourcePage: sec.pageAnchor ?? outline[i].pageAnchor ?? null,
      };
      break;
    }

    const checkInCue = (sec.teachingCues || []).find(
      (c) =>
        c.socraticCheckIn &&
        Array.isArray(c.socraticCheckIn.options) &&
        c.socraticCheckIn.options.length >= 2 &&
        typeof c.socraticCheckIn.correctIndex === "number"
    );
    if (checkInCue?.socraticCheckIn) {
      const ci = checkInCue.socraticCheckIn;
      transferQuestion = {
        sourceSectionIndex: i,
        prompt: ci.prompt,
        options: ci.options!,
        correctIndex: ci.correctIndex!,
        rationale:
          ci.feedbackCorrect ||
          ci.expectedInsight ||
          "Revisit the distinction in the source page.",
        sourcePage: sec.pageAnchor ?? outline[i].pageAnchor ?? null,
      };
      break;
    }
  }

  const sessionComplete =
    playbackStatus === "completed" &&
    readySectionCount > 0 &&
    readySectionCount === totalSectionCount;

  return {
    sessionComplete,
    readySectionCount,
    totalSectionCount,
    quarantinedCount,
    distinctions,
    transferQuestion,
    topicNodes,
  };
}
