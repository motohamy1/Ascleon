"use client";

import type { StudyLanguage } from "@/lib/language";
import type {
  CompactTopicEntry,
  VoiceAnswerDepth,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
} from "@/lib/voice/mentor-ui";

/**
 * Runtime server-binding modes that let Ascleon attach, proxy, or completely
 * remove server connectivity from client-side JS without changing UI code.
 *
 * - "constrained-ephemeral": Server mints a short-lived constrained token with
 *   all system instructions, tool schemas, and model settings locked server-side.
 *   Client sends only a minimal handshake frame (zero prompts/tools in browser JS).
 * - "relay": Client connects only to an Ascleon backend WebSocket relay URL so
 *   no third-party AI provider origin or token ever reaches the browser.
 * - "detached": Server bindings are completely removed from client execution
 *   (safe offline / isolated mode with zero external requests or leaked metadata).
 */
export type AiRuntimeMode = "constrained-ephemeral" | "relay" | "detached";

export interface VoiceSessionRequest {
  endpoint: string;
  bookId?: string;
  bookTitle: string;
  bookTopic?: string;
  pageNumber: number;
  pageText: string;
  selectedText?: string;
  authoritativeReferences?: unknown[];
  studyScope?: VoiceStudyScopeInput;
  topicMap?: CompactTopicEntry[];
  language?: StudyLanguage;
  teachingMode?: VoiceTeachingMode;
  answerDepth?: VoiceAnswerDepth;
  voiceName?: string;
  noisyPlace?: boolean;
  resumptionHandle?: string | null;
  extraBody?: Record<string, unknown>;
}

export interface VoiceSessionHandle {
  token: string;
  model: string;
  noisyPlace: boolean;
  transportMode: AiRuntimeMode;
  wsUrl?: string;
  expiresAt?: string;
}

export interface VoiceToolInvocationPayload {
  tool: string;
  bookId?: string;
  bookTitle: string;
  bookTopic?: string;
  activePage: number;
  studyScope?: VoiceStudyScopeInput;
  livePageText: string;
  language: StudyLanguage;
  args: Record<string, unknown>;
}

export interface VoiceTransportAdapter {
  readonly mode: AiRuntimeMode;
  isServerAttached(): boolean;
  acquireSession(
    request: VoiceSessionRequest,
    signal?: AbortSignal
  ): Promise<VoiceSessionHandle>;
  resolveSocketUrl(handle: VoiceSessionHandle): string;
  buildSetupFrame(
    handle: VoiceSessionHandle,
    resumptionHandle?: string | null
  ): Record<string, unknown>;
  invokeTool(
    payload: VoiceToolInvocationPayload,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>;
}

function readConfiguredMode(): AiRuntimeMode {
  const raw = (process.env.NEXT_PUBLIC_AI_RUNTIME_MODE || "").trim().toLowerCase();
  if (raw === "detached" || raw === "offline" || raw === "none") return "detached";
  if (raw === "relay" || raw === "proxy") return "relay";
  return "constrained-ephemeral";
}

function buildDirectConstrainedSocketUrl(token: string): string {
  const encoded = encodeURIComponent(token);
  const host = "generativelanguage.googleapis.com";
  const path =
    "/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";
  return `wss://${host}${path}?access_token=${encoded}`;
}

function assertAllowedRelayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") {
    throw new Error("Invalid voice relay protocol.");
  }
  return parsed.toString();
}

export class ConstrainedEphemeralVoiceAdapter implements VoiceTransportAdapter {
  readonly mode: AiRuntimeMode = "constrained-ephemeral";

  isServerAttached(): boolean {
    return true;
  }

  async acquireSession(
    request: VoiceSessionRequest,
    signal?: AbortSignal
  ): Promise<VoiceSessionHandle> {
    const res = await fetch(request.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: signal ?? AbortSignal.timeout(12_000),
      body: JSON.stringify({
        bookId: request.bookId,
        bookTitle: request.bookTitle,
        bookTopic: request.bookTopic,
        pageNumber: request.pageNumber,
        pageText: request.pageText,
        selectedText: request.selectedText,
        authoritativeReferences: request.authoritativeReferences,
        studyScope: request.studyScope,
        topicMap: (request.topicMap || []).slice(0, 50),
        language: request.language,
        teachingMode: request.teachingMode,
        answerDepth: request.answerDepth,
        voiceName: request.voiceName,
        noisyPlace: request.noisyPlace,
        resumptionHandle: request.resumptionHandle ?? null,
        ...(request.extraBody || {}),
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || `Server returned ${res.status}`);
    }

    const data = (await res.json()) as {
      token?: string;
      model?: string;
      noisyPlace?: boolean;
      expiresAt?: string;
      wsUrl?: string;
      transportMode?: AiRuntimeMode;
    };

    if (!data.token) {
      throw new Error("Voice session could not be initialized.");
    }

    return {
      token: data.token,
      model: data.model || "",
      noisyPlace: Boolean(data.noisyPlace),
      transportMode: data.transportMode || this.mode,
      wsUrl: data.wsUrl,
      expiresAt: data.expiresAt,
    };
  }

  resolveSocketUrl(handle: VoiceSessionHandle): string {
    if (handle.wsUrl) {
      return assertAllowedRelayUrl(handle.wsUrl);
    }
    return buildDirectConstrainedSocketUrl(handle.token);
  }

  buildSetupFrame(
    handle: VoiceSessionHandle,
    resumptionHandle?: string | null
  ): Record<string, unknown> {
    // System instruction, tool schemas, speechConfig, VAD, and compression are
    // all locked server-side inside the ephemeral token's liveConnectConstraints.
    // The client transmits only the minimal handshake fields.
    const setup: Record<string, unknown> = {};
    if (handle.model) {
      setup.model = handle.model;
    }
    if (resumptionHandle) {
      setup.sessionResumption = { handle: resumptionHandle };
    }
    return { setup };
  }

  async invokeTool(
    payload: VoiceToolInvocationPayload,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const res = await fetch("/api/voice/tools", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: signal ?? AbortSignal.timeout(16_000),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  }
}

export class RelayVoiceAdapter implements VoiceTransportAdapter {
  readonly mode: AiRuntimeMode = "relay";
  private readonly relayUrl: string;

  constructor(relayUrl?: string) {
    this.relayUrl = (relayUrl || process.env.NEXT_PUBLIC_VOICE_RELAY_URL || "").trim();
  }

  isServerAttached(): boolean {
    return Boolean(this.relayUrl);
  }

  async acquireSession(
    request: VoiceSessionRequest,
    signal?: AbortSignal
  ): Promise<VoiceSessionHandle> {
    if (!this.relayUrl) {
      throw new Error("Voice relay endpoint is not configured.");
    }
    const base = new ConstrainedEphemeralVoiceAdapter();
    const handle = await base.acquireSession(request, signal);
    return {
      ...handle,
      transportMode: "relay",
      wsUrl: handle.wsUrl || this.relayUrl,
    };
  }

  resolveSocketUrl(handle: VoiceSessionHandle): string {
    const baseUrl = assertAllowedRelayUrl(handle.wsUrl || this.relayUrl);
    const url = new URL(baseUrl);
    if (handle.token && !url.searchParams.has("token")) {
      url.searchParams.set("token", handle.token);
    }
    return url.toString();
  }

  buildSetupFrame(
    _handle: VoiceSessionHandle,
    resumptionHandle?: string | null
  ): Record<string, unknown> {
    return resumptionHandle
      ? { setup: { sessionResumption: { handle: resumptionHandle } } }
      : { setup: {} };
  }

  async invokeTool(
    payload: VoiceToolInvocationPayload,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const base = new ConstrainedEphemeralVoiceAdapter();
    return base.invokeTool(payload, signal);
  }
}

export class DetachedVoiceAdapter implements VoiceTransportAdapter {
  readonly mode: AiRuntimeMode = "detached";

  isServerAttached(): boolean {
    return false;
  }

  async acquireSession(): Promise<VoiceSessionHandle> {
    throw new Error("Live AI server connection is currently detached.");
  }

  resolveSocketUrl(): string {
    throw new Error("Live AI server connection is currently detached.");
  }

  buildSetupFrame(): Record<string, unknown> {
    return { setup: {} };
  }

  async invokeTool(): Promise<{
    ok: boolean;
    status: number;
    data: Record<string, unknown>;
  }> {
    return {
      ok: false,
      status: 503,
      data: { error: "Live AI server connection is currently detached." },
    };
  }
}

export function createVoiceTransportAdapter(
  mode: AiRuntimeMode = readConfiguredMode()
): VoiceTransportAdapter {
  switch (mode) {
    case "detached":
      return new DetachedVoiceAdapter();
    case "relay":
      return new RelayVoiceAdapter();
    case "constrained-ephemeral":
    default:
      return new ConstrainedEphemeralVoiceAdapter();
  }
}

let activeAdapter: VoiceTransportAdapter | null = null;
const modeListeners = new Set<(mode: AiRuntimeMode) => void>();

function notifyListeners(mode: AiRuntimeMode) {
  for (const listener of modeListeners) {
    listener(mode);
  }
}

export function getVoiceTransportAdapter(): VoiceTransportAdapter {
  if (!activeAdapter) {
    activeAdapter = createVoiceTransportAdapter();
  }
  return activeAdapter;
}

export function setVoiceTransportAdapter(adapter: VoiceTransportAdapter): void {
  activeAdapter = adapter;
  notifyListeners(adapter.mode);
}

/**
 * Runtime kill-switch / toggle: completely detaches the client JS from the AI
 * backend without unmounting UI components or throwing unhandled exceptions.
 */
export function detachAiServer(): void {
  setVoiceTransportAdapter(new DetachedVoiceAdapter());
}

/**
 * Re-attaches the client JS to the configured server adapter mode.
 */
export function attachAiServer(mode?: Exclude<AiRuntimeMode, "detached">): void {
  setVoiceTransportAdapter(createVoiceTransportAdapter(mode ?? readConfiguredMode()));
}

export function subscribeAiRuntimeMode(
  listener: (mode: AiRuntimeMode) => void
): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

export function getAiRuntimeMode(): AiRuntimeMode {
  return getVoiceTransportAdapter().mode;
}
