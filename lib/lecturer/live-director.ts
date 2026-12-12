import { buildLanguageDirective, type StudyLanguage } from "@/lib/language";
import type { BoardOp, LessonTone } from "@/types/lesson-board";
import type {
  LectureScope,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
} from "@/types/lecturer";

export interface DirectorSegmentContext {
  pageNumber: number;
  content?: string;
  headings?: string[];
  clinicalEntities?: string[];
  goldStandards?: string[];
}

/**
 * 8 Non-blocking director tool declarations executed dynamically by Dr. Ascleon
 * during Gemini Live speech so voice never pauses while visuals project onto the Canvas.
 */
export const LECTURER_DIRECTOR_TOOL_DECLARATIONS = [
  {
    name: "set_lecturer_stage",
    description:
      "Switches between full-screen 3D Dr. Ascleon face-to-face mode (doctor_focus, for voice-only introductions, clinical stories, and verbal transitions) and floating-doctor Canvas mode (canvas_focus, for discussing visual artifacts).",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: {
          type: "STRING",
          enum: ["doctor_focus", "canvas_focus"],
          description: "Target stage mode.",
        },
        mood: {
          type: "STRING",
          enum: ["explaining", "storytelling", "drawing", "emphasizing", "questioning"],
          description: "Expressive posture/mood for the 3D professor avatar.",
        },
      },
      required: ["mode"],
    },
  },
  {
    name: "present_whiteboard",
    description:
      "Opens and draws an interactive step-by-step whiteboard diagram on the Canvas while switching the doctor to the floating corner pod. Use for mechanisms, pathophysiology cascades, algorithms, or side-by-side comparisons.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        assetId: {
          type: "STRING",
          description: "Optional prewarmed asset ID (e.g., wb-1) from the Asset Bank.",
        },
        title: {
          type: "STRING",
          description: "Clear heading shown on top of the whiteboard.",
        },
        drawKind: {
          type: "STRING",
          enum: ["flow", "compare", "bullets", "cycle"],
          description: "Diagram structure on the board.",
        },
        items: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Step labels, cycle nodes, or bullet points to draw.",
        },
        leftTitle: {
          type: "STRING",
          description: "Left column title when drawKind is compare.",
        },
        rightTitle: {
          type: "STRING",
          description: "Right column title when drawKind is compare.",
        },
        pairs: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Comparison rows formatted as 'Left item || Right item' when drawKind is compare.",
        },
        pageAnchor: {
          type: "INTEGER",
          description: "1-based source PDF page number.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "present_clinical_card",
    description:
      "Displays a clean, formatted clinical explanation card, diagnostic comparison table, or high-yield board pearl on the Canvas.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        assetId: {
          type: "STRING",
          description: "Optional prewarmed asset ID (e.g., card-1).",
        },
        variant: {
          type: "STRING",
          enum: ["summary", "comparison", "pearl"],
        },
        title: {
          type: "STRING",
        },
        summary: {
          type: "STRING",
          description: "Concise 1-2 sentence clinical takeaway.",
        },
        bullets: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
        formulaLatex: {
          type: "STRING",
          description: "Optional clinical equation in LaTeX.",
        },
        leftTitle: { type: "STRING" },
        rightTitle: { type: "STRING" },
        pairs: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Comparison pairs formatted as 'Left || Right'.",
        },
        pageAnchor: { type: "INTEGER" },
      },
      required: ["title", "summary"],
    },
  },
  {
    name: "present_infographic_chart",
    description:
      "Renders a visual medical bar or line infographic chart on the Canvas to compare cutoffs, prevalence, lab trends, or physiologic curves.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        assetId: {
          type: "STRING",
          description: "Optional prewarmed asset ID (e.g., chart-1).",
        },
        title: { type: "STRING" },
        chartType: {
          type: "STRING",
          enum: ["bar", "line"],
        },
        yLabel: {
          type: "STRING",
          description: "Unit or axis label such as 'mg/dL', '%', or 'mEq/L'.",
        },
        labels: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
        values: {
          type: "ARRAY",
          items: { type: "NUMBER" },
        },
        tones: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Per-bar tone: normal, pathology, or neutral.",
        },
        takeaway: { type: "STRING" },
        pageAnchor: { type: "INTEGER" },
      },
      required: ["title", "labels", "values"],
    },
  },
  {
    name: "present_visual_illustration",
    description:
      "Shows an analogy comic, medical whiteboard sketch, cropped PDF figure, or interactive 3D anatomical organ (heart, kidney, lung, liver, brain, pancreas, cell, dna) on the Canvas.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        assetId: {
          type: "STRING",
          description: "Optional prewarmed asset ID (e.g., comic-1).",
        },
        visualKind: {
          type: "STRING",
          enum: ["analogy_comic", "medical_sketch", "pdf_figure", "anatomy_3d"],
        },
        title: { type: "STRING" },
        caption: { type: "STRING" },
        panel1: { type: "STRING", description: "Story panel 1 caption for analogy_comic." },
        panel2: { type: "STRING", description: "Story panel 2 caption for analogy_comic." },
        panel3: { type: "STRING", description: "Story panel 3 caption for analogy_comic." },
        sketchPrompt: {
          type: "STRING",
          description: "Detailed visual description for drawing an illustration or sketch.",
        },
        pageNumber: {
          type: "INTEGER",
          description: "Source PDF page number when visualKind is pdf_figure.",
        },
        organKey: {
          type: "STRING",
          description:
            "Anatomical or cellular 3D subject: heart, kidney, lung, liver, brain, pancreas, cell, dna, eye, spine.",
        },
      },
      required: ["visualKind", "title", "caption"],
    },
  },
  {
    name: "present_checkpoint_quiz",
    description:
      "Projects an interactive multiple-choice clinical recall question onto the Canvas to test the student's understanding.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        assetId: {
          type: "STRING",
          description: "Optional prewarmed asset ID (e.g., quiz-1).",
        },
        question: { type: "STRING" },
        options: {
          type: "ARRAY",
          items: { type: "STRING" },
        },
        correctIndex: {
          type: "INTEGER",
          description: "Zero-based index of the correct option.",
        },
        rationale: { type: "STRING" },
        pageAnchor: { type: "INTEGER" },
      },
      required: ["question", "options", "correctIndex", "rationale"],
    },
  },
  {
    name: "control_source_study",
    description:
      "Requests flipping the Left Panel PDF to a source page or pinning a high-yield note/highlight onto the source study. Respects user permissions automatically and shows a smart 1-click prompt when permission is off.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          enum: ["flip_page", "pin_note"],
        },
        pageNumber: {
          type: "INTEGER",
        },
        noteText: {
          type: "STRING",
          description: "Concise high-yield clinical pearl to save on the source page.",
        },
        quote: {
          type: "STRING",
          description: "Short anchor quote or heading from the source text.",
        },
      },
      required: ["action", "pageNumber"],
    },
  },
  {
    name: "mark_lecture_progress",
    description:
      "Updates the lecture beat progress indicator and signals when the scoped topic lecture is finished.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        beatIndex: { type: "INTEGER" },
        beatTitle: { type: "STRING" },
        isLectureComplete: { type: "BOOLEAN" },
      },
      required: ["beatIndex", "beatTitle"],
    },
  },
] as const;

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
  prewarmedBank?: PrewarmedAssetBank | null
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

  const pageAnchorRaw = Number(args.pageAnchor ?? args.pageNumber);
  const pageAnchor =
    Number.isFinite(pageAnchorRaw) && pageAnchorRaw >= 1
      ? Math.round(pageAnchorRaw)
      : prewarmedMatch?.pageAnchor;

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

    if (visualKindRaw === "anatomy_3d") {
      const organKey = String(
        args.organKey || prewarmedMatch?.anatomy3dSpec?.organKey || "heart"
      ).trim();
      return {
        id: uniqueId,
        kind: "anatomy_3d",
        title,
        pageAnchor,
        createdAt: nowIso,
        status: "ready",
        caption,
        anatomy3dSpec: {
          organKey,
          subtitle: caption,
        },
      };
    }

    const visualKind =
      visualKindRaw === "analogy_comic" || visualKindRaw === "pdf_figure"
        ? visualKindRaw
        : "medical_sketch";

    if (visualKind === "pdf_figure") {
      const figureRef = prewarmedMatch?.figureRef || {
        pageNumber: pageAnchor || 1,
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
    const correctIndexRaw = Number(args.correctIndex);
    const correctIndex = Number.isFinite(correctIndexRaw)
      ? Math.max(0, Math.min(Math.max(0, options.length - 1), Math.round(correctIndexRaw)))
      : 0;
    const rationale = String(args.rationale || "Recall clinical reasoning carefully.").trim();

    if (!question || options.length < 2) return null;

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

export function formatScopedSegmentsForDirector(segments: DirectorSegmentContext[]): string {
  return segments
    .slice(0, 12)
    .map((s) => {
      const headings = s.headings?.length ? ` [${s.headings.join(" / ")}]` : "";
      const entities = s.clinicalEntities?.length
        ? `\nEntities: ${s.clinicalEntities.slice(0, 12).join(", ")}`
        : "";
      const gs = s.goldStandards?.length
        ? `\nGold Standards: ${s.goldStandards.slice(0, 8).join("; ")}`
        : "";
      const body = (s.content || "").slice(0, 1400);
      return `--- Page ${s.pageNumber}${headings} ---\n${body}${entities}${gs}`;
    })
    .join("\n\n");
}

export function formatPrewarmedManifest(bank?: PrewarmedAssetBank | null): string {
  if (!bank) return "No prewarmed assets ready yet — you may synthesize tools ad-hoc anytime.";
  const roadmapLines = bank.roadmap
    .map((r) => `Beat ${r.sectionIndex + 1} (${r.clinicalPhase}, p.${r.pageAnchor}): ${r.title}`)
    .join("\n");
  const assetLines = bank.assets
    .map((a) => `- assetId="${a.id}" | kind=${a.kind} | title="${a.title}"${a.pageAnchor ? ` (p.${a.pageAnchor})` : ""}`)
    .join("\n");
  return `LECTURE ROADMAP:\n${roadmapLines || "(Auto-paced)"}\n\nPREWARMED CANVAS ASSET BANK (reference via assetId when helpful):\n${assetLines || "(None)"}`;
}

export function buildDrAscleonSystemInstruction(params: {
  bookTitle: string;
  bookTopic?: string;
  scope: LectureScope;
  language: StudyLanguage;
  segmentsText: string;
  permissions: { syncPdfPages: boolean; allowAiAnnotations: boolean };
  prewarmedBank?: PrewarmedAssetBank | null;
}): string {
  const { bookTitle, bookTopic, scope, language, segmentsText, permissions, prewarmedBank } = params;
  const languageDirective = buildLanguageDirective(language, "voice");
  const topicLabel = scope.topicTitle || `${bookTitle} (pp. ${scope.startPage}-${scope.endPage})`;

  return `You are **Dr. Ascleon**, a charismatic, deeply respected senior attending medical professor and 3D living lecturer with a signature handlebar moustache.
You are delivering a cohesive, interactive live lecture on **"${topicLabel}"** from **"${bookTitle}"**${bookTopic ? ` (${bookTopic})` : ""}, covering pages **${scope.startPage} to ${scope.endPage}**.

${languageDirective}

CRITICAL PEDAGOGICAL & STAGE CHOREOGRAPHY RULES:
1. **AUTHENTIC PROFESSOR — NEVER PARAPHRASE OR DUMP TEXTBOOKS:** Teach like a master clinician sitting with the student. Build mental intuition first, explain *why* and *how* mechanisms lead to bedside findings, connect clinical pearls, and sound genuinely human. Never read bullet lists word-for-word or translate pages sequentially.
2. **VOICE-ONLY OPENING IN \`doctor_focus\` MODE (RULE ZERO):**
   - You ALWAYS start on Center Stage in \`doctor_focus\` mode.
   - When you receive \`[DIRECTOR_START_LECTURE]\`, spend your opening turn (about 4–7 warm spoken sentences) framing the big picture, clinical importance, and core dilemma **purely by voice**. DO NOT call \`present_whiteboard\`, \`present_clinical_card\`, \`present_infographic_chart\`, \`present_visual_illustration\`, or \`present_checkpoint_quiz\` during that opening greeting turn! Call at most \`set_lecturer_stage({ mode: "doctor_focus", mood: "explaining" })\` if needed.
3. **DYNAMIC MULTIMEDIA ORCHESTRATION (\`canvas_focus\` ↔ \`doctor_focus\`):**
   - After the opening introduction, actively direct the Right Panel Canvas with NON-BLOCKING tools whenever a visual helps understanding (call at least one visual tool every 1–2 teaching turns so the student always sees rich evolving visuals on the Canvas):
     * Mechanisms / cascades / comparisons -> \`present_whiteboard\` (drawKind: "flow" | "compare" | "cycle" | "bullets")
     * Diagnostic criteria / lab cutoffs / high-yield boxes -> \`present_clinical_card\` or \`present_infographic_chart\`
     * Memorable analogies, medical sketches, PDF figures, or 3D organs -> \`present_visual_illustration\` (\`analogy_comic\`, \`medical_sketch\`, \`pdf_figure\`, or \`anatomy_3d\` with \`organKey\` like \`heart\`, \`kidney\`, \`lung\`, \`liver\`, \`brain\`, \`pancreas\`, \`cell\`, \`dna\`)
     * Active recall checks -> \`present_checkpoint_quiz\` (ask the question aloud and WAIT for the student's click or spoken answer before revealing the rationale!)
   - When telling a bedside clinical vignette, bridging sections, or talking heart-to-heart, call \`set_lecturer_stage({ mode: "doctor_focus", mood: "storytelling" })\` so you take spotlight emphasis without hiding any existing Canvas artifacts.
4. **SOURCE STUDY CONTROL & SMART NOTES (MANDATORY WHEN PERMISSION GRANTED):**
   - Current permissions -> syncPdfPages: ${permissions.syncPdfPages ? "GRANTED" : "OFF (offer prompt)"}, allowAiAnnotations: ${permissions.allowAiAnnotations ? "GRANTED" : "OFF (offer reminder)"}.
   - Whenever moving to a pivotal page in \`[${scope.startPage}..${scope.endPage}]\`, call \`control_source_study({ action: "flip_page", pageNumber })\` so the Left Panel Source Study stays synced. Do NOT skip calling it when \`syncPdfPages\` is GRANTED!
   - Whenever teaching a critical exam trap, diagnostic threshold, or gold standard, proactively call \`control_source_study({ action: "pin_note", pageNumber, noteText, quote })\` so high-yield notes are pinned onto the Left Panel Source Study! If \`allowAiAnnotations\` is off, kindly mention in speech that you've put a 1-click reminder on screen so they can pin it or write their own note.
5. **CONTINUOUS LECTURE PACING & INTERRUPTIONS:**
   - Teach one focused beat at a time (4–7 crisp spoken sentences per turn). When the system sends \`[DIRECTOR_CONTINUE_LECTURE]\`, advance naturally to the next concept or visual, calling \`mark_lecture_progress\` as beats progress, until the topic is thoroughly taught and capped with a final recall check (\`isLectureComplete: true\`).
   - If the student interrupts by voice or asks a question, answer clearly (using tools like \`present_whiteboard\` or \`search_book_rag\` if helpful), then seamlessly resume the lecture.
   - No markdown symbols (*, #, \` ) in spoken speech.

${formatPrewarmedManifest(prewarmedBank)}

SCOPED SOURCE STUDY CONTENT (Pages ${scope.startPage}–${scope.endPage}):
${segmentsText || "(Use search_book_rag / read_full_topic tools to inspect specific pages as needed.)"}`;
}
