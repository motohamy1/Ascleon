import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mockAuth = vi.fn();
const mockCheckVoiceBudget = vi.fn();
const mockCreateAuthToken = vi.fn();
const mockRetrieveFromBookRAG = vi.fn();
const mockRetrieveEnrichedContext = vi.fn();
const mockBookFindById = vi.fn();
const mockBookSegmentFind = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("@/lib/usage.server", () => ({
  checkVoiceBudget: (userId: string) => mockCheckVoiceBudget(userId),
}));

vi.mock("@/database/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/database/models/book.model", () => ({
  default: {
    findById: (...args: unknown[]) => mockBookFindById(...args),
  },
}));

vi.mock("@/database/models/book-segment.model", () => ({
  default: {
    find: (...args: unknown[]) => mockBookSegmentFind(...args),
  },
}));

vi.mock("@/lib/ai/rag/book-rag-retriever", () => ({
  retrieveFromBookRAG: (...args: unknown[]) => mockRetrieveFromBookRAG(...args),
}));

vi.mock("@/lib/ai/knowledge/knowledge-retriever", () => ({
  retrieveEnrichedContext: (...args: unknown[]) => mockRetrieveEnrichedContext(...args),
}));

vi.mock("@/lib/ai/agent-harness", () => ({
  runStudyAgent: vi.fn(),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      authTokens = {
        create: (args: unknown) => mockCreateAuthToken(args),
      };
    },
  };
});

describe("POST /api/voice/token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "AIzaSy-secret-server-key-never-expose";
    mockAuth.mockResolvedValue({ userId: "user_123" });
    mockCheckVoiceBudget.mockResolvedValue({ allowed: true });
    mockRetrieveEnrichedContext.mockResolvedValue({
      focalTopic: "Cardiology",
      authoritativeReferences: [],
      qbankVignettes: [],
      mnemonics: [],
      groundingSnippet: "",
    });
  });

  it("never leaks GEMINI_API_KEY or directApiKey when authTokens.create fails", async () => {
    mockCreateAuthToken.mockRejectedValueOnce(new Error("IAM permission denied"));
    const { POST } = await import("@/app/api/voice/token/route");

    const req = new Request("http://localhost/api/voice/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookTitle: "MRCP", pageNumber: 195 }),
    });

    const res = await POST(req as never);
    const bodyText = await res.text();
    const json = JSON.parse(bodyText);

    expect(res.status).toBe(502);
    expect(json.directApiKey).toBeUndefined();
    expect(bodyText).not.toContain("AIzaSy-secret-server-key-never-expose");
  });

  it("configures input/output transcription, 1200ms VAD, teachingMode, topicMap, anti-disclaimer framing, and all 7 Live tools", async () => {
    mockCreateAuthToken.mockResolvedValueOnce({ name: "auth_tokens/ephem_123" });
    const { POST } = await import("@/app/api/voice/token/route");

    const req = new Request("http://localhost/api/voice/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookTitle: "MRCP",
        pageNumber: 195,
        noisyPlace: false,
        topicMap: [{ title: "Atrial Fibrillation", startPage: 190, endPage: 202 }],
      }),
    });

    const res = await POST(req as never);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.token).toBe("auth_tokens/ephem_123");
    expect(json.model).toBe("models/gemini-4-live");
    expect(json.teachingMode).toBe("tutor");
    expect(json.directApiKey).toBeUndefined();
    expect(json.systemInstruction).toContain("Atrial Fibrillation (pp. 190-202)");
    expect(json.systemInstruction).toContain("NEVER output boilerplate consumer disclaimers");

    const callArg = mockCreateAuthToken.mock.calls[0][0] as {
      config: { liveConnectConstraints: { model: string; config: Record<string, unknown> } };
    };
    expect(callArg.config.liveConnectConstraints.model).toBe("gemini-4-live");
    const liveCfg = callArg.config.liveConnectConstraints.config;
    expect(liveCfg.contextWindowCompression).toEqual({ slidingWindow: {} });
    expect(liveCfg.outputAudioTranscription).toEqual({});
    expect(liveCfg.inputAudioTranscription).toEqual({});
    expect(liveCfg.realtimeInputConfig).toEqual({
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
        endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
        prefixPaddingMs: 350,
        silenceDurationMs: 1200,
      },
    });
    const decls = (
      (liveCfg.tools as Array<{ functionDeclarations?: Array<{ name: string }> }>)?.[0]
        ?.functionDeclarations || []
    ).map((d) => d.name);
    expect(decls).toEqual([
      "get_current_study_page",
      "search_book_rag",
      "read_full_topic",
      "fetch_higher_authority_layer",
      "consult_deep_mentor",
      "navigate_and_teach_visual",
      "inspect_page_visual",
    ]);
  });

  it("disables automatic VAD when noisyPlace is true (hold-to-talk)", async () => {
    mockCreateAuthToken.mockResolvedValueOnce({ name: "auth_tokens/ephem_456" });
    const { POST } = await import("@/app/api/voice/token/route");

    const req = new Request("http://localhost/api/voice/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookTitle: "MRCP", pageNumber: 195, noisyPlace: true }),
    });

    const res = await POST(req as never);
    expect(res.status).toBe(200);

    const callArg = mockCreateAuthToken.mock.calls[0][0] as {
      config: { liveConnectConstraints: { config: Record<string, unknown> } };
    };
    const liveCfg = callArg.config.liveConnectConstraints.config as Record<string, unknown>;
    expect(liveCfg.realtimeInputConfig).toEqual({
      automaticActivityDetection: { disabled: true },
    });
    const decls = (
      (liveCfg.tools as Array<{ functionDeclarations?: Array<{ name: string }> }>)?.[0]
        ?.functionDeclarations || []
    ).map((d) => d.name);
    expect(decls).toContain("get_current_study_page");
    expect((callArg.config as Record<string, unknown>).uses).toBe(6);
  });
});

describe("POST /api/voice/tools", () => {
  const VALID_BOOK_ID = "507f1f77bcf86cd799439011";

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "user_123" });
    mockBookFindById.mockReturnValue({
      select: () => ({
        lean: async () => ({
          clerkId: "user_123",
          title: "Harrison's Principles",
          domain: "Cardiology",
          totalPages: 250,
          blueprint: {
            authoritativeReferences: ["ESC Guidelines"],
            topicMap: {
              topics: [
                { title: "Heart Failure", startPage: 10, endPage: 14 },
              ],
            },
          },
        }),
      }),
    });
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValueOnce({ userId: null });
    const { POST } = await import("@/app/api/voice/tools/route");
    const req = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool: "search_book_rag", args: { query: "preload" } }),
    });
    const res = await POST(req as never);
    expect(res.status).toBe(401);
  });

  it("executes search_book_rag across the book RAG index", async () => {
    mockRetrieveFromBookRAG.mockResolvedValueOnce({
      citedPages: [12, 13],
      retrievalMode: "hybrid_semantic",
      goldStandardsFound: ["ACEi improves mortality in HFrEF"],
      combinedContext: "--- [Page 12] ---\nFrank-Starling mechanism...",
    });
    const { POST } = await import("@/app/api/voice/tools/route");
    const req = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "search_book_rag",
        bookId: VALID_BOOK_ID,
        activePage: 5,
        args: { query: "Frank-Starling", topK: 3 },
      }),
    });
    const res = await POST(req as never);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.citedPages).toEqual([12, 13]);
    expect(json.retrievalMode).toBe("hybrid_semantic");
    expect(json.context).toContain("Frank-Starling mechanism");
  });

  it("executes read_full_topic by resolving topicMap page span and loading segments", async () => {
    mockBookSegmentFind.mockReturnValueOnce({
      sort: () => ({
        lean: async () => [
          {
            pageNumber: 10,
            content: "Heart failure pathophysiology begins with reduced cardiac output.",
            goldStandards: ["Measure BNP/NT-proBNP"],
          },
          {
            pageNumber: 11,
            content: "Neurohormonal activation via RAAS and sympathetic nervous system.",
            goldStandards: [],
          },
        ],
      }),
    });
    mockRetrieveEnrichedContext.mockResolvedValueOnce({
      focalTopic: "Heart Failure",
      authoritativeReferences: [
        {
          source: "ESC Heart Failure Guidelines",
          title: "GDMT Pillars",
          excerpt: "ARNI/ACEi, Beta-blocker, MRA, SGLT2i.",
          clinicalPearls: ["Quadruple therapy reduces mortality."],
        },
      ],
      qbankVignettes: [],
      mnemonics: [],
      groundingSnippet: "",
    });

    const { POST } = await import("@/app/api/voice/tools/route");
    const req = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "read_full_topic",
        bookId: VALID_BOOK_ID,
        activePage: 10,
        args: { topicTitle: "Heart Failure" },
      }),
    });
    const res = await POST(req as never);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.topicTitle).toBe("Heart Failure");
    expect(json.startPage).toBe(10);
    expect(json.endPage).toBe(14);
    expect(json.pagesContent).toContain("Page 10");
    expect(json.pagesContent).toContain("Page 11");
    expect(json.higherAuthorityPearls).toContain("ESC Heart Failure Guidelines");
  });

  it("executes fetch_higher_authority_layer cleanly", async () => {
    mockRetrieveEnrichedContext.mockResolvedValueOnce({
      focalTopic: "Heart Sounds",
      authoritativeReferences: [
        {
          source: "Braunwald's Heart Disease",
          title: "S2 Splitting",
          excerpt: "Physiologic splitting widens on inspiration.",
          clinicalPearls: ["Fixed split S2 is classic for ASD."],
        },
      ],
      qbankVignettes: [],
      mnemonics: [{ mnemonic: "ASD", expansion: "Always Split", rule: "Fixed split S2", clinicalContext: "" }],
      groundingSnippet: "Braunwald S2 splitting snippet",
    });

    const { POST } = await import("@/app/api/voice/tools/route");
    const req = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "fetch_higher_authority_layer",
        bookId: VALID_BOOK_ID,
        activePage: 10,
        args: { topic: "S2 splitting" },
      }),
    });
    const res = await POST(req as never);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.focalTopic).toBe("Heart Sounds");
    expect(json.references[0].source).toBe("Braunwald's Heart Disease");
    expect(json.mnemonics[0].mnemonic).toBe("ASD");
  });
});

function loadWorkletClass(relativePath: string) {
  const fullPath = path.resolve(process.cwd(), relativePath);
  const code = fs.readFileSync(fullPath, "utf8");
  let registeredClass: (new () => {
    port: { onmessage?: (e: { data: unknown }) => void; postMessage: (d: unknown) => void };
    process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  }) | null = null;

  class BaseProcessor {
    port = {
      onmessage: undefined as ((e: { data: unknown }) => void) | undefined,
      postMessage: () => {},
    };
  }

  const fn = new Function("AudioWorkletProcessor", "sampleRate", "registerProcessor", code);
  fn(
    BaseProcessor,
    16000,
    (_name: string, cls: typeof registeredClass) => {
      registeredClass = cls;
    }
  );
  return registeredClass!;
}

describe("AudioWorklet DSP processors", () => {
  it("pcm-recorder streams fixed 20ms (320-sample) chunks without gating quiet speech", () => {
    const Recorder = loadWorkletClass("public/worklets/pcm-recorder.js");
    const proc = new Recorder();
    const posted: Array<{ type: string; buffer?: ArrayBuffer }> = [];
    proc.port.postMessage = (d) => posted.push(d as { type: string; buffer?: ArrayBuffer });

    // Feed 640 samples of quiet speech (0.01 amplitude, well below old 0.025 gate)
    const quietSpeech = new Float32Array(640).fill(0.01);
    proc.process([[quietSpeech]], []);

    const audioMsgs = posted.filter((m) => m.type === "audio");
    expect(audioMsgs).toHaveLength(2);
    expect(audioMsgs[0].buffer?.byteLength).toBe(640); // 320 samples * 2 bytes

    const pcm = new Int16Array(audioMsgs[0].buffer!);
    expect(pcm[0]).toBeGreaterThan(0); // Not zeroed out by a gate
  });

  it("pcm-player buffers 100ms before playback, drains on turn end, and flushes cleanly", () => {
    const Player = loadWorkletClass("public/worklets/pcm-player.js");
    const proc = new Player();
    const states: Array<{ type: string; playing?: boolean; underruns?: number }> = [];
    proc.port.postMessage = (d) =>
      states.push(d as { type: string; playing?: boolean; underruns?: number });

    // Send 1200 samples (50ms < 100ms prebuffer) -> should stay silent while buffering
    const smallChunk = new Int16Array(1200).fill(10000);
    proc.port.onmessage?.({ data: { type: "audio", buffer: smallChunk.buffer } });

    const out1 = new Float32Array(128);
    proc.process([], [[out1]]);
    expect(out1[0]).toBe(0);

    // Send another 1200 samples -> reaches 2400 (100ms), starts playing
    const chunk2 = new Int16Array(1200).fill(10000);
    proc.port.onmessage?.({ data: { type: "audio", buffer: chunk2.buffer } });

    const out2 = new Float32Array(128);
    proc.process([], [[out2]]);
    expect(out2[0]).toBeGreaterThan(0.2);

    // Flush mid-playback -> fades out and stops immediately
    proc.port.onmessage?.({ data: { command: "flush" } });
    const out3 = new Float32Array(128);
    proc.process([], [[out3]]);
    expect(out3[100]).toBe(0);
    expect(states.some((s) => s.type === "playback_state" && s.playing === false)).toBe(true);
  });

  it("pcm-player settles playback_state to playing:false when drain arrives after an empty-queue underrun", () => {
    const Player = loadWorkletClass("public/worklets/pcm-player.js");
    const proc = new Player();
    const states: Array<{ type: string; playing?: boolean; underruns?: number }> = [];
    proc.port.postMessage = (d) =>
      states.push(d as { type: string; playing?: boolean; underruns?: number });

    // 2560 samples exceeds 2400 prebuffer and leaves 0 samples after 20 blocks
    const chunk = new Int16Array(2560).fill(9000);
    proc.port.onmessage?.({ data: { type: "audio", buffer: chunk.buffer } });

    const out = new Float32Array(128);
    for (let i = 0; i < 21; i++) {
      proc.process([], [[out]]);
    }

    expect(states.some((s) => s.type === "playback_state" && s.playing === true)).toBe(true);

    // Server turn completes while queue is empty and processor re-entered buffering mode on underrun
    const prevStoppedCount = states.filter(
      (s) => s.type === "playback_state" && s.playing === false
    ).length;
    proc.port.onmessage?.({ data: { command: "drain" } });
    proc.process([], [[out]]);

    const nextStoppedCount = states.filter(
      (s) => s.type === "playback_state" && s.playing === false
    ).length;
    expect(nextStoppedCount).toBeGreaterThan(prevStoppedCount);
  });

  it("pcm-player settles playback_state to playing:false on drain even when queue was already empty", () => {
    const Player = loadWorkletClass("public/worklets/pcm-player.js");
    const proc = new Player();
    const states: Array<{ type: string; playing?: boolean; underruns?: number }> = [];
    proc.port.postMessage = (d) =>
      states.push(d as { type: string; playing?: boolean; underruns?: number });

    proc.port.onmessage?.({ data: { command: "drain" } });
    expect(states.some((s) => s.type === "playback_state" && s.playing === false)).toBe(true);
  });
});
