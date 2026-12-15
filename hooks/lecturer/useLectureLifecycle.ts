"use client";

import { useCallback, useReducer } from "react";
import { MAX_LECTURER_PAGE_SPAN } from "@/lib/lecturer/scope";
import {
  LECTURER_MIN_PRELOAD_BEATS,
  type InterludeSnapshot,
  type LectureLifecycleState,
  type LectureScope,
  type PreparationLobbyPhase,
  type PreparationLobbyState,
} from "@/types/lecturer";

export interface SwitchScopePrompt {
  suggestedPage: number;
  currentRangeLabel: string;
}

export interface LectureLifecycleModel {
  state: LectureLifecycleState;
  draftScope: LectureScope | null;
  lockedScope: LectureScope | null;
  sessionId: string | null;
  syncPdfPages: boolean;
  lobby: PreparationLobbyState;
  pendingSwitchPrompt: SwitchScopePrompt | null;
  dismissedSwitchPromptForScope: boolean;
  interludeSnapshot: InterludeSnapshot | null;
  errorMessage: string | null;
}

export type LectureLifecycleAction =
  | { type: "SET_DRAFT_SCOPE"; scope: LectureScope }
  | { type: "LOCK_SCOPE"; scope: LectureScope; sessionId?: string | null; totalBeats?: number }
  | { type: "HYDRATE_SESSION"; sessionId: string; scope: LectureScope; syncPdfPages?: boolean }
  | { type: "UPDATE_LOBBY"; patch: Partial<PreparationLobbyState> & { phase?: PreparationLobbyPhase; sessionId?: string } }
  | { type: "START_LECTURE" }
  | { type: "PAUSE_LECTURE" }
  | { type: "RESUME_LECTURE" }
  | { type: "ENTER_INTERLUDE"; snapshot: InterludeSnapshot }
  | { type: "EXIT_INTERLUDE" }
  | { type: "COMPLETE_LECTURE" }
  | { type: "FAIL_LECTURE"; message: string }
  | { type: "CHANGE_SCOPE"; nextDraft?: LectureScope }
  | { type: "SET_SYNC_PDF_PAGES"; enabled: boolean }
  | { type: "PDF_PAGE_CHANGED"; pageNumber: number }
  | { type: "DISMISS_SWITCH_PROMPT" };

function normalizeLockedScope(scope: LectureScope): LectureScope {
  const startPage = Math.max(1, Math.min(scope.startPage, scope.endPage));
  const rawEnd = Math.max(scope.startPage, scope.endPage);
  const endPage = Math.min(rawEnd, startPage + MAX_LECTURER_PAGE_SPAN - 1);
  return {
    type: scope.type,
    topicTitle: scope.topicTitle?.trim() || undefined,
    startPage,
    endPage,
  };
}

export function createInitialLifecycleModel(initialDraftScope?: LectureScope | null): LectureLifecycleModel {
  const normalizedDraft = initialDraftScope ? normalizeLockedScope(initialDraftScope) : null;
  return {
    state: "PICKING_SCOPE",
    draftScope: normalizedDraft,
    lockedScope: null,
    sessionId: null,
    syncPdfPages: false,
    lobby: {
      phase: "analyzing_scope",
      readyBeats: 0,
      targetBufferBeats: LECTURER_MIN_PRELOAD_BEATS,
      totalBeats: 0,
      canStart: false,
    },
    pendingSwitchPrompt: null,
    dismissedSwitchPromptForScope: false,
    interludeSnapshot: null,
    errorMessage: null,
  };
}

export function lectureLifecycleReducer(
  model: LectureLifecycleModel,
  action: LectureLifecycleAction
): LectureLifecycleModel {
  switch (action.type) {
    case "SET_DRAFT_SCOPE": {
      if (model.state !== "PICKING_SCOPE") return model;
      return {
        ...model,
        draftScope: normalizeLockedScope(action.scope),
      };
    }

    case "LOCK_SCOPE": {
      if (model.state !== "PICKING_SCOPE") {
        // Scope Lock invariant: active sessions cannot alter lockedScope without explicit CHANGE_SCOPE.
        return model;
      }
      const locked = normalizeLockedScope(action.scope);
      return {
        ...model,
        state: "PREPARING",
        draftScope: locked,
        lockedScope: locked,
        sessionId: action.sessionId ?? model.sessionId,
        pendingSwitchPrompt: null,
        dismissedSwitchPromptForScope: false,
        interludeSnapshot: null,
        errorMessage: null,
        lobby: {
          phase: "analyzing_scope",
          readyBeats: 0,
          targetBufferBeats: LECTURER_MIN_PRELOAD_BEATS,
          totalBeats: action.totalBeats ?? 0,
          canStart: false,
        },
      };
    }

    case "HYDRATE_SESSION": {
      const locked = normalizeLockedScope(action.scope);
      return {
        ...model,
        // Reopening an existing session always lands in PAUSED so audio never auto-plays.
        state: "PAUSED",
        draftScope: locked,
        lockedScope: locked,
        sessionId: action.sessionId,
        syncPdfPages: action.syncPdfPages ?? false,
        pendingSwitchPrompt: null,
        dismissedSwitchPromptForScope: false,
        interludeSnapshot: null,
        errorMessage: null,
      };
    }

    case "UPDATE_LOBBY": {
      if (model.state !== "PREPARING") return model;
      const nextReady = action.patch.readyBeats ?? model.lobby.readyBeats;
      const nextTarget = action.patch.targetBufferBeats ?? model.lobby.targetBufferBeats;
      const nextTotal = action.patch.totalBeats ?? model.lobby.totalBeats;
      const effectiveTarget = nextTotal > 0 ? Math.min(nextTarget, nextTotal) : nextTarget;
      const computedCanStart = action.patch.canStart ?? (effectiveTarget > 0 && nextReady >= effectiveTarget);
      const nextPhase = action.patch.phase ?? (computedCanStart ? "ready" : model.lobby.phase);
      return {
        ...model,
        sessionId: action.patch.sessionId ?? model.sessionId,
        lobby: {
          phase: nextPhase,
          readyBeats: nextReady,
          targetBufferBeats: nextTarget,
          totalBeats: nextTotal,
          canStart: computedCanStart,
        },
      };
    }

    case "START_LECTURE": {
      if (model.state !== "PREPARING" || !model.lobby.canStart) return model;
      return {
        ...model,
        state: "PLAYING",
        errorMessage: null,
      };
    }

    case "PAUSE_LECTURE": {
      if (model.state !== "PLAYING") return model;
      return {
        ...model,
        state: "PAUSED",
      };
    }

    case "RESUME_LECTURE": {
      if (model.state !== "PAUSED" && model.state !== "COMPLETED") return model;
      return {
        ...model,
        state: "PLAYING",
        errorMessage: null,
      };
    }

    case "ENTER_INTERLUDE": {
      if (model.state !== "PLAYING" && model.state !== "PAUSED") return model;
      return {
        ...model,
        state: "INTERLUDE",
        interludeSnapshot: action.snapshot,
      };
    }

    case "EXIT_INTERLUDE": {
      if (model.state !== "INTERLUDE") return model;
      return {
        ...model,
        state: "PLAYING",
      };
    }

    case "COMPLETE_LECTURE": {
      if (model.state !== "PLAYING" && model.state !== "INTERLUDE") return model;
      return {
        ...model,
        state: "COMPLETED",
        interludeSnapshot: null,
      };
    }

    case "FAIL_LECTURE": {
      return {
        ...model,
        state: "ERROR",
        errorMessage: action.message,
      };
    }

    case "CHANGE_SCOPE": {
      const nextDraft = action.nextDraft
        ? normalizeLockedScope(action.nextDraft)
        : model.lockedScope ?? model.draftScope;
      return {
        ...model,
        state: "PICKING_SCOPE",
        draftScope: nextDraft,
        pendingSwitchPrompt: null,
        dismissedSwitchPromptForScope: false,
        interludeSnapshot: null,
        errorMessage: null,
      };
    }

    case "SET_SYNC_PDF_PAGES": {
      return {
        ...model,
        syncPdfPages: action.enabled,
      };
    }

    case "PDF_PAGE_CHANGED": {
      if (!model.lockedScope || model.state === "PICKING_SCOPE") {
        return model;
      }
      const { startPage, endPage } = model.lockedScope;
      const inRange = action.pageNumber >= startPage && action.pageNumber <= endPage;
      if (inRange) {
        if (model.pendingSwitchPrompt) {
          return { ...model, pendingSwitchPrompt: null };
        }
        return model;
      }
      if (model.dismissedSwitchPromptForScope || model.pendingSwitchPrompt) {
        return model;
      }
      return {
        ...model,
        pendingSwitchPrompt: {
          suggestedPage: action.pageNumber,
          currentRangeLabel: `p. ${startPage}–${endPage}`,
        },
      };
    }

    case "DISMISS_SWITCH_PROMPT": {
      return {
        ...model,
        pendingSwitchPrompt: null,
        dismissedSwitchPromptForScope: true,
      };
    }

    default:
      return model;
  }
}

/**
 * Enforces the 7-state AI Lecturer V2 lifecycle and Scope Lock contract:
 * `lockedScope` can only mutate via explicit transition to `PICKING_SCOPE`.
 */
export function useLectureLifecycle(initialDraftScope?: LectureScope | null) {
  const [model, dispatch] = useReducer(
    lectureLifecycleReducer,
    initialDraftScope,
    createInitialLifecycleModel
  );

  const setDraftScope = useCallback((scope: LectureScope) => {
    dispatch({ type: "SET_DRAFT_SCOPE", scope });
  }, []);

  const lockScope = useCallback(
    (scope: LectureScope, options?: { sessionId?: string | null; totalBeats?: number }) => {
      dispatch({
        type: "LOCK_SCOPE",
        scope,
        sessionId: options?.sessionId,
        totalBeats: options?.totalBeats,
      });
    },
    []
  );

  const hydrateSession = useCallback(
    (params: { sessionId: string; scope: LectureScope; syncPdfPages?: boolean }) => {
      dispatch({ type: "HYDRATE_SESSION", ...params });
    },
    []
  );

  const updateLobby = useCallback(
    (patch: Partial<PreparationLobbyState> & { phase?: PreparationLobbyPhase; sessionId?: string }) => {
      dispatch({ type: "UPDATE_LOBBY", patch });
    },
    []
  );

  const startLecture = useCallback(() => dispatch({ type: "START_LECTURE" }), []);
  const pauseLecture = useCallback(() => dispatch({ type: "PAUSE_LECTURE" }), []);
  const resumeLecture = useCallback(() => dispatch({ type: "RESUME_LECTURE" }), []);
  const enterInterlude = useCallback((snapshot: InterludeSnapshot) => {
    dispatch({ type: "ENTER_INTERLUDE", snapshot });
  }, []);
  const exitInterlude = useCallback(() => dispatch({ type: "EXIT_INTERLUDE" }), []);
  const completeLecture = useCallback(() => dispatch({ type: "COMPLETE_LECTURE" }), []);
  const failLecture = useCallback((message: string) => {
    dispatch({ type: "FAIL_LECTURE", message });
  }, []);
  const changeScope = useCallback((nextDraft?: LectureScope) => {
    dispatch({ type: "CHANGE_SCOPE", nextDraft });
  }, []);
  const setSyncPdfPages = useCallback((enabled: boolean) => {
    dispatch({ type: "SET_SYNC_PDF_PAGES", enabled });
  }, []);
  const notifyPdfPageChanged = useCallback((pageNumber: number) => {
    dispatch({ type: "PDF_PAGE_CHANGED", pageNumber });
  }, []);
  const dismissSwitchPrompt = useCallback(() => {
    dispatch({ type: "DISMISS_SWITCH_PROMPT" });
  }, []);

  return {
    ...model,
    setDraftScope,
    lockScope,
    hydrateSession,
    updateLobby,
    startLecture,
    pauseLecture,
    resumeLecture,
    enterInterlude,
    exitInterlude,
    completeLecture,
    failLecture,
    changeScope,
    setSyncPdfPages,
    notifyPdfPageChanged,
    dismissSwitchPrompt,
  };
}
