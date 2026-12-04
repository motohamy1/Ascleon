# Solvely.ai reverse engineering: the acquisition machine behind the study tools

Investigation date: 2026-12-03. Target: `https://solvely.ai` (public web, no account created).

Evidence base: production HTML, `robots.txt`, `sitemap.xml`, the Nuxt build manifest and all 528 lazy JS chunks referenced by the app entry (≈10.5 MB), the landing bundle, live CDP observation of the public AI Detector, and unauthenticated probes of the API hosts. Every claim below is `[observed]` unless marked `[inferred]`. No authenticated endpoint was called and no account was created, so the logged-in solver contract remains unverified (see §12).

---

## 1. Headline

**Solvely is not an AI company with a marketing site. It is an acquisition and conversion machine with an AI layer bolted on top — and the AI layer is thinner than the marketing implies.**

Three findings matter most for Ascleon:

1. **Their moat is SEO + paywall plumbing, not models.** 1,167 indexable URLs from 293 unique pages across 21 locales, fed by 127 blog posts that are almost entirely "is X detector accurate / X alternatives" comparison content. The AI itself is a cross-check of frontier APIs (GPT-5 / Claude / Gemini class) plus a Gemini Flash sentence classifier.
2. **The free "AI Detector" that pulls in most of that traffic does not call any detection service.** `[observed]` The score is produced client-side and tagged `source: random_no_api`; the "cross-check" rows (Turnitin 79 %, ZeroGPT 80 %, GPTZero, Originality.ai, Grammarly) appear with zero network requests. `[inferred]` They are synthesised from the same local number.
3. **They are building Ascleon's roadmap.** Feature flags already in the shipped bundle: `isTutorOn`, `isWebAgent`, `isADKAgent`, `isWebAnnotation`, `isWebIllustrativeImage`, `isWebSolveAnimatedIllustrationOn`, `isWebSolveInteractiveSimulationOn`, `isParallelSolve`. Their About page describes an embedding-clustered "implicit knowledge graph" — the same idea as Ascleon's `KnowledgeNode`.

The gap Ascleon should exploit is not features. It is **Arabic-first depth + local payment + medical vertical**, in a product that is currently 21 locales wide and zero Arabic deep.

---

## 2. Business model

| Item | Value `[observed]` |
|---|---|
| Paid plan | One plan: **Solvely Unlimited / Pro** |
| Weekly | $3.99 first week, then **$8.99/week** ($0.57/day) — the default, marked "Most Popular" |
| Monthly | **$12.99/month** ($0.43/day) |
| Yearly | **$67.99/year** ($0.18/day), badge "SAVE 56%" |
| Free tier | "Starter — 2 solves", limited solutions |
| Purchase before signup | Yes — `/pricing/guest-prepare`, `/pricing/guest-checkout`, `/pricing/guest-status` |
| Mobile | App Store 4.8 / 39K ratings (their claim); Adjust attribution links |
| Affiliate | Rewardful (`r.wdfl.co`, `solvely.go.link`) |
| B2B signal | `/pricing/detector-commercial/admission` — a separate commercial/institutional track for the detector |

Pricing mechanics worth noting: the weekly plan is preselected, the yearly plan is expressed as a discount against the weekly, and the free tier is a **count** ("2 solves"), not a feature set — so the wall arrives on the second action, while the user is mid-task.

Marketing numbers are inconsistent across their own pages: landing says "Trusted by 10M+ students", the detector says "24M+ users … 39K+ checking right now", the extension page says "100M problems solved", pricing says "up to 95 % accurate", the detector says "98.7 % accuracy". Treat all as ad copy, not telemetry.

---

## 3. Product surface

Nav: Study · Exam Prep & Courses · Upload & Create · SAT/ACT/AP Prep · AI Writing Tools · AI Live Notes · Mini Games.

| Product | What it does | Public evidence |
|---|---|---|
| **Solver** | Photo/text homework solve, step-by-step, multi-model cross-check, follow-up chat | `/homework-help`, `/solver/{photomath,equation-solver,word-problem-solver,ai-statistics-solver}` |
| **AI Study** | Upload docx / pdf / pptx / mp3 / URL → study guide, flashcards, quiz | `/quiz/home`, `flashcards-api` `/v8/decks`, `/v7/decks/list`, `/v2/decks/title` |
| **AI Live Notes** | Record lecture → transcript → notes → study set | `/ai-note-taker`, `transcri*` strings in bundles |
| **Exam Predictor** | Upload course material → predicted topics + mock exams | `/ai-exam-predictor`, `/v3/exam-predictions/{course,school}/search` |
| **Writing suite** | AI detector, humanizer, paraphraser, plagiarism, grammar, 7 citation styles, word/sentence counters | `/ai-detector`, `/ai-humanizer`, `/plagiarism-checker`, `/citation/*` |
| **Test prep hubs** | 39 AP pages (score calculators, FRQ practice, study guides, formula sheets), 5 SAT pages | `/ap/*`, `/sat/*` |
| **Calculators** | 23 calculators as SEO entry points | `/calculator/*` |
| **Chrome extension** | Screenshot any question on Canvas/Blackboard/Moodle/Classroom → solve in place | `/extension`, `api-plugin.justsolvely.com` |
| **Mini Games** | Retention/engagement surface | nav item, bundle only |

The SEO architecture is deliberate: **tool page → no-signup try → paywall**, and every tool page has a topic-matched FAQ block (the detector page ships 12 FAQ questions, each a separate long-tail query).

---

## 4. Technical architecture

### 4.1 Two front-ends on one domain

| Surface | Stack `[observed]` |
|---|---|
| Marketing landing (`/web-static-landing/*`) | Vue 3 + Vite SPA, route-level chunks (`LandingNewAIORoot`, `MobileTemplate`, …), axios, vue-i18n |
| Product app (everything else) | **Nuxt 3** SSR, assets under `/solvely-web-pages-assets/`, buildId `d15bd3e2-…`, 128 prerendered pages (all blog), `dir="ltr"`, 21 locales |

Client libraries: Element Plus, Pinia, Quill (editor), KaTeX + MathJax (math), Mux (video), Intercom/Crisp (support), PostHog, GA4 (`G-7QW6YNRL1Z`), GTM (`GTM-M67P82CP`), Microsoft Clarity, Sentry, Meta Pixel (`25884765211208295`), Bing Ads (`bat.bing.com`), Adjust, Rewardful.

### 4.2 Delivery

- `solvely.ai` → nginx origin behind **CloudFront**; static HTML served straight from **S3** (an S3 error leaked the key prefix `solvely_ai/sitemap-0.xml`).
- `img.justsolvely.com` → S3 + CloudFront image pipeline (`/waio/edit-image/<yyyy>/<mm>/<dd>/<uuid>.png`), AES256 at rest.
- `static.justsolvely.com` → shared static assets.

### 4.3 API hosts

| Host | Role | Auth model |
|---|---|---|
| `api-web.solvely.ai` | Main product API | `403 {"message":"Invalid token.","reason":"WEB_JWT_MISSING"}`; CORS allows `https://solvely.ai` with credentials; custom trace headers `x-solvely-trace-id` etc. |
| `flashcards-api.solvely.ai` | Decks / cards / study sets | Bearer; **NestJS-shaped errors** (`path`, `method`, `statusCode`, `error:"UnauthorizedException"`) → Node/Nest backend |
| `api-plugin.justsolvely.com` | Chrome extension backend | separate |
| `api-web.solvely.ai/experiments/browser-payload` | Server-driven A/B experiments SDK | public |

The web client attaches `Solvely-Platform: web` and `Solvely-Timezone`, and exchanges a **Firebase ID token** for a JWT cached in `localStorage.solvelyWebT` (with exponential-backoff retry around token minting).

### 4.4 Auth

Firebase project `solvely-a3b82` (authDomain `solvely-a3b82.firebaseapp.com`). Methods observed in the bundle: Google, Apple, Facebook, email link, email+password, phone. There is also **QR-code login**: the web shows a QR, the mobile app (Me → scan) authenticates the browser session — a cheap way to move mobile users onto web without re-entering credentials.

### 4.5 Payments

- **Adyen** is the primary processor: `adyen_return`, `/payments/adyen/card`, `/payments/adyen/return` handling in the SSR head, with a referrer-policy scrub on return.
- Stripe JS is also present `[inferred]` legacy or secondary path.
- Gating endpoints: `/pricing/checkout`, `/pricing/checkout-aio`, `/pricing/guest-prepare`, `/pricing/guest-checkout`, `/pricing/guest-status`, `/pricing/detector-commercial/admission`, `/auth/email/paywall-view`.

### 4.6 Uploads

`/v1/upload/batch-presigned-url` + `/uploadurl/file` → direct-to-storage presigned upload, so large PDFs/audio never transit the app tier.

---

## 5. The growth engine (the actual product)

### 5.1 Programmatic SEO

| Segment | Unique pages | × locales |
|---|---|---|
| Blog posts | 127 | en only |
| Calculators | 23 | up to 21 |
| Citation generators | 7 styles | 21 |
| Subject solver LPs (`-ai-solver`, `-homework-helper`) | 27 | 4 |
| AP hub | 39 | 2 |
| SAT hub | 5 | 2 |
| Tool pages (detector, humanizer, paraphrases, quiz/flashcard/study-guide makers) | 17 | 21 |
| **Total sitemap URLs** | **293 unique paths → 1,167 URLs** | |

Locales: en, es, de, it, pt, ko, ms, tr, fr, nl, pl, da, ro, el, sv, nb, fi, ja, id, th, vi. **No Arabic, no RTL** (`dir="ltr"` globally). `[observed]`

Blog titles are the tell: `is-turnitin-ai-detector-accurate`, `gptzero-vs-zerogpt`, `quillbot-alternatives`, `do-med-schools-use-ai-detectors`, `how-to-avoid-ai-detection-as-a-student`. That is not education content — it is **fear-driven, high-intent search capture**, each post funnelling to the free detector and then to Pro.

### 5.2 The free-tool funnel

Detector flow observed live:

1. Paste text → "Check for AI" → 9 s spinner.
2. Result: "84 % AI possibility", plus a cross-check panel: Turnitin 79 %, ZeroGPT 80 %, GPTZero, Originality.ai, Grammarly — all "High AI".
3. "4 more detectors available · **Unlock full results**", then a modal: "Don't Turn This In Yet" with a red **"Review & remove AI"** CTA.
4. Analytics fires `Web_humanize_checkai_success` with `source=random_no_api`, `detector_display_mode=random`, `display_score=84`.

The bundle confirms the mechanism: a local heuristic path (`stock phrases`, `template openers`, `too symmetrical`, `monotonous rhythm`, `formulaic transitions` …), a `sample-mock` fixed-result generator, and a real server engine (`prompt-detector-gemini-3-flash-preview`) that only signed-in users reach. `[observed]` The competitor brand rows are rendered from local data. `[inferred]` They are decorative.

This is effective and it is the single most instructive thing on the site — and the single thing Ascleon must not copy (see §10).

### 5.3 Distribution

Chrome extension ("Add to Chrome" in every header, 4.6 web-store rating claimed) targets the exact place students already are: Canvas, Blackboard, Moodle, Google Classroom. Mobile apps + QR handoff + Adjust deep links (`solvely.go.link/dHvKz?adj_campaign=pricing…`) close the loop between ad → store → app.

---

## 6. AI stack

- **Marketing claim:** every problem is cross-checked by "multiple top-tier models (like GPT-5 Pro, Claude Max, Gemini Pro)"; conflicting results are flagged. `[claimed]`
- **Code reality:** model identifiers `GPT-5`, `gemini-3-flash-preview`, `deepseek`, `qwen` appear in bundles; there is a `DeepseekAnswer` branch flag and a "Fast" mode selector (`selectMode: 'Fast'`). `[observed]`
- **Detector:** sentence-level heat-map v2, aggregation `AI_LIKE_CHARACTER_COVERAGE`, model label `prompt-detector-gemini-3-flash-preview`, fallback `prompt_legacy_fallback`. `[observed]`
- **Humanizer:** staged pipeline `analyzing → rewriting → optimizing → validating`, tone presets `academic | formal | neutral | natural`, and a **source-AI selector** (ChatGPT / Gemini / Claude / Copilot / DeepSeek) so the rewrite targets whatever detector flagged it. `[observed]`
- **Tutor:** `/tutor/api/sessions`; About page claims a context-aware tutor that tracks course progress and conversation history.

The model layer is rented. There is no evidence of fine-tuned or proprietary models anywhere in the client or the public API surface.

---

## 7. Where Solvely is heading (roadmap leaks from shipped flags)

```
isTutorOn, isWebAgent, isADKAgent, isParallelSolve, isNewAnswerUI,
isWebAnnotation, isWebIllustrativeImage,
isWebSolveAnimatedIllustrationOn, isWebSolveInteractiveSimulationOn,
isWebSolveChemistryPicOn, isDeepseekAnswer, isAILanguage
```

(`ADK` = Google Agent Development Kit.) Plus the About page's three stated research bets:

1. **Implicit knowledge graph** — bottom-up concept tree built from embedding clusters of similar questions, parent node = broader concept, child = subset. This is Ascleon's `KnowledgeNode` idea, arrived at from the other direction.
2. **Context-aware tutor** — progress + history aware, reads "academic and emotional strengths and weaknesses".
3. **AI-driven motivation engine** — the retention layer ("Mini Games" is presumably its first shipped surface).

`[inferred]` Within 2–3 quarters they will ship exactly Ascleon's differentiators — annotated answers, illustrative images, animated explanations, interactive simulations, an agentic tutor — but horizontal, English-first, and without clinical depth.

---

## 8. Ascleon vs Solvely

| Capability | Solvely | Ascleon today |
|---|---|---|
| Source-grounded reading (PDF side-by-side, snip, scope) | Upload → generate, **no in-document reader** | ✅ `LivingReader`, `OriginalPdfViewer`, `SourceSelectionToolbar`, `StudyScopeBar` |
| RAG over the book | Unclear; question-graph clustering instead | ✅ `lib/ai/rag/*`, `BookSegment`, digestion status UI |
| Live voice tutor | Not present (no realtime voice found) | ✅ Gemini Live + Vapi, PCM worklets, 3 modes |
| Trilingual (EN / Egyptian Arabic / mixed) | **None — 21 locales, no Arabic** | ✅ `lib/language.ts`, BiDi, `BiDiText` |
| Visual artifacts (concept maps, sims, 3D lab) | Flags only (`isWebSolveInteractiveSimulationOn`) | ✅ `MorphCanvas`, `LabScene3D`, `InteractiveSimControls` |
| Whiteboard video lessons | Not present | ✅ `WhiteboardVideoStudio`, `LessonBoardPlayer`, Remotion |
| QBank | Quiz/flashcard generation from files | ✅ case-based QBank with rationales |
| Exam prediction | ✅ shipped (`/v3/exam-predictions/*`) | ❌ (study plans only) |
| Lecture capture → notes | ✅ shipped (AI Live Notes) | ❌ (voice exists, no lecture capture) |
| Multi-model cross-check | ✅ marketed + flag | ⚠️ Gemini-first with Groq/OpenRouter fallback, no explicit verification badge |
| Programmatic SEO | ✅ 1,167 URLs | ❌ |
| Free no-signup tool funnel | ✅ (ethically dubious version) | ❌ |
| Browser extension | ✅ 4.6★ | ❌ |
| Local payments (Egypt) | ❌ card only | ✅ Vodafone Cash / InstaPay + WhatsApp activation |
| Pricing | $8.99/wk ≈ $467/yr | 99 EGP (~$6.99) / 199 EGP (~$12.99) per month |

Two structural asymmetries in Ascleon's favour: **purchasing power** (their weekly plan costs more than Ascleon's monthly Pro) and **language** (their 21 locales are machine-translated English surfaces; nobody serves Egyptian medical students in Egyptian Arabic).

---

## 9. What to take — prioritised, mapped to our code

### P0 — pricing and paywall plumbing (this month)

1. **Action-counted free tier, not page-count.** Solvely gates on "2 solves" because the wall lands mid-task. Ascleon's free plan is 60 pages / 40 credits — invisible until you hit it. Add a visible meter ("12 of 40 study credits left") in the reader chrome, and a one-action free trial before the free plan even starts.
2. **Guest start.** `/pricing/guest-prepare → guest-checkout → guest-status` exists so a user can pay before creating an account. Ascleon's InstaPay/Vodafone flow already bypasses cards — let a user submit a payment request and *then* create the account, instead of Clerk-first.
3. **Annual anchoring.** $67.99/yr against $8.99/wk is a 56 % "saving" that makes yearly look obvious. Our 990 EGP annual vs 99 EGP monthly is 2 months free — weaker framing. Show "EGP 82/month billed yearly" next to "EGP 199/month", not "990/year".
4. **Surface the dynamic credit breakdown** (`calculateDynamicCreditCost`) at the moment of action, not in a settings page — it is a trust asset Solvely cannot match.

### P1 — the SEO surface we are missing (next 6 weeks)

5. **Programmatic pages from models we already have.** `KnowledgeNode`, `Book`, `BookSegment`, `MorphArtifact`, QBank items can generate:
   - `/qbank/[subject]/[topic]` — e.g. "Physiology: cardiac cycle MCQs with rationales"
   - `/flashcards/[book-slug]/[chapter]`
   - `/study-guide/[university]/[course]` (Egyptian med schools: Kasr Al-Ainy, Ain Shams, Mansoura…)
   - `/anatomy/[structure]`, `/physiology/[system]`, `/ecg/[rhythm]` — each with a free sample and a signup gate.
   Solvely's `/quiz/${schoolSlug}/${courseSlug}/${doc.slug}/${doc.id}` and `/api/seo/{schools,courses,documents,quizzes}` are exactly this pattern, already at 39 AP + 23 calculator + 27 subject pages. We have better raw material (real books, real QBank) and a vertical they do not serve.
6. **Free tools as top-of-funnel, honestly.** "Medical study guide maker from PDF" (3 free pages, no signup), "Anatomy flashcard generator", "ECG rhythm trainer". Gate on output, not on input, and **never fake the result**.
7. **EN + AR hreflang from day one.** Their 21 locales are a warning, not a template: no Arabic means no Arabic SEO. Ascleon can own `ar` + `ar-EG` for medical study queries outright, with `dir="rtl"` handled properly — which is also a differentiator no competitor can copy cheaply.

### P2 — product parity where they are ahead

8. **Exam Predictor.** They ship it; we do not. We already have `StudyPlan` + RAG over the book + `KnowledgeNode`. Output: predicted topics ranked by (course weight × your weak spots) + a timed mock exam. This is a strong paid feature and a strong SEO page.
9. **Lecture capture → study set.** Their AI Live Notes is the on-ramp for students who do not have PDFs. Ascleon already has the voice stack (`useLiveVoice`, PCM worklets) — add "record lecture → transcript → notes → flashcards" reusing `WhiteboardVideoStudio` pipelines.
10. **Explicit cross-model verification.** Add a second model (Groq GPT-OSS / OpenRouter) as a verifier on QBank answers, and show a "verified by 2 models" badge with disagreement surfaced. Their marketing claim is our implementable feature.
11. **Implicit knowledge graph.** Embed `BookSegment`s, cluster, and auto-build the concept tree that `KnowledgeNode` currently expects to be authored. Same idea as their About page; we have the corpus already indexed.
12. **Chrome extension.** Screenshot any question (UWorld, Amboss, Canvas, lecture slide) → send to Ascleon reader with the user's active book as context. Highest-leverage distribution move available, and it is what makes their funnel work.

### P3 — retention

13. **Streaks / progress / "mini game" surface.** Their `Mini Games` nav is the motivation engine's first ship. Ascleon has `ProgressView`; add a daily target, streak, and a 60-second "weak-spot sprint" from the user's own QBank misses.

---

## 10. What NOT to copy

- **The randomised detector score and the fake cross-check panel.** It is a dark pattern with consumer-protection and defamation exposure (brand rows attributing scores to Turnitin/ZeroGPT/GPTZero they never computed), and it is the kind of thing that ends a medical-education brand the moment a student screenshots it. Any free preview Ascleon ships must be a real, cheap, honest computation.
- **Detector/humanizer as the core business.** It monetises academic dishonesty and is being legislated against in several markets. It is also a different customer than Ascleon's.
- **21-locale machine translation.** Breadth without native quality reads as spam and dilutes hreflang. Two excellent locales beat twenty thin ones.
- **Weekly $8.99 pricing for Egypt.** Their unit economics are US-card based; ours are not.

---

## 11. 90-day plan

| Week | Work | Success measure |
|---|---|---|
| 1–2 | Credit meter + one-action free trial + annual price framing | Free→paid conversion on the paywall view |
| 2–4 | `/qbank/*`, `/flashcards/*`, `/study-guide/*` programmatic pages from existing models, with `hreflang` en/ar-EG and RTL | Indexed pages, organic sessions, signup rate per page |
| 3–5 | Two honest free tools (medical study guide from PDF, anatomy flashcards) | Tool → signup conversion ≥ 8 % |
| 4–8 | Exam Predictor (topics + mock exam) behind Standard | Feature adoption, credit spend, retention delta |
| 6–9 | Lecture capture → notes → flashcards | Sessions/user, 7-day retention |
| 8–12 | Chrome extension (screenshot → Ascleon) | Installs, solves via extension, D7 retention of extension users |

Instrument the funnel the way they do — one event per micro-step (`*_start`, `*_click`, `*_success` with `source`, `word_count`/`page_count`, `trace_id`) — so every gate is measurable.

---

## 12. Unknowns and next probes

- **Solver API contract.** `/homework`, `/chat`, `/space`, `/quiz/*`, `/exam/*` all return the 23,830-byte app shell and require Firebase auth. The solve endpoint was not observed; the free tier requires an account. To close this: create a throwaway account with the user's explicit approval, then capture `/v2|v3/…` solve traffic.
- **Model routing and cost.** Which model serves which mode (`Fast` vs default), and how the "cross-check" actually aggregates disagreements.
- **AI Live Notes pipeline.** Whether transcription is self-hosted (Whisper) or a vendor; the bundle shows no Deepgram/AssemblyAI string `[observed absence, bounded to client code]`.
- **Real unit economics.** Detector → Pro conversion is the whole business; not observable from outside.
- **Their Arabic plans.** None visible; no `ar` locale, no RTL assets. Treat as a durable gap until proven otherwise.

---

## Appendix A — endpoints observed

```
GET  /experiments/browser-payload                     (api-web, public)
POST /v1/upload/batch-presigned-url
POST /uploadurl/file
GET  /ai-detector/history?limit=20&offset=0
GET  /ai-humanizer/history[/:id]
GET  /ai-paraphrase/history[/:id]
GET  /plagiarism/history[/:id]
POST /plagiarism/reduce
POST /ai-writing/trace/client-outcome
GET  /tutor/api/sessions
GET  /v8/decks          /v7/decks/list      PATCH /v2/decks/title      (flashcards-api)
GET  /v3/exam-predictions/{course,school}/search
POST /pricing/checkout | /pricing/checkout-aio
GET  /pricing/guest-prepare | /pricing/guest-checkout | /pricing/guest-status
POST /pricing/detector-commercial/admission
POST /auth/email/paywall-view
GET  /api/seo/{schools,courses/:id,documents/:id,quizzes/:id}   (auth-gated)
```

## Appendix B — feature flags in the shipped bundle

```
isSolverUnlimited  isSolverSubscriber  isParallelSolve  isNewAnswerUI
isTutorOn  isWebAgent  isADKAgent  isWebCrossSell  isWebAnnotation
isWebIllustrativeImage  isWebSolveAnimatedIllustrationOn
isWebSolveInteractiveSimulationOn  isWebSolveChemistryPicOn
isDeepseekAnswer  isAILanguage  isSEMTrafficOn  isFromSem  isMobileToWeb
hideNewUserPaywallSubtitle  selectMode ('Fast')
```

## Appendix C — third-party stack

Firebase (`solvely-a3b82`) · Adyen + Stripe · AWS S3 + CloudFront · NestJS (flashcards) · PostHog · GA4 + GTM · Microsoft Clarity · Sentry · Meta Pixel · Bing Ads · Adjust · Rewardful · Mux · Intercom/Crisp · reCAPTCHA Enterprise · Element Plus + Pinia + Quill + KaTeX
