import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";
import {
  AutoSubscribe,
  ServerOptions,
  cli,
  defineAgent,
  llm,
  voice,
  type JobContext,
} from "@livekit/agents";
import * as google from "@livekit/agents-plugin-google";
import { EndSensitivity, Modality, StartSensitivity, ThinkingLevel } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env.local / .env first, then local package .env (without overriding explicit shell env)
dotenv.config({ path: path.resolve(__dirname, "../../../.env.local"), quiet: true });
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });
dotenv.config({ path: path.resolve(__dirname, "../.env"), quiet: true });

const AGENT_NAME = "ascleon-studio-mentor";

interface DispatchMetadata {
  bookId?: string;
  bookTitle?: string;
  bookTopic?: string;
  pageNumber?: number;
  studyScope?: {
    type?: "page" | "range" | "topic";
    startPage?: number;
    endPage?: number;
    topicTitle?: string;
  };
  language?: "en" | "ar" | "mixed";
  teachingMode?: "tutor" | "lecture" | "viva";
  answerDepth?: "quick" | "normal" | "deep";
  voiceName?: string;
  noisyPlace?: boolean;
  responseMode?: "spoken" | "silent";
  voiceSessionId?: string;
  systemInstruction?: string;
  agentToolsToken?: string;
  toolsBaseUrl?: string;
}

function parseDispatchMetadata(raw?: string): DispatchMetadata {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as DispatchMetadata) : {};
  } catch {
    return {};
  }
}

function getToolStatusLabel(
  toolName: string,
  language: "en" | "ar" | "mixed",
  args?: Record<string, unknown>
): string {
  const isAr = language === "ar" || language === "mixed";
  switch (toolName) {
    case "search_book_rag":
      return isAr ? "بيبحث في صفحات الكتاب…" : "Searching across the book…";
    case "read_full_topic": {
      const topic =
        typeof args?.topicTitle === "string" && args.topicTitle
          ? ` (${args.topicTitle})`
          : "";
      return isAr ? `بيقرأ الموضوع بالكامل${topic}…` : `Reading full topic${topic}…`;
    }
    case "fetch_higher_authority_layer":
      return isAr
        ? "بيستدعي المراجع الأعلى والـ Guidelines…"
        : "Checking higher-authority references…";
    case "consult_deep_mentor":
      return isAr ? "بيحلل السؤال بعمق…" : "Running deep academic analysis…";
    case "inspect_page_visual":
      return isAr
        ? "بيفحص الرسمة أو الشكل في الصفحة…"
        : "Inspecting page figure/diagram…";
    default:
      return isAr ? "بيراجع السياق الدراسي…" : "Reviewing study context…";
  }
}

export default defineAgent({
  entry: async (ctx: JobContext) => {
    await ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY);

    const meta = parseDispatchMetadata(ctx.job.metadata);
    const language = meta.language || "en";
    let activePage = meta.pageNumber || 1;
    let activePageText = "";

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY (or GOOGLE_API_KEY) is required for Ascleon LiveKit voice agent.");
    }

    let instructions =
      meta.systemInstruction ||
      `You are Ascleon's Live Studio Voice Mentor helping a student study "${meta.bookTitle || "their textbook"}" (Page ${activePage}, language: ${language}, mode: ${meta.teachingMode || "tutor"}, depth: ${meta.answerDepth || "normal"}). Be clear, conversational, accurate, and grounded in the student's curriculum.`;
    let promptSource: "inline" | "cache" | "rebuilt" | "fallback" = meta.systemInstruction
      ? "inline"
      : "fallback";

    if (!meta.systemInstruction && meta.voiceSessionId && meta.toolsBaseUrl && meta.agentToolsToken) {
      try {
        const res = await fetch(`${meta.toolsBaseUrl}/api/voice/tools`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-ascleon-agent-token": meta.agentToolsToken,
          },
          body: JSON.stringify({
            tool: "bootstrap_session",
            bookId: meta.bookId || "",
            bookTitle: meta.bookTitle || "Study Material",
            bookTopic: meta.bookTopic || "",
            activePage,
            studyScope: meta.studyScope,
            livePageText: "",
            language,
            args: {
              voiceSessionId: meta.voiceSessionId,
              teachingMode: meta.teachingMode,
              answerDepth: meta.answerDepth,
            },
          }),
          signal: AbortSignal.timeout(4_000),
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            systemInstruction?: unknown;
            activePageText?: unknown;
            source?: unknown;
          };
          if (typeof data.systemInstruction === "string" && data.systemInstruction.trim()) {
            instructions = data.systemInstruction;
            promptSource = data.source === "cache" ? "cache" : "rebuilt";
          }
          if (typeof data.activePageText === "string" && data.activePageText) {
            activePageText = data.activePageText;
          }
        }
      } catch (err) {
        console.warn(
          `[ascleon-agent] bootstrap_session failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    console.info(
      `[ascleon-agent] session init room=${ctx.room.name || "unknown"} lang=${language} mode=${meta.teachingMode || "tutor"} responseMode=${meta.responseMode || "spoken"} promptChars=${instructions.length} source=${promptSource}`
    );

    const publishToolStatus = async (statusText: string | null) => {
      try {
        const payload = new TextEncoder().encode(
          JSON.stringify({ type: "tool_status", status: statusText })
        );
        await ctx.room.localParticipant?.publishData(payload, {
          reliable: true,
          topic: "ascleon.tool_status",
        });
      } catch {
        // Non-fatal UI status event
      }
    };

    const getStudentIdentity = (): string | null => {
      for (const participant of ctx.room.remoteParticipants.values()) {
        if (participant.identity.startsWith("student-")) {
          return participant.identity;
        }
      }
      const first = ctx.room.remoteParticipants.values().next().value;
      return first?.identity ?? null;
    };

    const performBrowserRpc = async (
      method: string,
      payloadObj: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      const dest = getStudentIdentity();
      if (!dest || !ctx.room.localParticipant) {
        return { error: "Student client is not currently connected." };
      }
      try {
        const raw = await ctx.room.localParticipant.performRpc({
          destinationIdentity: dest,
          method,
          payload: JSON.stringify(payloadObj),
          responseTimeout: 8000,
        });
        return JSON.parse(raw) as Record<string, unknown>;
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : `RPC ${method} failed.`,
        };
      }
    };

    const invokeServerTool = async (
      tool:
        | "search_book_rag"
        | "read_full_topic"
        | "fetch_higher_authority_layer"
        | "consult_deep_mentor",
      args: Record<string, unknown>
    ): Promise<string> => {
      await publishToolStatus(getToolStatusLabel(tool, language, args));
      try {
        if (!meta.toolsBaseUrl || !meta.agentToolsToken) {
          return JSON.stringify({ error: "Server tool endpoint is not configured." });
        }
        const res = await fetch(`${meta.toolsBaseUrl}/api/voice/tools`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-ascleon-agent-token": meta.agentToolsToken,
          },
          body: JSON.stringify({
            tool,
            bookId: meta.bookId || "",
            bookTitle: meta.bookTitle || "Study Material",
            bookTopic: meta.bookTopic || "",
            activePage,
            studyScope: meta.studyScope,
            livePageText: activePageText.slice(0, 12000),
            language,
            args,
          }),
          signal: AbortSignal.timeout(16_000),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return JSON.stringify(res.ok ? data : { error: data.error || `Tool failed (${res.status})` });
      } catch (err) {
        return JSON.stringify({
          error: err instanceof Error ? err.message : "Failed to call study tool.",
        });
      } finally {
        await publishToolStatus(null);
      }
    };

    const tools = {
      get_current_study_page: llm.tool({
        description:
          "Reads the student's current active page number, book title, study scope, and live extracted text.",
        execute: async () => {
          const result = await performBrowserRpc("getCurrentStudyPage", {});
          const parsedPage = Number(result.pageNumber);
          if (Number.isFinite(parsedPage) && parsedPage >= 1) {
            activePage = Math.round(parsedPage);
          }
          if (typeof result.pageText === "string") {
            activePageText = result.pageText;
          }
          return JSON.stringify(result);
        },
      }),
      search_book_rag: llm.tool({
        description:
          "Searches across the entire uploaded book/curriculum using Ascleon's Hybrid Semantic + BM25 RAG index.",
        parameters: z.object({
          query: z.string().describe("Specific medical/academic topic, term, or question."),
          topK: z.number().int().min(1).max(6).optional(),
        }),
        execute: async ({ query, topK }) =>
          invokeServerTool("search_book_rag", { query, topK: topK ?? 4 }),
      }),
      read_full_topic: llm.tool({
        description:
          "Loads all pages of a complete topic or chapter range from the book along with higher-authority pearls.",
        parameters: z.object({
          topicTitle: z.string().optional(),
          startPage: z.number().int().min(1).optional(),
          endPage: z.number().int().min(1).optional(),
        }),
        execute: async ({ topicTitle, startPage, endPage }) =>
          invokeServerTool("read_full_topic", { topicTitle, startPage, endPage }),
      }),
      fetch_higher_authority_layer: llm.tool({
        description:
          "Fetches canonical higher-authority textbook excerpts, society guidelines, high-yield mnemonics, and board pearls.",
        parameters: z.object({
          topic: z.string(),
        }),
        execute: async ({ topic }) =>
          invokeServerTool("fetch_higher_authority_layer", { topic }),
      }),
      consult_deep_mentor: llm.tool({
        description:
          "Consults Ascleon's deep reasoning engine for complex multi-step clinical calculations or differentials.",
        parameters: z.object({
          question: z.string(),
          topicTitle: z.string().optional(),
        }),
        execute: async ({ question, topicTitle }) =>
          invokeServerTool("consult_deep_mentor", { question, topicTitle }),
      }),
      navigate_and_teach_visual: llm.tool({
        description:
          "Navigates the student's PDF reader to a specific page, highlights an exact quote/concept on the PDF, or opens Morph view.",
        parameters: z.object({
          action: z.enum(["navigate_page", "highlight_concept", "open_morph"]),
          pageNumber: z.number().int().min(1).optional(),
          conceptName: z.string().optional(),
          quote: z.string().optional(),
          explanation: z.string().optional(),
        }),
        execute: async ({ action, pageNumber, conceptName, quote, explanation }) => {
          const result = await performBrowserRpc("navigateAndTeachVisual", {
            action,
            pageNumber,
            conceptName,
            quote,
            explanation,
          });
          if (typeof pageNumber === "number" && pageNumber >= 1) {
            activePage = pageNumber;
          }
          return JSON.stringify(result);
        },
      }),
      sketch_mechanism: llm.tool({
        description:
          "Draws a live animated whiteboard card on the student's Studio panel while you speak.",
        parameters: z.object({
          title: z.string(),
          layout: z.enum(["chain", "compare", "formula"]).optional(),
          steps: z.array(
            z.object({
              title: z.string(),
              detail: z.string().optional(),
              tone: z.enum(["normal", "pathology", "pearl"]).optional(),
            })
          ),
          formula: z.string().optional(),
          sourcePage: z.number().int().min(1).optional(),
        }),
        execute: async (args) => {
          const result = await performBrowserRpc("sketchMechanism", args);
          return JSON.stringify(result);
        },
      }),
      show_clinical_challenge: llm.tool({
        description:
          "Pins an interactive clinical vignette or oral viva question card on screen while you speak.",
        parameters: z.object({
          title: z.string(),
          vignette: z.string(),
          clues: z.array(z.string()).optional(),
          question: z.string(),
          hint: z.string().optional(),
          answer: z.string().optional(),
          sourcePage: z.number().int().min(1).optional(),
        }),
        execute: async (args) => {
          const result = await performBrowserRpc("showClinicalChallenge", args);
          return JSON.stringify(result);
        },
      }),
      inspect_page_visual: llm.tool({
        description:
          "Captures and inspects the visual image of the student's active page or snipped diagram.",
        parameters: z.object({
          pageNumber: z.number().int().min(1).optional(),
          reason: z.string().optional(),
        }),
        execute: async ({ pageNumber, reason }) => {
          await publishToolStatus(getToolStatusLabel("inspect_page_visual", language));
          try {
            const result = await performBrowserRpc("inspectPageVisual", {
              pageNumber,
              reason,
            });
            return JSON.stringify({
              status: result.status || "no_visual_available",
              pageNumber: result.pageNumber ?? activePage,
              note: result.note || undefined,
            });
          } finally {
            await publishToolStatus(null);
          }
        },
      }),
    };

    const resolvedVoice =
      meta.voiceName || (meta.teachingMode === "lecture" ? "Charon" : "Puck");
    const modelName = process.env.LIVEKIT_GEMINI_LIVE_MODEL || "gemini-4-live";
    const realtimeModel = new google.realtime.RealtimeModel({
      model: modelName,
      apiKey,
      voice: resolvedVoice,
      modalities: [Modality.AUDIO],
      instructions,
      apiVersion: "v1alpha",
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MINIMAL,
      },
      contextWindowCompression: {
        triggerTokens: "24000",
        slidingWindow: {
          targetTokens: "14000",
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: meta.noisyPlace
          ? { disabled: true }
          : {
              disabled: false,
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 200,
              silenceDurationMs: 600,
            },
      },
    });

    let activeRtSession: {
      activeSession?: unknown;
      sendClientEvent?: (event: Record<string, unknown>) => void;
    } | null = null;
    let loggedFirstFrame = false;
    let loggedFirstNonSilent = false;
    const origCreateSession = realtimeModel.session.bind(realtimeModel);
    realtimeModel.session = (opts) => {
      const rt = origCreateSession(opts);
      activeRtSession = rt as unknown as {
        activeSession?: unknown;
        sendClientEvent?: (event: Record<string, unknown>) => void;
      };
      const origPushAudio = rt.pushAudio.bind(rt);
      rt.pushAudio = (frame) => {
        if (!loggedFirstFrame) {
          loggedFirstFrame = true;
          console.info(
            `[ascleon-agent] first mic frame rate=${frame.sampleRate} ch=${frame.channels} samples=${frame.samplesPerChannel}`
          );
        }
        if (!loggedFirstNonSilent && frame.data.length > 0) {
          let sq = 0;
          for (let i = 0; i < frame.data.length; i++) {
            sq += frame.data[i] * frame.data[i];
          }
          const rms = Math.round(Math.sqrt(sq / frame.data.length));
          if (rms > 150) {
            loggedFirstNonSilent = true;
            console.info(`[ascleon-agent] first non-silent mic frame rms=${rms}`);
          }
        }
        return origPushAudio(frame);
      };
      return rt;
    };

    const waitForGeminiReady = async (maxMs = 15_000): Promise<boolean> => {
      const deadline = Date.now() + maxMs;
      while (Date.now() < deadline) {
        if (activeRtSession?.activeSession) {
          await new Promise((r) => setTimeout(r, 150));
          return true;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      return Boolean(activeRtSession?.activeSession);
    };

    const session = new voice.AgentSession({
      llm: realtimeModel,
      vad: null,
      turnHandling: {
        turnDetection: meta.noisyPlace ? "manual" : "realtime_llm",
        interruption: { mode: "vad" },
      },
    });

    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
      console.info(`[ascleon-agent] agent state: ${ev.oldState} -> ${ev.newState}`);
    });

    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      console.info(`[ascleon-agent] user state: ${ev.oldState} -> ${ev.newState}`);
    });

    ctx.room.on("trackMuted", (pub, participant) => {
      if (participant.identity.startsWith("student-")) {
        console.info(`[ascleon-agent] student track muted sid=${pub.sid || "unknown"}`);
      }
    });

    ctx.room.on("trackUnmuted", (pub, participant) => {
      if (participant.identity.startsWith("student-")) {
        console.info(`[ascleon-agent] student track unmuted sid=${pub.sid || "unknown"}`);
      }
    });

    for (const participant of ctx.room.remoteParticipants.values()) {
      if (!participant.identity.startsWith("student-")) continue;
      for (const pub of participant.trackPublications.values()) {
        if (pub.kind === 1 || pub.source === 2) {
          console.info(
            `[ascleon-agent] initial student mic track sid=${pub.sid || "unknown"} muted=${Boolean(pub.muted)}`
          );
        }
      }
    }

    session.on(voice.AgentSessionEventTypes.Error, (ev) => {
      const innerErr = ev.error as { message?: string; recoverable?: boolean; error?: unknown } | undefined;
      const recoverable = Boolean(innerErr?.recoverable);
      if (recoverable) return;
      const nestedMsg =
        innerErr?.error instanceof Error
          ? innerErr.error.message
          : typeof innerErr?.error === "object" &&
              innerErr?.error !== null &&
              "message" in innerErr.error
            ? String((innerErr.error as { message?: unknown }).message ?? "")
            : "";
      const message =
        (typeof innerErr?.message === "string" && innerErr.message) ||
        nestedMsg ||
        "Voice mentor session encountered an unrecoverable error.";
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "session_error",
          message,
          recoverable,
        })
      );
      void ctx.room.localParticipant
        ?.publishData(payload, {
          reliable: true,
          topic: "ascleon.session_error",
        })
        .catch(() => {});
    });

    const agent = new voice.Agent({
      instructions,
      tools,
    });

    await session.start({
      agent,
      room: ctx.room,
      record: false,
      inputOptions: {
        textInputCallback: async (sess, ev) => {
          const text = (ev.text || "").trim();
          if (!text) return;
          console.info(`[ascleon-agent] lk.chat received (${text.length} chars)`);
          const ready = await waitForGeminiReady(15_000);
          if (!ready) {
            console.warn("[ascleon-agent] gemini not ready after 15s for lk.chat");
          }
          try {
            void sess.interrupt();
          } catch {
            // Ignore if not speaking
          }
          sess.generateReply({ userInput: text });
        },
      },
    });

    void (async () => {
      const ready = await waitForGeminiReady(20_000);
      if (ready && ctx.room.isConnected) {
        console.info("[ascleon-agent] gemini ready");
        await ctx.room.localParticipant
          ?.setAttributes({ "ascleon.gemini_ready": "true" })
          .catch(() => {});
      } else if (!ready) {
        console.warn("[ascleon-agent] gemini readiness timed out after 20s");
      }
    })();

    if (meta.responseMode === "silent") {
      session.output.setAudioEnabled(false);
    }

    // Handle student control events (page updates, spoken/silent toggle, coaching cues, visual cues)
    ctx.room.on("dataReceived", (payload, _participant, _kind, topic) => {
      if (topic !== "ascleon.control") return;
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload)) as {
          type?: string;
          pageNumber?: number;
          pageText?: string;
          mode?: "spoken" | "silent";
          text?: string;
          mimeType?: string;
          data?: string;
        };
        if (msg.type === "page_context") {
          if (typeof msg.pageNumber === "number" && msg.pageNumber >= 1) {
            activePage = msg.pageNumber;
          }
          if (typeof msg.pageText === "string") {
            activePageText = msg.pageText;
          }
        } else if (msg.type === "turn_start") {
          activeRtSession?.sendClientEvent?.({
            type: "realtime_input",
            value: { activityStart: {} },
          });
        } else if (msg.type === "turn_end") {
          if (activeRtSession?.sendClientEvent) {
            activeRtSession.sendClientEvent({
              type: "realtime_input",
              value: { activityEnd: {} },
            });
          } else {
            session.commitUserTurn();
          }
        } else if (msg.type === "visual_image" && msg.mimeType && msg.data) {
          activeRtSession?.sendClientEvent?.({
            type: "realtime_input",
            value: {
              mediaChunks: [{ mimeType: msg.mimeType, data: msg.data }],
            },
          });
        } else if (msg.type === "response_mode") {
          const spoken = msg.mode !== "silent";
          session.output.setAudioEnabled(spoken);
        } else if (msg.type === "silent_context") {
          const text = (msg.text || "").trim();
          if (text) {
            void agent.updateInstructions(`${instructions}\n\n${text}`).catch(() => {});
          }
        } else if (msg.type === "interrupt") {
          try {
            void session.interrupt();
          } catch {
            // Ignore if not speaking
          }
        } else if (msg.type === "coaching_cue" || msg.type === "visual_cue") {
          const text = (msg.text || "").trim();
          if (text) {
            void (async () => {
              await waitForGeminiReady(15_000);
              try {
                void session.interrupt();
              } catch {
                // Ignore if not speaking
              }
              session.generateReply({ userInput: text });
            })();
          }
        }
      } catch {
        // Ignore malformed control messages
      }
    });
  },
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const workerPort = Number(process.env.LIVEKIT_WORKER_PORT || 7891);
  cli.runApp(
    new ServerOptions({
      agent: __filename,
      agentName: AGENT_NAME,
      numIdleProcesses: 1,
      ...(Number.isFinite(workerPort) && workerPort > 0 ? { port: workerPort } : {}),
    })
  );
}
