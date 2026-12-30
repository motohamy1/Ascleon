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
  }, 15_000);

  it("configures input/output transcription, 600ms HIGH VAD, omits enableAffectiveDialog, answerDepth, topicMap, hints, and all 7 Live tools", async () => {
    mockCreateAuthToken.mockResolvedValueOnce({ name: "auth_tokens/ephem_123" });
    const { POST } = await import("@/app/api/voice/token/route");

    const req = new Request("http://localhost/api/voice/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookTitle: "MRCP",
        pageNumber: 195,
        noisyPlace: false,
        answerDepth: "quick",
        pageText: "Evaluate CURB-65, SpO2, HbA1c, and prescribe amoxicillin or bisoprolol.",
        topicMap: [{ title: "Atrial Fibrillation", startPage: 190, endPage: 202 }],
      }),
    });

    const res = await POST(req as never);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.token).toBe("auth_tokens/ephem_123");
    expect(json.model).toBe("models/gemini-4-live");
    expect(json.teachingMode).toBe("tutor");
    expect(json.answerDepth).toBe("quick");
    expect(json.transportMode).toBe("constrained-ephemeral");
    expect(json.directApiKey).toBeUndefined();
    expect(json.systemInstruction).toBeUndefined();
    expect(json.toolDeclarations).toBeUndefined();

    const callArg = mockCreateAuthToken.mock.calls[0][0] as {
      config: {
        lockAdditionalFields?: string[];
        liveConnectConstraints: {
          model: string;
          config: Record<string, unknown>;
        };
      };
    };
    expect(callArg.config.lockAdditionalFields).toBeUndefined();
    expect(callArg.config.liveConnectConstraints.model).toBe("gemini-4-live");
    const liveCfg = callArg.config.liveConnectConstraints.config;
    const lockedInstruction =
      (liveCfg.systemInstruction as { parts?: Array<{ text?: string }> })?.parts?.[0]
        ?.text || "";
    expect(lockedInstruction).toContain("Atrial Fibrillation (pp. 190-202)");
    expect(lockedInstruction).toContain("NEVER output boilerplate consumer disclaimers");
    expect(lockedInstruction).toContain("MEDICAL VOCABULARY & ASR HINTS");
    expect(lockedInstruction).toContain("ANTI-REPETITION RULES");
    expect(liveCfg.enableAffectiveDialog).toBeUndefined();
    expect(liveCfg.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" });
    expect(liveCfg.contextWindowCompression).toEqual({
      triggerTokens: "24000",
      slidingWindow: { targetTokens: "14000" },
    });
    expect(liveCfg.outputAudioTranscription).toEqual({});
    expect(liveCfg.inputAudioTranscription).toEqual({});
    expect(liveCfg.realtimeInputConfig).toEqual({
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
        endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
        prefixPaddingMs: 200,
        silenceDurationMs: 600,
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
      "sketch_mechanism",
      "show_clinical_challenge",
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
    expect(json.retrievalMode).toBeUndefined();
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

describe("Medical domain hints, mentor depth, and LiveKit token/agent auth", () => {
  const VALID_BOOK_ID = "507f1f77bcf86cd799439011";

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "user_123" });
    mockCheckVoiceBudget.mockResolvedValue({ allowed: true });
    mockRetrieveEnrichedContext.mockResolvedValue({
      focalTopic: "Cardiology",
      authoritativeReferences: [],
      qbankVignettes: [],
      mnemonics: [],
      groundingSnippet: "",
    });
    mockBookFindById.mockReturnValue({
      select: () => ({
        lean: async () => ({
          clerkId: "user_123",
          title: "Harrison's Cardiology",
          domain: "Cardiology",
          totalPages: 250,
          blueprint: {
            authoritativeReferences: ["ESC Guidelines"],
            topicMap: {
              topics: [{ title: "Atrial Fibrillation", startPage: 10, endPage: 14 }],
            },
          },
        }),
      }),
    });
  });

  it("extracts clinical acronyms, drug suffixes, and topicMap titles capped at 40", async () => {
    const { extractMedicalDomainHints } = await import("@/lib/voice/mentor-engine");
    const fillerAcronyms = Array.from({ length: 45 }, (_, i) => `AB${String.fromCharCode(65 + (i % 26))}${i}`).join(" ");
    const hints = extractMedicalDomainHints({
      activeText: `Patient with STEMI, CURB-65, HbA1c, SpO2 given bisoprolol, lisinopril, atorvastatin, and amoxicillin. Acute Pericarditis. ${fillerAcronyms}`,
      topicMap: [{ title: "Heart Failure Management", startPage: 1, endPage: 5 }],
      maxTerms: 40,
    });
    expect(hints.length).toBeLessThanOrEqual(40);
    expect(hints).toEqual(expect.arrayContaining(["STEMI", "CURB-65", "HbA1c", "SpO2"]));
  });

  it("adapts tutor instructions by answerDepth and includes Spoken Bridge rule", async () => {
    const { buildVoiceMentorSystemInstruction } = await import("@/lib/voice/mentor-engine");
    const quick = buildVoiceMentorSystemInstruction({
      bookTitle: "MRCP",
      pageNumber: 5,
      activeText: "STEMI presents with ST elevation on ECG.",
      language: "en",
      teachingMode: "tutor",
      answerDepth: "quick",
    });
    const normal = buildVoiceMentorSystemInstruction({
      bookTitle: "MRCP",
      pageNumber: 5,
      activeText: "STEMI presents with ST elevation on ECG.",
      language: "en",
      teachingMode: "tutor",
      answerDepth: "normal",
    });
    const deep = buildVoiceMentorSystemInstruction({
      bookTitle: "MRCP",
      pageNumber: 5,
      activeText: "STEMI presents with ST elevation on ECG.",
      language: "en",
      teachingMode: "tutor",
      answerDepth: "deep",
    });

    expect(quick).toContain("QUICK DEPTH");
    expect(quick).toContain("ANTI-REPETITION RULES");
    expect(quick).toContain("sketch_mechanism");
    expect(quick).toContain("show_clinical_challenge");
    expect(normal).toContain("NORMAL DEPTH");
    expect(deep).toContain("DEEP DEPTH");
  });

  it("signs and verifies HMAC agent tokens and rejects tampered or expired tokens", async () => {
    process.env.LIVEKIT_API_SECRET = "test-livekit-secret-key-1234567890";
    const { signVoiceAgentToken, verifyVoiceAgentToken } = await import(
      "@/lib/voice/agent-auth.server"
    );

    const token = signVoiceAgentToken({ userId: "user_123", bookId: VALID_BOOK_ID, ttlSeconds: 120 });
    expect(verifyVoiceAgentToken(token)).toEqual({ userId: "user_123", bookId: VALID_BOOK_ID });
    expect(verifyVoiceAgentToken(token + "x")).toBeNull();
    expect(verifyVoiceAgentToken("not.a.token")).toBeNull();

    vi.useFakeTimers();
    const shortToken = signVoiceAgentToken({ userId: "user_123", ttlSeconds: 60 });
    vi.advanceTimersByTime(61_000);
    expect(verifyVoiceAgentToken(shortToken)).toBeNull();
    vi.useRealTimers();
  });

  it("POST /api/voice/livekit-token returns available:false when env vars are missing", async () => {
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
    const { POST } = await import("@/app/api/voice/livekit-token/route");
    const req = new Request("http://localhost/api/voice/livekit-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookTitle: "MRCP", pageNumber: 12 }),
    });
    const res = await POST(req as never);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.available).toBe(false);
    expect(json.reason).toBe("livekit_not_configured");
  });

  it("POST /api/voice/livekit-token returns signed JWT with RoomAgentDispatch and no leaked secrets/prompts", async () => {
    process.env.LIVEKIT_URL = "wss://demo.livekit.cloud";
    process.env.LIVEKIT_API_KEY = "APIkeyTest123";
    process.env.LIVEKIT_API_SECRET = "SecretKeyTest123456789012345678901234";
    const { POST } = await import("@/app/api/voice/livekit-token/route");
    const req = new Request("http://localhost/api/voice/livekit-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookId: VALID_BOOK_ID,
        bookTitle: "MRCP",
        pageNumber: 12,
        answerDepth: "quick",
      }),
    });
    const res = await POST(req as never);
    const text = await res.text();
    const json = JSON.parse(text);

    expect(res.status).toBe(200);
    expect(json.available).toBe(true);
    expect(json.serverUrl).toBe("wss://demo.livekit.cloud");
    expect(json.agentName).toBe("ascleon-studio-mentor");
    expect(json.transportMode).toBe("livekit");
    expect(typeof json.token).toBe("string");
    expect(json.token.split(".").length).toBe(3);
    expect(json.systemInstruction).toBeUndefined();
    expect(json.agentToolsToken).toBeUndefined();
    expect(text).not.toContain("SecretKeyTest123456789012345678901234");
    expect(text).not.toContain("NEVER output boilerplate consumer disclaimers");
  });

  it("POST /api/voice/tools accepts valid x-ascleon-agent-token and rejects wrong-book or tampered tokens", async () => {
    process.env.LIVEKIT_API_SECRET = "SecretKeyTest123456789012345678901234";
    mockAuth.mockResolvedValue({ userId: null });
    mockRetrieveFromBookRAG.mockResolvedValueOnce({
      citedPages: [10],
      retrievalMode: "hybrid_semantic",
      goldStandardsFound: [],
      combinedContext: "Atrial fibrillation management...",
    });

    const { signVoiceAgentToken } = await import("@/lib/voice/agent-auth.server");
    const { POST } = await import("@/app/api/voice/tools/route");

    const validToken = signVoiceAgentToken({ userId: "user_123", bookId: VALID_BOOK_ID, ttlSeconds: 300 });
    const okReq = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ascleon-agent-token": validToken,
      },
      body: JSON.stringify({
        tool: "search_book_rag",
        bookId: VALID_BOOK_ID,
        activePage: 10,
        args: { query: "AFib" },
      }),
    });
    const okRes = await POST(okReq as never);
    expect(okRes.status).toBe(200);

    const wrongBookReq = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ascleon-agent-token": validToken,
      },
      body: JSON.stringify({
        tool: "search_book_rag",
        bookId: "507f1f77bcf86cd799439099",
        activePage: 10,
        args: { query: "AFib" },
      }),
    });
    const wrongBookRes = await POST(wrongBookReq as never);
    expect(wrongBookRes.status).toBe(403);

    const badTokenReq = new Request("http://localhost/api/voice/tools", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ascleon-agent-token": validToken + "tampered",
      },
      body: JSON.stringify({
        tool: "search_book_rag",
        bookId: VALID_BOOK_ID,
        activePage: 10,
        args: { query: "AFib" },
      }),
    });
    const badTokenRes = await POST(badTokenReq as never);
    expect(badTokenRes.status).toBe(401);
  });
});

describe("voice pedagogy-state (anti-amnesia anchor)", () => {
  it("classifies backchannels, audio checks, and don't-know replies accurately", async () => {
    const {
      isShortBackchannel,
      isAudioCheckUtterance,
      isDontKnowUtterance,
      extractPendingQuestion,
      advancePedagogyStateAfterChallenge,
      buildTutorStateAnchor,
      createInitialPedagogyState,
    } = await import("@/lib/voice/pedagogy-state");

    expect(isShortBackchannel("معاك")).toBe(true);
    expect(isShortBackchannel("تمام")).toBe(true);
    expect(isShortBackchannel("Explain Prinzmetal's angina mechanism")).toBe(false);

    expect(isAudioCheckUtterance("إنت سامعني دلوقتي؟")).toBe(true);
    expect(isAudioCheckUtterance("can you hear me?")).toBe(true);
    expect(isAudioCheckUtterance("What is the first-line treatment?")).toBe(false);

    expect(isDontKnowUtterance("مش عارف الإجابة")).toBe(true);
    expect(isDontKnowUtterance("I don't know")).toBe(true);

    // Casual check-ins should NOT lock a pending clinical question
    expect(extractPendingQuestion("ده بيعمل vasospasm. معايا لحد هنا؟")).toBeNull();
    // Real clinical question SHOULD be captured
    expect(
      extractPendingQuestion("تفتكر التشخيص الأقرب للحالة دي إيه؟ وإيه الدوا اللي تتجنب تديهوله تماماً؟")
    ).toContain("التشخيص الأقرب");

    const state = advancePedagogyStateAfterChallenge(
      createInitialPedagogyState(),
      "Nocturnal Chest Pain",
      "What is the diagnosis and avoided drug?"
    );
    const anchor = buildTutorStateAnchor(state, "مش عارف الإجابة");
    expect(anchor).toContain("Nocturnal Chest Pain");
    expect(anchor).toContain("What is the diagnosis and avoided drug?");
    expect(anchor).toContain("Do NOT restart the page");
  });
});

describe("GET /api/voice/livekit-health", () => {
  it("returns available:false when LIVEKIT_WORKER_ENABLED is unset and no health URL exists", async () => {
    process.env.LIVEKIT_URL = "wss://demo.livekit.cloud";
    process.env.LIVEKIT_API_KEY = "APIkeyTest123";
    process.env.LIVEKIT_API_SECRET = "SecretKeyTest123456789012345678901234";
    delete process.env.LIVEKIT_WORKER_ENABLED;
    delete process.env.LIVEKIT_WORKER_HEALTH_URL;
    (globalThis as Record<string, unknown>).__ascleonLiveKitHealth = undefined;

    const { GET } = await import("@/app/api/voice/livekit-health/route");
    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.available).toBe(false);
    expect(json.configured).toBe(true);
  });
});

describe("voice session-store.server", () => {
  it("stores and retrieves context for matching userId, isolates tenants, and expires by TTL", async () => {
    vi.useFakeTimers();
    try {
      const { saveVoiceSessionContext, getVoiceSessionContext } = await import(
        "@/lib/voice/session-store.server"
      );

      const sessionId = saveVoiceSessionContext({
        userId: "user_alpha",
        bookId: "book_1",
        systemInstruction: "You are a cardiology mentor.",
        activePageText: "ACS chest pain page 121.",
        ttlMs: 5_000,
      });

      expect(getVoiceSessionContext(sessionId, "user_alpha")).toEqual({
        systemInstruction: "You are a cardiology mentor.",
        activePageText: "ACS chest pain page 121.",
      });

      // Tenant isolation
      expect(getVoiceSessionContext(sessionId, "user_beta")).toBeNull();

      // Expiration
      vi.advanceTimersByTime(5_001);
      expect(getVoiceSessionContext(sessionId, "user_alpha")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
