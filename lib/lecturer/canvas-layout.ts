export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Box = Point & Size;
const gap = 32;

// Keep a chronological rail. Saved cards reserve space first; notes grow
// upwards, so adding/editing a note never displaces teaching material.
export function createCanvasLayout(measured?: ReadonlyMap<string, Size>) {
  const occupied: Box[] = [];
  let railX = 0;
  return (id: string, saved?: Point, noteAnchor?: Point, whiteboard = false): Point => {
    const fallback = noteAnchor ? { width: 260, height: 183 } : { width: 380, height: whiteboard ? 270 : 268 };
    const size = measured?.get(id);
    const { width, height } = size && size.width > 0 && size.height > 0 ? size : fallback;
    const pinned = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y);
    let x = pinned ? saved.x : noteAnchor?.x ?? railX;
    let y = pinned ? saved.y : noteAnchor ? noteAnchor.y - height - gap : 0;
    // Each collision moves strictly past at least one obstacle.
    for (;;) {
      const hit = occupied.find(b => x < b.x + b.width + gap && x + width + gap > b.x &&
        y < b.y + b.height + gap && y + height + gap > b.y);
      if (!hit) break;
      if (noteAnchor) y = hit.y - height - gap;
      else x = hit.x + hit.width + gap;
    }
    occupied.push({ x, y, width, height });
    if (!pinned && !noteAnchor) railX = x + Math.max(470, width + gap);
    return { x, y };
  };
}

export function focusViewport(box: Box, pane: Size, doctor: Size) {
  const fit = (left: number, top: number) => {
    const zoom = Math.min(1.2, (pane.width - left - 32) / box.width,
      (pane.height - top - 32) / box.height);
    return { left, top, zoom };
  };
  const beside = fit(doctor.width, 0);
  const below = fit(0, doctor.height);
  const best = beside.zoom >= below.zoom ? beside : below;
  const { left, top } = best.zoom > 0 ? best : fit(0, 0);
  const zoom = Math.max(0.1, fit(left, top).zoom);
  return {
    x: (pane.width + left) / 2 - (box.x + box.width / 2) * zoom,
    y: (pane.height + top) / 2 - (box.y + box.height / 2) * zoom,
    zoom,
  };
}