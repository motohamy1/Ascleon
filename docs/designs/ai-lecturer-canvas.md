# AI Lecturer Canvas for Ascleon

*   **Author:** motohamy1
*   **Status:** Proposed
*   **Date:** 2026-12-09

--------------------------------------------------------------------------------

## Overview

Ascleon's study workspace splits the screen into a Left Panel (the student's source study PDF) and a Right Panel (the Studio containing separate study tools such as chat, QBank, summary, whiteboard, and voice). This design adds a top-level tab switcher in the Right Panel toggling between the existing **Studio** and a new **AI Lecturer Canvas**, while keeping the Left Panel PDF mounted and intact.

In AI Lecturer mode, the Right Panel becomes a pannable, zoomable spatial canvas (`@xyflow/react`) driven by an interruptible medical lecturer. Rather than paraphrasing the PDF on demand, the lecturer extends Ascleon's existing `LessonBoard` narrated-lesson pipeline (`database/models/lesson-board.model.ts`) to compile a topic-scoped lesson broken into **sections (beats)**, where each beat pairs one spoken clinical teaching segment with synchronized visual artifacts: structured explanation cards, programmatic `BoardOp` charts and diagrams, an interactive handwritten whiteboard (`HandwrittenBoardSurface.tsx`), optional source PDF figure crops when figure coordinates exist, embedded recall quizzes, and page-level interactive notes. All student notes, quiz attempts, and progress share one workspace store (`StudyWorkspaceContext`) so switching tabs never splits user state.

## The Problem

Medical students using Ascleon today have access to individual AI tools (chat, QBank, whiteboard, voice, summaries), but orchestration falls entirely on the student:

1.  **Passive and fragmented workflow:** Students must manually decide when to ask a question, when to open a whiteboard, when to take a quiz, and how to connect those outputs back to specific PDF pages. When facing a dense 40-page lecture or a 600-page textbook, students still fall back to external video courses or live tutors.
2.  **Paraphrasing instead of clinical teaching:** Standard AI chat tends to reword or translate paragraphs rather than teaching clinical reasoning (case hook, mechanism, clinical pearl, and active recall checks).
3.  **Latency, cost, and accuracy traps in naive live lecturing:** Running a single full-duplex voice agent that improvises UI transitions and generates images live introduces estimated 5 to 20 second mid-sentence pauses, high per-minute voice costs against `IVoiceSession` (Ascleon's per-user live voice session tracker), and raster-image text errors.
4.  **State silos and loss of agency:** Adding a separate AI environment risks duplicating notes and quiz history across tabs, while allowing an AI to flip PDF pages or annotate a textbook without permission disorients readers.

**Proposed Solution:** Extend Ascleon's existing `LessonBoard` pipeline with a guided, scope-bounded AI Lecturer Canvas in the Right Panel using SSE/NDJSON progressive bootstrap (Outline then Beat 1 first, followed by `K=2` look-ahead compilation), a hybrid voice model (pinned Gemini TTS for compiled beats plus existing `VoiceSessionProvider` / Gemini Live strictly on student interruption via tool-driven Detour Nodes), shared `StudyAnnotation` and `QuizAttempt` persistence, and dual opt-in permissions for Left Panel PDF navigation and page-level notes.

## Goals

*   **Shared Workspace State:** Add a persistent Right Panel tab switcher (`Studio` | `AI Lecturer`) that preserves Left Panel PDF position and shares all notes, quiz attempts, and study progress with Studio via `StudyWorkspaceContext`.
*   **Time-to-First-Voice Target Under 8 Seconds:** Stream the topic outline and Beat 1 first via SSE/NDJSON so playback starts within 8 seconds on cache miss (and under 1.5 seconds on cache hit), then compile upcoming beats (`N+2`) in the background with canonical reuse keyed by `(bookId / bookContentHash, scopeHash, language, voiceId, pipelineVersion)`.
*   **Bilingual Arabic/English Clinical Pedagogy:** Deliver structured teaching loops (Case Hook -> Mechanism -> Clinical Pearl -> Active Recall Check) grounded in `IBookSegment` (per-page extracted text, `clinicalEntities`, `headings`, `chunks`, and `goldStandards`, i.e., exam-critical thresholds and clinical rules), supporting Arabic/English lecturing with intact English medical terminology.
*   **Deterministic Visual Sync & Text Fidelity:** Synchronize whiteboard drawing steps and card reveals to `LessonVoiceSectionTrack.cues` timestamps inside `useLessonAudioEngine`; avoid raster-image text corruption by rendering all V1 clinical charts, diagrams, and labels via `BoardOp` / DOM / SVG / KaTeX.
*   **Interruptible Without Wasting Pre-Loaded Work:** Allow mid-sentence voice interruptions via `VoiceSessionProvider` that emit an adjacent `DetourNode` through a Gemini Live tool call (`emit_detour_artifact`) and resume the paused beat cursor without discarding buffered beats.
*   **Explicit Student Agency Over Source PDF:** Keep Left Panel PDF navigation and note pinning under user control by default, providing two separate opt-in toggles (`Sync PDF pages` and `Allow AI notes`), non-blocking high-yield reminder prompts when annotation permission is off, and rate-limited (1 to 2 per beat), undoable `author: "ai"` page-level notes when on.
*   **Multi-Chapter Textbook Scalability:** Bound every Lecture Session to a single topic or page range (10 to 25 pages, 6 to 12 beats) with one isolated canvas per session, lightweight cross-topic continuity, and non-destructive prompts if the student browses to another chapter.

## Non-Goals (V1)

*   **3D Board and 3D Anatomical Models:** Deferred to V2 despite `three` being present in `package.json`.
*   **Tier 2 Multi-Pack Medical Image Mirroring ETL:** Mirroring external open-licensed clinical libraries (Servier Medical Art, OpenStax, NIAID BioArt, NIH/Wikimedia) via `scripts/mirror-medical-assets.ts` is deferred to V2.
*   **Tier 4 Raster Analogy Comics:** Gemini raster comic generation with DOM/SVG speech-bubble overlays is deferred to V2.
*   **Coordinate-Pinned PDF Text Highlights (`rectPct` / `PdfAnnotationOverlay`):** Sub-page percentage-coordinate PDF highlight overlays are deferred to V2; V1 ships page-level notes and pins reconciled with Studio's `ScannedPinItem`.
*   **Unvetted Web Image Scraping:** No arbitrary external web image search on the canvas.
*   **Multiplayer / Collaborative Editing & Offline Video Export:** Single student plus AI lecturer in live web sessions only in V1.

## Open Questions

*   None (all V1 open questions resolved and V2 deferrals confirmed).

## Critical User Journeys (CUJs)

### CUJ 1: Starting a Scoped AI Lecture on a Multi-Chapter Textbook

*   **Given**: A medical student has opened a 600-page internal medicine PDF in Ascleon's Left Panel, currently viewing page 312 (Chapter 12: Diabetes Mellitus, DKA Management), with `Sync PDF pages` and `Allow AI notes` both OFF by default.
*   **When**: The student clicks the `AI Lecturer` tab in the Right Panel header, confirms the auto-detected topic scope (`DKA Management, pp. 312-328`), and clicks Start Lecture.
*   **Then**: `POST /api/lecturer/sessions` streams the beat outline within ~1.5s and Beat 1 audio + visual payload within the `<8s` target. Neural Gemini TTS narration begins with a case-based clinical hook. As each beat plays, structured explanation cards, `BoardOp` diagrams on `HandwrittenBoardSurface`, and checkpoint quizzes appear along the `@xyflow/react` rail while automatic viewport tracking follows the active node. Beats 2+ compile in the background without pausing narration.

### CUJ 2: Mid-Lecture Voice Interruption via Detour Node

*   **Given**: An AI Lecture is actively playing Beat 3 (Insulin & Potassium Shift in DKA) via `useLessonAudioEngine`, with Beats 4 and 5 already buffered in the background.
*   **When**: The student clicks Mic/Interrupt and asks by voice, "Wait, why does serum potassium look high in DKA if total body potassium is low?"
*   **Then**: `useLessonAudioEngine` pauses immediately at Beat 3's cue offset. Ascleon's existing `VoiceSessionProvider` (`useLiveVoice`) engages Gemini Live, answers aloud, and invokes the `emit_detour_artifact` tool call to spawn an adjacent `DetourNode` below Beat 3 containing a structured explanation card or whiteboard sketch without discarding buffered Beats 4 and 5. Once resolved (or after 15 seconds of silence), `useLecturerSession` calls `voice.disconnect()` and resumes Beat 3 from its paused offset.

### CUJ 3: High-Yield Source PDF Note (Reminder vs. Opt-In Permission)

*   **Given**: The student is in an active AI Lecture with `Allow AI notes` OFF.
*   **When**: The lecturer reaches an exam-critical threshold (`IBookSegment.goldStandards`, e.g., serum K+ < 3.3 mEq/L contraindication for insulin on p. 316).
*   **Then**: The AI does not modify the student's notes silently. Instead, it renders a non-blocking reminder bar (`"High-yield on p. 316: [Pin note] [Always allow AI notes]"`). Clicking `[Pin note]` saves a page-level `StudyAnnotation` on page 316. Clicking `[Always allow AI notes]` enables automatic rate-limited (max 1 to 2 per beat), visually distinct `author: "ai"` page notes with 1-click undo.

### CUJ 4: Switching Between AI Lecturer Canvas and Studio Without State Loss

*   **Given**: The student has completed 2 embedded quizzes on the AI Lecturer Canvas, pinned 1 AI-suggested note on page 316, and panned the canvas to review Beat 1.
*   **When**: The student clicks the `Studio` tab in the Right Panel header, then clicks back to `AI Lecturer`.
*   **Then**: The Left Panel `OriginalPdfViewer` remains mounted and keeps its exact scroll position; audio pauses and any active `DETOUR_LIVE` WebSocket disconnects cleanly; the 2 quiz attempts (`QuizAttempt`) and page 316 note (`StudyAnnotation`) appear in Studio without a page reload via `StudyWorkspaceContext`; and returning to `AI Lecturer` remounts the canvas restoring the exact saved `viewport`, nodes, and paused beat cursor without recompiling.

## Technical Plan (Architecture)

### 1. System Architecture & Component Boundaries

Ascleon's split reader (`components/reader/LivingReader.tsx`) owns the Left Panel (`OriginalPdfViewer`) and the Right Panel (`Studio`). We lift shared state into `StudyWorkspaceContext` above the split and add a top-level tab switcher (`Studio` | `AI Lecturer`) in the Right Panel header. Only the Left Panel `OriginalPdfViewer` stays permanently mounted. The inactive Right Panel view unmounts on tab switch (releasing heavy `<canvas>` / Web Audio memory and avoiding hidden-container `ResizeObserver` defects in `@xyflow/react`), while durable tab state (`viewport`, active session ID, paused cursor, annotations, quiz attempts) lives in `StudyWorkspaceContext` and MongoDB.

```text
+-----------------------------------------------------------------------------------+
| LivingReader + StudyWorkspaceContext + VoiceSessionProvider (existing)            |
+-----------------------------------------+-----------------------------------------+
| LEFT PANEL (Always Mounted)             | RIGHT PANEL (Top Tab Switcher)          |
|  - OriginalPdfViewer (pdfjs-dist)       |  [ Studio ]  |  [ AI Lecturer ]         |
|    - jumpToPage(page)                   +-----------------------------------------+
|    - capturePageRegion (off-screen      | Active view mounts; inactive unmounts.  |
|      PDFDocumentProxy + canvas dispose) | When [ AI Lecturer ] is active:         |
|  - PagePinIndicator (page-level badges) |  - TopicScopeGate (IBook.blueprint)     |
|  - ChapterJumpBanner (non-blocking)     |  - LecturerCanvasShell (@xyflow/react)  |
|                                         |    - Guided Rail + Stacked DetourNodes  |
|                                         |    - Focus Stage overlay for active     |
|                                         |      HandwrittenBoardSurface / QuizNode |
|                                         |  - LecturerControlDock (bottom-center)  |
+-----------------------------------------+-----------------------------------------+
                                                        |
            +-------------------------------------------+--------------------------------+
            v                                           v                                v
+--------------------------+             +-----------------------------+      +-------------------------+
| /api/lecturer/sessions   |             | Existing VoiceSessionProvider|     | /api/annotations        |
|  - SSE/NDJSON bootstrap  |             |  (/api/voice/token + tools) |      | /api/qbank/attempts     |
|    (Outline -> Beat 1)   |             |  - Gemini Live ONLY during  |      |  - Shared across Studio |
|  - /compile-section (N+2)|             |    DETOUR_LIVE; emits       |      |    and AI Lecturer      |
|  - /detour (text fallback|             |    emit_detour_artifact     |      +-------------------------+
|    + persistence)        |             +-----------------------------+
|  - Extends LessonBoard + |
|    lib/whiteboard/voice  |
+--------------------------+
            |
            v
+-----------------------------------------------------------------------------------+
| MongoDB: LessonBoard (canonical cached sections), LectureSession (thin user state)|
|          StudyAnnotation, QuizAttempt, StudyProgress                              |
| Object Storage: R2/Blob (lib/whiteboard/blob.ts) via signed URLs / auth proxy     |
+-----------------------------------------------------------------------------------+
```

### 2. Data Model Changes (MongoDB / Mongoose)

1.  **`LessonBoard` (`database/models/lesson-board.model.ts`, Extend Existing):**
    Reused as the single canonical cache for compiled topic sections/beats (eliminating a parallel `LectureBeatCache` collection).
    *   Existing fields reused: `bookId` (`String`), `scopeHash`, `pipelineVersion`, `scope`, `language`, `title`, `objective`, `sections[]` (containing `BoardOp` visuals, `narrationScript`, `cues` timestamps, `audioUrl`, `audioDurationMs`), `voiceTracks`, `activeVoiceId`, `status`.
    *   Additions: `ownerClerkId?: string` (set for private user-uploaded PDFs so cache keys isolate private uploads; omitted for shared catalog books), `bookContentHash?: string`, `mode: "whiteboard" | "lecturer"`, `compileLeaseExpiresAt?: Date` (singleflight deduplication), `lastAccessedAt: Date` (for 90-day TTL cleanup), and optional per-section `explanationCard`, `quizSpec`, and `highYieldSuggestions[]` (clamped server-side to max 2 per section).
    *   Unique index: `{ bookId: 1, ownerClerkId: 1, scopeHash: 1, language: 1, activeVoiceId: 1, mode: 1, pipelineVersion: 1 }`.
2.  **`LectureSession` (`database/models/lecture-session.model.ts`, New — Thin Per-User State):**
    Stores only per-student session state referencing the canonical `LessonBoard` (no duplicate beat payloads or audio URLs).
    *   Fields: `clerkId: string` (required), `bookId: Schema.Types.ObjectId` (ref `"Book"`, required), `bookSlug: string`, `lessonBoardId: Schema.Types.ObjectId` (ref `"LessonBoard"`, required), `scopeHash: string`, `scope: { type: "topic" | "range", topicTitle?: string, startPage: number, endPage: number }`, `language: "en" | "ar" | "mixed"`, `voiceId: string`, `pinnedTtsModel?: string`, `currentSectionIndex: number` (default `0`), `currentOffsetMs: number` (default `0`), `viewport: { x: number, y: number, zoom: number }`, `permissions: { syncPdfPages: boolean, allowAiAnnotations: boolean }`, `detourNodes[]` (capped at 10 per session), `isFreeTrial: boolean` (default `false`), `status: "bootstrapping" | "active" | "completed" | "failed"`, timestamps.
    *   Indexes: `{ clerkId: 1, bookId: 1, scopeHash: 1, language: 1 }` (unique), and partial unique index `{ clerkId: 1 }` with `partialFilterExpression: { isFreeTrial: true }` for atomic 1-topic `FREE` plan trial enforcement.
3.  **`StudyAnnotation` (`database/models/study-annotation.model.ts`, New):**
    Unifies page-level and canvas-level notes across Studio and AI Lecturer, reconciling with Studio's existing `ScannedPinItem`.
    *   Fields: `clerkId: string`, `bookId: Schema.Types.ObjectId` (ref `"Book"`), `bookSlug: string`, `anchorType: "pdf_page" | "canvas_node"`, `pageNumber?: number`, `canvasNodeId?: string`, `quote?: string`, `content: string`, `extractedPearls?: string[]`, `imageUrl?: string`, `author: "user" | "ai"`, `lectureSessionId?: Schema.Types.ObjectId`, `dismissed: boolean` (default `false`), timestamps.
    *   Indexes: `{ clerkId: 1, bookSlug: 1, pageNumber: 1 }` and `{ clerkId: 1, lectureSessionId: 1 }`.
4.  **`QuizAttempt` (`database/models/quiz-attempt.model.ts`, New):**
    Backs mastery tracking and weak-spot runtime overlays across Studio QBank and AI Lecturer `QuizNode` (since `app/api/qbank/route.ts` is stateless).
    *   Fields: `clerkId: string`, `bookId: Schema.Types.ObjectId` (ref `"Book"`), `bookSlug: string`, `topicTitle: string`, `questionHash: string`, `selectedIndex: number`, `isCorrect: boolean`, `source: "studio" | "lecturer"`, `lectureSessionId?: Schema.Types.ObjectId`, timestamps.
    *   Indexes: `{ clerkId: 1, bookId: 1, createdAt: -1 }` and `{ clerkId: 1, bookId: 1, isCorrect: 1 }`.
5.  **`StudyProgress` (`database/models/study-progress.model.ts`, Modify):**
    Add optional `activeRightPanelTab?: "studio" | "lecturer"` (default `"studio"`) and `activeLectureSessionId?: Schema.Types.ObjectId` (ref `"LectureSession"`), wired through `lib/actions/study-progress.actions.ts` and `types.d.ts`.

### 3. Core Pipelines & State Machines

#### A. Multi-Chapter Scope Resolution & Canonical Personalization Split
*   `IBook.blueprint` stores `chapterMap` and `topicMap` extracted during PDF ingestion. When entering `AI Lecturer`, `TopicScopeGate` inspects `book.blueprint` via `lib/ai/rag/topic-resolution.ts` (extended with configurable `maxSpan: 25`, keeping existing default `12` for Studio callers) to match `currentPage` to a single topic/chapter boundary (10 to 25 pages, 6 to 12 beats).
*   For unindexed PDFs without a parsed `topicMap`, it defaults to a bounded 12-page window (`currentPage` to `min(totalPages, currentPage + 11)`).
*   Canonical `scopeHash` = `sha256("${bookId}|${scope.type}|${scope.startPage}|${scope.endPage}|${normalizedTitle}")`.
*   **Canonical Cache vs. Personalization Overlay:** Canonical `LessonBoard` compilation uses strictly `IBookSegment` content for the active scope plus headings-only cross-topic titles from `book.blueprint` (zero user PII or QBank data). Per-student weak spots queried from `QuizAttempt` are applied strictly as an uncached client/runtime overlay (weak-spot callout badges on `ExplanationCardNode` and targeted `QuizNode` prompts).
*   If the student manually browses the Left Panel PDF outside `[scope.startPage, scope.endPage]` while `syncPdfPages` is OFF, `LivingReader` shows a non-blocking `ChapterJumpBanner` offering to switch sessions without wiping the active canvas.

#### B. SSE/NDJSON Progressive Bootstrap & Voice Reuse
*   **Reuse Existing Gemini TTS & Playback:** Beat audio reuses `synthesizeLessonSectionNarration` in `lib/whiteboard/voice.ts` (wrapping `callGeminiTtsAudioWithMeta` in `lib/whiteboard/ai-client.ts`, `parseWavDurationMs`, and `uploadWhiteboardAsset` in `lib/whiteboard/blob.ts`). `strictPin: true` pins the exact TTS model (`pinnedTtsModel` saved on `LectureSession`) so voice timbre never shifts mid-lecture. Client playback reuses `hooks/useLessonAudioEngine.ts` (Web Audio API with a virtual reading-cadence fallback timer that advances cues silently if TTS fails or lags). Per-section narration is capped at <=60s.
*   **Progressive Bootstrap & Latency Budget (`<8s` Target on Cache Miss):**
    1.  `POST /api/lecturer/sessions` streams NDJSON events: `outline_ready` (~1.5s, renders skeleton nodes immediately), then `section_ready` for Section 0 (LLM structured spec via `callStructuredJson<T>` + single-section Gemini TTS + upload, ~4.5 to 6.5s cumulative).
    2.  Playback begins on Section 0 immediately while the client triggers `POST /api/lecturer/sessions/[sessionId]/compile-section` for Section 1, then `N+2` as Section `N` plays (`K=2` look-ahead).

| Bootstrap Step (Cache Miss) | Target Budget | Notes |
| :--- | :--- | :--- |
| Auth + Quota/Trial Atomic Check + DB Load | 0.2s to 0.5s | Singleflight lease check on `LessonBoard` |
| Outline Compilation (`callStructuredJson`) | 1.0s to 1.8s | Emits `outline_ready` NDJSON event |
| Section 0 Spec + Single-Section Gemini TTS + R2 | 3.0s to 4.5s | Emits `section_ready` (no raster image gen) |
| Client Audio Decode & First Playback | 0.3s to 0.7s | `warmLessonAudioContext()` unlocked on click |
| **Total Time-to-First-Voice** | **4.5s to 7.5s** | **`<1.5s` on `LessonBoard` cache hit** |

#### C. Hybrid Voice & Detour Node State Machine
```text
[IDLE] --(Start)--> [BOOTSTRAPPING] --(Section 0 ready)--> [PLAYING_BEAT]
                                                               |       ^
                                    (Mic / Interrupt) ---------+       | (Done / 15s Silence)
                                    (Pauses audio engine;              | (Calls voice.disconnect();
                                     keeps N+1, N+2 buffer)            |  resumes TTS offset)
                                                               v       |
                                                           [DETOUR_LIVE]
                                                    (Existing VoiceSessionProvider
                                                     + emit_detour_artifact tool;
                                                     text fallback if voice quota=0)
```
*   `useLecturerSession` reuses `LivingReader`'s existing `VoiceSessionProvider` (`useLiveVoice`) rather than instantiating a second hook.
*   Gemini Live registers an `emit_detour_artifact(title, summary, boardOps?)` tool call so one model produces both spoken explanation and synchronized `DetourNode` visual payload (eliminating dual-LLM divergence).
*   If `voiceMinutesUsed` is 0, mic permission is denied, or Gemini Live WebSocket fails, `DETOUR_LIVE` degrades to a text-question input calling `POST /api/lecturer/sessions/[sessionId]/detour` (which also persists tool-emitted detours using atomic `$push` on `detourNodes`, capped at 10 per session).
*   `useLecturerSession` runs an external 15-second silence timer watching `voice.status` and calls `voice.disconnect()` explicitly on Detour exit or tab switch.

#### D. V1 Visual Primitives & Off-Screen PDF Figure Crops
*   **Structured Explanation Cards:** KaTeX + Markdown clinical pearls, tables, and clickable PDF page chips.
*   **Programmatic Charts & Interactive Whiteboard (`BoardOp` + `HandwrittenBoardSurface.tsx`):** Reuses Ascleon's `BoardOp` vocabulary (`flow`, `compare`, `cycle`, `timeline`, `formula`, `data_chart`, `term`, `bullets`) rendered on `HandwrittenBoardSurface.tsx` with cue-synced step animation and student ink drawing.
*   **Optional PDF Figure Crops:** When pre-extracted figure metadata exists on a segment, `OriginalPdfViewerHandle.capturePageRegion(pageNum, rectPct)` renders off-screen via `pdfDoc.getPage(pageNum).render(...)` into a temporary canvas (explicitly disposed with `canvas.width = 0` immediately after JPEG capture) so cropping works even when `syncPdfPages` is OFF. When no figure metadata exists, beats render `BoardOp` diagrams.
*   **Embedded Quizzes (`QuizNode`):** Renders checkpoint questions synced to `POST /api/qbank/attempts`.

#### E. Canvas Layout, Automatic Viewport Tracking & Input Isolation (`@xyflow/react`)
*   **Deterministic Rail + Collision-Free Stacking:** Main beats lay out horizontally at `x = sectionIndex * 460, y = 0`. Multiple detours on the same beat stack vertically at `y = 380 + detourIndex * 320`. Canvas notes attach at `y = -240`.
*   **Focus Stage Overlay & Input Isolation:** `@xyflow/react` (`^12.x`, `onlyRenderVisibleElements={true}`) serves as the spatial map with automatic viewport tracking (`setCenter` / `fitBounds`, pausing on user `onMoveStart` with a "Jump back to Lecturer" pill). Clicking Interact on a `WhiteboardNode` (`HandwrittenBoardSurface`) or `QuizNode` expands it into a full Right-Panel **Focus Stage** overlay with native scroll/ink handling (eliminating narrow-panel trackpad contention), while inline cards use `nodrag nowheel`.
*   **Memory Hygiene:** `useLessonAudioEngine` releases decoded `AudioBuffer`s outside `[N-1..N+2]`; switching tabs pauses audio and unmounts the inactive Right Panel view.

#### F. Dual Opt-In PDF Permissions & High-Yield Rate Limiting
*   `permissions.syncPdfPages` (default `false`): When `true`, advancing to a beat calls `pdfViewerRef.current.jumpToPage(section.pageAnchor)`. When `false`, every beat displays a clickable page chip (`p. 316`).
*   `permissions.allowAiAnnotations` (default `false`): Server clamps `highYieldSuggestions` to at most 2 per beat grounded in `IBookSegment.goldStandards`. When `false`, beats render an inline reminder bar (`Pin note` | `Always allow`). When `true`, the client posts page-level `StudyAnnotation` records with `author: "ai"` and 1-click undo (`dismissed: true`).

## Alternatives Considered

### Alternative A: Pure Full-Duplex Realtime Voice (Vapi / Gemini Live) for the Entire Lecture

*   **Pros**: Lowest interruption latency (under 300ms) and a single voice connection model.
*   **Cons**: Burns continuous duplex audio quota against `IVoiceSession` during 20 to 45 minute monologues (estimated 3x to 6x higher voice cost based on per-minute live duplex vs. single-pass TTS pricing), complicates deterministic beat-to-canvas cue sync, and risks cadence drift on long bilingual lectures.
*   **Reason for Rejection**: Higher per-session voice cost, rapid exhaustion of `IVoiceSession` limits, and weaker beat-to-canvas synchronization compared to Hybrid Gemini TTS (`lib/whiteboard/voice.ts`) plus `VoiceSessionProvider` strictly during Detour Node interruptions.

### Alternative B: Custom React Transform Viewport or `tldraw` for the Spatial Canvas

*   **Pros**: A custom CSS transform viewport adds zero npm dependencies; `tldraw` ships built-in freeform drawing tools.
*   **Cons**: A custom viewport requires manually building and maintaining pan/zoom math, viewport tracking (`fitView`/`setCenter`), minimap, Detour Node edges, and gesture isolation. `tldraw` increases bundle weight and requires custom shape wrappers and event/state bridging to host Ascleon's interactive React components.
*   **Reason for Rejection**: `@xyflow/react` embeds React components directly as nodes while providing viewport tracking, minimap, edges, `onlyRenderVisibleElements`, and `nodrag`/`nowheel` isolation.

### Alternative C: End-to-End Raster Image Generation or Unvetted Web Scraping for Clinical Visuals

*   **Pros**: Single asset path without curating clinical libraries.
*   **Cons**: Raster image models frequently misspell medical terms, distort anatomical labels, and add an estimated 10 to 30 seconds of generation latency. Unvetted web scraping violates `next.config.ts` CSP `img-src`, creates copyright exposure, and risks clinically inaccurate diagrams.
*   **Reason for Rejection**: Unacceptable clinical accuracy, copyright, latency, and CSP risks; replaced in V1 by programmatic `BoardOp` / SVG / KaTeX visuals and optional source PDF crops (with curated open-licensed medical library mirroring deferred to V2).

### Alternative D: Full-Topic or Whole-Book Pre-Compilation Before Playback

*   **Pros**: No background compilation during playback once initial load finishes.
*   **Cons**: Compiling a full 40-page topic or 600-page textbook before starting causes multi-minute wait times, wastes LLM and TTS credits on early exits, and produces an overcrowded canvas.
*   **Reason for Rejection**: Fails the `<8s` time-to-first-voice target and wastes generation budget on early exits; replaced by scope-bounded sessions (10 to 25 pages) with SSE/NDJSON Beat 1 bootstrap and `K=2` look-ahead compilation.

### Alternative E: Lecturer-Local State with Manual Export to Studio

*   **Pros**: Faster initial isolation from `LivingReader` and Studio state.
*   **Cons**: Splits notes and quiz attempts into parallel silos, breaks continuity when switching tabs, and doubles maintenance overhead.
*   **Reason for Rejection**: Violates shared workspace state; replaced by `StudyAnnotation`, `QuizAttempt`, and `StudyProgress` unified through `StudyWorkspaceContext`.

--------------------------------------------------------------------------------

## Risks & Mitigations

| Risk / Failure Mode | Impact | Mitigation |
| :--- | :--- | :--- |
| **`N+2` background compilation stalls or fails** | Playback reaches an uncompiled beat and hangs | Retry with exponential backoff (max 2); if audio is unavailable when beat `N` ends, `useLessonAudioEngine` falls back to silent virtual reading-cadence mode displaying the beat's structured card while audio retries. |
| **`DETOUR_LIVE` WS drop, mic denial, or `voiceMinutesUsed == 0`** | Student cannot ask a mid-lecture question | Automatically fall back to a text-question input calling `POST /api/lecturer/sessions/[sessionId]/detour` (structured card/whiteboard response without consuming live voice minutes). |
| **Mid-session credit exhaustion** | Lecture aborts halfway through a topic | Reserve the topic session's full credit cost upfront at `POST /api/lecturer/sessions` (HTTP `402` if insufficient) so once a lecture starts, all compiled beats in that scope complete without mid-session paywalls; cache hits cost `0` credits. |
| **Concurrent `FREE` trial or `compile-section` race (`E11000`)** | Duplicate Gemini spend or bypassing 1-topic free trial | Enforce partial unique index `{ clerkId: 1 }` (`isFreeTrial: true`) on `LectureSession` (rolling back on unrecoverable bootstrap error), and lease-based singleflight (`compileLeaseExpiresAt`) + idempotent upserts on `LessonBoard`. |
| **Tab switch or browser tab hidden while playing** | Background audio leaks, open Gemini Live WS burns `voiceMinutesUsed` | Unmounting `AI Lecturer` on tab switch or `document.visibilitychange` (`hidden`) immediately pauses `useLessonAudioEngine`, cancels pending `N+2` fetches, and calls `voice.disconnect()`. |
| **Private PDF exposure via public R2 URLs** | Cross-tenant leakage of user-uploaded textbook audio | Scope `LessonBoard` cache keys by `ownerClerkId` for private uploads and serve private audio via Ascleon's authenticated storage proxy or short-lived signed R2 URLs. |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security, Auth & CSP:** All `/api/lecturer/*`, `/api/annotations/*`, and `/api/qbank/attempts` routes enforce Clerk authentication (`auth()`), book ownership checks, Zod validation (`lib/security/sanitize.ts`), and rate limiting (`lib/security/rate-limit.ts`: 10 req/min on session creation, 30 req/min on `compile-section`/`detour`, 60 req/min on annotations/state). All media URLs use Ascleon's permitted R2/Blob domains (`next.config.ts` `img-src`/`media-src`) or authenticated storage proxy.
*   **Performance & Latency:** Time-to-first-voice targets `<8s` on cache miss (Section 0 streamed via NDJSON) and `<1.5s` on `LessonBoard` cache hit. Sessions are bounded to 6 to 12 main beats plus at most 10 detours (<30 React Flow nodes) with `onlyRenderVisibleElements` and `AudioBuffer` eviction.
*   **Cost & Quota Guardrails:**
    *   **Credit Pricing (`lib/subscription-constants.ts`):** Add `LECTURER_SESSION: 4` and `LECTURER_SECTION: 1` to `AI_CREDIT_COSTS` and `"lecturer_session"` / `"lecturer_section"` to `CreditFeature`. Extend `calculateDynamicCreditCost` with optional `planMaxCredits` and `sectionCount`: `raw = base + Math.ceil(pageSpan / 5)`, capped at `Math.max(4, Math.floor(planMaxCredits * 0.15))` (returning `0` when `isCached: true`). Deducted upfront per session on `STANDARD` and `PRO` plans.
    *   **Free Plan 1-Topic Trial:** Users on the `FREE` plan receive 1 unrestricted topic session (up to 10 beats / 25 pages) using the standard paid compilation, whiteboard, quiz, and Gemini TTS pipeline. Enforced atomically via `LectureSession.isFreeTrial: true` partial unique index; replays of that session cost 0 credits, while starting a second distinct topic returns HTTP `403` (`FREE_TRIAL_EXHAUSTED`).
    *   **Separate Voice Quota (`UserUsage.voiceMinutesUsed` / `IVoiceSession`):** Compiled TTS narration counts only against `creditsUsed`. Only `DETOUR_LIVE` live-duplex seconds deduct from `voiceMinutesUsed` / `IVoiceSession.durationSeconds` (degrading to text detours when 0).
    *   **Storage Lifecycle:** `LessonBoard.lastAccessedAt` supports 90-day TTL cleanup of unreferenced R2 audio assets.
*   **Rollout & Rollback:** `activeRightPanelTab` defaults to `"studio"` and the `AI Lecturer` tab is gated behind `process.env.NEXT_PUBLIC_ENABLE_AI_LECTURER === "true"` (default `false`; rollback via feature-flag redeploy without affecting `StudyProgress`, `StudyAnnotation`, or `QuizAttempt` records).

--------------------------------------------------------------------------------

## Future Improvements

*   **Tier 2 Curated Open-Licensed Medical Image Library (V2):** Mirror Servier Medical Art (CC-BY 4.0), OpenStax Anatomy & Physiology / Biology (CC-BY 4.0), NIAID BioArt Source (CC0), and curated NIH/Wikimedia clinical diagrams into R2/Blob with pre-computed bilingual alias/embedding search and CC-BY attribution rendering.
*   **Tier 4 Analogy Comics with DOM Overlays (V2):** Add asynchronous post-playback Gemini raster comic hydration for Beats `>= 2` with RTL-safe DOM/SVG speech bubbles.
*   **Coordinate-Pinned PDF Highlights (V2):** Add client-side `pdfjs-dist` text-layer matching and `PdfAnnotationOverlay` for sub-page text highlights.
*   **3D Anatomical Board Node & Audio Compression (V2):** Embed `components/board/lab/LabScene3D.tsx` as a Focus Stage node and transcode TTS WAVs to Opus/MP3 to reduce mobile bandwidth.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Work is partitioned into **4 incremental phases**. Each phase leaves the repository buildable (`npm run build`), lint-clean (`npm run lint`), and passing tests (`npm test`).

### Phase 1: Domain Contracts, MongoDB Models, Billing & Persistence

#### 1. `types/lecturer.ts` (Create)
*   **Type / Scope**: TypeScript Contracts & Zod Schemas
*   **Proposed Changes**: Define explicit interfaces and Zod schemas for:
    *   `LectureScope`: `{ type: "topic" | "range"; topicTitle?: string; startPage: number; endPage: number }`
    *   `ClinicalPhase`: `"case_hook" | "mechanism" | "clinical_pearl" | "management" | "recall_check"`
    *   `LectureSectionSpec`: `{ sectionIndex: number; title: string; clinicalPhase: ClinicalPhase; pageAnchor: number; narrationScript: string; explanationCard: { summary: string; bullets: string[]; katexFormulas?: string[] }; boardOps: BoardOp[]; figureRef?: { pageNumber: number; rectPct: { xPct: number; yPct: number; widthPct: number; heightPct: number } }; quizSpec?: { question: string; options: string[]; correctIndex: number; rationale: string }; highYieldSuggestions: Array<{ pageNumber: number; quote: string; noteText: string }> }` (max 2)
    *   `DetourNodeRecord`: `{ id: string; parentSectionIndex: number; question: string; title: string; summary: string; boardOps?: BoardOp[]; createdAt: string }`
    *   `LecturerPermissions`: `{ syncPdfPages: boolean; allowAiAnnotations: boolean }`
    *   `StudyAnnotationRecord`, `QuizAttemptRecord`, `LectureSessionDTO`, and `computeScopeHash(bookId, scope)` (SHA-256 hex digest).

#### 2. `database/models/lesson-board.model.ts` (Modify)
*   **Type / Scope**: MongoDB / Mongoose Model
*   **Proposed Changes**: Extend `LessonBoardSchema` with `ownerClerkId?: string`, `bookContentHash?: string`, `mode: "whiteboard" | "lecturer"` (default `"whiteboard"`), `compileLeaseExpiresAt?: Date`, `lastAccessedAt: Date`, and optional per-section lecturer payload fields (`explanationCard`, `quizSpec`, `highYieldSuggestions`). Update unique index to include `ownerClerkId` and `mode`.

#### 3. `database/models/lecture-session.model.ts` (Create)
*   **Type / Scope**: MongoDB / Mongoose Model
*   **Proposed Changes**: Thin per-user session schema (`clerkId: String`, `bookId: Schema.Types.ObjectId`, `bookSlug: String`, `lessonBoardId: Schema.Types.ObjectId`, `scopeHash: String`, `scope: Mixed`, `language: enum`, `voiceId: String`, `pinnedTtsModel: String`, `currentSectionIndex: Number`, `currentOffsetMs: Number`, `viewport: Mixed`, `permissions: Mixed`, `detourNodes: Array` max 10, `isFreeTrial: Boolean`, `status: enum`). Unique index `{ clerkId: 1, bookId: 1, scopeHash: 1, language: 1 }` and partial unique index `{ clerkId: 1 }` where `isFreeTrial: true`.

#### 4. `database/models/study-annotation.model.ts` (Create)
*   **Type / Scope**: MongoDB / Mongoose Model
*   **Proposed Changes**: Unified page-level and canvas-level notes schema (`clerkId`, `bookId: Schema.Types.ObjectId`, `bookSlug`, `anchorType: "pdf_page" | "canvas_node"`, `pageNumber?`, `canvasNodeId?`, `quote?`, `content`, `extractedPearls?`, `imageUrl?`, `author: "user" | "ai"`, `lectureSessionId?: Schema.Types.ObjectId`, `dismissed: Boolean`). Indexes `{ clerkId: 1, bookSlug: 1, pageNumber: 1 }` and `{ clerkId: 1, lectureSessionId: 1 }`.

#### 5. `database/models/quiz-attempt.model.ts` (Create)
*   **Type / Scope**: MongoDB / Mongoose Model
*   **Proposed Changes**: Shared quiz attempt history schema (`clerkId`, `bookId: Schema.Types.ObjectId`, `bookSlug`, `topicTitle`, `questionHash`, `selectedIndex`, `isCorrect`, `source: "studio" | "lecturer"`, `lectureSessionId?: Schema.Types.ObjectId`). Indexes `{ clerkId: 1, bookId: 1, createdAt: -1 }` and `{ clerkId: 1, bookId: 1, isCorrect: 1 }`.

#### 6. `database/models/study-progress.model.ts`, `lib/actions/study-progress.actions.ts`, & `types.d.ts` (Modify)
*   **Type / Scope**: Persistence Schema, Server Actions & Shared Types
*   **Proposed Changes**: Add `activeRightPanelTab?: "studio" | "lecturer"` (default `"studio"`) and `activeLectureSessionId?: Schema.Types.ObjectId` to `StudyProgressSchema`, `UserStudyProgressData` (`types.d.ts`), `saveUserStudyProgress`, and `formatStudyProgressDoc` (`lib/actions/study-progress.actions.ts`).

#### 7. `lib/subscription-constants.ts` & `lib/usage.server.ts` (Modify)
*   **Type / Scope**: Billing & Quota Service
*   **Proposed Changes**:
    *   Add `LECTURER_SESSION: 4` and `LECTURER_SECTION: 1` to `AI_CREDIT_COSTS` (`UPPER_SNAKE_CASE`) and `"lecturer_session"` / `"lecturer_section"` to `CreditFeature`.
    *   Update `calculateDynamicCreditCost` with optional `planMaxCredits?: number` applying `Math.min(base + Math.ceil(pageSpan / 5), Math.max(4, Math.floor(planMaxCredits * 0.15)))`, returning `0` when `isCached: true`.
    *   Add `checkAndClaimLecturerAccess(clerkId, bookId, scopeHash, pageSpan, isCached)` in `lib/usage.server.ts`: for `FREE` users, checks/claims `LectureSession.isFreeTrial: true` atomically (HTTP `403` `FREE_TRIAL_EXHAUSTED` on a second distinct topic); for `STANDARD`/`PRO`, deducts upfront session credits from `UserUsage.creditsUsed` (HTTP `402` `INSUFFICIENT_CREDITS`) without touching `voiceMinutesUsed`.

#### 8. `lib/lecturer/__tests__/quota.test.ts` (Create)
*   **Type / Scope**: Vitest Unit Tests (Phase 1 Checkpoint)
*   **Proposed Changes**: Verify `FREE` 1-topic trial claim, free replay, second-topic `403` block, rollback on failed bootstrap, `STANDARD`/`PRO` credit formula & `0`-credit cache hit, and isolation from `voiceMinutesUsed`.
*   **Phase 1 Checkpoint**: `npm test -- lib/lecturer/__tests__/quota.test.ts && npm run build`.

---

### Phase 2: Scope Resolution, Compiler & API Routes

#### 9. `lib/ai/rag/topic-resolution.ts` (Modify)
*   **Type / Scope**: RAG Topic Helper
*   **Proposed Changes**: Make `MAX_COHESIVE_TOPIC_SPAN` configurable via an optional `maxSpan` parameter (default `12` preserving existing Studio behavior; AI Lecturer passes `25`).

#### 10. `lib/lecturer/compiler.ts` (Create)
*   **Type / Scope**: Server-Side Lecturer Compiler
*   **Proposed Changes**:
    *   `resolveLectureScope(book, segments, currentPage, requestedScope)`: Resolves 10-25 page scope via `IBook.blueprint` and `topic-resolution.ts` (`maxSpan: 25`), falling back to a 12-page window (`currentPage` to `min(totalPages, currentPage + 11)`) for unindexed PDFs.
    *   `compileLectureOutline(params)`: Uses hardened `callStructuredJson<T>` (`lib/whiteboard/ai-client.ts`) and `retrieveFromBookRAG` (`lib/ai/rag/book-rag-retriever.ts`) on strictly canonical `IBookSegment` content + headings-only book outline (zero user PII/QBank data).
    *   `compileLectureSection(params)`: Acquires `LessonBoard` singleflight lease, generates `LectureSectionSpec` via `callStructuredJson<T>` (clamping `highYieldSuggestions` to max 2 from `goldStandards`), synthesizes <=60s audio via `synthesizeLessonSectionNarration` (`lib/whiteboard/voice.ts`, passing `lessonId: String(lessonBoard._id)`, `sectionIndex`, `preferredModel: session.pinnedTtsModel`, `strictPin: true`), and upserts atomically into `LessonBoard`.
    *   `compileTextDetour(params)`: Generates text/whiteboard-only `DetourNodeRecord` via `callStructuredJson<T>` for text-input fallback.

#### 11. `app/api/lecturer/sessions/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`GET`, `POST`)
*   **Proposed Changes**:
    *   `GET ?bookId=&scopeHash=&language=`: Returns existing `LectureSessionDTO` + `LessonBoard` sections (`200` / `404`).
    *   `POST` (Zod body: `{ bookId, scope?, currentPage, language, voiceId }`, rate limit 10/min): Authenticates via Clerk `auth()`, verifies book ownership, runs `checkAndClaimLecturerAccess` (`402`/`403` on quota/trial block), creates/resumes `LectureSession` idempotently, and streams NDJSON events (`outline_ready`, `section_ready` for Section 0, `error`) targeting `<8s` time-to-first-voice. Rolls back `isFreeTrial` session on unrecoverable bootstrap failure.

#### 12. `app/api/lecturer/sessions/[sessionId]/compile-section/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`POST`)
*   **Proposed Changes**: Zod body `{ sectionIndex: number }`, rate limit 30/min. Compiles and caches `sectionIndex` (`N+2` look-ahead or scrubber jump) idempotently using singleflight lease, returning `200` `{ section }` (`401`/`403`/`404`/`500`).

#### 13. `app/api/lecturer/sessions/[sessionId]/detour/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`POST`)
*   **Proposed Changes**: Zod body `{ parentSectionIndex, question, artifact? }`, rate limit 30/min. Enforces max 10 detours per session (`429` if exceeded); persists tool-emitted `artifact` or runs `compileTextDetour` fallback via atomic `$push` on `LectureSession.detourNodes`.

#### 14. `app/api/lecturer/sessions/[sessionId]/state/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`PATCH`)
*   **Proposed Changes**: Zod body `{ currentSectionIndex?, currentOffsetMs?, viewport?, permissions? }`, rate limit 60/min. Applies atomic `$set` updates to `LectureSession`.

#### 15. `app/api/annotations/route.ts` & `app/api/annotations/[annotationId]/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`GET`, `POST`, `PATCH`, `DELETE`)
*   **Proposed Changes**: Clerk-authenticated CRUD for `StudyAnnotation` (rate limit 60/min). `PATCH /api/annotations/[annotationId]` supports `{ dismissed: true }` soft-undo and content edits.

#### 16. `app/api/qbank/attempts/route.ts` (Create)
*   **Type / Scope**: Next.js App Router API (`GET`, `POST`)
*   **Proposed Changes**: Persists `QuizAttempt` records from Studio QBank and `QuizNode`, and returns per-book weak-spot summaries for the runtime overlay.

#### 17. `lib/lecturer/__tests__/compiler.test.ts` (Create)
*   **Type / Scope**: Vitest Unit & Route Tests (Phase 2 Checkpoint)
*   **Proposed Changes**: Test scope resolution (multi-chapter 10-25p vs. unindexed 12p), `computeScopeHash` stability, `401`/`403` cross-user rejection, >2 `highYieldSuggestions` clamping, singleflight duplicate `compile-section` idempotency, and detour cap = 10.
*   **Phase 2 Checkpoint**: `npm test -- lib/lecturer/__tests__/compiler.test.ts && npm run build`.

---

### Phase 3: Shared Workspace Context, PDF Integration & Split Tab Switcher

#### 18. `components/reader/StudyWorkspaceContext.tsx` (Create)
*   **Type / Scope**: React Context Provider
*   **Proposed Changes**: Lifts `pdfViewerRef`, `currentPage`, `studyScope`, `studyLanguage`, shared `annotations` (hydrated from `/api/annotations`, mapping `ScannedPinItem`), shared `quizAttempts` (hydrated from `/api/qbank/attempts`), `activeRightPanelTab`, `activeLectureSessionId`, and `lecturerViewport` above the Left/Right split.

#### 19. `components/reader/OriginalPdfViewer.tsx` (Modify)
*   **Type / Scope**: React Component (Left Panel PDF Reader)
*   **Proposed Changes**: Extend `OriginalPdfViewerHandle` with `capturePageRegion(pageNum, rectPct)` that renders off-screen via `pdfDoc.getPage(pageNum).render(...)` into a temporary canvas and disposes it immediately (`canvas.width = 0`), plus a lightweight page-level pin badge indicator showing `StudyAnnotation` counts per page.

#### 20. `components/reader/ChapterJumpBanner.tsx` (Create)
*   **Type / Scope**: React Component
*   **Proposed Changes**: Non-blocking banner rendered when the student manually navigates the Left Panel PDF outside the active lecture scope while `syncPdfPages` is OFF, offering one-click session switch without discarding the current session.

#### 21. `components/reader/LivingReader.tsx` (Modify)
*   **Type / Scope**: React Component (Main Split Workspace)
*   **Proposed Changes**:
    *   Wrap the split layout in `StudyWorkspaceContext`.
    *   Add the Right Panel top tab switcher (`Studio` | `AI Lecturer`), gated behind `process.env.NEXT_PUBLIC_ENABLE_AI_LECTURER === "true"` (default `false`). Mount only the active Right Panel view while preserving durable state in `StudyWorkspaceContext`.
    *   Mount `ChapterJumpBanner` and wire Studio's `pinnedVaultItems` / QBank panels to read/write `StudyWorkspaceContext`.
*   **Phase 3 Checkpoint**: `npm run lint && npm run build`.

---

### Phase 4: AI Lecturer Canvas (`@xyflow/react`), Nodes & Verification

#### 22. `package.json` (Modify)
*   **Type / Scope**: Dependency Configuration
*   **Proposed Changes**: Add `"@xyflow/react": "^12.0.0"` (import `@xyflow/react/dist/style.css` inside `components/lecturer/LecturerCanvasShell.tsx`).

#### 23. `hooks/useLecturerSession.ts` (Create)
*   **Type / Scope**: Client Orchestration Hook
*   **Proposed Changes**: Implements `IDLE -> BOOTSTRAPPING -> PLAYING_BEAT <-> DETOUR_LIVE`, consumes NDJSON stream from `/api/lecturer/sessions`, drives `useLessonAudioEngine` (with `AudioBuffer` eviction outside `[N-1..N+2]`), reuses `VoiceSessionProvider` (`useLiveVoice`) with `emit_detour_artifact` tool handling + text fallback + external 15s silence timer + explicit `voice.disconnect()` on Detour exit/tab unmount/visibility hide, triggers `compile-section` for `N+2` and scrubber jumps, debounces `PATCH .../state` (1.5s, flushed on unmount), and handles opt-in `jumpToPage` and high-yield note prompts.

#### 24. `components/lecturer/LecturerCanvasShell.tsx`, `TopicScopeGate.tsx`, & `LecturerControlDock.tsx` (Create)
*   **Type / Scope**: React Components (Right Panel AI Lecturer UI)
*   **Proposed Changes**:
    *   `TopicScopeGate.tsx`: Auto-detected scope confirmation card displaying estimated credit cost (or 1-topic Free Trial badge) before starting.
    *   `LecturerCanvasShell.tsx`: `@xyflow/react` viewport (`onlyRenderVisibleElements`, horizontal rail + stacked detours, automatic viewport tracking via `setCenter`/`fitBounds`, manual pan override + "Jump back to Lecturer" pill, Focus Stage modal overlay for active `HandwrittenBoardSurface`/`QuizNode`, minimap).
    *   `LecturerControlDock.tsx`: Bottom-center dock (Play/Pause, Mic/Interrupt + text detour trigger, Follow toggle, Zoom/Fit, `Sync PDF pages` toggle, `Allow AI notes` toggle, beat scrubber).

#### 25. Explicit React Flow Custom Node Components (Create)
*   `components/lecturer/nodes/ExplanationCardNode.tsx`: KaTeX/Markdown clinical card, weak-spot runtime callout badge, clickable PDF page chip, inline high-yield reminder bar (`Pin note` | `Always allow`), `nodrag nowheel`.
*   `components/lecturer/nodes/WhiteboardNode.tsx`: Embeds `components/board/HandwrittenBoardSurface.tsx` synced to `LessonVoiceSectionTrack.cues`, with "Expand to Focus Stage" button for full-panel student ink drawing.
*   `components/lecturer/nodes/VisualArtifactNode.tsx`: Renders `BoardOp` programmatic charts/diagrams and optional off-screen PDF figure crops.
*   `components/lecturer/nodes/QuizNode.tsx`: Embedded recall checkpoint posting attempts to `POST /api/qbank/attempts` and updating `StudyWorkspaceContext`.
*   `components/lecturer/nodes/NoteNode.tsx`: Canvas-anchored interactive note backed by `/api/annotations` with 1-click undo (`PATCH /api/annotations/[annotationId]`, `{ dismissed: true }`).
*   `components/lecturer/nodes/DetourNode.tsx`: Branch node displaying live voice tool output or text-fallback detour card + whiteboard steps.

#### 26. `hooks/__tests__/useLecturerSession.test.ts` (Create)
*   **Type / Scope**: Vitest Hook Tests (Phase 4 Checkpoint)
*   **Proposed Changes**: Test NDJSON bootstrap hydration, `PLAYING_BEAT <-> DETOUR_LIVE` preserving buffered `N+1`/`N+2` beats, 15s silence auto-close + `voice.disconnect()`, text detour fallback when voice quota is 0, tab-unmount media cleanup, and `dismissed: true` annotation filtering.

### Verification Plan

*   **Compilation/Build**: `npm run build` (zero TypeScript or Next.js App Router errors).
*   **Unit & Integration Tests**: `npm test` (`vitest run`, all new Phase 1/2/4 test suites plus existing suites passing).
*   **Static Analysis & Linting**: `npm run lint` (`eslint`, zero errors).
*   **Manual / E2E CUJ Verification**:
    *   CUJ 1: Multi-chapter PDF -> `AI Lecturer` tab -> NDJSON bootstrap `<8s` target -> Section 0 plays while `N+2` loads in background.
    *   CUJ 2: Mic/Interrupt -> TTS pauses -> `VoiceSessionProvider` emits `DetourNode` via `emit_detour_artifact` -> `voice.disconnect()` on resume/15s silence -> buffered beats resume without recompiling; repeat with `voiceMinutesUsed = 0` to verify text detour fallback.
    *   CUJ 3: Verify high-yield reminder bar when `allowAiAnnotations` is OFF, and rate-limited (max 2/beat), undoable `author: "ai"` page notes when ON.
    *   CUJ 4: Switch `AI Lecturer` <-> `Studio` -> verify Left Panel PDF scroll never resets, audio pauses, notes and quiz attempts appear in both tabs via `StudyWorkspaceContext`, and returning restores viewport/cursor.
    *   Quota Verification: Verify `FREE` user completes 1 unrestricted trial topic (with 0-credit replay) and receives `403` upgrade prompt on a second topic; verify TTS beats deduct only `creditsUsed` and never `voiceMinutesUsed`.

--------------------------------------------------------------------------------

*Drafted with the Elephant-Goldfish Model (EGM)*
