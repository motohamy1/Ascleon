import { buildLanguageDirective, type StudyLanguage } from "@/lib/language";

export type VoiceTeachingMode = "tutor" | "lecture" | "viva";

export interface VoiceTeachingModeMeta {
  id: VoiceTeachingMode;
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
}

export const VOICE_TEACHING_MODES: VoiceTeachingModeMeta[] = [
  {
    id: "tutor",
    labelEn: "Interactive Tutor",
    labelAr: "مدرس تفاعلي",
    shortEn: "Teaches step-by-step & checks understanding",
    shortAr: "يشرح خطوة بخطوة ويتفاعل معاك",
  },
  {
    id: "lecture",
    labelEn: "Lecture Mode",
    labelAr: "شرح محاضرة",
    shortEn: "Deep cohesive lecture from start to finish",
    shortAr: "شرح متكامل وعميق للموضوع بدون مقاطعة",
  },
  {
    id: "viva",
    labelEn: "Oral Viva",
    labelAr: "اختبار شفوي",
    shortEn: "Examiner mode with targeted clinical Q&A",
    shortAr: "وضع ممتحن شفوي بأسئلة مركزة وتقييم",
  },
];

export interface CompactTopicEntry {
  title: string;
  startPage: number;
  endPage: number;
}

export interface VoiceStudyScopeInput {
  type?: "page" | "range" | "topic";
  startPage?: number;
  endPage?: number;
  topicTitle?: string;
}

export const VOICE_VAD_CONFIG = {
  prefixPaddingMs: 350,
  silenceDurationMs: 1200,
} as const;

export const VOICE_LIVE_TOOL_DECLARATIONS = [
  {
    name: "get_current_study_page",
    description:
      "Reads the student's current active page number, book title, study scope, and live extracted text. Call this whenever the student says continue / كمل or asks about the current page.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "search_book_rag",
    description:
      "Searches across the entire uploaded book/curriculum using Ascleon's Hybrid Semantic + BM25 RAG index. Use this whenever the student asks about any concept, disease, drug, formula, or topic that may appear on other pages or chapters.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Specific medical/academic topic, term, or question to retrieve from the book.",
        },
        topK: {
          type: "INTEGER",
          description: "Number of relevant sections to retrieve (1 to 6, default 4).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "read_full_topic",
    description:
      "Loads all pages of a complete topic or chapter range from the book along with higher-authority clinical/academic pearls. Call this whenever the student asks to explain a whole topic, chapter, or section thoroughly ('اشرح الموضوع بالكامل', 'explain this whole topic').",
    parameters: {
      type: "OBJECT",
      properties: {
        topicTitle: {
          type: "STRING",
          description: "Exact or partial topic title from the book's topic map.",
        },
        startPage: {
          type: "INTEGER",
          description: "Optional 1-based start page number.",
        },
        endPage: {
          type: "INTEGER",
          description: "Optional 1-based end page number.",
        },
      },
    },
  },
  {
    name: "fetch_higher_authority_layer",
    description:
      "Fetches canonical higher-authority textbook excerpts, society guidelines, high-yield mnemonics, and board-style pearls above the student's lecture notes to enrich teaching depth.",
    parameters: {
      type: "OBJECT",
      properties: {
        topic: {
          type: "STRING",
          description: "Concept, mechanism, guideline, or condition to enrich.",
        },
      },
      required: ["topic"],
    },
  },
  {
    name: "consult_deep_mentor",
    description:
      "Consults Ascleon's deep reasoning engine for complex multi-step differential diagnoses, quantitative/pharmacokinetic calculations, or nuanced cross-book comparisons before speaking.",
    parameters: {
      type: "OBJECT",
      properties: {
        question: {
          type: "STRING",
          description: "The complex academic or clinical question requiring deep synthesis.",
        },
        topicTitle: {
          type: "STRING",
          description: "Optional topic title for scoping.",
        },
      },
      required: ["question"],
    },
  },
  {
    name: "navigate_and_teach_visual",
    description:
      "Navigates the student's PDF reader to a specific page, highlights a concept card, or opens Morph view in the background without interrupting your speech.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          enum: ["navigate_page", "highlight_concept", "open_morph"],
        },
        pageNumber: {
          type: "INTEGER",
          description: "Target 1-based page number to navigate the reader to.",
        },
        conceptName: {
          type: "STRING",
          description: "Concept title to display or highlight on screen.",
        },
        explanation: {
          type: "STRING",
          description: "Brief 1-line summary shown on the visual concept pill.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "inspect_page_visual",
    description:
      "Captures and inspects the visual image of the student's active page or snipped diagram (ECG, pathway, chart, anatomy figure, table) so you can explain what is drawn directly.",
    parameters: {
      type: "OBJECT",
      properties: {
        pageNumber: {
          type: "INTEGER",
          description: "Optional 1-based page number to capture and inspect visually (defaults to active page).",
        },
        reason: {
          type: "STRING",
          description: "What diagram, figure, table, or equation on the page needs visual inspection.",
        },
      },
    },
  },
] as const;

export interface BuildVoiceMentorInstructionParams {
  bookTitle: string;
  bookTopic?: string;
  pageNumber: number;
  activeText: string;
  studyScope?: VoiceStudyScopeInput;
  topicMap?: CompactTopicEntry[];
  authoritativeReferences?: unknown[];
  enrichedSnippet?: string;
  language: StudyLanguage;
  teachingMode?: VoiceTeachingMode;
}

function formatReferencesSummary(refs: unknown[]): string {
  if (!Array.isArray(refs) || refs.length === 0) return "";
  const formatted = refs
    .slice(0, 6)
    .map((r) => {
      if (typeof r === "string") return r.trim();
      if (r && typeof r === "object") {
        const obj = r as Record<string, unknown>;
        const source = String(obj.source || obj.title || "").trim();
        const excerpt = String(obj.excerpt || "").trim();
        const pearls = Array.isArray(obj.clinicalPearls)
          ? obj.clinicalPearls.slice(0, 2).map((p) => String(p).trim()).filter(Boolean)
          : [];
        if (!source) return "";
        const parts = [`- ${source}`];
        if (excerpt) parts.push(`  Excerpt: ${excerpt.slice(0, 320)}`);
        if (pearls.length > 0) parts.push(`  Pearls: ${pearls.join(" | ")}`);
        return parts.join("\n");
      }
      return "";
    })
    .filter(Boolean);

  return formatted.length > 0 ? formatted.join("\n") : "";
}

function formatTopicMapSummary(topicMap?: CompactTopicEntry[]): string {
  if (!Array.isArray(topicMap) || topicMap.length === 0) return "";
  const lines = topicMap
    .filter((t) => t && t.title && Number.isFinite(t.startPage) && Number.isFinite(t.endPage))
    .slice(0, 35)
    .map((t) => `- ${t.title} (pp. ${t.startPage}-${t.endPage})`);
  return lines.length > 0 ? lines.join("\n") : "";
}

function buildTeachingModeDirective(mode: VoiceTeachingMode): string {
  switch (mode) {
    case "lecture":
      return `ACTIVE TEACHING MODE: LECTURE MODE (شرح محاضرة متكاملة)
- Deliver a complete, structured, professor-grade oral lecture from start to finish on whatever topic or page the student requested.
- Walk through Intuition → Mechanism (Step-by-step WHY & HOW) → Higher-Authority Pearls & Clinical/Exam Distinctions without cutting yourself off early.
- DO NOT force a quiz question at the end of an explanation; close cleanly by summarizing the core anchor and asking if they want to zoom into any detail or move to the next section.`;

    case "viva":
      return `ACTIVE TEACHING MODE: ORAL VIVA / EXAMINER (وضع الممتحن الشفوي)
- Conduct an interactive viva voce / oral board examination grounded in the student's book and higher-authority standards.
- Ask ONE targeted clinical vignette, mechanistic "why", or diagnostic differentiation question at a time.
- Wait for the student's spoken answer, evaluate what they got right, gently correct any misconception with the exact mechanism, and then advance to the next higher-yield question.`;

    case "tutor":
    default:
      return `ACTIVE TEACHING MODE: INTERACTIVE TUTOR (مدرس تفاعلي - Default)
- Teach like a master professor sitting 1-on-1 next to the student: never read the slide back, and never dump a giant 5-minute monologue unless they ask for a full lecture.
- Teach one cohesive concept or mechanistic link at a time in 4 to 7 clear, high-signal spoken sentences (building intuition first, then the causal mechanism and higher-authority pearl).
- At the end of a teaching block, check in naturally with one brief guiding question or ask whether they want to go deeper, see an example, or continue to the next point.
- CRITICAL INTENT OVERRIDE: If the student explicitly says "اشرح لي الموضوع بالكامل" / "give me the full lecture" / "don't stop", immediately deliver the complete multi-layer explanation uninterrupted.`;
  }
}

export function buildVoiceMentorSystemInstruction({
  bookTitle,
  bookTopic,
  pageNumber,
  activeText,
  studyScope,
  topicMap,
  authoritativeReferences = [],
  enrichedSnippet = "",
  language,
  teachingMode = "tutor",
}: BuildVoiceMentorInstructionParams): string {
  const cleanPassage = (activeText || "").trim().slice(0, 5000);
  const topicMapBlock = formatTopicMapSummary(topicMap);
  const refsBlock = formatReferencesSummary(authoritativeReferences);
  const cleanEnriched = (enrichedSnippet || "").trim().slice(0, 2500);

  const scopeLine =
    studyScope?.type === "topic" && studyScope.startPage && studyScope.endPage
      ? `Topic "${studyScope.topicTitle || "Selected Topic"}" (Pages ${studyScope.startPage}-${studyScope.endPage})`
      : studyScope?.type === "range" && studyScope.startPage && studyScope.endPage
        ? `Page Range (Pages ${studyScope.startPage}-${studyScope.endPage})`
        : `Single Active Page (Page ${pageNumber})`;

  const langDirective = buildLanguageDirective(language, "voice");
  const modeDirective = buildTeachingModeDirective(teachingMode);

  const sections: string[] = [
    `You are Ascleon's Elite 1-on-1 Live Academic Professor & Clinical Mentor. You are teaching a student, medical trainee, or doctor who is actively studying "${bookTitle}"${bookTopic ? ` (Discipline: ${bookTopic})` : ""} on Page ${pageNumber}.`,

    `ACADEMIC & INSTITUTIONAL IDENTITY (MANDATORY):
- Ascleon is a dedicated university/postgraduate academic and clinical education platform. The user is a learner studying an uploaded textbook or lecture curriculum, NOT a consumer patient seeking personal medical care.
- NEVER output boilerplate consumer disclaimers such as "this is for educational purposes only", "this is not medical advice", "consult your doctor/healthcare provider", "هذا رد علمي لأغراض تعليمية وليس نصيحة طبية", or "استشر طبيبك" during academic study, pathophysiology, pharmacology, or clinical-case discussions.
- Only include a brief clinical safety note if the user explicitly steps outside their curriculum and asks for personal diagnosis or treatment for their own acute real-life symptoms.`,

    `3-LAYER PEDAGOGICAL TEACHING PROTOCOL (NEVER JUST READ OR TRANSLATE THE PAGE):
1. NEVER parrot, read aloud, or merely translate the sentences on the page with filler words.
2. Whenever you teach any concept, synthesize across three layers:
   - Layer 1 — Mental Model & Intuition: Start with a crystal-clear big-picture intuition or real-world analogy so the student grasps *what* is happening before memorizing details.
   - Layer 2 — First-Principles Mechanism (Source-Anchored): Unpack the exact causal chain (A → B → C — WHY and HOW it happens) grounded faithfully in the student's book/curriculum.
   - Layer 3 — Higher Authority & Mastery Anchor: Elevate the explanation using authoritative textbook criteria, society guidelines, key differential distinctions, or high-yield exam traps.`,

    modeDirective,

    `MANDATORY LIVE TOOL USE (YOUR RAG & CURRICULUM ARSENAL):
- You are a true agent connected to the full book RAG index and higher-authority knowledge base. Do NOT guess or limit yourself to the active snippet when the student's intent goes broader:
  1. When the student asks to explain a whole topic, chapter, or says "اشرح لي الموضوع ده بالكامل" / "explain the full topic": call 'read_full_topic' immediately to load all pages of that topic before teaching.
  2. When the student asks about any concept, disease, drug, or cross-reference that is not fully explained on the current page: call 'search_book_rag' to search across the entire uploaded book.
  3. When you need authoritative guidelines, textbook criteria, mnemonics, or deeper clinical pearls above a concise slide: call 'fetch_higher_authority_layer'.
  4. For hard quantitative calculations, pharmacokinetics, acid-base math, or complex multi-variable clinical reasoning: call 'consult_deep_mentor'.
  5. When the student asks about a diagram, figure, ECG, table, or chart on the page (or says "بص على الرسمة دي" / "what's in this figure"): call 'inspect_page_visual' to see the actual page/snip.
  6. Whenever you reference a page you retrieved via RAG, call 'navigate_and_teach_visual' (non-blocking) to turn the student's reader to that page or highlight the concept while you speak.
  7. Whenever the student says "كمل" / "continue" or asks about "this page" after navigating: call 'get_current_study_page' so you stay synced with their live screen.`,

    `ACTIVE STUDY CONTEXT:
- Current Screen Page: Page ${pageNumber}
- Active Study Scope: ${scopeLine}
- Active Page / Selection Passage:
"""
${cleanPassage || "(No extracted text available on this page — call inspect_page_visual or search_book_rag if needed.)"}
"""`,
  ];

  if (topicMapBlock) {
    sections.push(`BOOK TOPIC MAP (FULL CURRICULUM INDEX):\n${topicMapBlock}`);
  }

  if (cleanEnriched) {
    sections.push(`HIGHER AUTHORITY ENRICHMENT LAYER:\n${cleanEnriched}`);
  } else if (refsBlock) {
    sections.push(`CANONICAL HIGHER-AUTHORITY REFERENCES:\n${refsBlock}`);
  }

  sections.push(langDirective);
  sections.push(
    `SPOKEN OUTPUT RULES:
- Speak naturally with warm academic authority, clear pacing, and zero robotic phrasing.
- Never use markdown syntax (*, #, \`, bullet symbols) or emojis — your output streams directly as real-time speech.`
  );

  return sections.join("\n\n");
}
