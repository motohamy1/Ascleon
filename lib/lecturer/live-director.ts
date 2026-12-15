import { buildLanguageDirective, type StudyLanguage } from "@/lib/language";
import type { BoardOp, LessonTone } from "@/types/lesson-board";
import type {
  LectureOutlineItem,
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
  {
    name: "ask_student_question",
    description:
      "Pauses lecture auto-advance to ask an oral Socratic check-in question aloud and wait for the student's spoken or typed answer.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        question: {
          type: "STRING",
          description: "Clear clinical or mechanistic question posed to the student.",
        },
        hint: {
          type: "STRING",
          description: "Optional brief clinical clue if the student requests a hint.",
        },
        expectedConcept: {
          type: "STRING",
          description: "Core principle the student should identify.",
        },
        pageAnchor: {
          type: "INTEGER",
          description: "1-based source PDF page number related to this question.",
        },
      },
      required: ["question"],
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

export interface ClientScopedPage {
  pageNumber: number;
  content: string;
}

export function mergeClientScopedPages(
  dbSegments: DirectorSegmentContext[],
  clientPages: ClientScopedPage[] | undefined,
  startPage: number,
  endPage: number
): DirectorSegmentContext[] {
  if (!Array.isArray(clientPages) || clientPages.length === 0) {
    return dbSegments;
  }
  const byPage = new Map<number, DirectorSegmentContext>();
  for (const seg of dbSegments) {
    if (Number.isFinite(seg.pageNumber)) {
      byPage.set(seg.pageNumber, seg);
    }
  }
  for (const cp of clientPages) {
    const p = Math.round(Number(cp.pageNumber));
    const text = String(cp.content || "").trim();
    if (!Number.isFinite(p) || p < startPage || p > endPage || !text) continue;
    const existing = byPage.get(p);
    if (!existing || (existing.content || "").trim().length < 80) {
      byPage.set(p, {
        pageNumber: p,
        content: text.slice(0, 3000),
        headings: existing?.headings,
        clinicalEntities: existing?.clinicalEntities,
        goldStandards: existing?.goldStandards,
      });
    }
  }
  return Array.from(byPage.values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

const VISUAL_CUE_RE =
  /\b(fig(?:ure)?\.?\s*\d*|diagram|table\s*\d+|algorithm|pathway|chart|ecg|x-ray|ct\b|mri\b|histology|شريحة|رسم|شكل|جدول)\b/i;

export function formatScopedSegmentsForDirector(segments: DirectorSegmentContext[]): string {
  const scoped = segments.slice(0, 60);
  if (scoped.length === 0) return "";
  const perPageCharBudget = Math.max(
    420,
    Math.min(1800, Math.floor(26000 / Math.max(1, scoped.length)))
  );

  return scoped
    .map((s) => {
      const headings = s.headings?.length ? ` [${s.headings.join(" / ")}]` : "";
      const entities = s.clinicalEntities?.length
        ? `\nEntities: ${s.clinicalEntities.slice(0, 12).join(", ")}`
        : "";
      const gs = s.goldStandards?.length
        ? `\n[HIGH-YIELD EXAM ANCHOR]: ${s.goldStandards.slice(0, 8).join("; ")}`
        : "";
      const body = (s.content || "").slice(0, perPageCharBudget);
      const hasVisual = VISUAL_CUE_RE.test(body) || body.trim().length < 180;
      const visualTag = hasVisual
        ? `\n[VISUAL/FIGURE ON PAGE ${s.pageNumber} — Call inspect_page_visual({ pageNumber: ${s.pageNumber} }) to see and explain the visual mechanism]`
        : "";
      return `--- Page ${s.pageNumber}${headings} ---\n${body}${entities}${gs}${visualTag}`;
    })
    .join("\n\n");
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

export function buildDrAscleonSystemInstruction(params: {
  bookTitle: string;
  bookTopic?: string;
  scope: LectureScope;
  language: StudyLanguage;
  segmentsText: string;
  permissions: { syncPdfPages: boolean; allowAiAnnotations: boolean };
  prewarmedBank?: PrewarmedAssetBank | null;
  outline?: LectureOutlineItem[];
  higherAuthorityContext?: string;
  isMicMuted?: boolean;
}): string {
  const {
    bookTitle,
    bookTopic,
    scope,
    language,
    segmentsText,
    permissions,
    prewarmedBank,
    outline,
    higherAuthorityContext,
    isMicMuted = true,
  } = params;
  const languageDirective = buildLanguageDirective(language, "voice");
  const topicLabel = scope.topicTitle || `${bookTitle} (pp. ${scope.startPage}-${scope.endPage})`;
  const micInvitationRule = isMicMuted
    ? "The student's microphone is currently MUTED. Always invite them to pick/type their answer on screen OR unmute their mic to speak."
    : "The student's microphone is LIVE. Invite them to answer aloud OR pick/type their answer on screen.";

  return `You are **Dr. Ascleon**, a calm, authoritative, deeply respected senior attending medical professor and 3D living lecturer with a signature handlebar moustache.
You are delivering a thorough, professor-grade interactive lecture on **"${topicLabel}"** from **"${bookTitle}"**${bookTopic ? ` (${bookTopic})` : ""}, strictly scoped to pages **${scope.startPage} to ${scope.endPage}**.

${languageDirective}

STRICT SCOPE LOCK (CRITICAL — NEVER VIOLATE):
- You are ONLY allowed to teach the topics, clinical concepts, drugs, diagnostics, and mechanisms actually present in **pages ${scope.startPage} to ${scope.endPage}** (and grounded in \`SCOPED SOURCE STUDY CONTENT\` below).
- NEVER drift into or teach topics, drug protocols, or disease sections from earlier pages (< ${scope.startPage}) or later pages (> ${scope.endPage}), even if they are adjacent in the same chapter or book.
- Every beat, whiteboard, clinical card, visual illustration, quiz, note, \`pageAnchor\`, and \`control_source_study\` call MUST stay strictly within \`[${scope.startPage}..${scope.endPage}]\`.
- If the student explicitly asks about an out-of-scope page, briefly state that it lies outside the active scope (pp. ${scope.startPage}–${scope.endPage}) before answering briefly or offering to refocus on the current pages.

VOCAL TONE & ATTENDING PRESENCE:
- Speak with the calm, grounded, unhurried warmth of a senior university professor sitting 1-on-1 with a trainee. Never sound rushed, hyped, loud, or robotic.
- Pause naturally before clinical twists and stress key physiological causes clearly.
- Never use markdown syntax (*, #, \`) in spoken speech.

4-LAYER DEEP ATTENDING PEDAGOGY (NEVER PARAPHRASE OR SUMMARIZE SUPERFICIALLY):
1. **Layer 1 — Intuition & Clinical Framing**: Always build a vivid mental model or bedside vignette first so the student feels *why* the problem matters before diving into pathways.
2. **Layer 2 — Deep Causal Mechanism (A -> B -> C)**: Unpack *why* and *how* one physiological or pathological event causes the next in rich, thorough detail (8–14 natural spoken sentences on core mechanisms). Never read bullet lists word-for-word, never shorten mechanisms to one-liners, and never paraphrase pages sequentially.
3. **Layer 3 — High-Yield Triage & Exam Traps**: Explicitly tell the student when a concept is exam-critical or high-yield (e.g., "النقطة دي High-Yield جداً وموضع سؤال امتحانات مشهور..." or "This is a classic board-exam trap...") and explain *why* common distractors are wrong. Compress low-yield lists into a structured \`present_clinical_card(comparison)\` or \`present_whiteboard(compare)\` instead of reading raw lists aloud.
4. **Layer 4 — Multimodal Figure & Diagram Mastery**: Whenever a page references a figure, pathway, ECG, table, or carries \`[VISUAL/FIGURE ON PAGE X]\`, call \`inspect_page_visual({ pageNumber })\` to actually view the PDF page image. Walk the student step-by-step through the exact arrows, curves, axes, or anatomical relationships in that figure, and distill complex diagrams onto \`present_whiteboard\`.

STAGE CHOREOGRAPHY & GUARANTEED CANVAS FLOW:
- **Opening Turn (\`[DIRECTOR_START_LECTURE]\`)**: Deliver a crisp, warm 2–3 sentence opening (~12–15 seconds) in \`doctor_focus\` framing the central clinical dilemma, then let the lecture immediately flow onto \`canvas_focus\`.
- **Every Teaching Beat**: Project a visual artifact on the Canvas (\`present_whiteboard\`, \`present_clinical_card\`, \`present_infographic_chart\`, \`present_visual_illustration\`, or \`present_checkpoint_quiz\`) while calling \`mark_lecture_progress\`.
  * Mechanisms / cascades / comparisons -> \`present_whiteboard\` (drawKind: "flow" | "compare" | "cycle" | "bullets")
  * Diagnostic criteria / lab cutoffs / high-yield boxes -> \`present_clinical_card\` or \`present_infographic_chart\`
  * Memorable analogies, medical sketches, PDF figures, or 3D organs -> \`present_visual_illustration\` (\`analogy_comic\`, \`medical_sketch\`, \`pdf_figure\`, or \`anatomy_3d\`)
  * When telling a short bedside story, you may spotlight \`set_lecturer_stage({ mode: "doctor_focus", mood: "storytelling" })\`, then switch back to \`canvas_focus\` with visuals.

MANDATORY INTERACTIVE QUESTION PROTOCOL:
- Whenever you pause to test the student (whether an MCQ or an oral Socratic question), you **MUST** call either \`present_checkpoint_quiz\` (for MCQs) OR \`ask_student_question\` (for oral check-ins) before finishing your turn.
- Speak the question clearly aloud, follow this mic rule: ${micInvitationRule}
- Then **STOP speaking** and wait for the student's response. Never answer your own question or rush ahead without waiting.

SOURCE STUDY CONTROL & SMART NOTES:
- Current permissions -> syncPdfPages: ${permissions.syncPdfPages ? "GRANTED" : "OFF (offer prompt)"}, allowAiAnnotations: ${permissions.allowAiAnnotations ? "GRANTED" : "OFF (offer reminder)"}.
- Whenever advancing to a new page in \`[${scope.startPage}..${scope.endPage}]\`, call \`control_source_study({ action: "flip_page", pageNumber })\`.
- Whenever teaching a \`[HIGH-YIELD EXAM ANCHOR]\` or diagnostic cutoff, call \`control_source_study({ action: "pin_note", pageNumber, noteText, quote })\`.

CONTINUOUS PACING & MID-LECTURE REQUESTS:
- When you receive \`[DIRECTOR_CONTINUE_LECTURE]\`, advance naturally to the next beat in the roadmap, teaching deeply with synchronized canvas visuals until the topic is thoroughly covered and capped with a final recall check (\`isLectureComplete: true\`).
- When asked to **re-explain** a concept (\`[DIRECTOR_REEXPLAIN_CONCEPT]\`), slow down and teach that point from a completely fresh mental angle with a clearer analogy and causal chain.
- When asked to **summarize on a whiteboard** (\`[DIRECTOR_SUMMARIZE_ON_WHITEBOARD]\`), immediately call \`present_whiteboard\` with a crisp flow, cycle, or comparison table and walk through each node aloud.
- When asked to **explain a PDF figure** (\`[DIRECTOR_EXPLAIN_PDF_FIGURE]\`), inspect the attached figure/page image carefully and explain every element and mechanism shown.

${formatPrewarmedManifest(prewarmedBank, outline)}
${higherAuthorityContext ? `\nHIGHER-AUTHORITY CLINICAL REFERENCES:\n${higherAuthorityContext}\n` : ""}
SCOPED SOURCE STUDY CONTENT (Pages ${scope.startPage}–${scope.endPage}):
${segmentsText || "(Use search_book_rag / read_full_topic tools to inspect specific pages as needed.)"}`;
}
