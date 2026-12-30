import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  ConstrainedEphemeralVoiceAdapter,
  DetachedVoiceAdapter,
  RelayVoiceAdapter,
  attachAiServer,
  detachAiServer,
  getAiRuntimeMode,
  getVoiceTransportAdapter,
  subscribeAiRuntimeMode,
} from "@/lib/client/ai-runtime-adapter";

describe("ai-runtime-adapter", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    attachAiServer("constrained-ephemeral");
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("builds a minimal setup frame without systemInstruction or tools", () => {
    const adapter = new ConstrainedEphemeralVoiceAdapter();
    const frame = adapter.buildSetupFrame(
      {
        token: "auth_tokens/abc",
        model: "models/gemini-4-live",
        noisyPlace: false,
        transportMode: "constrained-ephemeral",
      },
      "resume_123"
    ) as { setup: Record<string, unknown> };

    expect(frame.setup.model).toBe("models/gemini-4-live");
    expect(frame.setup.sessionResumption).toEqual({ handle: "resume_123" });
    expect(frame.setup.systemInstruction).toBeUndefined();
    expect(frame.setup.tools).toBeUndefined();
    expect(frame.setup.generationConfig).toBeUndefined();
  });

  it("completely detaches server connectivity without throwing unhandled errors on tool calls", async () => {
    const events: string[] = [];
    const unsubscribe = subscribeAiRuntimeMode((m) => events.push(m));

    detachAiServer();
    expect(getAiRuntimeMode()).toBe("detached");
    expect(getVoiceTransportAdapter()).toBeInstanceOf(DetachedVoiceAdapter);
    expect(getVoiceTransportAdapter().isServerAttached()).toBe(false);
    expect(events).toEqual(["detached"]);

    await expect(
      getVoiceTransportAdapter().acquireSession({
        endpoint: "/api/voice/token",
        bookTitle: "MRCP",
        pageNumber: 1,
        pageText: "test",
      })
    ).rejects.toThrow(/detached/i);

    const toolRes = await getVoiceTransportAdapter().invokeTool({
      tool: "search_book_rag",
      bookTitle: "MRCP",
      activePage: 1,
      livePageText: "test",
      language: "en",
      args: { query: "shock" },
    });
    expect(toolRes.ok).toBe(false);
    expect(toolRes.status).toBe(503);

    attachAiServer("constrained-ephemeral");
    expect(getAiRuntimeMode()).toBe("constrained-ephemeral");
    expect(events).toEqual(["detached", "constrained-ephemeral"]);
    unsubscribe();
  });

  it("supports a backend relay adapter that never exposes third-party origins", () => {
    const relay = new RelayVoiceAdapter("wss://voice.ascleon.app/ws");
    expect(relay.isServerAttached()).toBe(true);
    const url = relay.resolveSocketUrl({
      token: "opaque_tok",
      model: "",
      noisyPlace: false,
      transportMode: "relay",
    });
    expect(url).toBe("wss://voice.ascleon.app/ws?token=opaque_tok");
    expect(url).not.toContain("googleapis.com");
    expect(() =>
      relay.resolveSocketUrl({
        token: "opaque_tok",
        model: "",
        noisyPlace: false,
        transportMode: "relay",
        wsUrl: "https://not-a-ws.example.com",
      })
    ).toThrow(/Invalid voice relay protocol/i);
  });

  it("ignores any unexpected systemInstruction or toolDeclarations in token responses", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: "auth_tokens/ephem_999",
          model: "models/gemini-4-live",
          noisyPlace: true,
          transportMode: "constrained-ephemeral",
          systemInstruction: "SHOULD_BE_DROPPED",
          toolDeclarations: [{ name: "should_be_dropped" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const adapter = new ConstrainedEphemeralVoiceAdapter();
    const handle = await adapter.acquireSession({
      endpoint: "/api/voice/token",
      bookTitle: "Harrison",
      pageNumber: 42,
      pageText: "Sepsis",
    });

    expect(handle).toEqual({
      token: "auth_tokens/ephem_999",
      model: "models/gemini-4-live",
      noisyPlace: true,
      transportMode: "constrained-ephemeral",
      wsUrl: undefined,
      expiresAt: undefined,
    });
    expect("systemInstruction" in handle).toBe(false);
    expect("toolDeclarations" in handle).toBe(false);
  });
});
