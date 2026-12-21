import { describe, expect, it } from "vitest";
import { concatWavBuffers } from "@/lib/lecturer/voice-provider";

function makeSilentWav(durationMs: number, sampleRate = 24_000): Buffer {
  const numSamples = Math.round((durationMs / 1000) * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

describe("Voice Provider WAV concatenation", () => {
  it("merges multiple 24kHz mono WAV buffers with valid header and exact cue timings", () => {
    const cue1 = makeSilentWav(1000);
    const cue2 = makeSilentWav(1500);
    const merged = concatWavBuffers([cue1, cue2], 200);

    expect(merged.wavBuffer.toString("ascii", 0, 4)).toBe("RIFF");
    expect(merged.wavBuffer.toString("ascii", 8, 12)).toBe("WAVE");
    expect(merged.wavBuffer.readUInt32LE(24)).toBe(24_000);
    expect(merged.wavBuffer.readUInt16LE(22)).toBe(1);

    const dataSize = merged.wavBuffer.readUInt32LE(40);
    expect(dataSize).toBe(merged.wavBuffer.length - 44);
    expect(merged.totalDurationMs).toBe(2700);
    expect(merged.segments).toEqual([
      { startMs: 0, endMs: 1200 },
      { startMs: 1200, endMs: 2700 },
    ]);
  });

  it("handles empty buffer list safely", () => {
    const merged = concatWavBuffers([]);
    expect(merged.wavBuffer.length).toBe(44);
    expect(merged.totalDurationMs).toBe(0);
    expect(merged.segments).toEqual([]);
  });
});
