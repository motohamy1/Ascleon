import { callGeminiTtsAudioWithMeta } from "@/lib/whiteboard/ai-client";
import { parseWavDurationMs } from "@/lib/whiteboard/voice";
import {
  resolveProfessorVoiceId,
  type ProfessorVoiceId,
} from "./professor-voices";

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

export function normalizeWavLoudness(
  wavBuffer: Buffer,
  targetRms = 0.14,
  fadeMs = 18
): Buffer {
  const parsed = parseWavPcm(wavBuffer);
  if (parsed.bitsPerSample !== 16 || parsed.pcm.length < 4) return wavBuffer;

  const sampleCount = Math.floor(parsed.pcm.length / 2);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = parsed.pcm.readInt16LE(i * 2) / 32768;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  if (rms < 1e-4 || peak < 1e-4) return wavBuffer;

  const desiredGain = Math.min(targetRms / rms, 0.89 / peak, 3.0);
  const outPcm = Buffer.alloc(parsed.pcm.length);
  const fadeSamples = Math.min(
    Math.floor(sampleCount / 4),
    Math.round((Math.max(0, fadeMs) / 1000) * parsed.sampleRate)
  );

  for (let i = 0; i < sampleCount; i++) {
    let val = (parsed.pcm.readInt16LE(i * 2) / 32768) * desiredGain;
    if (fadeSamples > 0) {
      if (i < fadeSamples) val *= i / fadeSamples;
      else if (i >= sampleCount - fadeSamples) val *= (sampleCount - 1 - i) / fadeSamples;
    }
    // Soft clip guard to prevent digital harshness
    if (val > 0.94) val = 0.94 + Math.tanh(val - 0.94) * 0.05;
    else if (val < -0.94) val = -0.94 + Math.tanh(val + 0.94) * 0.05;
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

class GeminiVoiceProvider implements VoiceProvider {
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

    return {
      wavBuffer,
      durationMs: parseWavDurationMs(wavBuffer),
      model,
      voiceId: resolvedVoice,
    };
  }
}

class ElevenLabsVoiceProvider implements VoiceProvider {
  readonly id = "elevenlabs" as const;
  private readonly fallback = new GeminiVoiceProvider();

  async synthesizeSpeech(params: VoiceSynthesisParams): Promise<VoiceSynthesisResult> {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!apiKey) {
      return this.fallback.synthesizeSpeech(params);
    }

    const resolvedVoice = resolveProfessorVoiceId(params.voiceId);
    const DEFAULT_ELEVEN_GEORGE = "JBFqnCBsd6RMkjVDRZzb";
    const DEFAULT_ELEVEN_SARAH = "EXAVITQu4vr4xnSDxMaL";
    const elevenVoiceId =
      resolvedVoice === "Sulafat"
        ? process.env.ELEVENLABS_VOICE_SALMA?.trim() || DEFAULT_ELEVEN_SARAH
        : process.env.ELEVENLABS_VOICE_KAREEM?.trim() || DEFAULT_ELEVEN_GEORGE;

    if (!elevenVoiceId) {
      return this.fallback.synthesizeSpeech(params);
    }

    const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_multilingual_v2";
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${elevenVoiceId}?output_format=pcm_24000`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: params.text,
          model_id: modelId,
          voice_settings: {
            stability: 0.62,
            similarity_boost: 0.85,
            style: 0.2,
            use_speaker_boost: true,
          },
        }),
        signal: AbortSignal.timeout(params.timeoutMs ?? 38_000),
      }
    );

    if (!resp.ok) {
      return this.fallback.synthesizeSpeech(params);
    }

    const pcmBuf = Buffer.from(await resp.arrayBuffer());
    const wavBuffer = normalizeWavLoudness(
      Buffer.concat([buildWavHeader(pcmBuf.length), pcmBuf])
    );
    return {
      wavBuffer,
      durationMs: parseWavDurationMs(wavBuffer),
      model: modelId,
      voiceId: resolvedVoice,
    };
  }
}

let cachedProvider: VoiceProvider | null = null;

export function getLecturerVoiceProvider(): VoiceProvider {
  const configured = (process.env.LECTURER_TTS_PROVIDER || "gemini").trim().toLowerCase();
  if (configured === "elevenlabs" && process.env.ELEVENLABS_API_KEY?.trim()) {
    if (!cachedProvider || cachedProvider.id !== "elevenlabs") {
      cachedProvider = new ElevenLabsVoiceProvider();
    }
    return cachedProvider;
  }
  if (!cachedProvider || cachedProvider.id !== "gemini") {
    cachedProvider = new GeminiVoiceProvider();
  }
  return cachedProvider;
}
