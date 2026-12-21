---
status: accepted
---

# Cue-segmented audio sync and pluggable VoiceProvider with no auto silent mode

Monolithic beat narration forced guessed word-count timings and blind percentage keyframes, while unavailable TTS models silently dropped the student into a muted virtual clock that Retry could not recover. We decided to synthesize each Teaching Cue individually through a pluggable `VoiceProvider` (upgraded Gemini Native TTS now to avoid paid-tier lock-in, ready for ElevenLabs later), concatenate the PCM payloads into one WAV with exact measured millisecond boundaries per cue, and pause loudly with automatic fallback retry whenever synthesis fails—allowing silent mode only on explicit student opt-in.
