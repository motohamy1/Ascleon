"use client";

import React from "react";
import {
  CinematicLectureStage,
  type CinematicLectureStageProps,
} from "./stage/CinematicLectureStage";
import { StageErrorBoundary } from "./stage/StageErrorBoundary";

export function LecturerCanvasShell(props: CinematicLectureStageProps) {
  return (
    <StageErrorBoundary>
      <CinematicLectureStage {...props} />
    </StageErrorBoundary>
  );
}
