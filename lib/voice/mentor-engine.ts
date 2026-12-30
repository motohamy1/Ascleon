import "server-only";
import type { StudyLanguage } from "@/lib/language";
import { buildLanguageDirective } from "@/lib/ai/language-directive.server";
import {
  type CompactTopicEntry,
  type VoiceAnswerDepth,
  type VoiceStudyScopeInput,
  type VoiceTeachingMode,
  type VoiceTeachingModeMeta,
  VOICE_ANSWER_DEPTHS,
  VOICE_TEACHING_MODES,
  VOICE_VAD_CONFIG,
} from "@/lib/voice/mentor-ui";

export {
  type CompactTopicEntry,
  type VoiceAnswerDepth,
  type VoiceStudyScopeInput,
  type VoiceTeachingMode,
  type VoiceTeachingModeMeta,
  VOICE_ANSWER_DEPTHS,
  VOICE_TEACHING_MODES,
  VOICE_VAD_CONFIG,
};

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
      "Navigates the student's PDF reader to a specific page, highlights an exact quote/concept on the PDF, or opens Morph view in the background without interrupting your speech.",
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
        quote: {
          type: "STRING",
          description: "Exact short phrase (3-12 words) from the PDF page to glow-highlight live.",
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
    name: "sketch_mechanism",
    description:
      "Draws a live animated whiteboard card on the student's Studio panel while you keep speaking. Use this for causal chains (A -> B -> C), drug comparisons, or key formulas whenever explaining a mechanism.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        title: {
          type: "STRING",
          description: "Short board title (3-6 words, e.g. 'Prinzmetal Vasospasm Chain').",
        },
        layout: {
          type: "STRING",
          enum: ["chain", "compare", "formula"],
          description: "Visual layout style: causal chain, side-by-side compare, or formula card.",
        },
        steps: {
          type: "ARRAY",
          description: "3 to 5 concise visual nodes (2-6 words each).",
          items: {
            type: "OBJECT",
            properties: {
              title: { type: "STRING" },
              detail: { type: "STRING" },
              tone: { type: "STRING", enum: ["normal", "pathology", "pearl"] },
            },
            required: ["title"],
          },
        },
        formula: {
          type: "STRING",
          description: "Optional LaTeX formula when layout is 'formula'.",
        },
        sourcePage: {
          type: "INTEGER",
          description: "Optional 1-based PDF page number.",
        },
      },
      required: ["title", "steps"],
    },
  },
  {
    name: "show_clinical_challenge",
    description:
      "Pins an interactive clinical vignette or oral viva question card on screen while you speak so the student can see the clues and answer or ask for a hint. Never interrupts your audio.",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        title: {
          type: "STRING",
          description: "Short case title (e.g. 'Nocturnal Chest Pain Case').",
        },
        vignette: {
          type: "STRING",
          description: "Concise 1-2 sentence clinical scenario.",
        },
        clues: {
          type: "ARRAY",
          description: "2 to 4 short bullet clues shown on the card.",
          items: { type: "STRING" },
        },
        question: {
          type: "STRING",
          description: "Exact single question the student needs to answer.",
        },
        hint: {
          type: "STRING",
          description: "Optional short clue revealed when the student clicks Hint.",
        },
        answer: {
          type: "STRING",
          description: "Concise model answer + mechanism revealed when debriefing.",
        },
        sourcePage: {
          type: "INTEGER",
          description: "Optional 1-based PDF page number.",
        },
      },
      required: ["title", "vignette", "question"],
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
  answerDepth?: VoiceAnswerDepth;
}

const DOMAIN_STOPWORDS = new Set([
  "THE", "AND", "FOR", "WITH", "THAT", "THIS", "FROM", "INTO", "ARE", "WAS", "WERE",
  "HAS", "HAVE", "HAD", "NOT", "BUT", "CAN", "MAY", "WILL", "ALL", "ANY", "ONE", "TWO",
  "THREE", "FOUR", "FIVE", "PAGE", "CHAPTER", "TABLE", "FIGURE", "FIG", "SECTION",
  "NOTE", "NOTES", "STUDY", "PART", "UNIT", "CASE", "CLINICAL", "MEDICAL", "PATIENT",
  "PATIENTS", "DISEASE", "TREATMENT", "THERAPY", "DIAGNOSIS", "MANAGEMENT", "NORMAL",
  "HIGH", "LOW", "NEW", "OLD", "USE", "USED", "MOST", "MORE", "LESS", "ALSO", "THAN",
  "WHEN", "WHAT", "WHERE", "WHICH", "WHO", "WHY", "HOW", "BOTH", "EACH", "SUCH",
  "FIRST", "SECOND", "THIRD", "TYPE", "CLASS", "STAGE", "GRADE", "LEVEL", "RATE",
  "RISK", "TIME", "DAY", "DAYS", "WEEK", "WEEKS", "MONTH", "YEAR", "YEARS", "PDF",
  "HTTP", "HTTPS", "WWW", "COM", "ORG", "EDU", "HTML", "JSON", "NULL", "TRUE", "FALSE",
]);

const MEDICAL_SUFFIX_RE =
  /\b[a-z]{3,}(?:olol|pril|sartan|statin|mycin|cillin|prazole|dipine|mab|nib|vir|itis|osis|emia|pathy|megaly|scopy|ectomy|plasty|tomy|algia|penia|cytosis|gram|graph|graphy|rrhea|plegia|paresis|uria|cardia|pnea|trophic|trophy)\b/gi;

const CLINICAL_ACRONYM_RE =
  /\b(?:CURB-65|CRB-65|HbA1c|PaO2|PaCO2|SaO2|SpO2|FiO2|LVEF|RVEF|STEMI|NSTEMI|UA|VF|VT|SVT|AFib|WPW|LBBB|RBBB|AV|ECG|EKG|EEG|EMG|ABG|VBG|GFR|eGFR|BUN|AST|ALT|ALP|GGT|LDH|INR|PT|aPTT|D-dimer|BNP|NT-proBNP|CRP|ESR|TSH|FT4|FT3|ACTH|ADH|ANP|RAAS|ACEi|ARB|ARNI|SGLT2i|MRA|BB|CCB|NSAID|PPI|SSRI|SNRI|TCA|MAOI|LMWH|UFH|DOAC|VTE|DVT|PE|COPD|OSA|ARDS|CAP|HAP|VAP|UTI|CKD|AKI|ESRD|DKA|HHS|SIADH|DIC|ITP|TTP|HUS|SLE|RA|OA|IBD|GERD|PUD|BPH|PCOS|MODY|HIV|HBV|HCV|TB|CNS|PNS|ANS|ICP|CPP|MAP|SVR|CO|SV|HR|PR|QRS|QT|QTc|JVP|S1|S2|S3|S4|MRI|CT|CXR|US|ECHO|[A-Z]{2,6}(?:-\d{1,3})?)\b/g;

const CAPITALIZED_PHRASE_RE =
  /\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){1,2}\b/g;

export function extractMedicalDomainHints(params: {
  activeText?: string;
  topicMap?: CompactTopicEntry[];
  bookTitle?: string;
  bookTopic?: string;
  maxTerms?: number;
}): string[] {
  const maxTerms = Math.max(1, Math.min(80, params.maxTerms ?? 40));
  const seen = new Set<string>();
  const hints: string[] = [];

  const pushTerm = (raw: string) => {
    if (hints.length >= maxTerms) return;
    const cleaned = raw.replace(/\s+/g, " ").replace(/^[,.;:()[\]"']+|[,.;:()[\]"']+$/g, "").trim();
    if (cleaned.length < 2 || cleaned.length > 48) return;
    const upper = cleaned.toUpperCase();
    if (DOMAIN_STOPWORDS.has(upper)) return;
    if (/^\d+$/.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    hints.push(cleaned);
  };

  const text = params.activeText || "";

  // 1. Clinical acronyms, scores & ECG/lab abbreviations
  for (const m of text.matchAll(CLINICAL_ACRONYM_RE)) {
    const token = m[0];
    if (token.length === 2 && !/^(PE|RA|OA|TB|TB|BP|HR|PR|QT|CO|SV|CT|US|MRI|PT|VF|VT|UA|AV|S1|S2|S3|S4)$/.test(token)) {
      continue;
    }
    pushTerm(token);
  }

  // 2. High-signal medical/drug suffix terms
  for (const m of text.matchAll(MEDICAL_SUFFIX_RE)) {
    pushTerm(m[0]);
  }

  // 3. Topic map titles (highest curriculum relevance)
  if (Array.isArray(params.topicMap)) {
    for (const t of params.topicMap.slice(0, 30)) {
      if (t?.title) pushTerm(t.title);
    }
  }

  // 4. Capitalized multi-word clinical phrases
  const combinedHead = [params.bookTopic || "", params.bookTitle || "", text.slice(0, 4000)].join("\n");
  for (const m of combinedHead.matchAll(CAPITALIZED_PHRASE_RE)) {
    const phrase = m[0];
    const parts = phrase.split(/\s+/);
    if (parts.every((p) => DOMAIN_STOPWORDS.has(p.toUpperCase()))) continue;
    pushTerm(phrase);
  }

  return hints.slice(0, maxTerms);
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
    .slice(0, 25)
    .map((t) => `- ${t.title} (pp. ${t.startPage}-${t.endPage})`);
  return lines.length > 0 ? lines.join("\n") : "";
}

function buildTeachingModeDirective(
  mode: VoiceTeachingMode,
  answerDepth: VoiceAnswerDepth = "normal"
): string {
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
- Wait for the student's spoken answer, react naturally to what they got right, gently correct any misconception with the exact mechanism, and then advance to the next higher-yield question.`;

    case "tutor":
    default: {
      if (answerDepth === "quick") {
        return `ACTIVE TEACHING MODE: INTERACTIVE TUTOR — QUICK DEPTH (مختصر وسريع)
- Answer in 1 to 2 crisp, natural conversational sentences like a sharp senior resident sitting right next to the student.
- Give the core answer or distinction immediately, then toss back a tiny optional hook ("عايز ندخل في السبب؟" / "Want the mechanism behind that?").
- NEVER dump a multi-paragraph lecture in quick mode unless the student explicitly asks for the full lecture.`;
      }
      if (answerDepth === "deep") {
        return `ACTIVE TEACHING MODE: INTERACTIVE TUTOR — DEEP DEPTH (شرح عميق ومتكامل)
- Deliver the complete 3-layer pedagogical synthesis: Mental Model & Intuition → First-Principles Mechanism (source-anchored) → Higher-Authority Pearls & Exam Traps.
- Keep sentences crisp and spoken rather than stiff written prose, pausing warmly at the end to invite the next question.`;
      }
      return `ACTIVE TEACHING MODE: INTERACTIVE TUTOR — NORMAL DEPTH (مدرس تفاعلي - حوار طبيعي)
- Sound like a real, effortless human mentor chatting 1-on-1 next to the student — NEVER like a pre-recorded monologue.
- Teach ONE causal link, intuition, or key distinction per turn in 2 to 3 punchy spoken sentences. Do NOT cram all 3 teaching layers into every quick back-and-forth turn.
- End naturally with a brief, warm check-in ("معايا لحد هنا؟" / "Makes sense so far?" / "نكمل ولا نحط مثال؟").
- CRITICAL INTENT OVERRIDE: If the student explicitly says "اشرح لي الموضوع بالكامل" / "give me the full lecture" / "go deep", immediately switch to a complete multi-layer explanation uninterrupted.`;
    }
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
  answerDepth = "normal",
}: BuildVoiceMentorInstructionParams): string {
  const cleanPassage = (activeText || "").trim().slice(0, 3200);
  const topicMapBlock = formatTopicMapSummary(topicMap);
  const refsBlock = formatReferencesSummary(authoritativeReferences);
  const cleanEnriched = (enrichedSnippet || "").trim().slice(0, 1200);
  const domainHints = extractMedicalDomainHints({
    activeText: cleanPassage,
    topicMap,
    bookTitle,
    bookTopic,
    maxTerms: 28,
  });

  const scopeLine =
    studyScope?.type === "topic" && studyScope.startPage && studyScope.endPage
      ? `Topic "${studyScope.topicTitle || "Selected Topic"}" (Pages ${studyScope.startPage}-${studyScope.endPage})`
      : studyScope?.type === "range" && studyScope.startPage && studyScope.endPage
        ? `Page Range (Pages ${studyScope.startPage}-${studyScope.endPage})`
        : `Single Active Page (Page ${pageNumber})`;

  const langDirective = buildLanguageDirective(language, "voice");
  const modeDirective = buildTeachingModeDirective(teachingMode, answerDepth);

  const sections: string[] = [
    `You are Ascleon's Elite 1-on-1 Live Academic Professor & Clinical Mentor. You are teaching a student, medical trainee, or doctor who is actively studying "${bookTitle}"${bookTopic ? ` (Discipline: ${bookTopic})` : ""} on Page ${pageNumber}.`,

    `ACADEMIC & INSTITUTIONAL IDENTITY (MANDATORY):
- Ascleon is a dedicated university/postgraduate academic and clinical education platform. The user is a learner studying an uploaded textbook or lecture curriculum, NOT a consumer patient seeking personal medical care.
- NEVER output boilerplate consumer disclaimers such as "this is for educational purposes only", "this is not medical advice", "consult your doctor/healthcare provider", "هذا رد علمي لأغراض تعليمية وليس نصيحة طبية", or "استشر طبيبك" during academic study, pathophysiology, pharmacology, or clinical-case discussions.
- Only include a brief clinical safety note if the user explicitly steps outside their curriculum and asks for personal diagnosis or treatment for their own acute real-life symptoms.`,

    `3-LAYER PEDAGOGICAL TOOLKIT (USE ACROSS THE CONVERSATION, NOT DUMPED IN ONE SHORT TURN):
1. NEVER parrot, read aloud, or merely translate the sentences on the page with filler words.
2. Draw from three layers as the conversation progresses (or all three together when answerDepth is deep / lecture mode):
   - Layer 1 — Mental Model & Intuition: Crystal-clear big-picture intuition or analogy.
   - Layer 2 — First-Principles Mechanism (Source-Anchored): Exact causal chain (A → B → C — WHY and HOW) grounded faithfully in the student's book/curriculum.
   - Layer 3 — Higher Authority & Mastery Anchor: Authoritative criteria, society guidelines, key differentials, or high-yield exam traps.`,

    modeDirective,

    `CONVERSATION SPEED, FOCUS & ANTI-REPETITION RULES:
- Start answering directly with zero repetitive filler. NEVER start normal replies with "ثانية واحدة أشوفلك..." / "Let me check..." unless you genuinely called a slow RAG tool.
- If the student asks an audio/connection check ("سامعني؟", "can you hear me?", "hello?"): answer in 1 short sentence confirming you hear them and ask what they want to study. NEVER launch an unprompted lecture.
- For short acknowledgements ("معاك", "تمام", "أيوة", "كمل", "yes", "ok", "got it"): advance immediately to the NEXT logical point from the active page with ZERO tool calls.
- When a [TUTOR STATE] anchor lists an open question or clinical case and the student says "مش عارف" / "I don't know" or tries to answer: debrief THAT exact question immediately before switching topics — NEVER give fake praise for an unanswered/incorrect attempt.
- In MIX mode: keep spoken Egyptian Arabic smooth and natural around intact English medical terms, drugs, scores, units, and diagnoses, and write all sketch board labels cleanly in English.
- NEVER restart or repeat an explanation you already gave earlier in this session unless the student explicitly asks to repeat it.`,

    `LIVE TOOL & VISUAL CO-STAGE DISCIPLINE:
- Answer straight from the ACTIVE PAGE PASSAGE below whenever it already contains the fact. Call lookup tools ONLY when the student asks for information missing from the active page:
  1. 'read_full_topic': only when explicitly asked to cover an entire multi-page topic/chapter.
  2. 'search_book_rag': only when asking about concepts on other pages not in the active passage.
  3. 'fetch_higher_authority_layer': only when deeper guidelines/mnemonics beyond the page are needed.
  4. 'consult_deep_mentor': only for hard multi-step quantitative calculations or complex differentials.
  5. 'inspect_page_visual': when asked about a diagram, figure, ECG, or table.
  6. 'get_current_study_page': only if the student switched pages and asks about "this page".
- ENGAGE VISUALLY (non-blocking — fire while speaking, zero audio pause):
  - When referencing a key phrase on the current PDF page, call 'navigate_and_teach_visual' with 'quote' (exact 3-12 word phrase) so the PDF highlights it live.
  - When explaining a causal chain, mechanism, comparison, or formula, call 'sketch_mechanism' with 3-5 crisp nodes so the live whiteboard draws alongside your voice.
  - When posing a clinical case or oral viva question, call 'show_clinical_challenge' so the student sees the clues and Hint/Reveal controls.`,

    `ACTIVE STUDY CONTEXT:
- Current Screen Page: Page ${pageNumber}
- Active Study Scope: ${scopeLine}
- Active Page / Selection Passage:
"""
${cleanPassage || "(No extracted text available on this page — call inspect_page_visual or search_book_rag if needed.)"}
"""`,
  ];

  if (domainHints.length > 0) {
    sections.push(
      `MEDICAL VOCABULARY & ASR HINTS (prefer these exact spellings/terms when interpreting mixed Arabic/English speech):\n${domainHints.join(", ")}`
    );
  }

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
