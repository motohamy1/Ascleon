export const STALE_PROCESSING_THRESHOLD_MS = 45_000;

export interface IngestionStateInput {
  status?: string | null;
  progress?: number | null;
  stage?: string | null;
  digestedPages?: number | null;
  segCount: number;
  withHeadings: number;
  withEmbeddings?: number;
  topicCount?: number;
  hasSyntheticTopics?: boolean;
  updatedAt?: Date | string | null;
  nowMs?: number;
}

export interface EffectiveIngestionState {
  status: string;
  needsReindex: boolean;
  isStaleProcessing: boolean;
  progress: number;
  stage: string;
}

/**
 * Computes effective ingestion status, detecting stale background jobs, missing embeddings,
 * or legacy synthetic "Section N" topic maps that require a clean RAG re-index.
 */
export function computeEffectiveIngestionState(
  input: IngestionStateInput
): EffectiveIngestionState {
  const rawStatus = input.status || "completed";
  const nowMs = input.nowMs ?? Date.now();
  const updatedMs = input.updatedAt ? new Date(input.updatedAt).getTime() : 0;

  const isProcessing = rawStatus === "processing" || rawStatus === "pending";
  const isStaleProcessing =
    isProcessing &&
    (updatedMs <= 0 || nowMs - updatedMs > STALE_PROCESSING_THRESHOLD_MS);

  const hasUnindexedSegments =
    input.segCount > 0 &&
    input.withHeadings === 0 &&
    (isStaleProcessing || (input.digestedPages || 0) === 0);

  const missingSemanticEmbeddings =
    input.segCount > 0 &&
    typeof input.withEmbeddings === "number" &&
    input.withEmbeddings === 0;

  const missingOrBrokenTopics =
    input.segCount > 0 &&
    (Boolean(input.hasSyntheticTopics) ||
      (typeof input.topicCount === "number" && input.topicCount === 0));

  if (isStaleProcessing && input.segCount === 0) {
    return {
      status: "completed",
      needsReindex: false,
      isStaleProcessing: true,
      progress: 100,
      stage: "completed",
    };
  }

  if (isStaleProcessing || hasUnindexedSegments) {
    const preservedProgress =
      hasUnindexedSegments && (input.digestedPages || 0) === 0
        ? 0
        : typeof input.progress === "number"
          ? input.progress
          : 0;

    return {
      status: "stale",
      needsReindex: true,
      isStaleProcessing,
      progress: preservedProgress,
      stage:
        isStaleProcessing && !hasUnindexedSegments
          ? "Background indexing paused — resuming..."
          : "Pending background index repair",
    };
  }

  if (!isProcessing && (missingSemanticEmbeddings || missingOrBrokenTopics)) {
    return {
      status: "stale",
      needsReindex: true,
      isStaleProcessing: false,
      progress: 0,
      stage: missingOrBrokenTopics
        ? "Upgrading topic map & semantic RAG index..."
        : "Upgrading semantic vector embeddings...",
    };
  }

  return {
    status: rawStatus,
    needsReindex: false,
    isStaleProcessing: false,
    progress: typeof input.progress === "number" ? input.progress : 100,
    stage: input.stage || "completed",
  };
}
