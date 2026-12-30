import { callGeminiTtsAudioWithMeta } from "@/lib/whiteboard/ai-client";
import { parseWavDurationMs } from "@/lib/whiteboard/voice";
import {
  resolveProfessorVoiceId,
  type ProfessorVoiceId,
} from "./professor-voices";
import type { CharacterAlignment } from "./professor/alignment";

export type { CharacterAlignment };

export interface VoiceSynthesisParams {
  text: string;
  style: string;
  voiceId?: string;
  preferredModel?: string;
  strictPin?: boolean;
  allowFallbackOnPinFailure?: boolean;
  timeoutMs?: number;
}

export interface VoiceSynthesisResult {
  wavBuffer: Buffer;
  durationMs: number;
  model: string;
  voiceId: ProfessorVoiceId;
  provider?: "elevenlabs" | "gemini";
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  integratedRmsDb?: number;
  fallbackReason?: string;
  characterAlignment?: CharacterAlignment;
}

export interface WavValidationReport {
  valid: boolean;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmByteLength: number;
  durationMs: number;
  rmsDb: number;
  peak: number;
  reason?: string;
}

export interface VoiceProvider {
  readonly id: "gemini" | "elevenlabs";
  synthesizeSpeech(params: VoiceSynthesisParams): Promise<VoiceSynthesisResult>;
}

const DEFAULT_SAMPLE_RATE = 24_000;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SAMPLE = (CHANNELS * BITS_PER_SAMPLE) / 8;

interface ParsedWavPcm {
  pcm: Buffer;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

function parseWavPcm(buf: Buffer): ParsedWavPcm {
  if (
    buf.length >= 44 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WAVE"
  ) {
    let sampleRate = DEFAULT_SAMPLE_RATE;
    let channels = CHANNELS;
    let bitsPerSample = BITS_PER_SAMPLE;
    let offset = 12;

    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString("ascii", offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      const dataStart = offset + 8;

      if (chunkId === "fmt " && chunkSize >= 16 && dataStart + 16 <= buf.length) {
        channels = buf.readUInt16LE(dataStart + 2) || CHANNELS;
        sampleRate = buf.readUInt32LE(dataStart + 4) || DEFAULT_SAMPLE_RATE;
        bitsPerSample = buf.readUInt16LE(dataStart + 14) || BITS_PER_SAMPLE;
      } else if (chunkId === "data") {
        const end = Math.min(buf.length, dataStart + chunkSize);
        return {
          pcm: buf.subarray(dataStart, end),
          sampleRate,
          channels,
          bitsPerSample,
        };
      }

      offset = dataStart + chunkSize + (chunkSize % 2);
    }

    return {
      pcm: buf.subarray(44),
      sampleRate,
      channels,
      bitsPerSample,
    };
  }

  return {
    pcm: buf,
    sampleRate: DEFAULT_SAMPLE_RATE,
    channels: CHANNELS,
    bitsPerSample: BITS_PER_SAMPLE,
  };
}

function buildWavHeader(
  pcmByteLength: number,
  sampleRate = DEFAULT_SAMPLE_RATE,
  channels = CHANNELS,
  bitsPerSample = BITS_PER_SAMPLE
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmByteLength, 40);
  return header;
}

export function concatWavBuffers(
  buffers: Buffer[],
  gapMs = 140
): {
  wavBuffer: Buffer;
  totalDurationMs: number;
  segments: Array<{ startMs: number; endMs: number }>;
} {
  if (buffers.length === 0) {
    return {
      wavBuffer: buildWavHeader(0),
      totalDurationMs: 0,
      segments: [],
    };
  }

  const parsedList = buffers.map((b) => parseWavPcm(b));
  const sampleRate = parsedList[0].sampleRate || DEFAULT_SAMPLE_RATE;
  const channels = parsedList[0].channels || CHANNELS;
  const bitsPerSample = parsedList[0].bitsPerSample || BITS_PER_SAMPLE;
  const bytesPerSample = Math.max(1, (channels * bitsPerSample) / 8);
  const bytesPerSecond = sampleRate * bytesPerSample;

  const rawGapBytes = Math.round((Math.max(0, gapMs) / 1000) * bytesPerSecond);
  const alignedGapBytes = rawGapBytes - (rawGapBytes % bytesPerSample);
  const gapBuf = alignedGapBytes > 0 ? Buffer.alloc(alignedGapBytes) : Buffer.alloc(0);

  const chunks: Buffer[] = [];
  const segments: Array<{ startMs: number; endMs: number }> = [];
  let byteCursor = 0;

  for (let i = 0; i < parsedList.length; i++) {
    const pcm = parsedList[i].pcm;
    const startMs = Math.round((byteCursor / bytesPerSecond) * 1000);
    chunks.push(pcm);
    byteCursor += pcm.length;
    const isLast = i === parsedList.length - 1;
    if (!isLast && gapBuf.length > 0) {
      chunks.push(gapBuf);
      byteCursor += gapBuf.length;
    }
    const endMs = Math.max(
      startMs + 1,
      Math.round((byteCursor / bytesPerSecond) * 1000)
    );
    segments.push({ startMs, endMs });
  }

  const totalPcmBytes = chunks.reduce((acc, c) => acc + c.length, 0);
  const header = buildWavHeader(totalPcmBytes, sampleRate, channels, bitsPerSample);
  const wavBuffer = Buffer.concat([header, ...chunks], 44 + totalPcmBytes);
  const totalDurationMs = Math.round(
    (totalPcmBytes / (bytesPerSecond || DEFAULT_SAMPLE_RATE * BYTES_PER_SAMPLE)) * 1000
  );

  return { wavBuffer, totalDurationMs, segments };
}

export function validateWavBuffer(wavBuffer: Buffer): WavValidationReport {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      pcmByteLength: 0,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "buffer_too_short",
    };
  }
  const hasRiff =
    wavBuffer.toString("ascii", 0, 4) === "RIFF" &&
    wavBuffer.toString("ascii", 8, 12) === "WAVE";
  if (!hasRiff) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      pcmByteLength: 0,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "missing_riff_wave_header",
    };
  }

  const parsed = parseWavPcm(wavBuffer);
  if (parsed.sampleRate < 8_000 || parsed.sampleRate > 96_000) {
    return {
      valid: false,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      bitsPerSample: parsed.bitsPerSample,
      pcmByteLength: parsed.pcm.length,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "invalid_sample_rate",
    };
  }
  if (parsed.channels < 1 || parsed.channels > 2) {
    return {
      valid: false,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      bitsPerSample: parsed.bitsPerSample,
      pcmByteLength: parsed.pcm.length,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "unsupported_channel_count",
    };
  }
  if (parsed.bitsPerSample !== 16) {
    return {
      valid: false,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      bitsPerSample: parsed.bitsPerSample,
      pcmByteLength: parsed.pcm.length,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "unsupported_bit_depth",
    };
  }
  const frameBytes = Math.max(2, (parsed.channels * parsed.bitsPerSample) / 8);
  if (parsed.pcm.length === 0 || parsed.pcm.length % frameBytes !== 0) {
    return {
      valid: false,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      bitsPerSample: parsed.bitsPerSample,
      pcmByteLength: parsed.pcm.length,
      durationMs: 0,
      rmsDb: -Infinity,
      peak: 0,
      reason: "misaligned_or_empty_pcm",
    };
  }

  const sampleCount = Math.floor(parsed.pcm.length / 2);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = parsed.pcm.readInt16LE(i * 2) / 32768;
    if (!Number.isFinite(sample)) {
      return {
        valid: false,
        sampleRate: parsed.sampleRate,
        channels: parsed.channels,
        bitsPerSample: parsed.bitsPerSample,
        pcmByteLength: parsed.pcm.length,
        durationMs: 0,
        rmsDb: -Infinity,
        peak: 0,
        reason: "non_finite_sample",
      };
    }
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -Infinity;
  const durationMs = Math.round(
    (parsed.pcm.length / (parsed.sampleRate * frameBytes)) * 1000
  );

  return {
    valid: true,
    sampleRate: parsed.sampleRate,
    channels: parsed.channels,
    bitsPerSample: parsed.bitsPerSample,
    pcmByteLength: parsed.pcm.length,
    durationMs,
    rmsDb,
    peak,
  };
}

export function normalizeWavLoudness(
  wavBuffer: Buffer,
  targetRms = 0.158,
  fadeMs = 4
): Buffer {
  const parsed = parseWavPcm(wavBuffer);
  if (parsed.bitsPerSample !== 16 || parsed.pcm.length < 4) return wavBuffer;

  const sampleCount = Math.floor(parsed.pcm.length / 2);
  let sum = 0;
  for (let i = 0; i < sampleCount; i++) {
    sum += parsed.pcm.readInt16LE(i * 2) / 32768;
  }
  const dcOffset = sum / Math.max(1, sampleCount);

  // Remove DC offset and pre-compute float samples
  const samples = new Float32Array(sampleCount);
  let overallSumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = parsed.pcm.readInt16LE(i * 2) / 32768 - dcOffset;
    samples[i] = s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    overallSumSq += s * s;
  }

  const overallRms = Math.sqrt(overallSumSq / Math.max(1, sampleCount));
  if (overallRms < 1e-4 || peak < 1e-4) return wavBuffer;

  // Measure integrated RMS across active 20ms speech frames gated against overall RMS
  // so pauses AND isolated plosive spikes cannot skew loudness normalization across beats.
  const frameSamples = Math.max(1, Math.round((parsed.sampleRate * 0.02) * parsed.channels));
  const frameEnergies: Array<{ sumSq: number; len: number; rms: number }> = [];
  for (let start = 0; start < sampleCount; start += frameSamples) {
    const end = Math.min(sampleCount, start + frameSamples);
    let fSumSq = 0;
    for (let i = start; i < end; i++) {
      fSumSq += samples[i] * samples[i];
    }
    const len = Math.max(1, end - start);
    frameEnergies.push({ sumSq: fSumSq, len, rms: Math.sqrt(fSumSq / len) });
  }
  const sortedRms = frameEnergies.map((f) => f.rms).sort((a, b) => a - b);
  const medianRms = sortedRms[Math.floor(sortedRms.length * 0.5)] ?? overallRms;
  const gateThreshold = Math.max(0.005, medianRms * 0.45);
  let activeSumSq = 0;
  let activeSamples = 0;
  for (const f of frameEnergies) {
    if (f.rms >= gateThreshold) {
      activeSumSq += f.sumSq;
      activeSamples += f.len;
    }
  }

  const activeRms =
    activeSamples >= frameSamples
      ? Math.sqrt(activeSumSq / activeSamples)
      : overallRms;

  // Allow full target RMS gain even with occasional loud plosives; soft-knee limiter handles peaks smoothly
  const desiredGain = Math.min(targetRms / Math.max(1e-4, activeRms), 12.0);
  const outPcm = Buffer.alloc(parsed.pcm.length);
  const fadeSamples = Math.min(
    Math.floor(sampleCount / 8),
    Math.round((Math.max(0, fadeMs) / 1000) * parsed.sampleRate * parsed.channels)
  );

  for (let i = 0; i < sampleCount; i++) {
    let val = samples[i] * desiredGain;
    // Soft-knee limiter above 0.65 so isolated consonants never pull down an entire beat's volume
    const abs = Math.abs(val);
    if (abs > 0.65) {
      const sign = val < 0 ? -1 : 1;
      val = sign * (0.65 + 0.29 * Math.tanh((abs - 0.65) / 0.35));
    }
    if (fadeSamples > 0) {
      if (i < fadeSamples) val *= i / fadeSamples;
      else if (i >= sampleCount - fadeSamples) val *= (sampleCount - 1 - i) / fadeSamples;
    }
    const intVal = Math.max(-32768, Math.min(32767, Math.round(val * 32767)));
    outPcm.writeInt16LE(intVal, i * 2);
  }

  const header = buildWavHeader(
    outPcm.length,
    parsed.sampleRate,
    parsed.channels,
    parsed.bitsPerSample
  );
  return Buffer.concat([header, outPcm], 44 + outPcm.length);
}

export class GeminiVoiceProvider implements VoiceProvider {
  readonly id = "gemini" as const;

  async synthesizeSpeech(params: VoiceSynthesisParams): Promise<VoiceSynthesisResult> {
    const resolvedVoice = resolveProfessorVoiceId(params.voiceId);
    const { buffer: rawWav, model } = await callGeminiTtsAudioWithMeta({
      text: params.text,
      style: params.style,
      voiceId: resolvedVoice,
      preferredModel: params.preferredModel,
      strictPin: params.strictPin ?? false,
      allowFallbackOnPinFailure: params.allowFallbackOnPinFailure ?? true,
      timeoutMs: params.timeoutMs ?? 38_000,
    });
    const wavBuffer = normalizeWavLoudness(rawWav);
    const meta = validateWavBuffer(wavBuffer);

    return {
      wavBuffer,
      durationMs: meta.valid ? meta.durationMs : parseWavDurationMs(wavBuffer),
      model,
      voiceId: resolvedVoice,
      provider: "gemini",
      sampleRate: meta.sampleRate || DEFAULT_SAMPLE_RATE,
      channels: meta.channels || CHANNELS,
      bitsPerSample: meta.bitsPerSample || BITS_PER_SAMPLE,
      integratedRmsDb: Number.isFinite(meta.rmsDb) ? meta.rmsDb : undefined,
    };
  }
}

interface ElevenLabsRawAlignment {
  characters?: unknown;
  character_start_times_seconds?: unknown;
  character_end_times_seconds?: unknown;
}

function parseElevenLabsAlignment(raw: unknown): CharacterAlignment | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as ElevenLabsRawAlignment;
  if (
    !Array.isArray(obj.characters) ||
    !Array.isArray(obj.character_start_times_seconds) ||
    !Array.isArray(obj.character_end_times_seconds)
  ) {
    return undefined;
  }
  const len = obj.characters.length;
  if (
    len === 0 ||
    obj.character_start_times_seconds.length !== len ||
    obj.character_end_times_seconds.length !== len
  ) {
    return undefined;
  }
  const characters = obj.characters.map((c) => String(c));
  const starts = obj.character_start_times_seconds.map((n) => Number(n));
  const ends = obj.character_end_times_seconds.map((n) => Number(n));
  if (starts.some((n) => !Number.isFinite(n)) || ends.some((n) => !Number.isFinite(n))) {
    return undefined;
  }
  return {
    characters,
    characterStartTimesSeconds: starts,
    characterEndTimesSeconds: ends,
  };
}

const DEFAULT_ELEVEN_GEORGE = "JBFqnCBsd6RMkjVDRZzb";
const DEFAULT_ELEVEN_SARAH = "EXAVITQu4vr4xnSDxMaL";
const ELEVEN_QUOTA_COOLDOWN_MS = 30 * 60 * 1000;
const paidRestrictedElevenVoiceIds = new Set<string>();
let elevenLabsQuotaCooldownUntil = 0;

export function resetElevenLabsVoiceRestrictionCache(): void {
  paidRestrictedElevenVoiceIds.clear();
  elevenLabsQuotaCooldownUntil = 0;
}

function isQuotaExhaustedError(status: number, bodyText: string): boolean {
  if (status !== 401 && status !== 402 && status !== 429) return false;
  return /quota_exceeded|character_limit|exceeds your (?:character )?quota|insufficient_quota/i.test(
    bodyText
  );
}

function isPaidPlanRestriction(status: number, bodyText: string): boolean {
  if (status === 402) return true;
  if (status === 403) {
    return /payment_required|paid_plan_required|library voices/i.test(bodyText);
  }
  return false;
}

export class ElevenLabsVoiceProvider implements VoiceProvider {
  readonly id = "elevenlabs" as const;
  private readonly fallback = new GeminiVoiceProvider();

  private async requestElevenLabsVoice(args: {
    voiceId: string;
    apiKey: string;
    modelId: string;
    requestBody: string;
    resolvedVoice: ProfessorVoiceId;
    timeoutMs: number;
  }): Promise<
    | { ok: true; result: VoiceSynthesisResult }
    | { ok: false; paidPlanRequired: boolean; reason: string }
  > {
    const { voiceId, apiKey, modelId, requestBody, resolvedVoice, timeoutMs } = args;

    // Primary path: /with-timestamps returns 24kHz PCM + character-level alignment
    let timestampFallbackReason: string | undefined;
    try {
      const tsResp = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=pcm_24000`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "xi-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: requestBody,
          signal: AbortSignal.timeout(timeoutMs),
        }
      );

      if (tsResp.ok) {
        const payload = (await tsResp.json().catch(() => null)) as {
          audio_base64?: unknown;
          alignment?: unknown;
          normalized_alignment?: unknown;
        } | null;

        if (payload && typeof payload.audio_base64 === "string" && payload.audio_base64.length > 0) {
          const pcmBuf = Buffer.from(payload.audio_base64, "base64");
          const wavBuffer = normalizeWavLoudness(
            Buffer.concat([buildWavHeader(pcmBuf.length), pcmBuf])
          );
          const meta = validateWavBuffer(wavBuffer);
          if (meta.valid) {
            const characterAlignment =
              parseElevenLabsAlignment(payload.alignment) ||
              parseElevenLabsAlignment(payload.normalized_alignment);
            return {
              ok: true,
              result: {
                wavBuffer,
                durationMs: meta.durationMs,
                model: modelId,
                voiceId: resolvedVoice,
                provider: "elevenlabs",
                sampleRate: meta.sampleRate,
                channels: meta.channels,
                bitsPerSample: meta.bitsPerSample,
                integratedRmsDb: Number.isFinite(meta.rmsDb) ? meta.rmsDb : undefined,
                characterAlignment,
              },
            };
          }
          timestampFallbackReason = `elevenlabs_timestamps_invalid_wav:${meta.reason}`;
        } else {
          timestampFallbackReason = "elevenlabs_timestamps_missing_audio";
        }
      } else {
        const errBody = await tsResp.text().catch(() => "");
        if (isQuotaExhaustedError(tsResp.status, errBody)) {
          elevenLabsQuotaCooldownUntil = Date.now() + ELEVEN_QUOTA_COOLDOWN_MS;
          return {
            ok: false,
            paidPlanRequired: false,
            reason: `elevenlabs_quota_exceeded_http_${tsResp.status}`,
          };
        }
        if (isPaidPlanRestriction(tsResp.status, errBody)) {
          return {
            ok: false,
            paidPlanRequired: true,
            reason: `elevenlabs_timestamps_http_${tsResp.status}`,
          };
        }
        timestampFallbackReason = `elevenlabs_timestamps_http_${tsResp.status}`;
      }
    } catch (err) {
      timestampFallbackReason = `elevenlabs_timestamps_error:${err instanceof Error ? err.message : "unknown"}`;
    }

    // Secondary path: plain ElevenLabs PCM endpoint (disclosed fallbackReason)
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=pcm_24000`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: requestBody,
        signal: AbortSignal.timeout(timeoutMs),
      }
    );

    if (!resp.ok) {
      const errBody2 = await resp.text().catch(() => "");
      if (isQuotaExhaustedError(resp.status, errBody2)) {
        elevenLabsQuotaCooldownUntil = Date.now() + ELEVEN_QUOTA_COOLDOWN_MS;
        return {
          ok: false,
          paidPlanRequired: false,
          reason: `elevenlabs_quota_exceeded_http_${resp.status}`,
        };
      }
      return {
        ok: false,
        paidPlanRequired: isPaidPlanRestriction(resp.status, errBody2),
        reason: `elevenlabs_http_${resp.status}`,
      };
    }

    const pcmBuf = Buffer.from(await resp.arrayBuffer());
    const wavBuffer = normalizeWavLoudness(
      Buffer.concat([buildWavHeader(pcmBuf.length), pcmBuf])
    );
    const meta = validateWavBuffer(wavBuffer);
    if (!meta.valid) {
      return {
        ok: false,
        paidPlanRequired: false,
        reason: `elevenlabs_invalid_wav:${meta.reason}`,
      };
    }

    return {
      ok: true,
      result: {
        wavBuffer,
        durationMs: meta.durationMs,
        model: modelId,
        voiceId: resolvedVoice,
        provider: "elevenlabs",
        sampleRate: meta.sampleRate,
        channels: meta.channels,
        bitsPerSample: meta.bitsPerSample,
        integratedRmsDb: Number.isFinite(meta.rmsDb) ? meta.rmsDb : undefined,
        ...(timestampFallbackReason ? { fallbackReason: timestampFallbackReason } : {}),
      },
    };
  }

  async synthesizeSpeech(params: VoiceSynthesisParams): Promise<VoiceSynthesisResult> {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!apiKey) {
      const fb = await this.fallback.synthesizeSpeech(params);
      return { ...fb, fallbackReason: "elevenlabs_api_key_missing" };
    }
    if (Date.now() < elevenLabsQuotaCooldownUntil) {
      const fb = await this.fallback.synthesizeSpeech({
        ...params,
        preferredModel: params.preferredModel?.startsWith("gemini")
          ? params.preferredModel
          : undefined,
        strictPin: false,
      });
      return { ...fb, fallbackReason: "elevenlabs_quota_cooldown" };
    }

    const resolvedVoice = resolveProfessorVoiceId(params.voiceId);
    const premadeVoiceId =
      resolvedVoice === "Sulafat" ? DEFAULT_ELEVEN_SARAH : DEFAULT_ELEVEN_GEORGE;
    const configuredVoiceId =
      resolvedVoice === "Sulafat"
        ? process.env.ELEVENLABS_VOICE_SALMA?.trim() || premadeVoiceId
        : process.env.ELEVENLABS_VOICE_KAREEM?.trim() || premadeVoiceId;

    if (!configuredVoiceId) {
      const fb = await this.fallback.synthesizeSpeech(params);
      return { ...fb, fallbackReason: "elevenlabs_voice_id_missing" };
    }

    const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_multilingual_v2";
    const requestBody = JSON.stringify({
      text: params.text,
      model_id: modelId,
      voice_settings: {
        stability: 0.62,
        similarity_boost: 0.85,
        style: 0.2,
        use_speaker_boost: true,
      },
    });
    const timeoutMs = params.timeoutMs ?? 38_000;

    let usedPremadeFallback = false;
    if (
      configuredVoiceId !== premadeVoiceId &&
      !paidRestrictedElevenVoiceIds.has(configuredVoiceId)
    ) {
      const configuredRes = await this.requestElevenLabsVoice({
        voiceId: configuredVoiceId,
        apiKey,
        modelId,
        requestBody,
        resolvedVoice,
        timeoutMs,
      });
      if (configuredRes.ok) {
        return configuredRes.result;
      }
      if (configuredRes.paidPlanRequired) {
        paidRestrictedElevenVoiceIds.add(configuredVoiceId);
        usedPremadeFallback = true;
      } else {
        const fb = await this.fallback.synthesizeSpeech(params);
        return {
          ...fb,
          fallbackReason: configuredRes.reason,
        };
      }
    } else if (
      configuredVoiceId !== premadeVoiceId &&
      paidRestrictedElevenVoiceIds.has(configuredVoiceId)
    ) {
      usedPremadeFallback = true;
    }

    const premadeRes = await this.requestElevenLabsVoice({
      voiceId: premadeVoiceId,
      apiKey,
      modelId,
      requestBody,
      resolvedVoice,
      timeoutMs,
    });
    if (premadeRes.ok) {
      if (usedPremadeFallback) {
        const combinedReason = premadeRes.result.fallbackReason
          ? `elevenlabs_library_voice_paid_only_using_premade;${premadeRes.result.fallbackReason}`
          : "elevenlabs_library_voice_paid_only_using_premade";
        return {
          ...premadeRes.result,
          fallbackReason: combinedReason,
        };
      }
      return premadeRes.result;
    }

    const fb = await this.fallback.synthesizeSpeech({
      ...params,
      preferredModel: params.preferredModel?.startsWith("gemini")
        ? params.preferredModel
        : undefined,
      strictPin: false,
    });
    return {
      ...fb,
      fallbackReason: premadeRes.reason,
    };
  }
}

let cachedProvider: VoiceProvider | null = null;
let cachedProviderKey = "";

export function getLecturerVoiceProvider(): VoiceProvider {
  const configured = (process.env.LECTURER_TTS_PROVIDER || "gemini").trim().toLowerCase();
  const hasElevenKey = Boolean(process.env.ELEVENLABS_API_KEY?.trim());
  const useEleven = configured === "elevenlabs" && hasElevenKey;
  const cacheKey = useEleven ? "elevenlabs" : "gemini";
  if (cachedProvider && cachedProviderKey === cacheKey) {
    return cachedProvider;
  }
  cachedProviderKey = cacheKey;
  cachedProvider = useEleven ? new ElevenLabsVoiceProvider() : new GeminiVoiceProvider();
  return cachedProvider;
}
