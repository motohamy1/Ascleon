"use client";

import React from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { LecturerStageV2, type LecturerCanvasV2Props } from "./v2";

export function LecturerCanvasShell(props: LecturerCanvasV2Props) {
  return (
    <ReactFlowProvider>
      <LecturerStageV2 {...props} />
    </ReactFlowProvider>
  );
}
