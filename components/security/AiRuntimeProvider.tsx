"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  attachAiServer,
  detachAiServer,
  getAiRuntimeMode,
  subscribeAiRuntimeMode,
  type AiRuntimeMode,
} from "@/lib/client/ai-runtime-adapter";

interface AiRuntimeContextValue {
  mode: AiRuntimeMode;
  isServerAttached: boolean;
  detach: () => void;
  attach: (mode?: Exclude<AiRuntimeMode, "detached">) => void;
}

const AiRuntimeContext = createContext<AiRuntimeContextValue | null>(null);

export function AiRuntimeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mode, setMode] = useState<AiRuntimeMode>(() => getAiRuntimeMode());

  useEffect(() => {
    return subscribeAiRuntimeMode(setMode);
  }, []);

  const detach = useCallback(() => detachAiServer(), []);
  const attach = useCallback(
    (nextMode?: Exclude<AiRuntimeMode, "detached">) => attachAiServer(nextMode),
    []
  );

  const value = useMemo<AiRuntimeContextValue>(
    () => ({
      mode,
      isServerAttached: mode !== "detached",
      detach,
      attach,
    }),
    [mode, detach, attach]
  );

  return (
    <AiRuntimeContext.Provider value={value}>
      {children}
    </AiRuntimeContext.Provider>
  );
}

export function useAiRuntime(): AiRuntimeContextValue {
  const ctx = useContext(AiRuntimeContext);
  if (!ctx) {
    return {
      mode: getAiRuntimeMode(),
      isServerAttached: getAiRuntimeMode() !== "detached",
      detach: detachAiServer,
      attach: attachAiServer,
    };
  }
  return ctx;
}
