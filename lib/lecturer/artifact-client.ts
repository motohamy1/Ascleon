import { normalizeMultipleChoiceIndex } from "@/lib/lecturer/professor/grading";
import type { BoardOp, LessonTone } from "@/types/lesson-board";
import type {
  LectureOutlineItem,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
} from "@/types/lecturer";

function parsePairs(rawPairs: unknown): Array<{ left: string; right: string }> {
  if (!Array.isArray(rawPairs)) return [];
  return rawPairs
    .map((entry) => {
      const text = String(entry || "").trim();
      const parts = text.split("||");
      if (parts.length >= 2) {
        return {
          left: parts[0].trim(),
          right: parts.slice(1).join(" ").trim(),
        };
      }
      const colonIdx = text.indexOf(":");
      if (colonIdx > 0 && colonIdx < text.length - 1) {
        return {
          left: text.slice(0, colonIdx).trim(),
          right: text.slice(colonIdx + 1).trim(),
        };
      }
      return { left: text, right: "—" };
    })
    .filter((r) => r.left.length > 0);
}

function buildBoardOpsFromArgs(
  title: string,
  args: Record<string, unknown>
): BoardOp[] {
  const ops: BoardOp[] = [{ t: "title", text: title }];
  const drawKind = String(args.drawKind || "flow");
  const items = Array.isArray(args.items)
    ? args.items.map((x) => String(x || "").trim()).filter(Boolean)
    : [];

  if (drawKind === "compare") {
    const rows = parsePairs(args.pairs);
    if (rows.length > 0) {
      ops.push({
        t: "compare",
        leftTitle: String(args.leftTitle || "Condition A"),
        rightTitle: String(args.rightTitle || "Condition B"),
        rows: rows.slice(0, 5),
      });
      return ops;
    }
  }

  if (drawKind === "cycle" && items.length >= 2) {
    ops.push({
      t: "cycle",
      title,
      nodes: items.slice(0, 6).map((label, idx) => ({
        label,
        tone: idx === items.length - 1 ? "pathology" : "normal",
      })),
    });
    return ops;
  }

  if (drawKind === "bullets" && items.length > 0) {
    ops.push({
      t: "bullets",
      heading: title,
      items: items.slice(0, 6),
    });
    return ops;
  }

  if (items.length >= 2) {
    ops.push({
      t: "flow",
      steps: items.slice(0, 5).map((label, idx) => ({
        label,
        tone: idx === items.length - 1 ? "pathology" : "normal",
      })),
    });
    return ops;
  }

  ops.push({
    t: "bullets",
    heading: title,
    items: items.length > 0 ? items : [title],
  });
  return ops;
}

export function materializeArtifactFromToolCall(
  toolName: string,
  args: Record<string, unknown>,
  prewarmedBank?: PrewarmedAssetBank | null,
  scopeBounds?: { startPage: number; endPage: number } | null
): LiveCanvasArtifact | null {
  const nowIso = new Date().toISOString();
  const requestedAssetId =
    typeof args.assetId === "string" ? args.assetId.trim() : "";
  const prewarmedMatch = requestedAssetId
    ? prewarmedBank?.assets.find((a) => a.id === requestedAssetId)
    : undefined;

  const uniqueId =
    requestedAssetId ||
    `${toolName.replace("present_", "")}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;

  const clampAnchor = (raw?: number): number | undefined => {
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 1) return undefined;
    const rounded = Math.round(raw);
    if (!scopeBounds) return rounded;
    return Math.max(scopeBounds.startPage, Math.min(scopeBounds.endPage, rounded));
  };

  const pageAnchorRaw = Number(args.pageAnchor ?? args.pageNumber);
  const pageAnchor =
    clampAnchor(pageAnchorRaw) ?? clampAnchor(prewarmedMatch?.pageAnchor);

  if (toolName === "present_whiteboard") {
    const title = String(args.title || prewarmedMatch?.title || "Clinical Mechanism").trim();
    const boardOps =
      prewarmedMatch?.boardOps && prewarmedMatch.boardOps.length > 0
        ? prewarmedMatch.boardOps
        : buildBoardOpsFromArgs(title, args);
    return {
      id: uniqueId,
      kind: "whiteboard",
      title,
      pageAnchor,
      createdAt: nowIso,
      status: "ready",
      boardOps,
    };
  }

  if (toolName === "present_clinical_card") {
    const title = String(args.title || prewarmedMatch?.title || "Clinical Pearl").trim();
    const variantRaw = String(args.variant || prewarmedMatch?.cardVariant || "summary");
    const cardVariant =
      variantRaw === "comparison" || variantRaw === "pearl" ? variantRaw : "summary";
    const summary = String(args.summary || prewarmedMatch?.summary || title).trim();
    const bullets = Array.isArray(args.bullets)
      ? args.bullets.map((x) => String(x || "").trim()).filter(Boolean)
      : prewarmedMatch?.bullets || [];
    const formulaLatex =
      typeof args.formulaLatex === "string" && args.formulaLatex.trim()
        ? [args.formulaLatex.trim()]
        : prewarmedMatch?.katexFormulas;
    const comparisonRows =
      Array.isArray(args.pairs) && args.pairs.length > 0
        ? parsePairs(args.pairs)
        : prewarmedMatch?.comparisonRows;

    return {
      id: uniqueId,
      kind: "clinical_card",
      title,
      pageAnchor,
      createdAt: nowIso,
      status: "ready",
      cardVariant,
      summary,
      bullets,
      katexFormulas: formulaLatex,
      leftTitle:
        typeof args.leftTitle === "string" ? args.leftTitle : prewarmedMatch?.leftTitle,
      rightTitle:
        typeof args.rightTitle === "string" ? args.rightTitle : prewarmedMatch?.rightTitle,
      comparisonRows,
    };
  }

  if (toolName === "present_infographic_chart") {
    if (prewarmedMatch?.chartSpec) {
      return {
        ...prewarmedMatch,
        id: uniqueId,
        title: String(args.title || prewarmedMatch.title).trim(),
        pageAnchor: pageAnchor ?? prewarmedMatch.pageAnchor,
        createdAt: nowIso,
        status: "ready",
      };
    }

    const title = String(args.title || "Clinical Comparison Chart").trim();
    const labels = Array.isArray(args.labels)
      ? args.labels.map((l) => String(l || "").trim()).filter(Boolean)
      : [];
    const values = Array.isArray(args.values)
      ? args.values.map((v) => Number(v) || 0)
      : [];
    const tones = Array.isArray(args.tones) ? args.tones.map(String) : [];

    const series = labels.slice(0, 8).map((label, idx) => {
      const rawTone = tones[idx];
      const tone: LessonTone =
        rawTone === "normal" || rawTone === "pathology" ? rawTone : "neutral";
      return {
        label,
        value: Number.isFinite(values[idx]) ? values[idx] : 0,
        tone,
      };
    });

    if (series.length === 0) return null;

    return {
      id: uniqueId,
      kind: "infographic_chart",
      title,
      pageAnchor,
      createdAt: nowIso,
      status: "ready",
      chartSpec: {
        chartType: args.chartType === "line" ? "line" : "bar",
        yLabel: typeof args.yLabel === "string" ? args.yLabel : undefined,
        series,
        takeaway: typeof args.takeaway === "string" ? args.takeaway : undefined,
      },
    };
  }

  if (toolName === "present_visual_illustration") {
    const visualKindRaw = String(args.visualKind || prewarmedMatch?.visualKind || "medical_sketch");
    const title = String(args.title || prewarmedMatch?.title || "Visual Illustration").trim();
    const caption = String(args.caption || prewarmedMatch?.caption || title).trim();

    const visualKind =
      visualKindRaw === "analogy_comic" || visualKindRaw === "pdf_figure"
        ? visualKindRaw
        : "medical_sketch";

    if (visualKind === "pdf_figure") {
      const targetFigurePage = pageAnchor ?? clampAnchor(prewarmedMatch?.figureRef?.pageNumber) ?? scopeBounds?.startPage ?? 1;
      const figureRef = prewarmedMatch?.figureRef
        ? { ...prewarmedMatch.figureRef, pageNumber: targetFigurePage }
        : {
            pageNumber: targetFigurePage,
            rectPct: { xPct: 0.05, yPct: 0.08, widthPct: 0.9, heightPct: 0.62 },
          };
      return {
        id: uniqueId,
        kind: "visual_sketch",
        visualKind: "pdf_figure",
        title,
        caption,
        pageAnchor: figureRef.pageNumber,
        figureRef,
        createdAt: nowIso,
        status: "ready",
      };
    }

    const panelsFromArgs = [args.panel1, args.panel2, args.panel3]
      .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      .map((p, i) => ({ badge: `Panel ${i + 1}`, caption: p.trim() }));

    const comicPanels =
      panelsFromArgs.length > 0 ? panelsFromArgs : prewarmedMatch?.comicPanels;

    const vectorData = prewarmedMatch?.vectorData;
    const sketchPrompt =
      (typeof args.sketchPrompt === "string" && args.sketchPrompt.trim()) ||
      prewarmedMatch?.sketchPrompt ||
      `${title}: ${caption}`;

    return {
      id: uniqueId,
      kind: "visual_sketch",
      visualKind,
      title,
      caption,
      comicPanels,
      sketchPrompt,
      vectorData,
      pageAnchor,
      createdAt: nowIso,
      status: vectorData ? "ready" : "loading",
    };
  }

  if (toolName === "present_checkpoint_quiz") {
    if (prewarmedMatch?.quizSpec) {
      return {
        ...prewarmedMatch,
        id: uniqueId,
        pageAnchor: pageAnchor ?? prewarmedMatch.pageAnchor,
        createdAt: nowIso,
        status: "ready",
      };
    }

    const question = String(args.question || "").trim();
    const options = Array.isArray(args.options)
      ? args.options.map((o) => String(o || "").trim()).filter(Boolean).slice(0, 5)
      : [];
    const correctIndexRaw =
      typeof args.correctIndex === "number"
        ? args.correctIndex
        : typeof args.correctIndex === "string" && args.correctIndex.trim() !== ""
          ? Number(args.correctIndex)
          : NaN;
    const correctIndex = normalizeMultipleChoiceIndex(correctIndexRaw, options.length);
    const rationale = String(args.rationale || "Recall clinical reasoning carefully.").trim();

    if (!question || options.length < 2 || correctIndex === undefined) return null;

    return {
      id: uniqueId,
      kind: "quiz",
      title: `Recall Check${pageAnchor ? ` (p. ${pageAnchor})` : ""}`,
      pageAnchor,
      createdAt: nowIso,
      status: "ready",
      quizSpec: {
        question,
        options,
        correctIndex,
        rationale,
      },
    };
  }

  return null;
}

export function formatPrewarmedManifest(
  bank?: PrewarmedAssetBank | null,
  outline?: LectureOutlineItem[]
): string {
  const roadmap =
    bank?.roadmap && bank.roadmap.length > 0 ? bank.roadmap : outline || [];
  const roadmapLines = roadmap
    .map((r) => `Beat ${r.sectionIndex + 1} (${r.clinicalPhase}, p.${r.pageAnchor}): ${r.title}`)
    .join("\n");
  if (!bank) {
    return `LECTURE ROADMAP:\n${roadmapLines || "(Auto-paced)"}\n\nNo prewarmed assets ready yet — synthesize canvas tools directly as you teach.`;
  }
  const assetLines = bank.assets
    .map((a) => `- assetId="${a.id}" | kind=${a.kind} | title="${a.title}"${a.pageAnchor ? ` (p.${a.pageAnchor})` : ""}`)
    .join("\n");
  return `LECTURE ROADMAP:\n${roadmapLines || "(Auto-paced)"}\n\nPREWARMED CANVAS ASSET BANK (reference via assetId when helpful):\n${assetLines || "(None)"}`;
}
