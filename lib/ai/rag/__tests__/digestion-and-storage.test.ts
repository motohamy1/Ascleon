import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeEffectiveIngestionState } from "@/lib/ai/rag/ingestion-status";
import { resolvePdfLoadUrl } from "@/lib/storage/pdf-url";
import { clearModelCooldown, markModelCooldown } from "@/lib/ai/model-cooldown";

const mockConnectToDatabase = vi.fn();
const mockBookFindById = vi.fn();
const mockBookUpdateOne = vi.fn();
const mockSegmentFind = vi.fn();
const mockSegmentBulkWrite = vi.fn();
const mockGenerateContent = vi.fn();
const mockEmbedContent = vi.fn();

vi.mock("@/database/mongoose", () => ({
  connectToDatabase: () => mockConnectToDatabase(),
}));

vi.mock("@/database/models/book.model", () => ({
  default: {
    findById: (...args: unknown[]) => mockBookFindById(...args),
    updateOne: (...args: unknown[]) => mockBookUpdateOne(...args),
  },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: {
    find: (...args: unknown[]) => mockSegmentFind(...args),
    bulkWrite: (...args: unknown[]) => mockSegmentBulkWrite(...args),
  },
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: (...args: unknown[]) => mockGenerateContent(...args),
      embedContent: (...args: unknown[]) => mockEmbedContent(...args),
    };
  },
}));

import { runUniversalRagDigestion } from "@/lib/ai/rag/digestion-engine";

function makeLeanChain<T>(result: T) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    limit: () => chain,
    lean: async () => result,
  };
  return chain;
}

describe("Ingestion status, PDF proxy URL resolution, and RAG digestion resilience", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateContent.mockReset();
    mockEmbedContent.mockReset();
    mockEmbedContent.mockImplementation(async (req: any) => {
      const contents = Array.isArray(req?.contents) ? req.contents : [req?.contents];
      return {
        embeddings: contents.map(() => ({
          values: [1, 0, 0, 0],
        })),
      };
    });
    process.env.GEMINI_API_KEY = "test-gemini-key";
    for (const model of [
      "gemini-3.5-flash-lite",
      "gemini-3.6-flash",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
    ]) {
      clearModelCooldown(`gemini:${model}`);
    }
    mockConnectToDatabase.mockResolvedValue(undefined);
    mockBookUpdateOne.mockResolvedValue({ acknowledged: true, modifiedCount: 1 });
    mockSegmentBulkWrite.mockResolvedValue({ ok: 1 });
  });

  afterEach(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  describe("computeEffectiveIngestionState", () => {
    const now = 1_800_000_000_000;

    it("flags stale processing at 80% even when withHeadings > 0", () => {
      const state = computeEffectiveIngestionState({
        status: "processing",
        progress: 80,
        stage: "Enriching key pages (60/120)...",
        digestedPages: 121,
        segCount: 121,
        withHeadings: 1,
        updatedAt: new Date(now - 120_000),
        nowMs: now,
      });

      expect(state.status).toBe("stale");
      expect(state.needsReindex).toBe(true);
      expect(state.isStaleProcessing).toBe(true);
      expect(state.progress).toBe(80);
    });

    it("keeps active processing status when updated within 45 seconds", () => {
      const state = computeEffectiveIngestionState({
        status: "processing",
        progress: 80,
        stage: "Enriching key pages (60/120)...",
        digestedPages: 121,
        segCount: 121,
        withHeadings: 1,
        updatedAt: new Date(now - 10_000),
        nowMs: now,
      });

      expect(state.status).toBe("processing");
      expect(state.needsReindex).toBe(false);
      expect(state.isStaleProcessing).toBe(false);
      expect(state.progress).toBe(80);
    });

    it("treats stale processing with zero segments as completed", () => {
      const state = computeEffectiveIngestionState({
        status: "processing",
        progress: 10,
        stage: "Indexing...",
        digestedPages: 0,
        segCount: 0,
        withHeadings: 0,
        updatedAt: new Date(now - 180_000),
        nowMs: now,
      });

      expect(state.status).toBe("completed");
      expect(state.progress).toBe(100);
      expect(state.needsReindex).toBe(false);
    });

    it("returns completed unchanged for finished books", () => {
      const state = computeEffectiveIngestionState({
        status: "completed",
        progress: 100,
        stage: "completed",
        digestedPages: 50,
        segCount: 50,
        withHeadings: 50,
        withEmbeddings: 50,
        topicCount: 6,
        hasSyntheticTopics: false,
        updatedAt: new Date(now - 500_000),
        nowMs: now,
      });

      expect(state.status).toBe("completed");
      expect(state.needsReindex).toBe(false);
      expect(state.progress).toBe(100);
    });

    it("flags completed books with synthetic 'Section N' topics or 0 embeddings for reindex", () => {
      const synthetic = computeEffectiveIngestionState({
        status: "completed",
        progress: 100,
        stage: "completed",
        digestedPages: 285,
        segCount: 285,
        withHeadings: 120,
        withEmbeddings: 285,
        topicCount: 18,
        hasSyntheticTopics: true,
        updatedAt: new Date(now - 500_000),
        nowMs: now,
      });
      expect(synthetic.status).toBe("stale");
      expect(synthetic.needsReindex).toBe(true);

      const unembedded = computeEffectiveIngestionState({
        status: "completed",
        progress: 100,
        stage: "completed",
        digestedPages: 285,
        segCount: 285,
        withHeadings: 120,
        withEmbeddings: 0,
        topicCount: 18,
        hasSyntheticTopics: false,
        updatedAt: new Date(now - 500_000),
        nowMs: now,
      });
      expect(unembedded.status).toBe("stale");
      expect(unembedded.needsReindex).toBe(true);
    });
  });

  describe("resolvePdfLoadUrl", () => {
    it("proxies cross-origin Vercel Blob, R2, and Backblaze URLs via /api/storage/file", () => {
      const pubBlob = "https://abc123.public.blob.vercel-storage.com/test.pdf";
      const privBlob = "https://abc123.private.blob.vercel-storage.com/secret.pdf";
      const r2Url = "https://pub-123.r2.dev/books/mrcp.pdf";
      const b2Url = "https://f005.backblazeb2.com/file/ascleon/doc.pdf";

      expect(resolvePdfLoadUrl(pubBlob)).toBe(
        `/api/storage/file?url=${encodeURIComponent(pubBlob)}`
      );
      expect(resolvePdfLoadUrl(privBlob)).toBe(
        `/api/storage/file?url=${encodeURIComponent(privBlob)}`
      );
      expect(resolvePdfLoadUrl(r2Url)).toBe(
        `/api/storage/file?url=${encodeURIComponent(r2Url)}`
      );
      expect(resolvePdfLoadUrl(b2Url)).toBe(
        `/api/storage/file?url=${encodeURIComponent(b2Url)}`
      );
    });

    it("leaves already-proxied, relative, blob:, and data: URLs untouched", () => {
      const alreadyProxied = "/api/storage/file?url=https%3A%2F%2Fpub-123.r2.dev%2Fa.pdf";
      expect(resolvePdfLoadUrl(alreadyProxied)).toBe(alreadyProxied);
      expect(resolvePdfLoadUrl("/uploads/local.pdf")).toBe("/uploads/local.pdf");
      expect(resolvePdfLoadUrl("blob:http://localhost:3001/uuid")).toBe(
        "blob:http://localhost:3001/uuid"
      );
      expect(resolvePdfLoadUrl("data:application/pdf;base64,JVBERi0=")).toBe(
        "data:application/pdf;base64,JVBERi0="
      );
      expect(resolvePdfLoadUrl("")).toBe("");
    });
  });

  describe("runUniversalRagDigestion", () => {
    it("trips Stage 4 circuit breaker on persistent LLM failures and still completes at 100%", async () => {
      const segments = Array.from({ length: 12 }, (_, idx) => ({
        _id: `seg-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `CARDIOLOGY PAGE ${idx + 1}\nAortic stenosis causes systolic murmur radiating to carotids.`,
        headings: [],
        keyTerms: [],
        clinicalEntities: [],
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-1",
          title: "Essentials of MRCP",
          totalPages: 12,
          blueprint: {},
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      mockGenerateContent.mockRejectedValue(
        new Error("503 Service Unavailable: overloaded")
      );

      const ok = await runUniversalRagDigestion("book-1");
      expect(ok).toBe(true);

      const finalCall = mockBookUpdateOne.mock.calls.at(-1);
      expect(finalCall?.[1]?.$set).toMatchObject({
        ingestionStatus: "completed",
        ingestionProgress: 100,
        ingestionStage: "completed",
        digestedPages: 12,
      });
    });

    it("writes clinicalEntities for valid object and array payloads while ignoring hallucinated IDs", async () => {
      const segments = Array.from({ length: 12 }, (_, idx) => ({
        _id: `seg-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `RESPIRATORY PAGE ${idx + 1}\nPulmonary embolism raises right ventricular afterload.`,
        headings: ["Existing Heading"],
        keyTerms: ["pulmonary"],
        clinicalEntities: [],
        summary: "Existing summary",
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-2",
          title: "MRCP Respiratory",
          totalPages: 12,
          blueprint: {},
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      let callNum = 0;
      mockGenerateContent.mockImplementation(async () => {
        callNum++;
        // Call 1: Stage 2 domain profile
        if (callNum === 1) {
          return {
            text: JSON.stringify({
              primaryField: "Clinical Medicine",
              subField: "Pulmonology",
              domainBoundaries: ["Pediatrics"],
              pedagogicalStyle: "clinical_diagnostic",
              dynamicCanonicalReferences: [
                {
                  id: "ref-1",
                  source: "Harrison's",
                  type: "textbook",
                  title: "Harrison's Principles",
                  chapterOrSection: "PE",
                  excerpt: "Diagnostic pathway for PE.",
                  clinicalPearls: ["Use Wells criteria."],
                  relevanceTag: "pulmonology",
                },
              ],
            }),
          };
        }
        // Call 2: Stage 3 topic map
        if (callNum === 2) {
          return {
            text: JSON.stringify({
              totalDetectedTopics: 1,
              topics: [
                {
                  id: "pe",
                  title: "Pulmonary Embolism",
                  startPage: 1,
                  endPage: 12,
                  keyConcepts: ["V/Q mismatch"],
                  subtopics: ["CTPA"],
                },
              ],
              recommendedStartingTopicId: "pe",
            }),
          };
        }
        // Call 3: Stage 4 batch 1 returns standard { pages: [...] } plus a hallucinated ID
        if (callNum === 3) {
          return {
            text: JSON.stringify({
              pages: [
                {
                  id: "seg-1",
                  headings: ["Pulmonary Embolism"],
                  keyTerms: ["CTPA", "D-dimer"],
                  clinicalOrCoreEntities: ["Pulmonary embolism", "RV strain"],
                  goldStandards: ["CT pulmonary angiography"],
                  summary: "CTPA confirms PE in stable patients.",
                },
                {
                  id: "hallucinated-seg-999",
                  headings: ["Fake"],
                  keyTerms: ["fake"],
                  clinicalOrCoreEntities: ["Fake entity"],
                  goldStandards: [],
                  summary: "Should be skipped.",
                },
              ],
            }),
          };
        }
        // Call 4: Stage 4 batch 2 returns bare top-level JSON array [...]
        return {
          text: JSON.stringify([
            {
              id: "seg-7",
              headings: ["Asthma Exacerbation"],
              keyTerms: ["PEFR", "Salbutamol"],
              clinicalOrCoreEntities: ["Acute severe asthma"],
              goldStandards: ["Peak expiratory flow"],
              summary: "Management of acute severe asthma.",
            },
          ]),
        };
      });

      const ok = await runUniversalRagDigestion("book-2");
      expect(ok).toBe(true);

      const allOps = mockSegmentBulkWrite.mock.calls.flatMap((c) => c[0] as any[]);
      const stage4Ops = allOps.filter((op) => op.updateOne.update.$set.clinicalEntities);
      const writtenIds = stage4Ops.map((op) => op.updateOne.filter._id);
      expect(writtenIds).toContain("seg-1");
      expect(writtenIds).toContain("seg-7");
      expect(writtenIds).not.toContain("hallucinated-seg-999");

      const seg1Op = stage4Ops.find((op) => op.updateOne.filter._id === "seg-1");
      expect(seg1Op.updateOne.update.$set.clinicalEntities).toEqual([
        "Pulmonary embolism",
        "RV strain",
      ]);

      const seg7Op = stage4Ops.find((op) => op.updateOne.filter._id === "seg-7");
      expect(seg7Op.updateOne.update.$set.clinicalEntities).toEqual([
        "Acute severe asthma",
      ]);

      const chunkOps = allOps.filter((op) => Array.isArray(op.updateOne.update.$set.chunks));
      expect(chunkOps.length).toBeGreaterThan(0);
      expect(chunkOps[0].updateOne.update.$set.embeddingModel).toBe("gemini-embedding-001");
      expect(chunkOps[0].updateOne.update.$set.chunks[0].embedding).toHaveLength(4);
    });

    it("skips Stage 2 and 3 when domain profile and topicMap exist, preserves >=80% progress, and completes at 100%", async () => {
      const segments = Array.from({ length: 6 }, (_, idx) => ({
        _id: `seg-resume-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `NEUROLOGY PAGE ${idx + 1}\nMyasthenia gravis presents with fatigable weakness.`,
        headings: ["Myasthenia Gravis"],
        keyTerms: ["acetylcholine receptor"],
        clinicalEntities: idx < 3 ? ["Myasthenia gravis"] : [],
        summary: "Existing summary",
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-resume",
          title: "MRCP Neurology",
          domain: "Clinical Medicine",
          subspecialty: "Neurology",
          totalPages: 6,
          ingestionStatus: "processing",
          ingestionProgress: 80,
          blueprint: {
            primaryField: "Clinical Medicine",
            subField: "Neurology",
            domainBoundaries: ["Orthopedics"],
            fieldPedagogyStyle: "clinical_diagnostic",
            dynamicCanonicalReferences: [
              {
                id: "ref-neuro-1",
                source: "Adams and Victor",
                type: "textbook",
                title: "Principles of Neurology",
                chapterOrSection: "NMJ Disorders",
                excerpt: "Anti-AChR antibodies impair neuromuscular transmission.",
                clinicalPearls: ["Edrophonium / ice pack test"],
                relevanceTag: "neurology",
              },
            ],
            topicMap: {
              totalDetectedTopics: 1,
              topics: [
                {
                  id: "mg",
                  title: "Myasthenia Gravis",
                  startPage: 1,
                  endPage: 6,
                  keyConcepts: ["AChR antibodies"],
                  subtopics: ["Thymoma"],
                },
              ],
              recommendedStartingTopicId: "mg",
            },
          },
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          pages: [
            {
              id: "seg-resume-4",
              headings: ["Myasthenia Gravis"],
              keyTerms: ["Pyridostigmine"],
              clinicalOrCoreEntities: ["Myasthenic crisis"],
              goldStandards: ["Single-fiber EMG"],
              summary: "Single-fiber EMG is most sensitive.",
            },
          ],
        }),
      });

      const ok = await runUniversalRagDigestion("book-resume");
      expect(ok).toBe(true);
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);

      const progressValues = mockBookUpdateOne.mock.calls
        .map((c) => c[1]?.$set?.ingestionProgress)
        .filter((v): v is number => typeof v === "number");
      expect(progressValues.length).toBeGreaterThan(0);
      for (const val of progressValues) {
        expect(val).toBeGreaterThanOrEqual(80);
      }

      const finalCall = mockBookUpdateOne.mock.calls.at(-1);
      expect(finalCall?.[1]?.$set).toMatchObject({
        ingestionStatus: "completed",
        ingestionProgress: 100,
        ingestionStage: "completed",
      });
    });

    it("exits Stage 4 immediately when all bulk enrichment models are in cooldown and completes at 100%", async () => {
      const segments = Array.from({ length: 6 }, (_, idx) => ({
        _id: `seg-cool-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `RENAL PAGE ${idx + 1}\nNephrotic syndrome causes heavy proteinuria.`,
        headings: ["Nephrotic Syndrome"],
        keyTerms: ["proteinuria"],
        clinicalEntities: [],
        summary: "Existing summary",
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-cooled",
          title: "MRCP Nephrology",
          domain: "Clinical Medicine",
          subspecialty: "Nephrology",
          totalPages: 6,
          ingestionProgress: 80,
          blueprint: {
            primaryField: "Clinical Medicine",
            subField: "Nephrology",
            dynamicCanonicalReferences: [
              {
                id: "ref-renal-1",
                source: "Brenner & Rector",
                type: "textbook",
                title: "The Kidney",
                chapterOrSection: "Glomerular Disease",
                excerpt: "Minimal change disease.",
                clinicalPearls: ["Steroid responsive"],
                relevanceTag: "nephrology",
              },
            ],
            topicMap: {
              totalDetectedTopics: 1,
              topics: [
                {
                  id: "nephrotic",
                  title: "Nephrotic Syndrome",
                  startPage: 1,
                  endPage: 6,
                  keyConcepts: ["Proteinuria"],
                  subtopics: [],
                },
              ],
              recommendedStartingTopicId: "nephrotic",
            },
          },
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      for (const model of ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-4-hydrogen"]) {
        markModelCooldown(`gemini:${model}`, 60_000);
      }

      const ok = await runUniversalRagDigestion("book-cooled");
      expect(ok).toBe(true);
      expect(mockGenerateContent).not.toHaveBeenCalled();

      const finalCall = mockBookUpdateOne.mock.calls.at(-1);
      expect(finalCall?.[1]?.$set).toMatchObject({
        ingestionStatus: "completed",
        ingestionProgress: 100,
        ingestionStage: "completed",
      });
    });

    it("processes 100% of pages in contiguous windows without skipping and builds topics from pdfOutline when granular", async () => {
      const segments = Array.from({ length: 130 }, (_, idx) => ({
        _id: `seg-w-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `TOPIC ${Math.floor(idx / 10) + 1}\nClinical physiology and diagnostics on page ${idx + 1}.`,
        headings: [`Topic ${Math.floor(idx / 10) + 1}`],
        keyTerms: ["physiology", "diagnostics"],
        clinicalEntities: ["Entity"],
        summary: "Existing summary",
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-windowed",
          title: "MRCP Cardiology",
          domain: "Cardiology",
          subspecialty: "Arrhythmias",
          totalPages: 130,
          blueprint: {
            primaryField: "Cardiology",
            subField: "Arrhythmias",
            dynamicCanonicalReferences: [{ id: "r1", title: "Braunwald", source: "Braunwald", type: "textbook", chapterOrSection: "1", excerpt: "e", clinicalPearls: [], relevanceTag: "c" }],
          },
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      const windowPrompts: string[] = [];
      mockGenerateContent.mockImplementation(async (req: any) => {
        const prompt = req?.contents?.[0]?.parts?.[0]?.text || "";
        windowPrompts.push(prompt);
        const rangeMatch = prompt.match(/pages (\d+) to (\d+)/);
        const start = Number(rangeMatch?.[1] || 1);
        const end = Number(rangeMatch?.[2] || start);
        return {
          text: JSON.stringify({
            topics: [
              {
                id: `cardio-${start}-${end}`,
                title: `Cardiology Module ${start}`,
                startPage: start,
                endPage: end,
                keyConcepts: ["ECG"],
                subtopics: [],
              },
            ],
          }),
        };
      });

      const ok = await runUniversalRagDigestion("book-windowed");
      expect(ok).toBe(true);
      // 130 pages / 60 per window = 3 contiguous windows covering 1..60, 61..120, 121..130
      expect(windowPrompts).toHaveLength(3);
      expect(windowPrompts[0]).toContain("60 total, zero skipped");
      expect(windowPrompts[1]).toContain("60 total, zero skipped");
      expect(windowPrompts[2]).toContain("10 total, zero skipped");

      const bpUpdate = mockBookUpdateOne.mock.calls.find(
        (c) => c[1]?.$set?.blueprint?.topicMap?.version === 2
      );
      const topics = bpUpdate?.[1]?.$set?.blueprint?.topicMap?.topics || [];
      expect(topics.length).toBeGreaterThan(0);
      expect(topics.some((t: any) => /^section\s+\d+/i.test(t.title))).toBe(false);
    });

    it("uses granular pdfOutline directly for Stage 3 topicMap without LLM window calls", async () => {
      const segments = Array.from({ length: 30 }, (_, idx) => ({
        _id: `seg-out-${idx + 1}`,
        pageNumber: idx + 1,
        segmentIndex: idx,
        content: `Page ${idx + 1} content about cardiac conduction and bradyarrhythmias.`,
        headings: [],
        keyTerms: [],
        clinicalEntities: ["Conduction"],
      }));

      mockBookFindById.mockReturnValue({
        lean: async () => ({
          _id: "book-outline",
          title: "MRCP Essentials",
          domain: "Cardiology",
          subspecialty: "Electrophysiology",
          totalPages: 30,
          blueprint: {
            primaryField: "Cardiology",
            subField: "Electrophysiology",
            dynamicCanonicalReferences: [{ id: "r1", title: "Braunwald", source: "Braunwald", type: "textbook", chapterOrSection: "1", excerpt: "e", clinicalPearls: [], relevanceTag: "c" }],
            pdfOutline: [
              { title: "Sinus Node Physiology", pageNumber: 1, level: 0 },
              { title: "Bradyarrhythmias", pageNumber: 10, level: 0 },
              { title: "Atrioventricular Blocks", pageNumber: 18, level: 0 },
              { title: "Supraventricular Tachycardias", pageNumber: 24, level: 0 },
            ],
          },
        }),
      });
      mockSegmentFind.mockReturnValue(makeLeanChain(segments));

      const ok = await runUniversalRagDigestion("book-outline");
      expect(ok).toBe(true);
      expect(mockGenerateContent).not.toHaveBeenCalled();

      const bpUpdate = mockBookUpdateOne.mock.calls.find(
        (c) => c[1]?.$set?.blueprint?.topicMap?.version === 2
      );
      const topics = bpUpdate?.[1]?.$set?.blueprint?.topicMap?.topics || [];
      expect(topics.map((t: any) => t.title)).toEqual([
        "Sinus Node Physiology",
        "Bradyarrhythmias",
        "Atrioventricular Blocks",
        "Supraventricular Tachycardias",
      ]);
      expect(topics[1]).toMatchObject({ startPage: 10, endPage: 17 });
    });
  });
});
