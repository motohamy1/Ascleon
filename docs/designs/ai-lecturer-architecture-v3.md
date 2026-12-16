# Ascleon AI Lecturer v3 — Master Architecture & Execution Blueprint

* **Status:** Approved & In Execution (Phase 1)
* **Date:** 2026-12-16
* **Replaces:** Previous `live-director` monologue & ad-hoc React Flow patching

---

## 1. Root-Cause Autopsy (Why Previous Attempts Failed)

| Failure Observed | Exact Root Cause in Codebase | Architectural Fix (v3) |
| :--- | :--- | :--- |
| **"Only welcome words in Arabic, rest in robotic English"** | 1. `lib/whiteboard/voice.ts` (`synthesizeLessonSectionNarration`) tried OpenAI `gpt-4o-mini-tts` before Gemini TTS, flattening Arabic-English medical speech into robotic English.<br>2. `normalizeNarrationForSpeech` replaced `->`, `>`, `>=` with English phrases (`", leading to "`, `"greater than"`) inside Arabic sentences.<br>3. `formatLanguageDirective` in `lib/lecturer/compiler.ts` was a single weak sentence, causing LLM English drift when reading English PDFs. | **100% Native Gemini Audio Pipeline + Script Ratio Gate:** Bypass OpenAI TTS completely (`lib/lecturer/bilingual-voice.ts`); restrict Lecturer voices to **2 flagship Professor Personas** (`Charon` / Prof. Kareem & `Sulafat` / Prof. Salma) pinned identically across Gemini TTS and Gemini Live; expand symbols in Egyptian Arabic; enforce Arabic script ratio validation + automatic rewrite before TTS. |
| **"Fetches wrong topic / wrong pages"** | `lib/lecturer/scope.ts` allowed `MAX_LECTURER_PAGE_SPAN = 60` and Live mode exposed global `search_book_rag`, pulling pages from unrelated chapters. | **Explicit Scope Preview + Hard Scope Lock:** Clamp `MAX_LECTURER_PAGE_SPAN = 25`, confirm scope before launch, and lock both compilation and live interruption context strictly to `[startPage, endPage]`. |
| **"Voice or visuals fail / whole lecture breaks"** | Live mode relied on `gemini-4-live` remembering to emit tool calls mid-speech (patched by 5 client timers and 950ms `[DIRECTOR_CONTINUE_LECTURE]` nudges in a 1,865-line `useLecturerSession.ts`). V2 called an unaligned `/v1beta/interactions` image endpoint. | **Hybrid Pre-Compiled Beats + `N+2` Preload Buffer + Zero-Crash Fallbacks:** Beats 0 & 1 are 100% compiled and preloaded in the Backstage Lobby before playback starts. Beats `N+2` compile in the background. Any timed-out raster exhibit degrades cleanly to a deterministic Vector/BoardOp diagram. |
| **"AI medical images have corrupted text or anatomical errors"** | Single-pass raster image generation attempts to paint labels inside pixels, causing misspelled medical terms and 20s stalls. | **NotebookLM-Style Layered Visual Pipeline:** Separate structured data visuals (`BoardOp` flowcharts, cycles, charts, KaTeX) and high-DPI PDF figure crops from zero-text `@google/genai` Nano Banana illustrations/comics, overlaid with crisp RTL/BiDi DOM callout pins and speech bubbles. |
| **"3D professor doesn't move with illustration / gestures broken"** | `DoctorRoamer.tsx` hopped between React Flow nodes via generic sine-wave squash/roll with no shared audio clock, no pose state machine, and no live pointer targeting active diagram elements. | **Master Director Clock + Choreographed Camera & Gesture Rig:** One Web Audio clock drives `VirtualCameraRig`, `DoctorStageActor3D` (leap/climb/perch + gesture states + live pointer beam), `ThoughtBubbleWidget`, and whiteboard ink reveals. |

---

## 2. Target User Experience (The Journey)

```text
[1. Scope & Persona Gate]
   Confirm Topic/Pages (Hard Lock) + Choose Prof. Kareem (Charon) or Prof. Salma (Sulafat)
          |
          v
[2. Backstage Preparation Lobby]
   Pre-compile & preload Beat 0 + Beat 1 (audio + cues + exhibits) before curtain opens
          |
          v
[3. Cinematic Spatial Canvas]  <---(Free-Roam override + "Follow Dr. Ascleon" pill)
   Master Director Clock drives Camera Shots, 3D Dr. Ascleon, Thought Bubbles,
   Live Pointer Beam, Whiteboard Ink, PDF Crops, Layered Comics/Illustrations & 3D Lab
          |
          +---> [Socratic Checkpoint every 2-3 Beats] ---> Adaptive Re-explain Beat if stuck
          |
          +---> [Mid-Sentence Interrupt Mic / Text] ---> Pause Clock at exact ms
                                                         Zoom to Doctor -> Gemini Live (Same Voice)
                                                         Spawn DetourWidget -> Resume exact ms
```

---

## 3. Core Architectural Pillars

### Pillar A: Two Curated Professor Voices & True Egyptian Bilingual Speech (`lib/lecturer/bilingual-voice.ts`)
- **Two Voices Only:**
  - `Charon` (**Prof. Kareem**, Male) — Senior Clinical Attending: calm, authoritative, unhurried bedside mentor cadence.
  - `Sulafat` (**Prof. Salma**, Female) — University Medical Professor: warm, articulate, supportive academic mentor cadence.
- **Native Gemini TTS Exclusively:** Calls `callGeminiTtsAudioWithMeta` directly (`strictPin: true` after Beat 0) so voice timbre never changes mid-lecture and OpenAI `gpt-4o-mini-tts` never hijacks Arabic narration.
- **Egyptian-Arabic Code-Switching Contract + Unicode Ratio Gate:**
  - In `mixed` / `ar` modes, all grammar, transitions, intuition, and bedside framing are authored in natural Egyptian Arabic, keeping anatomical, pathological, pharmacological, and lab terms in crisp English.
  - `measureArabicScriptRatio` & `needsBilingualRewrite` catch English drift (`arabicRatio < 0.45`) and trigger a fast rewrite pass before TTS synthesis.
  - `normalizeLecturerNarrationForSpeech` expands symbols (`->`, `>=`, `<=`, `>`, `<`) in Arabic when `language !== "en"`.

### Pillar B: Hard Scope Lock & Adaptive Storyboard Compiler (`lib/lecturer/scope.ts`, `lib/lecturer/compiler.ts`)
- `MAX_LECTURER_PAGE_SPAN = 25` with explicit `clampPageToScope` / `isPageWithinScope` guards.
- RAG context strictly filtered to `[scope.startPage, scope.endPage]` — no cross-chapter leakage.
- Adaptive beat count via `computeAdaptiveBeatCount(pageSpan)` (`3` beats for 1-page stuck concepts; `4–10` beats for multi-page topics).
- Each beat compiles a deterministic `directorTrack` (`DirectorCueKeyframe[]`), optional `thoughtWidget` (floating clinical intuition/trap bubble above Dr. Ascleon), `exhibitKind`, `boardOps`, `explanationCard`, optional `quizSpec`, and max 2 `highYieldSuggestions`.

### Pillar C: NotebookLM-Style Layered Exhibits & Zero-Crash Fallbacks
- Structured diagrams (`BoardOp` DSL + KaTeX + charts) and off-screen `pdf.js` figure crops with SVG callout overlays carry 100% of precise medical typography.
- Illustrative analogies and medical artwork use `@google/genai` zero-text image generation under a unified **Ascleon Clinical Studio** aesthetic with BiDi DOM callouts/speech bubbles layered on top, degrading cleanly to deterministic Vector diagrams if generation exceeds 12s.

### Pillar D: Virtual Cinematographer, 3D Dr. Ascleon Choreography & Live Interruption
- **Master Director Clock (`useDirectorClock`)** advances camera shots (`doctor_closeup`, `thought_idea`, `board_focus`, `exhibit_spotlight`, `checkpoint_stage`, `journey_overview`), Dr. Ascleon's perch/climb/gesture poses + live pointer beam, and whiteboard stroke reveals from parsed WAV durations.
- **Backstage Prep Lobby (`usePreloadQueue`)** gates curtain opening on Beat 0 + Beat 1 readiness and slides an `N+2` background compilation buffer.
- **Live Interruption Bridge (`useLiveDetourBridge`)** pauses the clock at the exact millisecond, focuses the camera on Dr. Ascleon, connects Gemini Live with the **same pinned professor voice** and locked scope, emits a `DetourWidget`, and resumes seamlessly (with text fallback if mic/WS is unavailable).

---

## 4. Phased Implementation Plan

1. **Phase 1 (Foundation — Current):** Master Blueprint, Hard Scope Lock (`maxSpan = 25`), 2-Professor Native Gemini Bilingual Voice Pipeline + Script Gate, Storyboard & `DirectorCueKeyframe` compiler, and full unit/typecheck verification.
2. **Phase 2 (Lobby, Director Clock & Cinematic Camera Stage):** `BackstagePrepLobby`, `usePreloadQueue` (`Beat 0 + 1` gate + `N+2` buffer), `useDirectorClock`, non-overlapping `SpatialStageLayout`, `VirtualCameraRig` + Free-Roam pill, Live Whiteboard & `ThoughtBubbleWidget`.
3. **Phase 3 (3D Dr. Ascleon Choreography & Layered Exhibits):** Upgraded `DoctorStageActor3D` (leap/climb/perch + gesture states + Live Pointer Beam) + NotebookLM-style layered illustrations/comics, PDF figure SVG pin overlays, clinical charts, and verified `LabScene3D` integration.
4. **Phase 4 (Socratic Checkpoints & Live Interruption Bridge):** Adaptive re-explanation beats on checkpoint struggle + seamless same-voice Gemini Live interruption & `DetourWidget` + full `StudyWorkspaceContext` PDF sync, notes, and quiz persistence.
