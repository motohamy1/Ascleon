export interface ProfessorFeatureFlags {
  professorStage: boolean;
  professorVoiceV2: boolean;
  professorPreciseTiming: boolean;
  professorRigV2: boolean;
}

export const DEFAULT_PROFESSOR_FLAGS: Readonly<ProfessorFeatureFlags> = Object.freeze({
  professorStage: false,
  professorVoiceV2: false,
  professorPreciseTiming: false,
  professorRigV2: false,
});

const STORAGE_KEYS: Record<keyof ProfessorFeatureFlags, string> = {
  professorStage: "ascleon_prof_flag_stage",
  professorVoiceV2: "ascleon_prof_flag_voice_v2",
  professorPreciseTiming: "ascleon_prof_flag_precise_timing",
  professorRigV2: "ascleon_prof_flag_rig_v2",
};

function parseBoolFlag(raw: string | undefined | null): boolean | undefined {
  if (typeof raw !== "string") return undefined;
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1" || norm === "on") return true;
  if (norm === "false" || norm === "0" || norm === "off") return false;
  return undefined;
}

export function resolveProfessorFeatureFlags(
  overrides?: Partial<ProfessorFeatureFlags>
): ProfessorFeatureFlags {
  const isTestEnv =
    process.env.VITEST === "true" || process.env.NODE_ENV === "test";

  const envStage = isTestEnv
    ? undefined
    : parseBoolFlag(
        process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_STAGE ??
          process.env.LECTURER_PROFESSOR_STAGE
      );
  const envVoice = isTestEnv
    ? undefined
    : parseBoolFlag(
        process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_VOICE_V2 ??
          process.env.LECTURER_PROFESSOR_VOICE_V2
      );
  const envTiming = isTestEnv
    ? undefined
    : parseBoolFlag(
        process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_PRECISE_TIMING ??
          process.env.LECTURER_PROFESSOR_PRECISE_TIMING
      );
  const envRig = isTestEnv
    ? undefined
    : parseBoolFlag(
        process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_RIG_V2 ??
          process.env.LECTURER_PROFESSOR_RIG_V2
      );

  let lsStage: boolean | undefined;
  let lsVoice: boolean | undefined;
  let lsTiming: boolean | undefined;
  let lsRig: boolean | undefined;

  if (typeof window !== "undefined") {
    try {
      lsStage = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorStage));
      lsVoice = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorVoiceV2));
      lsTiming = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorPreciseTiming));
      lsRig = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorRigV2));
    } catch {
      // Ignore storage access failures in restricted contexts
    }
  }

  return Object.freeze({
    professorStage:
      overrides?.professorStage ?? lsStage ?? envStage ?? DEFAULT_PROFESSOR_FLAGS.professorStage,
    professorVoiceV2:
      overrides?.professorVoiceV2 ??
      lsVoice ??
      envVoice ??
      DEFAULT_PROFESSOR_FLAGS.professorVoiceV2,
    professorPreciseTiming:
      overrides?.professorPreciseTiming ??
      lsTiming ??
      envTiming ??
      DEFAULT_PROFESSOR_FLAGS.professorPreciseTiming,
    professorRigV2:
      overrides?.professorRigV2 ?? lsRig ?? envRig ?? DEFAULT_PROFESSOR_FLAGS.professorRigV2,
  });
}

let cachedEnvFlags: Readonly<ProfessorFeatureFlags> | null = null;
let cachedClientFlags: Readonly<ProfessorFeatureFlags> | null = null;
let cachedClientFlagsKey = "";

export function getProfessorFlagsServerSnapshot(): Readonly<ProfessorFeatureFlags> {
  if (cachedEnvFlags) return cachedEnvFlags;
  const isTestEnv =
    process.env.VITEST === "true" || process.env.NODE_ENV === "test";
  cachedEnvFlags = Object.freeze({
    professorStage:
      (isTestEnv
        ? undefined
        : parseBoolFlag(
            process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_STAGE ??
              process.env.LECTURER_PROFESSOR_STAGE
          )) ?? DEFAULT_PROFESSOR_FLAGS.professorStage,
    professorVoiceV2:
      (isTestEnv
        ? undefined
        : parseBoolFlag(
            process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_VOICE_V2 ??
              process.env.LECTURER_PROFESSOR_VOICE_V2
          )) ?? DEFAULT_PROFESSOR_FLAGS.professorVoiceV2,
    professorPreciseTiming:
      (isTestEnv
        ? undefined
        : parseBoolFlag(
            process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_PRECISE_TIMING ??
              process.env.LECTURER_PROFESSOR_PRECISE_TIMING
          )) ?? DEFAULT_PROFESSOR_FLAGS.professorPreciseTiming,
    professorRigV2:
      (isTestEnv
        ? undefined
        : parseBoolFlag(
            process.env.NEXT_PUBLIC_LECTURER_PROFESSOR_RIG_V2 ??
              process.env.LECTURER_PROFESSOR_RIG_V2
          )) ?? DEFAULT_PROFESSOR_FLAGS.professorRigV2,
  });
  return cachedEnvFlags;
}

export function getProfessorFlagsClientSnapshot(): Readonly<ProfessorFeatureFlags> {
  const next = resolveProfessorFeatureFlags();
  const key = `${next.professorStage}:${next.professorVoiceV2}:${next.professorPreciseTiming}:${next.professorRigV2}`;
  if (cachedClientFlags && cachedClientFlagsKey === key) {
    return cachedClientFlags;
  }
  cachedClientFlags = next;
  cachedClientFlagsKey = key;
  return next;
}

export function readLocalStorageProfessorFlagOverrides(): Partial<ProfessorFeatureFlags> {
  if (typeof window === "undefined") return {};
  const overrides: Partial<ProfessorFeatureFlags> = {};
  try {
    const stage = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorStage));
    const voice = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorVoiceV2));
    const timing = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorPreciseTiming));
    const rig = parseBoolFlag(window.localStorage.getItem(STORAGE_KEYS.professorRigV2));
    if (stage !== undefined) overrides.professorStage = stage;
    if (voice !== undefined) overrides.professorVoiceV2 = voice;
    if (timing !== undefined) overrides.professorPreciseTiming = timing;
    if (rig !== undefined) overrides.professorRigV2 = rig;
  } catch {
    // Ignore storage access failures in restricted contexts
  }
  return overrides;
}
