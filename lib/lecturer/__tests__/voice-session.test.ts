import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLecturerSession } from "@/hooks/useLecturerSession";

const addAnnotation = vi.fn();
vi.mock("@/components/reader/StudyWorkspaceContext", () => ({
  useStudyWorkspace: () => ({
    bookId: "book", bookTitle: "Medicine", currentPage: 3,
    setActiveLectureSessionId: vi.fn(), addAnnotation,
  }),
}));
vi.mock("@/hooks/useLessonAudioEngine", () => ({ warmLessonAudioContext: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

let lecture: ReturnType<typeof useLecturerSession>;
let root: Root;
let socket: Socket;
let player: Player;
const close = vi.fn();
function captureSocket(value: Socket) { socket = value; }
function capturePlayer(value: Player) { player = value; }
class Socket {
  static OPEN = 1;
  readyState = 1;
  send = vi.fn();
  close = vi.fn();
  onopen!: () => void;
  onmessage!: (event: { data: string }) => Promise<void>;
  onclose!: (event: { code: number }) => void;
  constructor() {
    captureSocket(this);
    void Promise.resolve().then(() => {
      this.onopen();
      void this.receive({ setupComplete: {} });
    });
  }
  receive(data: unknown) { return this.onmessage({ data: JSON.stringify(data) }); }
  frames() { return this.send.mock.calls.map(([frame]) => JSON.parse(frame)); }
}
class Player {
  constructor() { capturePlayer(this); }
  connect = vi.fn();
  disconnect = vi.fn();
  port = { postMessage: vi.fn(), onmessage: vi.fn<(event: unknown) => void>() };
}
const request = vi.fn(async (url: string, init: RequestInit) => {
  init?.signal?.throwIfAborted();
  return Response.json(
  url.endsWith("live-token") ? { token: "test" } : { session: { _id: "sid", scope: {} } }
); });
function Probe() {
  const state = useLecturerSession("en");
  useLayoutEffect(() => { lecture = state; });
  return null;
}
async function start() { await act(async () => { await lecture.startSession(); }); }
async function tick(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function tool(name: string, args: object) {
  await act(async () => { await socket.receive({ toolCall: { functionCalls: [{ id: "id", name, args }] } }); });
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("AudioWorkletNode", Player);
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {}, setTimeout, clearTimeout, atob, btoa,
    requestAnimationFrame: vi.fn(), cancelAnimationFrame: vi.fn(),
    AudioContext: class {
      state = "running";
      audioWorklet = { addModule: vi.fn() };
      createMediaStreamSource() { return { connect: vi.fn() }; }
      createGain() { return { gain: {}, connect: vi.fn(), disconnect: vi.fn() }; }
      close = close;
    },
  }));
  vi.stubGlobal("document", new EventTarget());
  // React mounts only the hook, never any host elements.
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: "DIV", ownerDocument: document });
  root = createRoot(container as unknown as HTMLElement);
  await act(async () => { root.render(createElement(Probe)); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps gesture-primed audio alive through startup", async () => {
  await start();
  expect(lecture.phase).toBe("live");
  expect(socket.frames()[1].clientContent.turns[0].parts[0].text).toContain("DIRECTOR_START");
  expect(close).not.toHaveBeenCalled();
});
it("does not block on an ignored mic prompt and stops a late stream", async () => {
  const mic = Promise.withResolvers<MediaStream>();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => mic.promise } });
  await act(async () => { void lecture.startSession(); });
  await tick(4000);
  expect(lecture.phase).toBe("live");
  const stop = vi.fn();
  mic.resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream);
  await tick(1);
  expect(stop).toHaveBeenCalled();
});

it("captures on explicit unmute after an ignored prompt without replacing the lecture", async () => {
  const track = { stop: vi.fn() };
  const getUserMedia = vi.fn().mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  await act(async () => { void lecture.startSession(); });
  await tick(4000);
  const original = socket;
  expect(lecture.liveVoice.isMuted).toBe(true);
  await act(async () => { lecture.liveVoice.toggleMute(); });
  expect(getUserMedia).toHaveBeenCalledTimes(2);
  expect(lecture.liveVoice.isMuted).toBe(false);
  player.port.onmessage({ data: { type: "audio", buffer: new ArrayBuffer(320) } });
  expect(socket.frames().at(-1).realtimeInput.audio).toBeDefined();
  expect(socket).toBe(original);
  expect(original.close).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("ignores stale startup after leaving the topic", async () => {
  const pending = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(pending.promise);
  await act(async () => { void lecture.startSession(); });
  await act(async () => lecture.resetToTopicPicker());
  pending.resolve(Response.json({ session: { _id: "old", scope: {} } }));
  await tick(1);
  expect(lecture.phase).toBe("idle");
});
const pcm = { modelTurn: { parts: [{ inlineData: { data: "AAE=" } }] } };
async function content(serverContent: object) {
  await act(async () => { await socket.receive({ serverContent }); });
}
function playback() {
  player.port.onmessage({ data: { type: "playback_state", playing: true } });
  player.port.onmessage({ data: { type: "level", rms: 0.25 } });
}
it("waits for turnComplete AND playback drain, then continues once with no mic", async () => {
  await start();
  expect(lecture.liveVoice.isMuted).toBe(true);
  await content({ ...pcm, generationComplete: true });
  playback();
  expect(player.port.postMessage).not.toHaveBeenCalledWith({ command: "drain" });
  await content({ turnComplete: true });
  await tick(1500);
  expect(socket.frames()).toHaveLength(2);
  await act(async () => player.port.onmessage({ data: { type: "playback_state", playing: false } }));
  await tick(1500);
  expect(socket.frames()[2].clientContent.turns[0].parts[0].text).toContain("DIRECTOR_CONTINUE");
});

it("bounds tool-only silence and exposes reconnect even after a retry", async () => {
  await start();
  await tool("set_lecturer_stage", { mode: "doctor_focus" });
  await content({ turnComplete: true });
  await tick(35000);
  expect(socket.frames().filter(f => f.clientContent)).toHaveLength(2);
  expect(lecture.liveVoice.status).toBe("error");
  expect(lecture.liveVoice.errorMessage).toMatch(/reconnect/i);
});

it("restarts the silence watchdog from the latest spoken question fragment", async () => {
  await start();
  await tick(10000);
  await content({ inputTranscription: { text: "Why does blood pressure" } });
  await tick(9000);
  await content({ inputTranscription: { text: "fall during shock?" } });
  await tick(11000);
  expect(socket.frames()).toHaveLength(2);
  await tick(2000);
  expect(JSON.stringify(socket.frames().at(-1))).toContain("DIRECTOR_RESUME");
  await tick(16000);
  expect(lecture.liveVoice.errorMessage).toMatch(/reconnect/i);
});

it("recovers a stalled turn after audio starts", async () => {
  await start();
  await content(pcm);
  playback();
  await tick(35000);
  expect(lecture.liveVoice.status).toBe("error");
});

it("resumes after auto reconnect without accepting late frames", async () => {
  await start();
  const old = socket;
  await act(async () => old.onclose({ code: 1006 }));
  await tick(1500);
  expect(socket).not.toBe(old);
  expect(JSON.stringify(socket.frames()[1])).toContain("DIRECTOR_RESUME");
  await act(async () => old.receive({ serverContent: pcm }));
  expect(lecture.liveVoice.status).toBe("listening");
});

it("pauses when another live mentor takes audio; no late tools or cues until resume", async () => {
  await start();
  await act(async () => { window.dispatchEvent(new CustomEvent("ascleon:audio-exclusive", { detail: { source: "live-voice" } })); });
  expect(lecture.isPaused).toBe(true);
  await tool("present_clinical_card", { title: "late" });
  await tick(35000);
  expect(lecture.canvasItems).toHaveLength(0);
  expect(socket.frames().filter(f => f.clientContent)).toHaveLength(1);
  await act(async () => lecture.togglePause());
  expect(JSON.stringify(socket.frames().at(-1))).toContain("DIRECTOR_RESUME");
});