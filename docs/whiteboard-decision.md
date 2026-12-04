# Whiteboard decision: what to build after seeing Solvely + PhysioTalk

Date: 2026-12-03. Inputs: live use of Solvely's AI Whiteboard Tutor (`/ai-tutor`), live use of PhysioTalk's public 3D/whiteboard demo (`physiotalk.app/3d`), and our own pipeline (`lib/whiteboard/*`, `components/whiteboard/*`, `components/board/*`).

---

## 1. What PhysioTalk actually does (observed)

Public demo, 3 steps, 37 s, narrated:

| Step | Duration | Content |
|---|---|---|
| 1 | **12.6 s** | **One op: a title.** `Spinal Testing: Upper Extremities` in a handwriting face, with a wobbly underline stroke. Nothing else on the paper. |
| 2 | 9.3 s | Zero ops. One 3D scene (`anatomy`, elbow) + narration. |
| 3 | 15.2 s | Zero ops. Same scene, different camera/pose + narration. |

That's the whole board. One idea per step.

Format (`/see-3d/physio.json`):

```json
{ "v":1, "id":"physio", "lang":"en", "depth":"deep", "voice":"Sulafat",
  "source":{ "variant":"board3d-en-deep-sulafat-t1-lab", "unit":"p:11", "promptVersion":1 },
  "steps":[ { "say":"…", "show":"…", "ops":[{"t":"title","id":"e1","text":"…"}],
              "scene":{"cam":"…","els":[…]}, "durationMs":12570 } ] }
```

Player chrome: step timeline with markers, 1×/speed, captions toggle, PNG / PDF / **Share as video**, Fit / Large / Full width / Full screen, resume positions, keyboard shortcuts, Guided / Explore / Challenge modes. Narration is pre-rendered TTS (`Sulafat` = Google Cloud voice) cached with a 6 h signed URL TTL.

Renderer (from `docs/physiotalk-reverse-engineering.md` §8a): `layoutBoard(ops)` → primitives in a fixed **1000×625** space; text lives in DOM with a `clip-path: inset()` wipe, strokes are drawn on one canvas, KaTeX for formulas; "hand-drawn" wobble comes from a **seeded PRNG** (FNV-1a of `${id}:${type}`), so it is identical on every repaint, resize and export; fonts `Kalam` / `Playpen Sans Arabic` are awaited via `document.fonts.load()` before any measurement.

**No pen or hand is drawn in the demo.** The writing appears; nothing performs it.

---

## 2. What Solvely does (observed)

Live session, not a render job: `POST /tutor/api/sessions` → `session_id`, materials attached with `source_visible: true`, `/home/whiteboard-tutor/{id}`. Voice or text interrupt mid-lesson, checkpoint questions, "start from basics / slow down / use a story", lesson saved to history and **exportable as PDF**, 10 free minutes per day.

The board is the surface of a conversation, so it can be corrected live. That's its advantage — and its cost: every minute burns inference.

---

## 3. What we do (observed in our code)

- Text is **never written**: `lib/whiteboard/sketch.ts:72` forbids letters in the drawing; `HandwrittenText.tsx` renders titles/labels as HTML in Caveat and reveals them with `clipPath: inset(...)`.
- A **pencil is drawn** (`PenHand.tsx`) and its tip follows `baseX + spanW * p` plus a `sin(p·10π)·8` wobble — a sine wave that has nothing to do with the glyphs.
- Diagrams come either from an LLM SVG scribe (`sketch.ts`) or from generating a PNG and **tracing its pixels** (`vectorize.ts`: downsample 600 px → Zhang-Suen thinning → polyline walk → RDP ε 2.2 → Bézier), with strokes sorted **by length, then y/x bucket** (`:563`).
- Density is high: title + labels + figure + camera rig per beat; timing is fixed per beat.

So we have the two worst properties combined: the writing is faked *and* visibly faked (a pen that doesn't touch the letters), the drawing is post-rationalised (a tracer that doesn't know what it is drawing), and the step shows more than the narration can carry.

---

## 4. Why theirs feels better

1. **Restraint.** 12.6 s for one line of text. One idea per step; the voice teaches, the board punctuates. We fill the paper.
2. **Deterministic layout.** The AI emits a handful of typed ops; a pure function computes every coordinate. The visual exists whether or not animation runs — a dropped token cannot leave a half-drawn board.
3. **Seeded jitter.** Same wobble on every render, resize and export. Ours re-derives geometry per generation, so nothing is stable or reproducible.
4. **Audio-first timeline.** `durationMs` comes from the rendered MP3; reveals are a function of elapsed audio. Ours stretches content onto fixed durations.
5. **No performer.** A pen that sweeps a sine wave over clipped text is worse than no pen at all. PhysioTalk lets the stroke appear; the eye accepts it.

---

## 5. Decision

**Rebuild the whiteboard as a deterministic ops-DSL player (PhysioTalk's model), and keep our own visual identity. Do not chase live generation for the board, and do not keep the raster→vector pipeline.**

Rationale:
- It is the only one of the three approaches that is proven on **Egyptian medical content, in Arabic and English** — the exact segment we sell to.
- Cheap and fast: one schema-constrained LLM call per lesson (structure only) + cached TTS; playback is instant, exportable to PNG/PDF, resumable.
- It removes our two credibility failures (fake pen, traced diagrams) at the source rather than patching them.
- Solvely's live-tutor UX is worth having, but only **after** the board is credible: a live tutor that writes badly is still bad.

Keep from our stack: RAG grounding, trilingual voice for Q&A, Morph/sims as *separate* scene types, and the existing `KnowledgeNode`/`BookSegment` content.

---

## 6. Build plan

### Phase 1 — the board engine (week 1–2)
1. **Ops DSL** (`lib/board/ops.ts`): `title | write | bullets | term | flow | compare | cycle | timeline | figure | pointer | formula | clear`. Zod-validated. One schema, no free-form SVG.
2. **Pure layout** (`layoutBoard(ops, {rtl, figures}) → Primitive[]`) in a fixed 1000×625 space with our margins. Primitives carry `{k, page, step, seq, weight}`.
3. **Painter**: one canvas for strokes + KaTeX for formulas + DOM text with `clip-path` wipe, `document.fonts.load()` gate, measured with `scaleX()` fitting.
4. **Seeded sketch**: FNV-1a(`${id}:${type}`) → mulberry32 → perpendicular offset with sine envelope. Delete `PenHand` from the render path; the ink appears, nothing performs it.
5. **Reveal function** `revealAt(layout, step, fraction)` driven by audio elapsed time.

### Phase 2 — the content pipeline (week 3)
6. `POST /api/whiteboard/script` → schema-constrained call (Gemini) returning `steps[{say, ops, durationMs}]`; **one idea per step**, hard cap ~3 ops.
7. TTS per step (existing voice config), store MP3 + duration; cache key `(bookId, unit, lang, voice, promptVersion)`.
8. Delete the raster vectorizer from the hot path. Keep `vectorize.ts` only as an offline tool, not as lesson generation.

### Phase 3 — the player (week 4)
9. Step timeline, speed, captions, PNG/PDF export via the same primitives (WYSIWYG by construction), resume position, keyboard shortcuts.
10. Arabic/RTL: `Playpen Sans Arabic`, `dir` per primitive, mirrored flow/cycle diagrams.

### Phase 4 — the tutor layer (after)
11. Pause → ask by voice/text → tutor answers **in chat**, optionally appends one new op (`write`, `circle`, `arrow`) to the current step. Never re-render the whole board.
12. Checkpoint question per 2–3 steps.

---

## 7. Acceptance test

Take one real physiology page from an Ascleon book, generate the lesson, and put it next to the PhysioTalk demo at the same size:

- pause at 3 s and ask a medical student "was this written by a person?" — must be yes;
- scrub to any point: every element on the board must be explainable by the current sentence;
- export PNG and PDF and diff them against the player frame — must match;
- reload three times: the wobble must be pixel-identical;
- measure: lesson ready-to-play < 60 s, < 1 s seek, Arabic step renders correctly in RTL.

If those five pass, the board is at parity and we can spend the next sprint on the tutor layer.
