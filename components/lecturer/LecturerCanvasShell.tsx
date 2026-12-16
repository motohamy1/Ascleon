"use client";

import React from "react";
import {
  CinematicLectureStage,
  type CinematicLectureStageProps,
} from "./stage/CinematicLectureStage";

export function LecturerCanvasShell(props: CinematicLectureStageProps) {
  return <CinematicLectureStage {...props} />;
}
