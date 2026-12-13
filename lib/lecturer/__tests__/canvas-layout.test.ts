import { expect, it } from "vitest";
import type { LiveCanvasArtifact, StudyAnnotationRecord } from "@/types/lecturer";
import { buildLiveCanvasFlowGraph } from "../graph";

const items: LiveCanvasArtifact[] = ["a", "b", "c"].map(id => ({
  id, title: id, kind: "clinical_card", createdAt: "",
}));

it("keeps tall cards, saved positions and multiple measured notes apart", () => {
  const annotations = ["1", "2"].map(_id => ({ _id, canvasNodeId: "b" } as StudyAnnotationRecord));
  const measured = new Map(["a", "b", "c", "note-1", "note-2"].map(id => [id, { width: 510, height: 810 }]));
  const position = { x: 0, y: 0 };
  const { nodes } = buildLiveCanvasFlowGraph({
    items: [items[0], { ...items[1], position }, { ...items[2], position }],
    annotations, activeArtifactId: "a", measured,
  });
  expect(nodes).toHaveLength(5);
  expect(nodes[1].position).toEqual(position);
  for (const [i, node] of nodes.entries()) {
    for (const other of nodes.slice(i + 1)) {
      expect(Math.abs(node.position.x - other.position.x) >= 530 ||
        Math.abs(node.position.y - other.position.y) >= 830).toBe(true);
    }
  }
});

import { focusViewport } from "../canvas-layout";

it("frames a measured target clear of the doctor on wide and narrow panes", () => {
  const target = { x: -500, y: 810, width: 380, height: 580 };
  for (const width of [340, 900]) {
    const view = focusViewport(target, { width, height: 640 }, { width: 240, height: 200 });
    const left = view.x + target.x * view.zoom;
    const top = view.y + target.y * view.zoom;
    expect(left >= 240 || top >= 200).toBe(true);
    expect(left + target.width * view.zoom).toBeLessThan(width);
    expect(top + target.height * view.zoom).toBeLessThan(640);
  }
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LecturerControlDock } from "@/components/lecturer/LecturerControlDock";

it("exposes follow state in an accessible dock outside the canvas", () => {
  const noop = () => {};
  const html = renderToStaticMarkup(createElement(LecturerControlDock, {
    isPaused: false, isMicMuted: true, stageMode: "canvas_focus", canvasCount: 2,
    isFollowing: false, permissions: { syncPdfPages: false, allowAiAnnotations: false },
    outline: [], activeBeatIndex: 0, onTogglePause: noop, onToggleMicMute: noop,
    onSwitchStageMode: noop, onOpenTextQuestion: noop, onOpenUserNote: noop,
    onToggleFollow: noop, onFitView: noop, onTogglePermission: noop, onOpenTopics: noop,
  }));
  expect(html).toContain('aria-label="Follow active card"');
  expect(html).toContain('aria-pressed="false"');
  expect(html).not.toContain('absolute bottom-');
});

import { ReactFlowProvider } from "@xyflow/react";
import { WhiteboardNode } from "@/components/lecturer/nodes/WhiteboardNode";

it("isolates inline ink from canvas pan and preserves the board aspect", () => {
  const html = renderToStaticMarkup(createElement(ReactFlowProvider, null,
    createElement(WhiteboardNode, { data: { artifact: { ...items[0], kind: "whiteboard", boardOps: [] } } })));
  expect(html).toContain("nopan");
  expect(html).not.toContain("aspect-video");
});
import { DoctorAvatar3D } from "@/components/lecturer/DoctorAvatar3D";

it("never claims to listen with the microphone muted", () => {
  const html = renderToStaticMarkup(createElement(DoctorAvatar3D, {
    mode: "doctor_focus", status: "listening", mood: "explaining", isPaused: false,
    isMicMuted: true, getAudioLevels: () => ({ inputRms: 0, outputRms: 0 }),
    currentCaption: "", topicTitle: "Example", canvasCount: 0, onSwitchStageMode: () => {},
  }));
  expect(html).not.toContain("Listening");
});
