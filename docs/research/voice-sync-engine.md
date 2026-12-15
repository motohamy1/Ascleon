# Deterministic Voice, Timestamp Cue, and Lip-Sync Engine for Ascleon AI Lecturer V2

**Issue:** [#7 — Deterministic voice, timestamp cue, and lip-sync engine options](https://github.com/motohamy1/Ascleon/issues/7)  
**Date:** 2026-12-15  
**Scope:** Hybrid Director Engine audio synthesis, word/viseme alignment, drift-free `Lecture Stage` playback, and `Live Interlude` handoff for Arabic, English, and mixed Egyptian-Arabic/English medical lecturing.

---

## Executive Decision

**Keep Gemini 3.8 TTS (`gemini-3.8-flash-tts`, with `gemini-3.8-flash-lite-tts` fallback) as the sole primary synthesizer—removing `gpt-4o-mini-tts` from the default path—and pair it with server-side forced alignment (`POST /v1/forced-alignment` primary, `gemini-transcribe-1` verbatim + token-reconciliation fallback) driving an `AudioContext.currentTime` binary-searched cue & 15-viseme timeline, with real-time WebAudio viseme analysis during Gemini Live `Live Interludes`.**

| Layer | Recommended Choice | Why It Wins for Ascleon | Total Cost / 10-min Lecture |
|---|---|---|---|
| **Planned TTS** | **Gemini 3.8 Flash TTS** (`gemini-3.8-flash-tts`) | Exact 1:1 prebuilt voice timbre parity with Gemini Live (`Charon`, `Sulafat`, `Aoede`, `Puck`, etc.); native Egyptian Arabic (`ar-EG`) + English medical code-switching; inline IPA `/.../` overrides | **\$0.135** (2026 intro)<br>**\$0.270** (2027 std) |
| **Timestamp Aligner** | **ElevenLabs Forced Alignment** (`POST /v1/forced-alignment`, "Cue")<br>*(Fallback: `gemini-transcribe-1` `verbatim` + Needleman-Wunsch)* | Aligns audio directly to the exact normalized script (zero ASR hallucination/transliteration drift); handles mixed Arabic + English text; serverless REST call (no GPU) | **~\$0.033** (\$0.20/hr) |
| **Master Sync Clock** | **Web Audio `AudioContext.currentTime`** + `O(log N)` cue cursor | Hardware audio-sample clock eliminates `setTimeout` / `AudioBuffer` drift across `playbackRate` changes, seeks, and pauses | \$0 (client) |
| **3D Professor Lip-Sync** | **Dual-mode 15 Oculus Visemes**:<br>• Planned `Lecture Beats`: Bilingual G2P over aligned word/char intervals<br>• `Live Interludes`: Client `AnalyserNode` / MFCC (`wawa-lipsync` or `HeadAudio`) | Deterministic frame-accurate mouth shapes on planned beats; zero-latency reactive lip-sync on live streamed PCM without requiring future timestamps from Gemini Live | \$0 (client) |
| **Audio Transport** | **Server transcode WAV -> Opus/WebM (48 kbps) or MP3 (64–96 kbps)** | Cuts 24 kHz PCM WAV payload (`2.88 MB/min`) by **4×–8×** (`0.36–0.72 MB/min`) while preserving fast `decodeAudioData()` | Negligible |
| **Total Preloaded Stack** | **Gemini 3.8 Flash TTS + Forced Alignment** | **100% timbre continuity** into/out of `Live Interludes`, sub-50 ms cue precision, serverless-native | **~\$0.17** (2026)<br>**~\$0.30** (2027) |

---

## 1. Current Ascleon Codebase Audit (Baseline Gaps)

Inspection of the current repository reveals four concrete bottlenecks that prevent drift-free synchronization and timbre continuity:

1. **Timbre-breaking TTS default (`lib/whiteboard/voice.ts`)**: `synthesizeLessonSectionNarration` invokes `tryOpenAiExpressiveTts` (`gpt-4o-mini-tts`) first whenever `OPENAI_API_KEY` is configured and `preferredModel` is unset, mapping Gemini voice IDs through `OPENAI_VOICE_MAP` (`Charon -> onyx`, `Sulafat -> shimmer`, `Puck -> ash`). Because `hooks/useLiveVoice.ts` runs Gemini Live (`gemini-4-live` in `lib/voice-config.ts`) with genuine Gemini prebuilt voices, Dr. Ascleon's vocal identity shifts abruptly whenever entering or exiting a `Live Interlude`.
2. **Heuristic proportional cues (`lib/board/validate.ts`, `lib/lecturer/compiler.ts`)**: `computeSectionCues` and `buildCuesFromNarration` partition `audioDurationMs` proportionally by character weight (`clean.length + sentenceMarks * 6`). Any natural breathing pause, clinical emphasis, or Arabic-English code-switch deceleration introduces cumulative multi-second drift between speech, whiteboard drawing reveals, `Visual Exhibit` transitions, and camera zooms.
3. **Script-to-speech normalization blind spot (`lib/whiteboard/voice.ts`)**: `normalizeNarrationForSpeech` rewrites units and symbols (`mg/dL -> milligrams per deciliter`, `HbA1c -> hemoglobin A 1 C`, `-> -> , leading to `) before TTS without preserving an offset map back to the rendered `Lecture Beat` text.
4. **Heavy uncompressed audio & missing viseme hooks (`lib/whiteboard/ai-client.ts`, `hooks/useLessonAudioEngine.ts`, `components/lecturer/DoctorAvatar3D.tsx`)**:
   - `ai-client.ts` wraps 24 kHz 16-bit mono PCM in a 44-byte RIFF WAV header (`48,000 bytes/s` = `2.88 MB/min`, `~28.8 MB` per 10-minute lecture).
   - `useLessonAudioEngine.ts` already uses `AudioContext.currentTime` with `playbackRate` compensation and `ascleon:audio-exclusive` coordination, which is the right clock foundation—but it connects `AudioBufferSourceNode` straight to `ctx.destination` with no `AnalyserNode` and exposes no word/viseme cursor.
   - `DoctorAvatar3D.tsx` is currently an overlay status card rather than a driven `three` morph-target head (`three@^0.187.0` is already installed in `package.json`).

---

## 2. Primary-Source Evaluation of 2026 TTS Providers

Pricing and capability estimates below use a standardized **10-minute medical lecture benchmark**: **~1,500 spoken words** (~9,500–10,000 characters, **600 seconds** of audio).

| Provider / Model | Native Timestamps | Arabic (`ar-EG`) & Medical Code-Switching | Gemini Live Timbre Continuity | Preload Generation Latency | Output Format & Bandwidth | Cost per 10-min Lecture |
|---|---|---|---|---|---|---|
| **Gemini 3.8 Flash TTS**<br>(`gemini-3.8-flash-tts`) | **No** (no word/char offsets or SSML `<mark>`) | **Best-in-class**: 100+ langs incl. `ar-EG`, natural `speech_metadata.style`, inline `<short pause>` tags, **IPA `/.../`** pronunciation overrides | **100% Exact** (shares 30 studio prebuilt voices w/ `gemini-4-live`) | ~1.5–2.5 s TTFA; streams 3–7× real-time (~10–25 s per 10-min batch in parallel) | Default `audio/wav` (24 kHz PCM, 2.88 MB/min) or `audio/l16` | **\$0.135** (2026: \$0.50/1M in, \$9/1M out @ 25 tok/s)<br>**\$0.270** (2027: \$1/1M in, \$18/1M out) |
| **Gemini 3.8 Flash-Lite TTS**<br>(`gemini-3.8-flash-lite-tts`) | **No** | Same ecosystem (`ar-EG`, IPA `/.../`), slightly lower expressive nuance than Flash | **100% Exact** | Faster TTFA than Flash; high-throughput | `audio/wav` / `audio/l16` (24 kHz PCM) | **\$0.090** (2026: \$6/1M out)<br>**\$0.180** (2027: \$12/1M out) |
| **Google Cloud TTS — Chirp 3: HD**<br>(`ar-XA-Chirp3-HD-*`) | **No** (partial SSML; `<mark>` / `SSML_MARK` **unsupported**) | `ar-XA` (MSA only, no `ar-EG` promptable dialect); good HD voice, weaker Egyptian code-switching | **High** (same named voices e.g. `Charon`, `Sulafat`, `Puck`, `Kore`, though Cloud lacks Gemini `style` prompts) | Fast synchronous REST (<1–2 s per section) | Native **MP3 / OGG Opus / Linear16** | **\$0.300** (\$30/1M chars; 1M/mo free tier) |
| **Google Cloud TTS — Neural2 / WaveNet** | **Yes** (`SSML_MARK` `timepoints[]` in seconds) | `ar-XA` (MSA only); noticeably robotic on Egyptian-Arabic/English medical transitions | **Broken** (different legacy voices) | <500 ms–1 s per section | Native **MP3 / OGG Opus / Linear16** | WaveNet: **\$0.040** (\$4/1M chars)<br>Neural2: **\$0.160** (\$16/1M chars) |
| **ElevenLabs — Flash v2.5**<br>(`eleven_flash_v2_5`) | **Yes** (`/with-timestamps`: `character_start_times_seconds`, `end`, `normalized_alignment`) | 32 langs incl. `ar`; requires curated Egyptian community voice & careful script tuning for Latin terms | **Broken** (cannot run inside `BidiGenerateContent`; requires cloning or switching off Gemini Live) | **~75–100 ms** TTFA; 40k char/req limit | Native **MP3 / Opus / PCM** | **~\$0.40–\$0.50** (0.5 credits/char; ~\$40–\$50/1M chars API) |
| **ElevenLabs — v3 / Multilingual v2**<br>(`eleven_v3`, `eleven_multilingual_v2`) | **Yes** (`/with-timestamps`) | `eleven_v3` (70+ langs, expressive audio tags, 5k char/req limit); rich prosody, slower than Flash | **Broken** | Standard (higher latency; 5k char chunking for `v3`) | Native **MP3 / Opus / PCM** | **~\$0.80–\$1.00** (1 credit/char; ~\$80–\$100/1M chars API) |
| **OpenAI TTS**<br>(`gpt-4o-mini-tts`) | **No** | Good English; weaker Egyptian Arabic (`ar-EG`) dialect & clinical code-switching than Gemini 3.8 | **Broken** (`OPENAI_VOICE_MAP` voice swap) | ~1–2 s per section | Native **MP3 / Opus / AAC / FLAC / WAV / PCM** | **~\$0.150** (\$0.60/1M in, \$12/1M audio out; ~\$0.015/min) |

### Key Findings from Primary Docs

1. **Google Cloud TTS SSML `<mark>` Catch**: While Google Cloud TTS documentation confirms `enableTimePointing: SSML_MARK` works on **Standard, WaveNet, and Neural2** voices, **Chirp 3: HD** explicitly omits `<mark>` from its supported SSML element list, and **Cloud Gemini-TTS** rejects `input.ssml` entirely with `INVALID_ARGUMENT`. Thus, Google Cloud does **not** offer a single voice family that combines Gemini-grade Egyptian Arabic + Gemini Live timbre parity with native SSML `<mark>` timepoints.
2. **Gemini 3.8 TTS Audio Token Math**: Gemini TTS meters audio output at **25 tokens per second** (`15,000` tokens for a 10-minute lecture). At 2026 pricing (`$9/1M` Flash, `$6/1M` Flash-Lite), pre-synthesizing an entire 10-minute lecture costs **$0.09–$0.135**—roughly **3×–7× cheaper** than ElevenLabs (`$0.40–$1.00`)—while preserving identical vocal timbre with `gemini-4-live`.
3. **Why `lib/whiteboard/ai-client.ts` Must Retire Older Previews**: `TTS_MODEL_PRIORITY` still lists `gemini-2.5-flash-preview-tts` (`$10/1M` output) and `gemini-3.1-flash-tts-preview` (`$20/1M` output), which are superseded by `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`.

---

## 3. Forced Alignment & Word-Timestamp Engine Comparison

Because `gemini-3.8-flash-tts` does not emit native word or phoneme offsets, word-level timing must come from a post-synthesis alignment pass inside the pre-lecture preload window (parallelized per `Lecture Beat`, typically 15–45 seconds of audio per beat).

| Aligner | Alignment Method | Arabic + English Code-Switching Accuracy | Serverless / Infra Fit | Preload Latency (per 30 s Beat) | Cost per 10-min Lecture | Verdict |
|---|---|---|---|---|---|---|
| **ElevenLabs Forced Alignment** (`POST /v1/forced-alignment`, "Cue") | **True text-to-audio forced alignment** against known transcript (`words[]`, `characters[]`, `loss`) | **High**: aligns exact mixed Arabic + English plain string without ASR spelling/transliteration errors (29+ langs incl. `ar`) | **Excellent**: single multipart HTTPS POST; 3 GB / 10 hr / 675k char limits | ~0.5–1.5 s | **~\$0.033** (\$0.20/audio hr; billed at STT rate) | **Primary Choice** |
| **Gemini Transcribe 1** (`gemini-transcribe-1`, `verbatim` mode) | **ASR transcription** with `verbatim` word-level timestamps + `custom_vocabulary` (up to 1,000 terms) | **Very High acoustic recognition** (`ar-EG` + English code-switching across 93 langs); requires fuzzy/DP alignment back to canonical script tokens | **Excellent**: native `@google/genai` Interactions API (zero new vendor) | Batch-oriented (~2–5 s per beat) | **~\$0.032** (\$1.25/1M audio input tokens ≈ \$0.0032/min) | **Zero-New-Vendor Fallback** |
| **Deepgram Nova-3 Multilingual** | **ASR transcription** with word timestamps | Good multilingual code-switching (`ar` + `en`); still requires ASR-to-script token reconciliation | Good (REST API) | <1 s | **~\$0.043** (\$0.0043/min pre-recorded) | Viable alt |
| **Groq Whisper** (`whisper-large-v3-turbo`) | **ASR transcription** (`verbose_json`, `timestamp_granularities: ["word"]`) | **Weak on code-switching**: Whisper frequently translates embedded English medical terms into Arabic script or drops words at switch boundaries, plus word-timestamp latency penalty & jitter | Good (REST API) | ~0.5–1.5 s (with word granularity overhead) | **~\$0.007** (\$0.04/hr) | **Not Recommended** |
| **WhisperX** (`m-bain/whisperX` + `wav2vec2`) | Whisper + VAD + `wav2vec2` CTC phoneme alignment | **Breaks on intra-sentence code-switching**: `wav2vec2` aligners are mono-script/mono-lingual and fail when Arabic words jump to Latin medical terms | **Poor**: requires CUDA GPU workers (incompatible with Vercel Next.js serverless) | ~2–4 s on GPU (cold-start risk) | Infra-bound | **Rejected** |
| **Montreal Forced Aligner (MFA)** | Kaldi GMM/DNN forced alignment with G2P/lexicon | Supports MSA `arabic` dictionary/acoustics separately from `english`, but fails on mixed Arabic-English medical utterances without per-word language segmentation | **Poor**: requires Conda/Kaldi worker containers | ~3–8 s | Infra-bound | **Rejected** |
| **Gentle** | Kaldi English aligner | **Fails completely**: English-only acoustic model & lexicon | Poor | N/A | N/A | **Rejected** |

### Why True Forced Alignment Beats ASR-with-Timestamps

When aligning **synthesized** TTS speech, we already know the exact spoken text (`spokenScript`). Using an ASR model (`Groq Whisper`, `Deepgram`, or even `gemini-transcribe-1`) introduces an unnecessary recognition step where medical eponyms, drug names, or Egyptian colloquialisms may be transcribed differently (`"HbA1c"` vs `"hemoglobin A1C"` vs `"هيموجلوبين A1C"`), forcing fragile string reconciliation. **ElevenLabs `POST /v1/forced-alignment`** solves the exact inverse problem directly: given `(audio, plainSpokenText)`, return `words[]` (`text`, `start`, `end`, `loss`) and `characters[]` (`text`, `start`, `end`) mapped 1:1 to the input tokens.

If vendor consolidation onto Google AI alone is required, **`gemini-transcribe-1`** in `verbatim` mode (seeded with a per-lecture `custom_vocabulary` of the beat's medical terms) paired with a deterministic **Needleman-Wunsch dynamic-programming token aligner** serves as a clean, same-billing fallback.

---

## 4. Recommended End-to-End Architecture

```mermaid
flowchart LR
    A["1. Script & Cue Markup<br/>(canonical text + cue anchors)"] --> B["2. Dual-Text Normalizer<br/>(displayText <-> spokenText token map)"]
    B --> C["3. Gemini 3.8 Flash TTS<br/>(24kHz PCM/WAV, pinned voiceId)"]
    C --> D["4. Transcode to Opus/MP3<br/>(0.36-0.72 MB/min -> Blob/S3)"]
    C --> E["5. Forced Alignment<br/>(ElevenLabs Cue / Gemini fallback)"]
    B --> E
    E --> F["6. Cue & Viseme Compiler<br/>(word timings -> Exhibit/Zoom/Draw<br/>+ Bilingual G2P -> 15 Oculus Visemes)"]
    D --> G["7. AudioContext Master Clock<br/>(O(log N) binary search @ 60fps)"]
    F --> G
    G --> H["Lecture Stage<br/>(Canvas + Camera + 3D Dr. Ascleon)"]
    H <-->|"Live Interlude Handoff<br/>(shared voiceId + PCM Worklet<br/>+ WebAudio AnalyserNode)"| I["Gemini Live API<br/>(gemini-4-live)"]
```

### 4.1 Token-Preserving Normalization (`normalizeNarrationForSpeech`)

Replace the destructive string replacement in `lib/whiteboard/voice.ts` with a **token-span normalizer** that builds an explicit mapping between `displayTokens[]` and `spokenTokens[]`:
- Example: `"HbA1c >= 6.5%"` -> display token indices `[0, 1, 2]` map to spoken tokens `["hemoglobin", "A", "one", "C", "greater", "than", "or", "equal", "to", "six", "point", "five", "percent"]`.
- For Arabic/English medical acronyms where Gemini TTS mispronounces drug or eponym names, embed **IPA `/.../`** overrides only in the `spokenText` passed to Gemini TTS while keeping a clean un-tagged `alignmentText` for the forced aligner.
- Director cues (`[cue:draw:step-2]`, `[cue:zoom:mitral-valve]`, `[cue:exhibit:ecg-1]`, `[cue:gesture:point]`) are stripped prior to TTS and anchored to the immediately following `displayTokenIndex`, resolving deterministically to exact `startMs` after forced alignment.

### 4.2 Drift-Free Playback Sync (`useLessonAudioEngine.ts`)

1. **Single Hardware Clock**: Keep `AudioContext.currentTime` as the sole source of truth for elapsed beat time:
   $$\text{elapsedMs}(t) = \left(\text{offsetAtStartSec} + (\text{ctx.currentTime} - \text{sectionStartCtxTime}) \times \text{playbackRate}\right) \times 1000$$
2. **Never use `setTimeout` for visual cues**: In the 60 fps `requestAnimationFrame` tick, run binary search (`O(log N)`) over the beat's sorted `wordCues[]` and `directorCues[]`. Every cue (`drawProgress`, `activeCaptionWord`, `exhibitId`, `cameraTarget`) becomes a pure function of `elapsedMs`—guaranteeing **zero cumulative drift**, instant scrubbing/seeking, and exact pause/resume parity.
3. **Compressed Audio Delivery**: Transcode the 24 kHz WAV from Gemini TTS to **Opus/WebM (48 kbps)** or **MP3 (64–96 kbps)** server-side (or via lightweight edge encoder / ffmpeg worker) before writing to Vercel Blob / S3. A 10-minute lecture drops from **28.8 MB** (WAV) to **2.7 MB** (48 kbps Opus) or **4.8 MB** (64 kbps MP3), preventing mobile prefetch stalls while decoding cleanly via `ctx.decodeAudioData()`.

### 4.3 Dual-Mode 3D Professor Lip-Sync (`DoctorAvatar3D.tsx`)

Standardize Dr. Ascleon's `.glb` head rig on the **15 Meta/Oculus Viseme morph targets** (`viseme_sil`, `viseme_PP`, `viseme_FF`, `viseme_TH`, `viseme_DD`, `viseme_kk`, `viseme_CH`, `viseme_SS`, `viseme_nn`, `viseme_RR`, `viseme_aa`, `viseme_E`, `viseme_I`, `viseme_O`, `viseme_U`) plus ARKit jaw/brow/blink blendshapes:

- **Mode A — Planned `Lecture Beats` (Deterministic Viseme Track)**:
  - Using the aligned `words[]` / `characters[]` intervals, run a lightweight, deterministic **bilingual G2P -> 15-Viseme mapper** at compile/preload time (zero runtime CPU overhead):
    - *English*: rule-based letter-to-viseme (or compact CMUdict subset for clinical roots) splitting each word's `[startMs, endMs]` across its phoneme sequence.
    - *Arabic (`ar` / `ar-EG`)*: Arabic orthography is highly phonemic; map consonants (`ب/م -> PP`, `ف -> FF`, `ث/ذ/ظ -> TH`, `ت/د/ط/ض -> DD`, `ك/ق/خ/غ -> kk`, `ج/ش -> CH`, `س/ز/ص -> SS`, `ل/ن -> nn`, `ر -> RR`, `و -> U`, `ي -> I`, `ا/ع/ح/ه/ء -> aa`) + short-vowel/inter-consonantal vowel estimation cleanly onto the 15 Oculus visemes.
  - At 60 fps, interpolate between `prevViseme` and `nextViseme` with a ~40–60 ms cosine coarticulation envelope driven by `AudioContext.currentTime`.
- **Mode B — `Live Interludes` (Real-Time Acoustic Viseme Extraction)**:
  - Gemini Live streams raw 24 kHz PCM into `public/worklets/pcm-player.js` without future word timestamps.
  - Route `playerNodeRef` through an `AnalyserNode` (`fftSize = 512`) and run a lightweight real-time spectral/formant viseme estimator such as **`wawa-lipsync`** (rule-based frequency-band Oculus viseme weights) or **`TalkingHead`'s `HeadAudio` AudioWorklet** (MFCC classifier), blended with the existing ~40 ms RMS energy envelope to drive jaw/lips smoothly at 60 fps with **0 ms added latency**.

### 4.4 Clean `Live Interlude` Transition Protocol

Because both `gemini-3.8-flash-tts` and `gemini-4-live` share the exact same prebuilt voice (`Charon`, `Sulafat`, `Aoede`, `Puck`, etc.), transitions between planned narration and live Q&A require only **clock + context handoff**:

1. **Background Readiness**: Keep `prefetchToken()` active in `useLiveVoice` (token TTL < 3 min) and retain `sessionResumption` handles across `Live Interludes` in the same session so reconnects take <400 ms.
2. **Entering a `Live Interlude` (Pause Planned -> Start Live)**:
   - Capture bookmark: `{ beatIndex, elapsedMs, lastSpokenWordIndex, activeVisualExhibitId }`.
   - Ramp `AudioBufferSourceNode` gain to `0` over **35 ms** and stop playback (eliminating clicks).
   - Dispatch `ascleon:audio-exclusive` (`source: "live-voice"`).
   - Push a structured `sendSilentContextUpdate` (`turnComplete: false`) into Gemini Live containing the **exact sentence and word where Dr. Ascleon stopped**, the active `Visual Exhibit` state, and the `Lecture Scope`.
   - Open mic / trigger `sendDirectorCue` (if professor-initiated checkpoint) or await student speech; switch `DoctorAvatar3D` lip-sync input from the deterministic viseme track to the `AnalyserNode` / `HeadAudio` live stream.
3. **Exiting a `Live Interlude` (Drain Live -> Resume Planned)**:
   - Wait for `onTurnDrain` (or explicit "Resume Lecture" intent/tool call) so the final Gemini Live clause finishes naturally (`pcm-player-processor` `drain` event).
   - Mute mic, flush any residual live buffer (`flushOutputAudio()`), and restore `DoctorAvatar3D` lip-sync to the deterministic viseme track.
   - Resume `useLessonAudioEngine` at the **start of the interrupted clause/sentence** (using the word timestamp immediately preceding the interruption, minus a ~200 ms micro-overlap or brief transitional bridge) with a 35 ms fade-in.

---

## 5. Preload Latency & Unit Economics Summary

- **Preload Latency**: For a 10-minute lecture split into 15–20 `Lecture Beats` (30–40 s each), synthesizing beats in bounded parallel batches (concurrency 4–5) with `gemini-3.8-flash-tts` (~2–4 s/beat) followed by parallel `POST /v1/forced-alignment` (~1 s/beat) completes a full lecture's deterministic audio + word/viseme timeline in **~12–20 seconds**—well inside Ascleon's pre-lecture preload window, while Beat 1 is ready to play in **<4 seconds**.
- **Per-Lecture Cost (10 minutes, ~1,500 words / ~9,500 chars)**:
  - `gemini-3.8-flash-tts` (15,000 audio tokens + ~2.5k text tokens): **\$0.135** (2026) / **\$0.270** (2027)
  - ElevenLabs Forced Alignment (`10 min` @ `\$0.20/hr`): **\$0.033** *(or `gemini-transcribe-1`: **\$0.032**)*
  - Gemini Live `Live Interludes` (optional, e.g., 2 minutes active conversation @ ~\$0.023/min): **~\$0.046**
  - **Total Pre-Rendered Lecture**: **~\$0.17** (2026) / **~\$0.30** (2027), vs **\$0.40–\$1.00+** for ElevenLabs TTS alone (which still breaks Gemini Live voice continuity).

---

## References (Primary Sources)

1. Google AI for Developers — *Gemini API Speech Generation (TTS)*: `https://ai.google.dev/gemini-api/docs/speech-generation`
2. Google AI for Developers — *Gemini API Pricing* (`gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`, `gemini-2.5-flash-preview-tts`, 25 audio tokens/sec, `gemini-transcribe-1`, Gemini Live): `https://ai.google.dev/gemini-api/docs/pricing`
3. Google AI for Developers — *Gemini API Transcribe (`gemini-transcribe-1`)*: `https://ai.google.dev/gemini-api/docs/transcribe`
4. Google AI for Developers — *Gemini Live API (`BidiGenerateContent`, 24 kHz PCM, `sessionResumption`)*: `https://ai.google.dev/gemini-api/docs/live`
5. Google Cloud — *Cloud Text-to-Speech SSML & Timepoints (`SSML_MARK`)*: `https://cloud.google.com/text-to-speech/docs/ssml`
6. Google Cloud — *Chirp 3: HD Voices (`ar-XA-Chirp3-HD-*`, SSML limitations)*: `https://cloud.google.com/text-to-speech/docs/chirp3-hd`
7. Google Cloud — *Gemini-TTS (`input.ssml` unsupported)*: `https://cloud.google.com/text-to-speech/docs/gemini-tts`
8. Google Cloud — *Text-to-Speech Pricing*: `https://cloud.google.com/text-to-speech/pricing`
9. ElevenLabs — *Text-to-Speech with Timestamps API*: `https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps`
10. ElevenLabs — *Forced Alignment API ("Cue")*: `https://elevenlabs.io/docs/api-reference/forced-alignment`
11. ElevenLabs — *Models & Pricing (`eleven_flash_v2_5`, `eleven_multilingual_v2`, `eleven_v3`)*: `https://elevenlabs.io/docs/models` and `https://elevenlabs.io/pricing`
12. OpenAI — *Text-to-Speech Guide & Pricing (`gpt-4o-mini-tts`)*: `https://platform.openai.com/docs/guides/text-to-speech`
13. Groq — *Speech-to-Text (`whisper-large-v3-turbo`, `timestamp_granularities`)*: `https://console.groq.com/docs/speech-to-text`
14. Deepgram — *Nova-3 Multilingual & Pricing*: `https://deepgram.com/pricing`
15. Meta / Oculus — *LipSync Viseme Reference (15 Visemes)*, `wawa-lipsync` (`https://www.npmjs.com/package/wawa-lipsync`), and `TalkingHead` (`https://github.com/met4citizen/TalkingHead`)
