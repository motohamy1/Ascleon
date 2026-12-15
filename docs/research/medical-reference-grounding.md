# Authoritative Medical Reference Grounding Without Paraphrasing

* **Issue:** [#9 — Authoritative medical reference grounding without paraphrasing](https://github.com/motohamy1/Ascleon/issues/9)
* **Date:** 2026-12-15
* **Status:** Research Recommendation
* **Domain Terms:** `Source Study`, `Lecture Scope`, `Lecture Beat`, `Lecture Stage`, `Visual Exhibit`, `Live Interlude` (per [`GLOSSARY.md`](../../GLOSSARY.md))

---

## Executive Decision

Implement a **two-stage, scope-locked Deep Mentor Planner (`planDeepMentorDossier`)** that executes server-side during lecture bootstrap/`prewarm` (cached per `(bookId, scopeHash)`), **decoupled from the live Gemini WebSocket audio stream**.

1. **Lock scope before retrieval:** Extract a `ScopeConceptManifest` (`inScopeEntities`, pinned `textbookClaims` with page/quote anchors, and `excludedNeighborConcepts` from `book.blueprint.topicMap`) strictly from the in-scope `IBookSegment` pages (`[scope.startPage..scope.endPage]`). External queries may only be formed from `inScopeEntities`.
2. **Blend tiered primary sources:** Query (a) local `KnowledgeNode` records seeded with **CC BY 4.0 OpenStax** mechanisms and curated QBank distractors, (b) **NCBI E-utilities** (`esearch`/`esummary` on `db=books` for StatPearls metadata + `db=pubmed`), **NCBI BioC / Europe PMC** (`OPEN_ACCESS:y`) for open-access reviews/guidelines, and (c) **Gemini `googleSearch` + `urlContext` + `responseJsonSchema`** restricted to high-trust clinical guideline domains (AHA/ACC, ESC, NICE, IDSA, KDIGO, ADA, CDC, WHO) with explicit `groundingMetadata` (`groundingChunks`, `groundingSupports`) and publication-year extraction.
3. **Transform, never paraphrase:** Synthesize a `ClinicalTeachingBrief` per `Lecture Beat` (`intuitionHook`, `causalChain`, `examGoldStandards`, `commonDistractors`, and `discrepancyFlags[]`) so Dr. Ascleon teaches first-principles clinical reasoning rather than rewording the PDF.
4. **Reconcile discrepancies explicitly:** Classify differences between the student's `Source Study` and current guidelines (`aligned`, `textbook_superseded`, `guideline_regional_split`, `scope_omission_minor`) and surface a **Dual-Anchor Callout** (preserving what the student's textbook edition tests while explicitly noting current guideline updates and why they changed).

---

## 1. Current State & Root Gaps in Ascleon

Inspecting Ascleon's current RAG and AI Lecturer implementation reveals why Dr. Ascleon either paraphrases the PDF or receives shallow external references:

| Component | Current Implementation (Observed) | Root Gap |
| :--- | :--- | :--- |
| **Live Token Injection**<br>[`app/api/lecturer/sessions/[sessionId]/live-token/route.ts`](../../app/api/lecturer/sessions/%5BsessionId%5D/live-token/route.ts) | Calls `formatAuthoritativeRefSummary(book?.blueprint?.authoritativeReferences)` and passes it as `higherAuthorityContext` to `buildDrAscleonSystemInstruction`. | Uses whole-book LLM-guessed bibliographic stubs generated during ingestion (`digestion-engine.ts` Stage 2) — not topic/page-scoped, not externally verified, and not guideline-dated. |
| **Book Ingestion References**<br>[`lib/ai/rag/digestion-engine.ts`](../../lib/ai/rag/digestion-engine.ts) | `profilePrompt` asks Gemini to invent 2–4 `dynamicCanonicalReferences` per book; falls back to `"Authoritative Canon for ${subField}"` if generation fails. | Static at upload time; contains no primary-source mechanism excerpts, trial/guideline thresholds, or discrepancy checks against newer guidelines. |
| **Knowledge Retriever Short-Circuit**<br>[`lib/ai/knowledge/knowledge-retriever.ts`](../../lib/ai/knowledge/knowledge-retriever.ts) | `retrieveEnrichedContext()` returns early (lines 73–100) whenever `bookReferences` has non-generic strings, emitting boilerplate `"Authoritative literature dynamically grounded for..."` and skipping `KnowledgeNode` + `deep-corpus.ts` lookups. | Passing `book.blueprint.authoritativeReferences` actually **disables** local `KnowledgeNode` and QBank distractor retrieval in `fetch_higher_authority_layer` and `consult_deep_mentor`. |
| **Prewarm & Beat Compiler**<br>[`app/api/lecturer/sessions/[sessionId]/prewarm/route.ts`](../../app/api/lecturer/sessions/%5BsessionId%5D/prewarm/route.ts)<br>[`lib/lecturer/compiler.ts`](../../lib/lecturer/compiler.ts) | `prewarm` uses only `formatScopedSegmentsForDirector(mergedSegments)`. `compileLectureSection` uses only `buildCanonicalSegmentContext(segments, outlineItem.pageAnchor)` (does not call `retrieveFromBookRAG` or any external reference layer). `compileTextDetour` uses only `pageText.slice(0, 2000)`. | Neither the compiled lecture pipeline nor `PrewarmedAssetBank` has authoritative external pathophysiology, exam distractors, or guideline discrepancy awareness. |
| **Live Voice Tooling**<br>[`app/api/voice/tools/route.ts`](../../app/api/voice/tools/route.ts) | `consult_deep_mentor` and `fetch_higher_authority_layer` call `retrieveEnrichedContext()` synchronously during live conversation (1.2s–2.5s + up to 14s agent timeout); `consult_deep_mentor` passes `startPage: activePage, endPage: activePage` even during multi-page `Lecture Scope`. | Adds mid-voice latency, suffers from the `knowledge-retriever.ts` short-circuit, and lacks full `Lecture Scope` bounds during a `Live Interlude`. |
| **Live Director Prompt**<br>[`lib/lecturer/live-director.ts`](../../lib/lecturer/live-director.ts) | `buildDrAscleonSystemInstruction()` defines `STRICT SCOPE LOCK` and `4-LAYER DEEP ATTENDING PEDAGOGY`, injecting `higherAuthorityContext` at the bottom. | Asks the model to "never paraphrase" and teach deep mechanisms/exam traps without giving it verified external causal/guideline data or a discrepancy-flagging contract. |

---

## 2. Primary-Source Evaluation of Grounding Capabilities & Biomedical APIs

All recommendations below are verified against primary documentation and API specifications:

### 2.1 Google Gemini API (`@google/genai` `^2.31.0` — already in `package.json`)

| Capability | Primary Spec & Behavior | Fit for Ascleon Deep Mentor Planner |
| :--- | :--- | :--- |
| **Grounding with Google Search**<br>(`tools: [{ googleSearch: {} }]`) | Supported on Gemini 2.5 Flash/Pro and Gemini 3.x+ via `models.generateContent` (`ai.google.dev`). Returns `groundingMetadata` with `webSearchQueries`, `groundingChunks` (`uri`, `title`), `groundingSupports` (exact text-segment indices + `groundingChunkIndices`), and `searchEntryPoint` (UI attribution widget required by Google display terms when surfacing Google Search results).<br>Pricing: 5,000 free queries/month, then ~$14 / 1,000 search queries (Gemini 3+) or ~$35 / 1,000 grounded prompts (Gemini 2.5), plus standard token fees. | **High fit for server-side guideline verification.** `groundingSupports` enables claim-level provenance auditing before teaching. Must render attribution / `searchEntryPoint` compliance if raw search-grounded snippets/links are shown in UI. |
| **URL Context Tool**<br>(`tools: [{ urlContext: {} }]`) | Supported on Gemini 2.5 Flash/Pro and newer via `generateContent` and `interactions.create`. Reads up to **20 public URLs/request**, **~34 MB/URL** (HTML, PDFs, tables). Returns `urlContextMetadata` with per-URL retrieval status (`URL_RETRIEVAL_STATUS_SUCCESS`, etc.). Local/intranet/paywalled URLs are unsupported. | **High fit for targeted reading** of discovered StatPearls (`ncbi.nlm.nih.gov/books/NBK...`), OpenStax pages, and open-access guideline PDFs/pages—eliminating fragile custom HTML scrapers. |
| **Structured Outputs + Tools**<br>(`responseMimeType: "application/json"`, `responseJsonSchema`) | Gemini 2.5+ and 3.x+ support combining `googleSearch` and `urlContext` together with `responseJsonSchema` in `generateContent`. Note: Ascleon's [`lib/whiteboard/ai-client.ts`](../../lib/whiteboard/ai-client.ts) already uses REST `v1beta` `responseJsonSchema` and can accept an optional `tools` array. | **Enables single-pass structured dossier extraction** (`ClinicalTeachingBrief` + `discrepancyFlags[]`) with guaranteed Zod-validatable JSON output. |
| **Gemini Live API (`BidiGenerateContent`)**<br>vs. Pre-Session Grounding | Live API supports `googleSearch` alongside `functionDeclarations` in the initial `setup` message, **does NOT support `urlContext`**, and official `ai.google.dev` docs warn that combining native audio with heavy tool/search loops degrades reasoning stability and introduces latency spikes (`NON_BLOCKING` scheduling complexity). | **Do NOT run raw `googleSearch` inside the Live WebSocket audio loop.** Ground ahead-of-time in the server-side Deep Mentor Planner; use Live function calls (`consult_deep_mentor`) only as a fallback for unexpected student questions in a `Live Interlude`. |

*Primary sources: Google Gemini API docs — Grounding with Google Search (`ai.google.dev/gemini-api/docs/google-search`), URL Context (`ai.google.dev/gemini-api/docs/url-context`), Structured Outputs (`ai.google.dev/gemini-api/docs/structured-output`), Live API Tool Use (`ai.google.dev/gemini-api/docs/live-tools`).*

### 2.2 Biomedical & Open Educational Reference APIs

| Source | Official Endpoint / Format | Rate Limits, Auth & Licensing | Architectural Role in Ascleon |
| :--- | :--- | :--- | :--- |
| **NCBI E-utilities**<br>(PubMed & Bookshelf / StatPearls) | `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/`<br>• `esearch.fcgi?db=books&term=...`<br>• `esummary.fcgi?db=books&id=...&retmode=json`<br>• `efetch.fcgi?db=pubmed&id=...&retmode=xml` | **3 req/s** without `api_key`; **10 req/s** with free `NCBI_API_KEY`. Requires `tool` and `email` query params; HTTP `429` on excess.<br>**StatPearls license:** **CC BY-NC-ND 4.0** (no commercial derivatives or bulk text redistribution). Also note `efetch?db=books` XML is publisher-constrained compared to `db=pubmed`. | **Discovery & Metadata Anchor (not bulk DB ingestion).** Use `esearch`/`esummary` (`db=books`) to resolve canonical `NBK` URLs (`https://www.ncbi.nlm.nih.gov/books/NBK.../`) and update dates, then pass the URL to Gemini `urlContext` at planning time or link as a canonical citation—never persist/redistribute raw StatPearls full text in MongoDB. |
| **NCBI BioC API (PMCOA & PubMed)** | `https://www.ncbi.nlm.nih.gov/research/bionlp/RESTful/pmcoa.cgi/BioC_json/{PMCID}/unicode`<br>`.../pubmed.cgi/BioC_json/{PMID}/unicode` | Free, **no API key required**. Returns pre-segmented passages/sections in BioC JSON/XML from the **PMC Open Access Subset** (typically CC-BY). | **Deep Mechanism & Review Extraction.** Clean, section-segmented biomedical text (Introduction, Pathophysiology, Discussion) without HTML boilerplate or JATS XML parser complexity. |
| **Europe PMC RESTful API** | `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=OPEN_ACCESS:y...&resultType=core&format=json`<br>`.../{PMCID}/fullTextXML` | Free, **no API key required**. Rich query filters (`OPEN_ACCESS:y`, `PUB_TYPE`, publication date, citations). | **Open-Access Guideline & Review Discovery.** Ideal for finding recent (`[PUB_YEAR]`-sorted) open-access society guidelines and systematic reviews with verified PMCIDs. |
| **OpenStax**<br>(`github.com/openstax`, `openstax.org`) | `osbooks-*` GitHub repositories (CNXML/HTML) and `openstax.org/books/...` (*Anatomy & Physiology 2e*, *Biology 2e*, *Microbiology*) | **CC BY 4.0** (permissive commercial/educational reuse with attribution). | **Pre-Seeded `KnowledgeNode` Corpus.** Ingest core pre-clinical physiology, cellular, and anatomical mechanisms offline into MongoDB `KnowledgeNode` (`type: "textbook"`) for `<50ms` Tier-1 lookup. |
| **MedlinePlus Connect** | `https://connect.medlineplus.gov/service?...&knowledgeResponseType=application/json` | Free NIH/NLM HL7 Infobutton web service; supports ICD-10-CM, SNOMED CT, RxCUI, LOINC. | **Optional Terminology/Coding Bridge.** Useful if Ascleon later indexes `clinicalEntities` to ICD-10/RxCUI codes; lower priority than StatPearls/PMCOA/guidelines for postgraduate/medical-school depth. |
| **Clinical Society Guidelines**<br>(AHA/ACC, ESC, NICE, IDSA, KDIGO, ADA, GOLD, GINA, CDC, WHO) | Accessed via domain-allowlisted Gemini `googleSearch` + `urlContext` (e.g., `site:heart.org`, `site:escardio.org`, `site:nice.org.uk`, `site:idsociety.org`, `site:kdigo.org`, `site:diabetesjournals.org`). | Public web pages & open PDFs accessible to `urlContext` (no paywalled UpToDate/NEJM scraping). Always capture **society + publication year**. | **Gold-Standard Management & Discrepancy Authority.** Authoritative source for current diagnostic cutoffs, drug sequencing, and contraindications that frequently outpace printed textbooks. |

*Primary sources: NCBI Entrez Programming Utilities Help (`ncbi.nlm.nih.gov/books/NBK25499/`, `NBK25497/`), NCBI Bookshelf StatPearls (`ncbi.nlm.nih.gov/books/NBK430685/`), NCBI BioC RESTful API (`ncbi.nlm.nih.gov/research/bionlp/RESTful/pmcoa.cgi`), Europe PMC RESTful Web Service (`ebi.ac.uk/europepmc/webservices/rest`), OpenStax Licensing & GitHub (`openstax.org`, `github.com/openstax`), MedlinePlus Connect (`medlineplus.gov/medlineplus-connect/`).*

---

## 3. Recommended Pipeline: Scope-Locked Deep Mentor Planner

To prevent **textbook paraphrasing**, **scope drift**, and **silent guideline conflicts**, external grounding must happen in a **structured planning stage** that outputs a `GroundedStudyDossier` + per-beat `ClinicalTeachingBrief` *before* beat narration or live lecturing begins.

```text
[Student Locks Lecture Scope: topicTitle, startPage..endPage]
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STAGE 1: Scope-Locked Concept & Claim Extraction (Source Study RAG) │
│ • retrieveFromBookRAG(bookId, scope) + mergeClientScopedPages()     │
│ • Extract:                                                          │
│   1. inScopeEntities[] (diseases, drugs, pathways, cutoffs)         │
│   2. textbookClaims[] (pageNumber, quote, claimType, assertedRule)  │
│   3. excludedNeighborConcepts[] (adjacent topics outside scope!)    │
└───────────────────────────┬─────────────────────────────────────────┘
                            │ (Strictly bounded to inScopeEntities)
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STAGE 2: Tiered Authoritative Retrieval (Parallel, 3.5s–5s Budget)  │
│ • Tier 1 (<50ms): MongoDB KnowledgeNode (OpenStax CC-BY + QBank)    │
│ • Tier 2 (<1.5s): Europe PMC / PMCOA BioC + NCBI Bookshelf (esearch │
│                   + esummary for StatPearls NBK URLs & review date) │
│ • Tier 3 (<2.5s): Gemini googleSearch + urlContext + JSON Schema    │
│                   (Allowlisted guideline domains + StatPearls NBK)  │
│   -> Captures groundingChunks, groundingSupports, pubYear, society  │
└───────────────────────────┬─────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STAGE 3: Deep Mentor Synthesis & Discrepancy Reconciliation         │
│ • Synthesizes ClinicalTeachingBrief per Lecture Beat:               │
│   - intuitionHook (novel bedside/mechanistic framing, NO PDF copy)  │
│   - causalChain[] (A -> B -> C physiological/pharmacological why)   │
│   - examGoldStandards[] & commonDistractors[] (why wrong answers    │
│     tempt students)                                                 │
│   - discrepancyFlags[] (textbookClaim vs authoritativeClaim + status│
│     + dualAnchorScript)                                             │
│ • Cached in MongoDB (keyed by scopeHash + groundedAt TTL)           │
└───────────────┬─────────────────────────────┬───────────────────────┘
                │                             │
                ▼                             ▼
┌───────────────────────────────┐ ┌───────────────────────────────────┐
│ Compiled Mode (compiler.ts)   │ │ Live Director (prewarm + live)    │
│ • compileLectureOutline &     │ │ • prewarm persists dossier &      │
│   compileLectureSection       │ │   discrepancy Visual Exhibits     │
│   consume ClinicalTeaching-   │ │ • live-token injects structured   │
│   Brief + Source Study        │ │   brief into higherAuthorityContext│
└───────────────────────────────┘ └───────────────────────────────────┘
```

### 3.1 How Each Design Invariant Is Enforced

#### A. Strict Lock to `Lecture Scope` (Zero Chapter Bleed)
Clinical RAG frequently pulls neighboring disease sections because embeddings match shared medical vocabulary (e.g., searching "heart failure" on a *HFrEF acute decompensation* page pulls *chronic HFpEF* or *cardiac transplant* from 15 pages later). Enforce scope lock with three mechanical guards:
1. **Query Generation Gate:** External API queries (Tier 2 & Tier 3) are generated **solely** from `ScopeConceptManifest.inScopeEntities` and `scope.topicTitle`—never from `book.blueprint.authoritativeReferences` alone or unrestricted user chat history.
2. **Negative Constraint Injection:** Pass `excludedNeighborConcepts` (titles and `keyConcepts` from `book.blueprint.topicMap` whose page ranges do not overlap `[scope.startPage..scope.endPage]`) into both the Deep Mentor Planner prompt and `buildDrAscleonSystemInstruction()` as an explicit `DO NOT TEACH` boundary.
3. **Post-Synthesis Scope Filter:** Deterministic validator checks every planned `Lecture Beat`, `Visual Exhibit`, and `discrepancyFlag` to ensure its `pageAnchor` is clamped to `[scope.startPage..scope.endPage]` and that no external concept unrelated to `inScopeEntities` was introduced as a standalone topic.

#### B. Anti-Paraphrasing Pedagogical Transform ("Senior Attending" Rule)
Paraphrasing occurs when a generator receives raw PDF chunks and is asked to "explain pages X–Y." Decoupling **evidence extraction** from **pedagogical planning** breaks that reflex:
1. **Never pass raw PDF text as the *structure* of a beat:** `compileLectureSection` and `prewarm` should receive the `ClinicalTeachingBrief` (`intuitionHook`, `causalChain`, `examGoldStandards`, `commonDistractors`) alongside only short pinned `textbookClaims` quotes for page anchoring.
2. **Causal Expansion Mandate:** For every mechanism asserted briefly in the `Source Study` (e.g., *"loop diuretics cause hypokalemia and metabolic alkalosis"*), Stage 3 must unpack the upstream/downstream link from Tier 1–3 references (*NKCC2 inhibition in thick ascending limb -> loss of lumen-positive electrical potential -> decreased paracellular Ca2+/Mg2+ reabsorption + increased distal Na+ delivery -> aldosterone-mediated principal cell K+ wasting and alpha-intercalated cell H+ secretion*).
3. **Distractor-First Exam Framing:** Require each `clinical_pearl` / `recall_check` beat brief to pair the in-scope gold standard with at least **one plausible board-exam distractor** and the exact mechanistic reason it fails.
4. **Lexical Overlap Guard (Optional QA Metric):** Measure 5-gram overlap between generated `narrationScript` and raw `IBookSegment.content` in tests/evals (flagging >20% verbatim sentence reuse outside quoted `HighYieldSuggestion` anchors).

#### C. Discrepancy Detection & Dual-Anchor Reconciliation
As documented in clinical RAG contradiction research (e.g., *Contradictions in Context*, Deakin / arXiv clinical RAG evaluations), mixing outdated and updated medical claims in one flat prompt causes LLMs to hallucinate or hedge unsafely. Instead, perform **explicit structured reconciliation in Stage 3** before the lecturer speaks:

```ts
export type DiscrepancyStatus =
  | "aligned"
  | "textbook_superseded"
  | "guideline_regional_split"
  | "scope_omission_minor";

export interface TextbookDiscrepancyFlag {
  pageNumber: number;
  textbookQuote: string;
  textbookPosition: string;
  authoritativeSource: string; // e.g., "ESC 2023 Focused Update / StatPearls (2025)"
  authoritativeUrl?: string;
  publicationYear: number;
  status: DiscrepancyStatus;
  clinicalImpact: "high" | "moderate" | "low";
  dualAnchorGuidance: string; // Exact attending framing preserving exam + clinical truth
}
```

**Pedagogical Rules by Status:**
* `textbook_superseded` (e.g., textbook states 2016 drug sequence or outdated threshold while 2024–2026 AHA/ESC/ADA/KDIGO guideline updated it):
  * Dr. Ascleon **never silently erases the textbook** (the student's university exam may grade from that textbook edition) and **never teaches superseded medicine unchallenged**.
  * Delivers a **Dual-Anchor Callout** + optional `present_clinical_card` (`variant: "comparison"` or `"pearl"`):
    > *"Notice on page 314 your textbook lists [Textbook Rule]—remember that if your local exam follows this edition verbatim. In current [Society Year] clinical practice and modern boards, however, [Updated Standard] has replaced it because [Mechanistic/Outcome Reason]."*
  * Suggests an optional `pin_note` (`Exam vs. Guideline Watch`) if `clinicalImpact === "high"`.
* `guideline_regional_split` (e.g., US AHA/ACC vs European ESC/NICE thresholds or first-line agents):
  * Surfaces both side-by-side in a `present_clinical_card(comparison)` tagged by region/exam system (USMLE vs MRCP/PLAB).
* `scope_omission_minor`:
  * Adds the critical safety caveat (e.g., pregnancy contraindication or K+ < 3.3 mEq/L insulin hold) without expanding into an off-scope chapter.

---

## 4. Concrete Integration Blueprint for Ascleon

### 4.1 New & Updated Modules

1. **`lib/lecturer/deep-mentor-planner.ts` (New Server-Side Module)**
   * `extractScopeConceptManifest(segments, scope, bookBlueprint)`: builds `inScopeEntities`, `textbookClaims`, and `excludedNeighborConcepts`.
   * `retrieveAuthoritativeMedicalEvidence(manifest, domain, subField)`:
     * Runs Tier 1 (`KnowledgeNode` text/tag match), Tier 2 (Europe PMC `OPEN_ACCESS:y` + NCBI `esearch`/`esummary` on `db=books` + PMCOA BioC JSON when `pmcid` is present), and Tier 3 (Gemini `generateContent` with `googleSearch` + `urlContext` + `responseJsonSchema` on allowlisted clinical domains, gated to guideline-sensitive or mechanism-sparse topics).
     * Never returns raw StatPearls full text into persistent DB storage (stores synthesized pedagogical notes, `NBK`/guideline URLs, society names, and publication years).
   * `planDeepMentorDossier(params)`: produces per-beat `ClinicalTeachingBrief` + `discrepancyFlags[]` using `callStructuredJson` (extended in `lib/whiteboard/ai-client.ts` to optionally pass `tools`).

2. **Fix [`lib/ai/knowledge/knowledge-retriever.ts`](../../lib/ai/knowledge/knowledge-retriever.ts)**
   * Remove the early-return short-circuit at lines 73–100 when `validExplicitRefs.length > 0`. Treat `bookReferences` as **ranking metadata / query hints** rather than replacing `KnowledgeNode` and `deep-corpus.ts` retrieval with synthetic placeholder strings.

3. **Cache Grounded Briefs on `LessonBoard` / `LectureSession`**
   * Add `groundedBrief?: GroundedStudyDossier` (with `expiresAt`, default 30 days) on `LessonBoard` (`database/models/lesson-board.model.ts`) and/or `LectureSession` (`database/models/lecture-session.model.ts`).
   * **Latency & Credit Budget:**
     * Runs inside `POST /api/lecturer/sessions/[sessionId]/prewarm` (parallelized with `PrewarmedAssetBank` or as Step 1 feeding `PREWARM_JSON_SCHEMA`, adding ~1.5–3.0s once per unique `scopeHash` cache miss, **0ms** on cache hit and **0ms** during `live-token` WebSocket connect).
     * Compiled path (`lib/lecturer/compiler.ts`): `compileLectureOutline` populates/reads `groundedBrief` once; `compileLectureSection` reads the cached beat brief in 0ms external latency.

4. **Upgrade [`app/api/lecturer/sessions/[sessionId]/live-token/route.ts`](../../app/api/lecturer/sessions/%5BsessionId%5D/live-token/route.ts) & [`lib/lecturer/live-director.ts`](../../lib/lecturer/live-director.ts)**
   * Replace `formatAuthoritativeRefSummary(book?.blueprint?.authoritativeReferences)` with `formatHigherAuthorityBrief(session.groundedBrief)`—emitting:
     * `MECHANISTIC DEPTH ANCHORS` (A -> B -> C causal chains per beat)
     * `EXAM GOLD STANDARDS & DISTRACTORS`
     * `TEXTBOOK VS. GUIDELINE DISCREPANCY ALERTS` (explicit Dual-Anchor instructions)
     * `NEGATIVE SCOPE CONSTRAINTS` (`excludedNeighborConcepts`)
   * In [`app/api/voice/tools/route.ts`](../../app/api/voice/tools/route.ts) (`consult_deep_mentor`), pass the active `Lecture Scope` (`startPage..endPage`) instead of locking to `activePage..activePage`, so `Live Interlude` clarifications remain scope-accurate across multi-page sessions.

5. **Seed `KnowledgeNode` with OpenStax CC BY 4.0 & Curated Guidelines**
   * Add an offline ingestion script (e.g., `scripts/seed-openstax-knowledge.ts`) parsing OpenStax *Anatomy and Physiology 2e* / *Microbiology* / *Biology 2e* modules (CC BY 4.0) into `KnowledgeNode` with structured `clinicalPearls` and `topic` tags so Tier-1 foundational physiology lookups resolve in `<50ms` with zero external API cost.

---

## 5. Risks, Guardrails & Verification Criteria

| Risk | Mitigation |
| :--- | :--- |
| **External API slowness breaches `<8s` bootstrap target** | Strict `AbortSignal.timeout` (2.5s Tier 2, 3.5s Tier 3) via `Promise.allSettled`; gracefully degrade to Tier 1 `KnowledgeNode` + Gemini internal clinical reasoning without blocking Beat 1 voice. Cache dossiers per `scopeHash`. |
| **StatPearls copyright / licensing violation** | Respect `CC BY-NC-ND 4.0`: query NCBI `esearch`/`esummary` only for `NBK` identifiers/dates, read via Gemini `urlContext` transiently at planning time, store only original pedagogical synthesis + canonical attribution link (never mirror raw StatPearls XML/HTML). |
| **Search Grounding UI compliance & citation hallucination** | Store `groundingChunks` (`uri`, `title`) and `groundingSupports` from Gemini responses; only display URLs present in verified `groundingChunks` / NCBI `esummary` / Europe PMC responses (never LLM-invented URLs). Render Google Search attribution/`searchEntryPoint` when surfaced to the student. |
| **Outdated or mismatched guideline retrieval** | Prompt + domain allowlist require publication year + issuing society; reject or downgrade undated blog posts/consumer sites; explicitly model `textbook_superseded` vs `guideline_regional_split`. |

### Recommended Verification Plan (When Implemented)
1. **Scope Lock Unit Test:** Pass a multi-topic book (`pp. 10–20` DKA, `pp. 21–35` HHS) scoped to `pp. 10–20` and verify `ScopeConceptManifest` and `ClinicalTeachingBrief` exclude HHS-only entities and clamp all `pageAnchor`s to `[10, 20]`.
2. **Discrepancy Detection Test:** Feed a synthetic `IBookSegment` asserting an outdated threshold/drug alongside a mocked/live guideline excerpt and assert `discrepancyFlags` emits `status: "textbook_superseded"` with both `textbookPosition` and `authoritativeSource` preserved in `dualAnchorGuidance`.
3. **Non-Paraphrasing Eval:** Verify `compileLectureSection` and `prewarm` outputs contain causal explanations + distractors not verbatim-copied from `IBookSegment.content`, and verify `knowledge-retriever.ts` no longer short-circuits `KnowledgeNode` retrieval when `bookReferences` is non-empty.
