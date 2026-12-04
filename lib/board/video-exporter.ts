"use client";

import {
  BOARD,
  BoardOpsLayout,
  paintBoardOpsToCanvas,
} from "@/lib/board/ops-layout";

export interface ExportLessonVideoOptions {
  aspect: "16:9" | "9:16";
  title: string;
  sectionTitle: string;
  durationMs: number;
  layout: BoardOpsLayout;
  audioUrl?: string;
  captions?: Array<{ text: string; startMs: number; endMs: number }>;
  capture3DFrame?: () => HTMLCanvasElement | null;
  onProgress?: (pct: number) => void;
}

export interface ExportLessonVideoResult {
  blob: Blob;
  filename: string;
  mimeType: string;
}

function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === "undefined") return "video/webm";
  const candidates = [
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "video/webm";
}

function wrapCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

/**
 * Exports a synchronized 2D Whiteboard + 3D Lab + WebAudio narrated clip
 * directly in the browser via MediaRecorder (no external FFmpeg worker needed).
 */
export async function exportLessonVideo(
  opts: ExportLessonVideoOptions
): Promise<ExportLessonVideoResult> {
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("MediaRecorder video export is not supported in this browser.");
  }

  const isVertical = opts.aspect === "9:16";
  const W = isVertical ? 720 : 1280;
  const H = isVertical ? 1280 : 720;

  const compCanvas = document.createElement("canvas");
  compCanvas.width = W;
  compCanvas.height = H;
  const ctx = compCanvas.getContext("2d");
  if (!ctx) throw new Error("Could not allocate video compositor canvas.");

  const boardCanvas = document.createElement("canvas");
  const has3D = Boolean(opts.capture3DFrame?.());

  const videoStream = compCanvas.captureStream(30);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  const combinedStream = new MediaStream();
  for (const track of videoStream.getVideoTracks()) {
    combinedStream.addTrack(track);
  }

  if (opts.audioUrl) {
    try {
      const resp = await fetch(opts.audioUrl);
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        audioCtx = new AudioCtx();
        const decoded = await audioCtx.decodeAudioData(arr.slice(0));
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = decoded;
        audioSource.connect(dest);
        for (const aTrack of dest.stream.getAudioTracks()) {
          combinedStream.addTrack(aTrack);
        }
      }
    } catch {
      // Proceed silently with visual-only video if audio fails to decode
    }
  }

  const mimeType = pickSupportedVideoMime();
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
  });

  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) {
      chunks.push(evt.data);
    }
  };

  const totalMs = Math.max(2500, Math.min(45_000, opts.durationMs));
  const ext = mimeType.includes("mp4") ? "mp4" : "webm";

  const drawFrame = (elapsedMs: number) => {
    const frac = Math.max(0, Math.min(1, elapsedMs / totalMs));

    ctx.fillStyle = "#0F0E10";
    ctx.fillRect(0, 0, W, H);

    // Subtle header banner
    ctx.fillStyle = "#FF4C00";
    ctx.beginPath();
    ctx.roundRect(24, 18, 128, 26, 13);
    ctx.fill();
    ctx.fillStyle = "#0F0E10";
    ctx.font = "900 12px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ASCLEON BOARD", 88, 31);

    ctx.fillStyle = "#F8FAFC";
    ctx.font = "700 18px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${opts.title} — ${opts.sectionTitle}`.slice(0, 62), 168, 31);

    const topY = 60;
    const footerH = 74;
    const contentH = H - topY - footerH - 16;

    paintBoardOpsToCanvas(boardCanvas, opts.layout, {
      targetW: 1200,
      targetH: Math.round((1200 * BOARD.h) / BOARD.w),
      fraction: frac,
      isPosterFull: false,
      includeTextForExport: true,
    });

    const snap3d = opts.capture3DFrame?.() || null;

    if (snap3d && has3D) {
      if (isVertical) {
        const boardH = Math.round(contentH * 0.48);
        const boxW = W - 48;
        ctx.drawImage(boardCanvas, 24, topY, boxW, boardH);
        ctx.drawImage(snap3d, 24, topY + boardH + 14, boxW, contentH - boardH - 14);
      } else {
        const leftW = Math.round((W - 60) * 0.56);
        const rightW = W - 60 - leftW;
        ctx.drawImage(boardCanvas, 24, topY, leftW, contentH);
        ctx.drawImage(snap3d, 36 + leftW, topY, rightW, contentH);
      }
    } else {
      ctx.drawImage(boardCanvas, 24, topY, W - 48, contentH);
    }

    // Active caption + progress bar footer
    const activeCap = opts.captions?.find(
      (c) => elapsedMs >= c.startMs && elapsedMs <= c.endMs
    )?.text;
    if (activeCap) {
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.font = "600 16px sans-serif";
      ctx.textAlign = "center";
      const lines = wrapCaption(ctx, activeCap, W - 80);
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, W / 2, H - 48 + idx * 20);
      });
    }

    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(24, H - 14, W - 48, 5);
    ctx.fillStyle = "#FF4C00";
    ctx.fillRect(24, H - 14, (W - 48) * frac, 5);
  };

  return await new Promise<ExportLessonVideoResult>((resolve, reject) => {
    recorder.onerror = () => {
      reject(new Error("Video encoding interrupted."));
    };
    recorder.onstop = () => {
      audioSource?.stop();
      audioCtx?.close().catch(() => {});
      const blob = new Blob(chunks, { type: mimeType });
      resolve({
        blob,
        filename: `ascleon-board-${opts.aspect.replace(":", "x")}.${ext}`,
        mimeType,
      });
    };

    recorder.start(250);
    audioSource?.start();
    const t0 = performance.now();

    const step = () => {
      const elapsed = performance.now() - t0;
      drawFrame(elapsed);
      opts.onProgress?.(Math.min(0.99, elapsed / totalMs));
      if (elapsed < totalMs) {
        requestAnimationFrame(step);
      } else {
        drawFrame(totalMs);
        opts.onProgress?.(1);
        recorder.stop();
      }
    };
    requestAnimationFrame(step);
  });
}
