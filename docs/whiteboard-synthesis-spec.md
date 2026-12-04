# Ascleon Board: synthesis spec (PhysioTalk × Knowunity × Solvely)

Date: 2026-12-03. Supersedes §5–7 of `docs/whiteboard-decision.md`.
Inputs: live PhysioTalk demo (`/3d`, plus `docs/physiotalk-reverse-engineering.md`), Knowunity's own whiteboard documentation (help centre, 2026-12-02 update), Solvely's `/ai-tutor` session model, and our current pipeline.

---

## 1. Critique: what each one is actually good at, and where it breaks

### PhysioTalk — the credible board
`[observed]` 3 steps / 37 s: step 1 is **12.6 s for one title**, steps 2–3 carry **zero ops** and only a 3D scene. Ops → pure `layoutBoard()` in a fixed 1000×625 space; seeded PRNG jitter (`FNV-1a(id:type) → mulberry32`); fonts awaited before measurement; `durationMs` taken from the rendered MP3; PNG/PDF/video export reuses the same primitives.

**Wins:** credibility (nothing performs the writing), determinism (identical on every repaint), export fidelity by construction, cheap playback, real Arabic typography, clinical 3D.
**Breaks:** it is **deaf**. You cannot interrupt, revise, or ask a question mid-step — `ask` is a separate chat. No user ink, no pan/zoom, one fixed page, and pacing is slow (12.6 s for a title is a lecture, not a lesson). Re-explaining means regenerating.

### Knowunity — the responsive canvas
`[observed in their help docs]` Live board: Knowie speaks while drawing; ask by text, photo, voice (hold or hands-free, auto-send at 60 s) or the scan camera; **pause/mute independent of drawing**; **pan/zoom with a "Follow" chip**; **the student can draw on the board**; follow-up on the same board; boards saved with Today / This week / Earlier + search; PDF export; lesson rating; entry points everywhere ("Easier with a drawing? → Draw it", swipe-to-Whiteboard in the scan camera); RTL supported; boards can belong to a study plan.

**Wins:** agency. The board is a place you can move around in and write on, and the AI can be interrupted, muted, or followed. Persistence + search + export are treated as table stakes.
**Breaks:** live-everything means non-reproducible output, per-token cost, and layout quality that depends on a stream. No provenance (nothing says which page of your material this came from). The free tier is punitive — **one whiteboard question every 5 days**, and follow-ups count. Generic school subjects, no clinical scenes.

### Solvely — the session model
`[observed]` `POST /tutor/api/sessions` → materials attached with `source_visible`; voice/text interrupt; checkpoints; "start from basics / slow down / use a story"; lesson saved and exportable; 10 free minutes per day.

**Wins:** the session is a real unit of learning — pause, ask, adjust, checkpoint. `source_visible` is a good idea: the student can see which page is being taught.
**Breaks:** per-minute inference; the board drifts and cannot be replayed; export is a screenshot of a moment; no structure the student can revisit.

### Ascleon today
`[observed in code]` Text is never written (`sketch.ts:72` forbids glyphs; `HandwrittenText.tsx` clip-reveals a Caveat `<div>`), a pencil sweeps `sin(p·10π)` beside it, diagrams come from a traced PNG (`vectorize.ts`, strokes sorted by length), beats are dense, and nothing is interruptible, savable-as-a-board, or exportable.

**Diagnosis:** we took the fake of a whiteboard and skipped the board.

---

## 2. The thesis

The three are not three renderers. They are three *policies* over the same object — a board that accumulates ops:

| | committed ahead | live |
|---|---|---|
| **PhysioTalk** | everything | nothing |
| **Solvely** | nothing | everything |
| **Knowunity** | nothing | everything (streamed) |
| **Ascleon** | **the lesson** | **the interruption** |

Nobody ships **a live tutor whose interruptions are replayable**. That is the wedge: deterministic base steps + committed live steps, one op vocabulary, one renderer, one export path.

> **Positioning:** the board that listens — and still plays back exactly the same tomorrow.

---

## 3. Architecture

### 3.1 One object: `BoardLesson`

```ts
type Op =
  | { t:"title";    text:string }
  | { t:"write";    text:string;  tone?:InkTone }
  | { t:"bullets";  items:string[] }
  | { t:"term";     term:string; def:string }
  | { t:"compare";  left:{h:string;rows:string[]}; right:{h:string;rows:string[]} }
  | { t:"flow";     nodes:string[]; dir?: "h"|"v" }
  | { t:"cycle";    nodes:string[] }
  | { t:"timeline"; items:{label:string;note?:string}[] }
  | { t:"table";    head:string[]; rows:string[][] }
  | { t:"formula";  tex:string }
  | { t:"figure";   src:string; caption?:string }       // our snip / diagram
  | { t:"scene";    kind:"morph"|"sim"|"lab3d"; id:string }
  | { t:"pointer";   to:string; label?:string }
  | { t:"circle";    target:string; tone?:InkTone }
  | { t:"underline"; target:string; tone?:InkTone }
  | { t:"arrow";     from:string; to:string; label?:string }
  | { t:"highlight"; target:string; tone?:InkTone }
  | { t:"checkpoint"; qbankId:string }
  | { t:"erase";     target:string }
  | { t:"clear" };

type Step = {
  id: string;
  say: string;            // one narration sentence (one TTS clip)
  show?: string;          // caption line
  ops: Op[];              // hard cap 3 for base steps
  audioUrl: string;
  durationMs: number;     // measured from the rendered clip
  origin: "base" | "live";
  provenance?: { page:number; rect?:[number,number,number,number] };  // per-op when it differs
  ask?: string;           // the student's question, for live steps
};

type BoardLesson = {
  id: string; bookId: string;
  scope: { type:"selection"|"page"|"range"|"topic"; from:number; to:number };
  lang: "en"|"ar-eg"|"mix"; voice: string;
  version: number; promptVersion: number;
  steps: Step[];
  ink: Stroke[];                       // student's own layer, persisted
  camera?: { page:number; x:number; y:number; zoom:number };  // last view, per user
};
```

Every op carries an optional `provenance`; where absent it inherits the step's. That single field is what none of the three do properly, and it is the whole reason a medical student trusts the board.

### 3.2 Renderer: one pure function, two surfaces

```
ops ──layoutBoard()──▶ Primitive[] ──paint()──▶ { canvas strokes, DOM text, KaTeX, media }
                                          └─▶ export() (same primitives, offscreen)
```

- **Space:** one page is 1000×625. A lesson owns a **page set**; pages are laid out in a column with fixed gutters. The camera is a viewport over the page set, so pan/zoom (Knowunity) and fixed paper (PhysioTalk) are the same feature.
- **Text:** single-stroke handwriting outlines (Latin) animated at constant pen speed — the pen *is* the glyph, never a decoration. Arabic: shaped handwriting face revealed per word, **no pen**. Rule: **if no ink is being laid down, no pen is drawn.**
- **Strokes:** seeded jitter from `hash(op.id + primitive index)`, so a lesson is pixel-identical across reload, resize and export.
- **Layout:** measured in hidden DOM with `scaleX()` fitting, fonts awaited via `document.fonts.load()`; formulas as KaTeX with fit-to-box.
- **Reveal:** `revealAt(lesson, t)` maps elapsed audio time to a prefix of the primitive list. Content exists before the animation; a dropped frame cannot lose a line.

### 3.3 Timing: sentence-clip scheduling

Each step = one narration sentence = one TTS clip with a measured `durationMs`. Ops inside the step get `at` offsets derived from the sentence's phrase boundaries (estimated by character position, then clamped to 15–85 % of the clip). This gives speak-while-writing **without** a forced aligner and without a global timeline to re-flow when a clip changes.

### 3.4 The live layer (the part that beats all three)

```
student interrupts (voice or text)
  → pause audio at t
  → POST /api/board/ask { lessonId, stepId, t, question, boardState }
  → small/fast model returns ops (schema-constrained, ≤3 ops, same vocabulary)
  → ops stream in and are written on the board (first ink ≤ 800 ms)
  → TTS the answer, play
  → ops appended as a Step{origin:"live"}; lesson.version++
  → resume base timeline at the next base step (or continue if the student keeps asking)
```

`boardState` is a compact list of visible primitives (`{id,type,text}`), not pixels and not the whole lesson. Cheap, deterministic, and it keeps the model from re-drawing what is already there.

Consequences:
- Interrupting costs **one small call**, not a per-minute session.
- The interruption is **part of the lesson** — replayable, exportable, searchable, revisitable.
- No drift: base steps are frozen; live steps are additive and labelled.

This is Solvely's responsiveness with PhysioTalk's determinism, and Knowunity's saved-board model without its cost structure.

### 3.5 Generation pipeline (base lesson)

```
scope (book page/range/selection)
  → RAG retrieve (BookSegment) + KnowledgeNode context
  → one schema-constrained call:
      steps[] where each step has {say, ops≤3, provenance}
  → validate ops against layout constraints (does it fit? is the target unique?)
  → repair pass for failures (re-layout, never re-prompt blindly)
  → TTS per step (voice per language) → durationMs
  → cache by (bookId, scope, lang, voice, promptVersion)
```

Hard rules in the prompt: **one idea per step**, ≤3 ops, ≤18 words of board text per step, every factual op carries a page reference, never invent numbers (formulas come as TeX, values computed by us).

### 3.6 Checkpoints

`{t:"checkpoint", qbankId}` pauses the timeline and shows one MCQ scoped to the current concept (QBank item auto-selected by KnowledgeNode). Wrong → the board inserts a corrective live step (a second, simpler op set) and one more question. Right → continue. These results feed `StudyProgress`, which is what makes the board part of the study loop rather than a toy.

---

## 4. Interaction spec (the union, plus the gaps)

| Capability | PhysioTalk | Knowunity | Solvely | **Ascleon** |
|---|---|---|---|---|
| Deterministic, replayable board | ✅ | ✖ | ✖ | ✅ |
| Interrupt by voice/text | ✖ | ✅ | ✅ | ✅ (committed) |
| Pause / mute independently of drawing | — | ✅ | ✅ | ✅ |
| Pan / zoom + Follow | ✖ | ✅ | ✖ | ✅ |
| Student ink layer | ✖ (PDF only) | ✅ | ✖ | ✅ (persisted, per lesson) |
| Saved boards + search | ✖ | ✅ | partial | ✅ |
| PDF / PNG export | ✅ | ✅ | ✅ | ✅ |
| Provenance per element | ✖ | ✖ | `source_visible` | ✅ per op, clickable → reader |
| Source-scoped (this page / this selection) | ✖ | ✖ | ✅ | ✅ |
| Checkpoints → QBank | ✖ | ✖ | ✅ (generic) | ✅ (our QBank, concept-scoped) |
| Clinical scenes (3D / sim / Morph) | ✅ | ✖ | flags only | ✅ |
| Arabic + Egyptian + mixed | ✅ AR/EN | ✅ RTL | ✖ | ✅ |
| Photo/scan → board | ✖ | ✅ | ✅ | ✅ via Smart Snip |
| Entry from any surface | ✖ | ✅ | partial | ✅ (below) |

**Entry points to ship:** reader selection ("Draw it" / "ارسمها"), QBank wrong answer ("Explain on board"), library chapter ("Board this chapter"), Morph artifact ("Play as lesson"), voice ("take it to the board"), photo snip, and a home card.

---

## 5. Visual and typographic rules

- Paper 1000×625, margin 26, gutter 132, figure room 300 — but the camera decides what you see; never scale text below 0.55.
- Ink palette: `#18181B` structure, `#2563EB` normal/flow, `#DC2626` pathology/error, one highlight tone per board (mint/sand/sky), never more than three colours on a page.
- Max 18 words of board text per step; title ≤ 6 words. If it does not fit, it is two steps.
- Handwriting: single-stroke for Latin; shaped face for Arabic; **never** a pen on a clip wipe.
- Motion budget: one easing curve, 120–250 ms per primitive entry, no parallax, no camera moves longer than 600 ms.
- Dark mode: paper becomes `--card`, ink `--foreground`, accents keep hue.

---

## 6. Budgets

| Metric | Target |
|---|---|
| Base lesson ready (20 steps) | ≤ 60 s |
| First ink after play | ≤ 300 ms |
| Seek accuracy | < 1 s |
| Live insert, first op | ≤ 800 ms |
| Live insert, spoken answer starts | ≤ 2.5 s |
| Ops per base step | ≤ 3 |
| Board text per step | ≤ 18 words |
| Export vs player | pixel-identical |

## 7. Phases

| Phase | Work | Done when |
|---|---|---|
| **1. Engine** (2 w) | `ops.ts`, `layoutBoard`, seeded painter, single-stroke text, camera, `revealAt` | one page renders identically on 3 reloads and exports pixel-identical |
| **2. Content** (1 w) | `/api/board/script`, validation + repair, TTS per step, cache | a real physiology page becomes a 12–20 step lesson in < 60 s |
| **3. Player** (1 w) | timeline, speed, captions, pan/zoom + Follow, PNG/PDF, resume, search | a student can navigate and export without touching the model |
| **4. Live layer** (2 w) | `/api/board/ask`, op streaming, commit, TTS answer, board state | interrupt mid-step, get ink in < 800 ms, replay the whole lesson |
| **5. Ink + checkpoints** (1 w) | student layer (pen/highlighter/eraser, undo), QBank checkpoint, repair step | wrong answer produces a corrective board, not a text wall |

## 8. What we deliberately do not copy

- Knowunity's **one question per 5 days** — punitive, and it taxes the exact behaviour we want (interrupting).
- Solvely's **fake precision** and randomised scores.
- PhysioTalk's **12.6 s for a single title** — slow is not the same as calm.
- Auto-playing video with no seek, no pause, no transcript.

## 9. Acceptance test (the "beat all three" test)

Give the same page to all four products and a medical student, then:

1. Was this written by a person? → must be yes at any pause point.
2. Can I stop it and ask "why?" at second 3? → yes, ink within a second.
3. Does the answer survive a reload tomorrow? → yes, with the question visible.
4. Does every element say which page it came from? → yes, clickable.
5. Can I draw on it, keep it, and export it? → yes, pixel-identical.
6. Does it teach me, not just show me? → at least one checkpoint per 3 steps, wrong answers repaired.

If all six pass, the board is ahead on every axis that any of the three optimises for, and no competitor can match the combination without rebuilding their renderer.
