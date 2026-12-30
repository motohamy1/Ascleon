import { createHash } from "node:crypto";
import type {
  CueAnchorEntry,
  CueAnchorMap,
  CuePhraseAnchor,
} from "@/types/lecturer";

export const CUE_ANCHOR_MAP_VERSION = 1 as const;

export interface CharacterAlignment {
  characters: string[];
  characterStartTimesSeconds: number[];
  characterEndTimesSeconds: number[];
}

export function computeAudioHash(wavBuffer: Buffer): string {
  return createHash("sha256").update(wavBuffer).digest("hex").slice(0, 16);
}

function splitPhrases(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?؟،;:])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text.trim()].filter(Boolean);
}

function buildNormalizedSpanMap(raw: string): { text: string; toOrig: number[] } {
  let out = "";
  const toOrig: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const norm = raw[i].normalize("NFKC").toLowerCase();
    for (let j = 0; j < norm.length; j++) {
      out += norm[j];
      toOrig.push(i);
    }
  }
  return { text: out, toOrig };
}

function findNormalizedSpan(
  haystack: string,
  needle: string,
  cursor: number
): { start: number; end: number } | null {
  const cleanNeedle = needle.trim().replace(/\s+/g, " ");
  if (!cleanNeedle) return null;

  const direct = haystack.indexOf(cleanNeedle, cursor);
  if (direct !== -1) {
    return { start: direct, end: direct + cleanNeedle.length - 1 };
  }

  const hayNorm = buildNormalizedSpanMap(haystack);
  const needleNorm = cleanNeedle.normalize("NFKC").toLowerCase();
  const cursorNorm = hayNorm.toOrig.findIndex((origIdx) => origIdx >= cursor);
  const searchFrom = cursorNorm >= 0 ? cursorNorm : hayNorm.text.length;

  const ci = hayNorm.text.indexOf(needleNorm, searchFrom);
  if (ci !== -1) {
    const normEnd = ci + needleNorm.length - 1;
    return {
      start: hayNorm.toOrig[ci] ?? cursor,
      end: hayNorm.toOrig[Math.min(normEnd, hayNorm.toOrig.length - 1)] ?? cursor,
    };
  }

  // Tolerate minor whitespace/punctuation differences by matching the first & last word anchors
  // using lastIndexOf within the bounded window so repeated earlier words do not truncate the span.
  const words = needleNorm.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const firstWord = words[0];
    const lastWord = words[words.length - 1];
    const firstIdx = hayNorm.text.indexOf(firstWord, searchFrom);
    if (firstIdx !== -1) {
      const approxEnd = Math.min(hayNorm.text.length, firstIdx + needleNorm.length + 24);
      const searchWindow = hayNorm.text.slice(firstIdx + firstWord.length, approxEnd);
      const relLastIdx = searchWindow.lastIndexOf(lastWord);
      if (relLastIdx !== -1) {
        const normEnd = firstIdx + firstWord.length + relLastIdx + lastWord.length - 1;
        return {
          start: hayNorm.toOrig[firstIdx] ?? cursor,
          end: hayNorm.toOrig[Math.min(normEnd, hayNorm.toOrig.length - 1)] ?? cursor,
        };
      }
    }
  }
  return null;
}

function clampMonotonicEntries(
  rawEntries: CueAnchorEntry[],
  totalDurationMs: number
): CueAnchorEntry[] {
  const safeTotal = Math.max(rawEntries.length * 10, Math.round(totalDurationMs));
  const out: CueAnchorEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    const remaining = rawEntries.length - 1 - i;
    const minEnd = cursor + 1;
    const maxEnd = Math.max(minEnd, safeTotal - remaining);

    const startMs = Math.max(cursor, Math.min(maxEnd - 1, Math.round(entry.startMs)));
    const endMs =
      i === rawEntries.length - 1
        ? Math.max(startMs + 1, safeTotal)
        : Math.max(startMs + 1, Math.min(maxEnd, Math.round(entry.endMs)));

    const phrases = entry.phrases?.length
      ? entry.phrases
          .map((ph) => ({
            text: ph.text,
            startMs: Math.max(startMs, Math.min(endMs - 1, Math.round(ph.startMs))),
            endMs: Math.max(startMs + 1, Math.min(endMs, Math.round(ph.endMs))),
          }))
          .filter((ph) => ph.endMs > ph.startMs)
      : undefined;

    out.push({
      cueId: entry.cueId,
      startMs,
      endMs,
      ...(phrases?.length ? { phrases } : {}),
    });
    cursor = endMs;
  }

  return out;
}

function buildProportionalEntries(
  cueIds: string[],
  cueTexts: string[],
  totalDurationMs: number
): CueAnchorEntry[] {
  const safeTotal = Math.max(1000, Math.round(totalDurationMs));
  const weights = cueTexts.map((t) => Math.max(1, t.trim().split(/\s+/).filter(Boolean).length));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  let cursor = 0;
  return cueIds.map((cueId, idx) => {
    const isLast = idx === cueIds.length - 1;
    const slice = isLast
      ? Math.max(100, safeTotal - cursor)
      : Math.max(100, Math.round((weights[idx] / totalWeight) * safeTotal));
    const startMs = cursor;
    const endMs = isLast ? safeTotal : Math.min(safeTotal, startMs + slice);
    cursor = endMs;
    return { cueId, startMs, endMs };
  });
}

function extractPcmMono16(wavBuffer: Buffer): {
  samples: Int16Array;
  sampleRate: number;
} | null {
  if (wavBuffer.length < 4) return null;
  let sampleRate = 24_000;
  let channels = 1;
  let bitsPerSample = 16;
  let pcmStart = 0;
  let pcmEnd = wavBuffer.length;

  if (
    wavBuffer.length >= 44 &&
    wavBuffer.toString("ascii", 0, 4) === "RIFF" &&
    wavBuffer.toString("ascii", 8, 12) === "WAVE"
  ) {
    let offset = 12;
    let foundData = false;
    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      if (chunkId === "fmt " && chunkSize >= 16 && dataStart + 16 <= wavBuffer.length) {
        channels = wavBuffer.readUInt16LE(dataStart + 2) || 1;
        sampleRate = wavBuffer.readUInt32LE(dataStart + 4) || 24_000;
        bitsPerSample = wavBuffer.readUInt16LE(dataStart + 14) || 16;
      } else if (chunkId === "data") {
        pcmStart = dataStart;
        pcmEnd = Math.min(wavBuffer.length, dataStart + chunkSize);
        foundData = true;
        break;
      }
      offset = dataStart + chunkSize + (chunkSize % 2);
    }
    if (!foundData) {
      pcmStart = 44;
      pcmEnd = wavBuffer.length;
    }
  }

  if (bitsPerSample !== 16 || pcmEnd <= pcmStart + 2) return null;
  const frameCount = Math.floor((pcmEnd - pcmStart) / (2 * Math.max(1, channels)));
  if (frameCount <= 0) return null;

  const samples = new Int16Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    samples[i] = wavBuffer.readInt16LE(pcmStart + i * 2 * channels);
  }
  return { samples, sampleRate };
}

interface PauseValley {
  startMs: number;
  endMs: number;
  midMs: number;
  minRms: number;
}

function detectPauseValleys(samples: Int16Array, sampleRate: number): PauseValley[] {
  const frameMs = 20;
  const frameSamples = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const frameCount = Math.floor(samples.length / frameSamples);
  if (frameCount < 4) return [];

  const rmsValues = new Float32Array(frameCount);
  let activePeak = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSamples;
    let sumSq = 0;
    for (let i = 0; i < frameSamples; i++) {
      const s = samples[start + i] / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameSamples);
    rmsValues[f] = rms;
    if (rms > activePeak) activePeak = rms;
  }

  if (activePeak < 0.005) return [];

  const silenceThresh = Math.min(0.015, Math.max(0.004, activePeak * 0.08));
  const minPauseFrames = 4; // >= 80ms
  const valleys: PauseValley[] = [];
  let runStart = -1;
  let runMinRms = Infinity;

  for (let f = 0; f < frameCount; f++) {
    if (rmsValues[f] < silenceThresh) {
      if (runStart === -1) {
        runStart = f;
        runMinRms = rmsValues[f];
      } else if (rmsValues[f] < runMinRms) {
        runMinRms = rmsValues[f];
      }
    } else if (runStart !== -1) {
      if (f - runStart >= minPauseFrames) {
        const startMs = runStart * frameMs;
        const endMs = f * frameMs;
        valleys.push({
          startMs,
          endMs,
          midMs: Math.round((startMs + endMs) / 2),
          minRms: runMinRms,
        });
      }
      runStart = -1;
      runMinRms = Infinity;
    }
  }

  if (runStart !== -1 && frameCount - runStart >= minPauseFrames) {
    const startMs = runStart * frameMs;
    const endMs = frameCount * frameMs;
    valleys.push({
      startMs,
      endMs,
      midMs: Math.round((startMs + endMs) / 2),
      minRms: runMinRms,
    });
  }

  return valleys;
}

export function buildAnchorMapFromPcmEnergy(params: {
  wavBuffer: Buffer;
  cueIds: string[];
  cueTexts: string[];
  audioHash: string;
  normalizationVersion: number;
  totalDurationMs: number;
}): CueAnchorMap {
  const { wavBuffer, cueIds, cueTexts, audioHash, normalizationVersion, totalDurationMs } = params;
  const safeTotal = Math.max(100, Math.round(totalDurationMs));

  if (cueIds.length === 0) {
    return {
      version: CUE_ANCHOR_MAP_VERSION,
      audioHash,
      normalizationVersion,
      provenance: "estimated",
      confidence: "estimated",
      totalDurationMs: safeTotal,
      cues: [],
    };
  }

  if (cueIds.length === 1) {
    return {
      version: CUE_ANCHOR_MAP_VERSION,
      audioHash,
      normalizationVersion,
      provenance: "energy_aligned",
      confidence: "aligned",
      totalDurationMs: safeTotal,
      cues: [{ cueId: cueIds[0], startMs: 0, endMs: safeTotal }],
    };
  }

  const proportional = buildProportionalEntries(cueIds, cueTexts, safeTotal);
  const decoded = extractPcmMono16(wavBuffer);
  if (!decoded) {
    return {
      version: CUE_ANCHOR_MAP_VERSION,
      audioHash,
      normalizationVersion,
      provenance: "estimated",
      confidence: "estimated",
      totalDurationMs: safeTotal,
      cues: proportional,
    };
  }

  const valleys = detectPauseValleys(decoded.samples, decoded.sampleRate);
  const searchRadiusMs = Math.max(200, Math.round(safeTotal * 0.18));
  const boundaries: number[] = [0];
  let matchedInterior = 0;

  for (let i = 0; i < cueIds.length - 1; i++) {
    const targetMs = proportional[i].endMs;
    const prevBound = boundaries[boundaries.length - 1];
    const minValid = prevBound + 80;
    const maxValid = safeTotal - (cueIds.length - 1 - i) * 80;

    let bestValley: PauseValley | null = null;
    let bestScore = Infinity;

    for (const v of valleys) {
      if (v.midMs < minValid || v.midMs > maxValid) continue;
      const dist = Math.abs(v.midMs - targetMs);
      if (dist > searchRadiusMs) continue;
      // Prefer deep, nearby pauses
      const score = dist + v.minRms * 5000;
      if (score < bestScore) {
        bestScore = score;
        bestValley = v;
      }
    }

    if (bestValley) {
      boundaries.push(bestValley.midMs);
      matchedInterior++;
    } else {
      boundaries.push(Math.max(minValid, Math.min(maxValid, targetMs)));
    }
  }
  boundaries.push(safeTotal);

  const rawEntries: CueAnchorEntry[] = cueIds.map((cueId, i) => ({
    cueId,
    startMs: boundaries[i],
    endMs: boundaries[i + 1],
  }));

  const allSnapped = matchedInterior === cueIds.length - 1;
  return {
    version: CUE_ANCHOR_MAP_VERSION,
    audioHash,
    normalizationVersion,
    provenance: allSnapped ? "energy_aligned" : "estimated",
    confidence: allSnapped ? "aligned" : "estimated",
    totalDurationMs: safeTotal,
    cues: clampMonotonicEntries(rawEntries, safeTotal),
  };
}

export function buildAnchorMapFromProviderAlignment(params: {
  cueIds: string[];
  cueTexts: string[];
  spokenText: string;
  spokenToDisplayIndex?: number[];
  characterAlignment: CharacterAlignment;
  audioHash: string;
  normalizationVersion: number;
  totalDurationMs: number;
  fallbackWavBuffer?: Buffer;
}): CueAnchorMap {
  const {
    cueIds,
    cueTexts,
    spokenText,
    characterAlignment,
    audioHash,
    normalizationVersion,
    totalDurationMs,
    fallbackWavBuffer,
  } = params;

  const { characters, characterStartTimesSeconds, characterEndTimesSeconds } = characterAlignment;
  const isValidShape =
    Array.isArray(characters) &&
    Array.isArray(characterStartTimesSeconds) &&
    Array.isArray(characterEndTimesSeconds) &&
    characters.length > 0 &&
    characters.length === characterStartTimesSeconds.length &&
    characters.length === characterEndTimesSeconds.length;

  const safeTotal = Math.max(100, Math.round(totalDurationMs));

  const fallback = () =>
    fallbackWavBuffer
      ? buildAnchorMapFromPcmEnergy({
          wavBuffer: fallbackWavBuffer,
          cueIds,
          cueTexts,
          audioHash,
          normalizationVersion,
          totalDurationMs: safeTotal,
        })
      : {
          version: CUE_ANCHOR_MAP_VERSION,
          audioHash,
          normalizationVersion,
          provenance: "estimated" as const,
          confidence: "estimated" as const,
          totalDurationMs: safeTotal,
          cues: buildProportionalEntries(cueIds, cueTexts, safeTotal),
        };

  if (!isValidShape || cueIds.length === 0) return fallback();

  const joinedChars = characters.join("");
  const haystack = joinedChars.length > 0 ? joinedChars : spokenText;

  let cursor = 0;
  const rawEntries: CueAnchorEntry[] = [];

  for (let i = 0; i < cueIds.length; i++) {
    const cueText = cueTexts[i] || "";
    const span = findNormalizedSpan(haystack, cueText, cursor);
    if (!span || span.end >= characterEndTimesSeconds.length) {
      return fallback();
    }

    const startSec = characterStartTimesSeconds[span.start];
    const endSec = characterEndTimesSeconds[span.end];
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec < startSec) {
      return fallback();
    }

    const phrases: CuePhraseAnchor[] = [];
    let phraseCursor = span.start;
    for (const part of splitPhrases(cueText)) {
      const pSpan = findNormalizedSpan(haystack.slice(0, span.end + 1), part, phraseCursor);
      if (pSpan && pSpan.end < characterEndTimesSeconds.length) {
        const ps = Math.round(Math.max(0, characterStartTimesSeconds[pSpan.start]) * 1000);
        const pe = Math.round(Math.max(ps + 1, characterEndTimesSeconds[pSpan.end] * 1000));
        phrases.push({ text: part, startMs: ps, endMs: pe });
        phraseCursor = pSpan.end + 1;
      }
    }

    rawEntries.push({
      cueId: cueIds[i],
      startMs: Math.max(0, Math.round(startSec * 1000)),
      endMs: Math.min(safeTotal, Math.max(Math.round(startSec * 1000) + 1, Math.round(endSec * 1000))),
      ...(phrases.length > 0 ? { phrases } : {}),
    });
    cursor = span.end + 1;
  }

  const normalizedEntries = clampMonotonicEntries(rawEntries, safeTotal);
  const candidate: CueAnchorMap = {
    version: CUE_ANCHOR_MAP_VERSION,
    audioHash,
    normalizationVersion,
    provenance: "provider_timestamps",
    confidence: "measured",
    totalDurationMs: safeTotal,
    cues: normalizedEntries,
  };

  const check = validateAnchorMap(candidate, {
    audioHash,
    normalizationVersion,
    actualDurationMs: safeTotal,
    cueCount: cueIds.length,
  });
  return check.valid ? candidate : fallback();
}

export function validateAnchorMap(
  map: CueAnchorMap | null | undefined,
  expected: {
    audioHash?: string;
    normalizationVersion?: number;
    actualDurationMs: number;
    cueCount: number;
    toleranceMs?: number;
  }
): { valid: boolean; reason?: string } {
  if (!map) return { valid: false, reason: "missing_anchor_map" };
  if (map.version !== CUE_ANCHOR_MAP_VERSION) {
    return { valid: false, reason: "version_mismatch" };
  }
  if (expected.audioHash && map.audioHash !== expected.audioHash) {
    return { valid: false, reason: "audio_hash_mismatch" };
  }
  if (
    typeof expected.normalizationVersion === "number" &&
    map.normalizationVersion !== expected.normalizationVersion
  ) {
    return { valid: false, reason: "normalization_version_mismatch" };
  }
  if (map.cues.length !== expected.cueCount) {
    return { valid: false, reason: "cue_count_mismatch" };
  }

  const tolerance = expected.toleranceMs ?? Math.max(350, expected.actualDurationMs * 0.05);
  if (
    !Number.isFinite(map.totalDurationMs) ||
    Math.abs(map.totalDurationMs - expected.actualDurationMs) > tolerance
  ) {
    return { valid: false, reason: "duration_drift" };
  }

  let prevEnd = 0;
  for (let i = 0; i < map.cues.length; i++) {
    const c = map.cues[i];
    if (!Number.isFinite(c.startMs) || !Number.isFinite(c.endMs)) {
      return { valid: false, reason: "non_finite_timestamp" };
    }
    if (c.startMs < 0 || c.endMs <= c.startMs) {
      return { valid: false, reason: "invalid_cue_interval" };
    }
    if (c.startMs < prevEnd) {
      return { valid: false, reason: "non_monotonic_cues" };
    }
    prevEnd = c.endMs;
  }

  if (prevEnd > expected.actualDurationMs + tolerance) {
    return { valid: false, reason: "cue_exceeds_duration" };
  }

  return { valid: true };
}
