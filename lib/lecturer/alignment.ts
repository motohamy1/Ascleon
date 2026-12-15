import type { BoardOp } from "@/types/lesson-board";
import type {
  CameraCue,
  ClinicalPhase,
  CueTimelineV2,
  ExhibitCue,
  GestureCue,
  InteractiveCue,
  OculusViseme,
  VisemeCue,
} from "@/types/lecturer";

const VISEME_STEP_MS = 60;

/**
 * Computes monotonic sentence start timestamps (`ms`), always starting with `0`.
 */
export function computeSentenceBoundariesMs(
  narrationScript: string,
  durationMs: number
): number[] {
  const safeDuration = Math.max(2000, Math.round(durationMs || 8000));
  const sentences = narrationScript
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) return [0];

  const weights = sentences.map((s) => Math.max(1, s.split(/\s+/).length));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const boundaries: number[] = [0];

  let cursor = 0;
  for (let i = 0; i < sentences.length - 1; i++) {
    cursor += Math.max(350, Math.round((weights[i] / totalWeight) * safeDuration));
    if (cursor < safeDuration) {
      boundaries.push(cursor);
    }
  }

  return boundaries;
}

function mapCharPairToViseme(ch: string, nextCh = ""): { viseme: OculusViseme; advance: number } {
  const pair = (ch + nextCh).toLowerCase();
  if (pair === "sh" || pair === "ch") return { viseme: "viseme_CH", advance: 2 };
  if (pair === "th" || pair === "dh") return { viseme: "viseme_TH", advance: 2 };

  const c = ch.toLowerCase();
  if ("pbmبم".includes(c)) return { viseme: "viseme_PP", advance: 1 };
  if ("fvف".includes(c)) return { viseme: "viseme_FF", advance: 1 };
  if ("ثذظ".includes(c)) return { viseme: "viseme_TH", advance: 1 };
  if ("tdتطدض".includes(c)) return { viseme: "viseme_DD", advance: 1 };
  if ("kgqcقكغخ".includes(c)) return { viseme: "viseme_kk", advance: 1 };
  if ("شج".includes(c)) return { viseme: "viseme_CH", advance: 1 };
  if ("szسصز".includes(c)) return { viseme: "viseme_SS", advance: 1 };
  if ("nlنل".includes(c)) return { viseme: "viseme_nn", advance: 1 };
  if ("rر".includes(c)) return { viseme: "viseme_RR", advance: 1 };
  if ("aاأإآع".includes(c)) return { viseme: "viseme_aa", advance: 1 };
  if ("eyيئى".includes(c)) return { viseme: "viseme_E", advance: 1 };
  if ("i".includes(c)) return { viseme: "viseme_I", advance: 1 };
  if ("oو".includes(c)) return { viseme: "viseme_O", advance: 1 };
  if ("u".includes(c)) return { viseme: "viseme_U", advance: 1 };
  if (/\s|[.,!?;:،؟\-]/.test(c)) return { viseme: "viseme_sil", advance: 1 };
  return { viseme: "viseme_aa", advance: 1 };
}

/**
 * Deterministic ~60ms English + Arabic grapheme-to-viseme track when forced alignment
 * is unavailable or timed out.
 */
export function buildHeuristicVisemeTrack(
  narrationScript: string,
  durationMs: number
): VisemeCue[] {
  const safeDuration = Math.max(1000, Math.round(durationMs || 8000));
  const clean = narrationScript.trim() || "lecture";
  const tokens: OculusViseme[] = [];

  for (let i = 0; i < clean.length; ) {
    const mapped = mapCharPairToViseme(clean[i], clean[i + 1] || "");
    tokens.push(mapped.viseme);
    i += mapped.advance;
  }

  const slotCount = Math.max(1, Math.floor(safeDuration / VISEME_STEP_MS));
  const track: VisemeCue[] = [];

  for (let s = 0; s < slotCount; s++) {
    const startMs = s * VISEME_STEP_MS;
    const endMs = s === slotCount - 1 ? safeDuration : (s + 1) * VISEME_STEP_MS;
    const tokenIdx = Math.min(
      tokens.length - 1,
      Math.floor((s / slotCount) * tokens.length)
    );
    const viseme = tokens[tokenIdx] ?? "viseme_sil";
    track.push({
      startMs,
      endMs,
      viseme,
      weight: viseme === "viseme_sil" ? 0 : 0.85,
    });
  }

  return track;
}

interface ElevenLabsAlignedWord {
  text?: string;
  start?: number;
  end?: number;
}

interface ElevenLabsAlignedChar {
  text?: string;
  start?: number;
  end?: number;
}

async function fetchAudioBufferForAlignment(audioUrl: string): Promise<ArrayBuffer> {
  if (audioUrl.startsWith("data:")) {
    const commaIdx = audioUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? audioUrl.slice(commaIdx + 1) : "";
    const buf = Buffer.from(base64, "base64");
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const res = await fetch(audioUrl, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Could not fetch audio for alignment (HTTP ${res.status})`);
  }
  return res.arrayBuffer();
}

/**
 * Aligns narration audio with exact timestamps via ElevenLabs Forced Alignment when configured,
 * falling back cleanly to deterministic grapheme alignment otherwise.
 */
export async function alignNarrationToVisemes(params: {
  audioUrl?: string;
  narrationScript: string;
  durationMs: number;
}): Promise<{
  visemeTrack: VisemeCue[];
  sentenceBoundariesMs: number[];
  provider: "elevenlabs" | "heuristic";
}> {
  const { audioUrl, narrationScript, durationMs } = params;
  const apiKey = process.env.ELEVENLABS_API_KEY;

  if (!apiKey || !audioUrl || process.env.VITEST) {
    return {
      visemeTrack: buildHeuristicVisemeTrack(narrationScript, durationMs),
      sentenceBoundariesMs: computeSentenceBoundariesMs(narrationScript, durationMs),
      provider: "heuristic",
    };
  }

  try {
    const audioBytes = await fetchAudioBufferForAlignment(audioUrl);
    const form = new FormData();
    form.append("file", new Blob([audioBytes], { type: "audio/wav" }), "beat.wav");
    form.append("text", narrationScript);

    const res = await fetch("https://api.elevenlabs.io/v1/forced-alignment", {
      method: "POST",
      headers: { "xi-api-key": apiKey },
      body: form,
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      throw new Error(`ElevenLabs alignment HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      characters?: ElevenLabsAlignedChar[];
      words?: ElevenLabsAlignedWord[];
    };

    const chars = Array.isArray(payload.characters) ? payload.characters : [];
    const words = Array.isArray(payload.words) ? payload.words : [];

    const visemeTrack: VisemeCue[] = [];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (!c.text || typeof c.start !== "number" || typeof c.end !== "number") continue;
      const mapped = mapCharPairToViseme(c.text, chars[i + 1]?.text || "");
      const startMs = Math.max(0, Math.round(c.start * 1000));
      const endMs = Math.max(startMs + 20, Math.round(c.end * 1000));
      visemeTrack.push({
        startMs,
        endMs,
        viseme: mapped.viseme,
        weight: mapped.viseme === "viseme_sil" ? 0 : 0.88,
      });
    }

    const boundaries: number[] = [0];
    for (let i = 0; i < words.length - 1; i++) {
      const w = words[i];
      const next = words[i + 1];
      if (w.text && /[.!?؟]$/.test(w.text.trim()) && typeof next?.start === "number") {
        boundaries.push(Math.max(0, Math.round(next.start * 1000)));
      }
    }

    if (visemeTrack.length === 0) {
      throw new Error("ElevenLabs forced alignment returned zero character timings");
    }

    return {
      visemeTrack,
      sentenceBoundariesMs:
        boundaries.length > 1
          ? boundaries
          : computeSentenceBoundariesMs(narrationScript, durationMs),
      provider: "elevenlabs",
    };
  } catch (err) {
    console.warn(
      "[Lecturer] Forced alignment unavailable, using heuristic viseme track:",
      err instanceof Error ? err.message : err
    );
    return {
      visemeTrack: buildHeuristicVisemeTrack(narrationScript, durationMs),
      sentenceBoundariesMs: computeSentenceBoundariesMs(narrationScript, durationMs),
      provider: "heuristic",
    };
  }
}

/**
 * Builds a unified 5-track `CueTimelineV2` anchored monotonically to `durationMs`.
 */
export function buildCueTimelineV2(params: {
  sectionIndex: number;
  clinicalPhase: ClinicalPhase;
  narrationScript: string;
  durationMs: number;
  boardOps: BoardOp[];
  exhibitId: string;
  hasQuiz: boolean;
  hasHighYield: boolean;
  visemeTrack: VisemeCue[];
  sentenceBoundariesMs: number[];
}): CueTimelineV2 {
  const {
    sectionIndex,
    clinicalPhase,
    durationMs,
    boardOps,
    exhibitId,
    hasQuiz,
    hasHighYield,
    visemeTrack,
    sentenceBoundariesMs,
  } = params;

  const safeDuration = Math.max(2000, Math.round(durationMs || 8000));
  const boundaries =
    sentenceBoundariesMs.length > 0 ? sentenceBoundariesMs : [0];

  // 1. Gesture Track
  const gestureTrack: GestureCue[] = [];
  if (sectionIndex === 0) {
    gestureTrack.push({ atMs: 0, clip: "explain_gesture" });
    if (safeDuration > 16_000) {
      gestureTrack.push({ atMs: 14_000, clip: "emphasize_beat" });
    }
    if (safeDuration > 22_000) {
      gestureTrack.push({ atMs: 18_500, clip: "point_board", targetExhibitId: exhibitId });
    }
  } else if (clinicalPhase === "recall_check") {
    gestureTrack.push({ atMs: 0, clip: "explain_gesture" });
    gestureTrack.push({ atMs: Math.round(safeDuration * 0.45), clip: "emphasize_beat" });
    gestureTrack.push({ atMs: Math.round(safeDuration * 0.8), clip: "think_chin" });
  } else {
    gestureTrack.push({ atMs: 0, clip: "point_board", targetExhibitId: exhibitId });
    gestureTrack.push({ atMs: Math.round(safeDuration * 0.3), clip: "explain_gesture" });
    gestureTrack.push({ atMs: Math.round(safeDuration * 0.68), clip: "emphasize_beat" });
  }

  // 2. Exhibit Reveal Track (skip Beat 0's 15s voice-only Spotlight when long enough)
  const exhibitStartMs =
    sectionIndex === 0 && safeDuration > 20_000 ? 15_000 : 400;
  const exhibitWindowMs = Math.max(1200, safeDuration - exhibitStartMs - 400);
  const opCount = Math.max(1, boardOps.length);
  const exhibitTrack: ExhibitCue[] = [];

  for (let i = 0; i < opCount; i++) {
    const op = boardOps[i];
    const progressRatio = opCount === 1 ? 0 : i / opCount;
    const atMs = Math.round(exhibitStartMs + progressRatio * exhibitWindowMs);
    const cueOp: ExhibitCue["op"] =
      op?.t === "data_chart"
        ? "reveal_curve"
        : op?.t === "flow" || op?.t === "cycle"
          ? "draw_stroke"
          : op?.t === "compare"
            ? "reveal_panel"
            : "highlight_pin";

    exhibitTrack.push({
      atMs,
      exhibitId,
      op: cueOp,
      progressMs: Math.max(450, Math.round(exhibitWindowMs / opCount)),
      payloadIndex: i,
    });
  }

  // 3. Camera Track
  const cameraTrack: CameraCue[] = [];
  if (sectionIndex === 0) {
    cameraTrack.push({ atMs: 0, mode: "spotlight", zoom: 1.0, easeMs: 600 });
    if (safeDuration > 20_000) {
      cameraTrack.push({
        atMs: 15_000,
        mode: "podium",
        focusExhibitId: exhibitId,
        zoom: 1.15,
        easeMs: 850,
      });
    }
  } else if (clinicalPhase === "recall_check") {
    cameraTrack.push({
      atMs: 0,
      mode: "podium",
      focusExhibitId: exhibitId,
      zoom: 0.55,
      easeMs: 900,
    });
  } else {
    cameraTrack.push({
      atMs: 0,
      mode: "podium",
      focusExhibitId: exhibitId,
      zoom: clinicalPhase === "mechanism" ? 1.22 : 1.12,
      easeMs: 750,
    });
  }

  // 4. Interactive Track
  const interactiveTrack: InteractiveCue[] = [];
  if (hasHighYield) {
    interactiveTrack.push({
      atMs: Math.round(safeDuration * 0.65),
      type: "note_toast",
      artifactId: `${exhibitId}-note`,
    });
  }
  if (hasQuiz) {
    interactiveTrack.push({
      atMs: Math.round(safeDuration * 0.96),
      type: "checkpoint_quiz",
      artifactId: `${exhibitId}-quiz`,
    });
  }

  return {
    visemeTrack,
    gestureTrack,
    exhibitTrack,
    cameraTrack,
    interactiveTrack,
    sentenceBoundariesMs: boundaries,
  };
}
