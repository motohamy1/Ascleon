export interface LiveVoice {
  id: string;
  name: string;
  gender: "Male" | "Female";
  tone: string;
  description: string;
}

export const LECTURER_VOICES: LiveVoice[] = [
  {
    id: "Charon",
    name: "Charon",
    gender: "Male",
    tone: "Calm & Authoritative Attending",
    description: "Grounded senior clinical consultant resonance for deep, unhurried medical lectures.",
  },
  {
    id: "Sadaltager",
    name: "Sadaltager",
    gender: "Male",
    tone: "Seasoned University Professor",
    description: "Warm, deliberate academic mentor cadence ideal for explaining complex pathophysiology.",
  },
  {
    id: "Orus",
    name: "Orus",
    gender: "Male",
    tone: "Composed Senior Clinician",
    description: "Firm lower-middle register with crisp medical terminology pronunciation.",
  },
  {
    id: "Iapetus",
    name: "Iapetus",
    gender: "Male",
    tone: "Clear & Structured Educator",
    description: "Clean, measured articulation suited for dense multi-step mechanisms.",
  },
  {
    id: "Schedar",
    name: "Schedar",
    gender: "Male",
    tone: "Steady & Balanced Lecturer",
    description: "Even, unhurried lecture delivery that keeps long study sessions comfortable.",
  },
  {
    id: "Sulafat",
    name: "Sulafat",
    gender: "Female",
    tone: "Warm & Steady Professor",
    description: "Calm, supportive academic mentor tone for step-by-step reasoning and exam pearls.",
  },
  {
    id: "Aoede",
    name: "Aoede",
    gender: "Female",
    tone: "Articulate & Melodious",
    description: "Structured, academic pacing with clear pronunciation across English and Arabic.",
  },
  {
    id: "Kore",
    name: "Kore",
    gender: "Female",
    tone: "Crisp Clinical Explainer",
    description: "Articulate delivery ideal for structured diagnostic case breakdowns.",
  },
];

export const AVAILABLE_LIVE_VOICES: LiveVoice[] = [
  ...LECTURER_VOICES,
  {
    id: "Puck",
    name: "Puck",
    gender: "Male",
    tone: "Engaging & Dynamic",
    description: "Natural conversational rhythm, great for fast interactive Q&A and Egyptian dialect.",
  },
  {
    id: "Fenrir",
    name: "Fenrir",
    gender: "Male",
    tone: "Confident & Energetic",
    description: "Direct, high-energy academic delivery for rapid oral viva prep.",
  },
];

export const LIVE_VOICE_MODEL = "gemini-4-live";
export const DEFAULT_LIVE_VOICE = "Puck";
export const DEFAULT_LECTURER_VOICE = "Charon";
