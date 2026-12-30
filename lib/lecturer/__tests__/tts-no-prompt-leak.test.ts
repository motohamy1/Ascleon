import { afterEach, describe, expect, it, vi } from "vitest";
import { callGeminiTtsAudioWithMeta } from "@/lib/whiteboard/ai-client";
import { mergeClientScopedPages } from "@/lib/lecturer/live-director";

describe("TTS prompt leak guard & live PDF page priority", () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  it("sends pure verbatim transcript text to Gemini TTS with zero Director's Notes wrapper", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    let capturedBody: string | undefined;

    const pcm = Buffer.alloc(4800, 1);
    globalThis.fetch = vi.fn(async (_url, init) => {
      capturedBody = String(init?.body || "");
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: "audio/pcm",
                      data: pcm.toString("base64"),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const transcript = "تخيل معايا مريض جاي الطوارئ بألم شديد في صدره.";
    await callGeminiTtsAudioWithMeta({
      text: transcript,
      style: "warm, grounded Egyptian medical university professor in Egyptian Colloquial Arabic",
      voiceId: "Charon",
    });

    const parsed = JSON.parse(capturedBody || "{}");
    const sentText = parsed?.contents?.[0]?.parts?.[0]?.text;
    expect(sentText).toBe(transcript);
    expect(sentText).not.toContain("Audio Profile");
    expect(sentText).not.toContain("Director's Notes");
    expect(sentText).not.toContain("Egyptian Colloquial");
    expect(sentText).not.toContain("Transcript:");
  });

  it("replaces shifted DB chunk content with live pdf.js page text when preferClientText=true", () => {
    const dbSegments = [
      {
        pageNumber: 147,
        content: "151 Figure 103: Takayasu arteritis Subclavian steal syndrome " + "x".repeat(200),
        headings: ["Subclavian Steal Syndrome"],
      },
    ];
    const clientPages = [
      {
        pageNumber: 147,
        content: "Figure 99: CXR Broad mediastinum in patient with aortic dissection.",
      },
    ];

    const merged = mergeClientScopedPages(dbSegments, clientPages, 145, 156, true);
    expect(merged[0].content).toContain("aortic dissection");
    expect(merged[0].content).not.toContain("Subclavian steal");
    expect(merged[0].headings).toBeUndefined();
  });
});
