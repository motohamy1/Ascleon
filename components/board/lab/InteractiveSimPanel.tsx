"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { matchReal3DAsset } from "@/lib/board/anatomy-registry";
import { CANONICAL_SIM_PRESETS, resolveGuaranteedLabScene } from "@/lib/board/math-presets";
import type { LabSceneDescriptor } from "@/types/lesson-board";

const InteractiveSimChart = dynamic(
  () => import("./InteractiveSimControls").then((m) => m.InteractiveSimChart),
  { ssr: false }
);

export function resolveStudio3DScene(
  organKey: string,
  title: string,
  caption = ""
): LabSceneDescriptor {
  const corpus = `${organKey} ${title} ${caption}`.trim();
  const keyLower = organKey.toLowerCase();

  if (keyLower in CANONICAL_SIM_PRESETS) {
    return CANONICAL_SIM_PRESETS[keyLower as keyof typeof CANONICAL_SIM_PRESETS];
  }
  if (
    /\b(ecg|ekg|stemi|nstemi|qrs|st.?elevation|afib|hyperkalemia|arrhythmia)\b|رسم القلب|تخطيط القلب/i.test(
      corpus
    )
  ) {
    return CANONICAL_SIM_PRESETS.ecg_lead_ii;
  }

  const matched = matchReal3DAsset(corpus, title);
  if (matched) return matched;

  const resolved = resolveGuaranteedLabScene({
    id: `studio-lab-${keyLower || "scene"}`,
    title: corpus,
    kind: "mechanism",
    nodes: [],
  });
  if (resolved.tier !== "none") return resolved;

  if (keyLower.includes("pancreas") || keyLower.includes("gland") || keyLower.includes("islet")) {
    return { tier: "procedural-3d", title, blueprint: "glandular-acinus", cam: "iso" };
  }
  if (keyLower.includes("vessel") || keyLower.includes("vascular") || keyLower.includes("arter")) {
    return { tier: "procedural-3d", title, blueprint: "vessel-flow", cam: "iso" };
  }
  if (keyLower.includes("cell") || keyLower.includes("receptor") || keyLower.includes("insulin")) {
    return { tier: "procedural-3d", title, blueprint: "receptor-membrane", cam: "iso" };
  }
  return { tier: "procedural-3d", title, blueprint: "compartment-exchange", cam: "iso" };
}

export function InteractiveSimPanel({
  scene,
}: {
  scene: Extract<LabSceneDescriptor, { tier: "interactive-sim" }>;
}) {
  const initialValues = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of scene.params) {
      map[p.name] = p.value;
    }
    return map;
  }, [scene.params]);
  const [paramValues, setParamValues] = useState<Record<string, number>>(initialValues);

  return (
    <InteractiveSimChart
      scene={scene}
      paramValues={paramValues}
      onParamChange={(name, val) =>
        setParamValues((prev) => ({ ...prev, [name]: val }))
      }
      onResetParams={() => setParamValues(initialValues)}
    />
  );
}
