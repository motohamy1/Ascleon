import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { getWhiteboardAccess } from "@/lib/whiteboard/feature-gate";

export const dynamic = "force-dynamic";

export const HUBMAP_MODEL_URLS: Record<string, string> = {
  heart:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/heart-female/v1.3/assets/3d-vh-f-heart.glb",
  brain:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/brain-female/v1.4/assets/3d-allen-f-brain.glb",
  lungs:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/lung-male/v1.4/assets/3d-vh-m-lung.glb",
  bronchi:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/main-bronchus-male/v1.1/assets/3d-vh-m-main-bronchus.glb",
  trachea:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/trachea-female/v1.1/assets/3d-vh-f-trachea.glb",
  larynx:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/larynx-male/v1.1/assets/3d-vh-m-larynx.glb",
  kidney:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/kidney-female-left/v1.3/assets/3d-vh-f-kidney-l.glb",
  liver:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/liver-male/v1.2/assets/3d-vh-m-liver.glb",
  pancreas:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/pancreas-female/v1.3/assets/3d-vh-f-pancreas.glb",
  spleen:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/spleen-female/v1.3/assets/3d-vh-f-spleen.glb",
  colon:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/large-intestine-female/v1.3/assets/3d-sbu-f-large-intestine.glb",
  "small-intestine":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/small-intestine-male/v1.2/assets/3d-vh-m-small-intestine.glb",
  knee:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/knee-female-left/v1.3/assets/3d-vh-f-knee-l.glb",
  pelvis:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/pelvis-male/v1.3/assets/3d-vh-m-pelvis.glb",
  "spinal-cord":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/spinal-cord-male/v1.1/assets/3d-vh-m-spinal-cord.glb",
  eye:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/eye-female-left/v1.3/assets/3d-vh-f-eye-l.glb",
  "urinary-bladder":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/urinary-bladder-female/v1.2/assets/3d-vh-f-urinary-bladder.glb",
  ureter:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/ureter-female-left/v1.2/assets/3d-vh-f-ureter-l.glb",
  uterus:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/uterus-female/v1.2/assets/3d-vh-f-uterus.glb",
  ovary:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/ovary-female-left/v1.3/assets/3d-vh-f-ovary-l.glb",
  prostate:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/prostate-male/v1.2/assets/3d-vh-m-prostate.glb",
  "lymph-node":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/lymph-node-female/v1.4/assets/3d-nih-f-lymph-node.glb",
  thymus:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/thymus-female/v1.3/assets/3d-vh-f-thymus.glb",
  "palatine-tonsil":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/palatine-tonsil-female-left/v1.2/assets/3d-vh-f-palatine-tonsil-l.glb",
  sternum:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/sternum-female/v1.0/assets/3d-vh-f-sternum.glb",
  placenta:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/placenta-full-term-female/v1.1/assets/3d-vh-f-placenta-full-term.glb",
  "blood-vasculature":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/blood-vasculature-female/v1.3/assets/3d-vh-f-blood-vasculature.glb",
  skin:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/skin-female/v1.3/assets/3d-vh-f-skin.glb",
  mouth:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/mouth-female/v1.0/assets/3d-vh-f-mouth.glb",
  "intervertebral-disk":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/intervertebral-disk-female/v1.0/assets/3d-vh-f-intervertebral-disk.glb",
  "mammary-gland":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/mammary-gland-female-left/v1.1/assets/3d-vh-f-mammary-gland-l.glb",
  "fallopian-tube":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/fallopian-tube-female-left/v1.2/assets/3d-vh-f-fallopian-tube-l.glb",
  "renal-pelvis":
    "https://cdn.humanatlas.io/digital-objects/ref-organ/renal-pelvis-female-left/v1.0/assets/3d-vh-f-renal-pelvis-l.glb",
  manubrium:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/manubrium-female/v1.0/assets/3d-vh-f-manubrium.glb",
  omentum:
    "https://cdn.humanatlas.io/digital-objects/ref-organ/omentum-female/v1.0/assets/3d-vh-f-omentum.glb",
};

const PACK_ALIASES: Record<string, string> = {
  "kidney-nephron": "kidney",
  "liver-gi": "liver",
  "knee-joint": "knee",
  "eye-ear": "eye",
  "skeleton-spine": "spinal-cord",
  lung: "lungs",
  "intervertebral-disc": "intervertebral-disk",
  breast: "mammary-gland",
  "fallopian-tubes": "fallopian-tube",
};

const ALLOWED_LOCAL_CUSTOM_PACKS = new Set([
  "skull",
  "skeleton",
  "shoulder",
  "elbow",
  "hip",
  "salivary-glands",
  "muscles",
  "nerves",
]);

export async function GET(req: NextRequest) {
  const access = await getWhiteboardAccess();
  if (!access.allowed) {
    return NextResponse.json(
      { error: "Whiteboard is currently locked." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawPack = (req.nextUrl.searchParams.get("pack") || "").trim().toLowerCase();
  const pack = PACK_ALIASES[rawPack] || rawPack;
  const targetUrl = HUBMAP_MODEL_URLS[pack];
  const cacheControl =
    access.mode === "public"
      ? "public, max-age=604800, stale-while-revalidate=86400"
      : "private, max-age=604800";

  if (/^[a-z0-9-]+$/.test(pack) && (targetUrl || ALLOWED_LOCAL_CUSTOM_PACKS.has(pack))) {
    const localPath = path.join(
      process.cwd(),
      "public",
      "models",
      "anatomy",
      `${pack}.glb`
    );
    try {
      const localBuf = await fs.readFile(localPath);
      return new NextResponse(localBuf, {
        status: 200,
        headers: {
          "Content-Type": "model/gltf-binary",
          "Content-Length": String(localBuf.byteLength),
          "X-Asset-Source": "local-compressed",
          "Cache-Control": cacheControl,
        },
      });
    } catch {
      // No local pre-compressed file yet; fall through to NIH HuBMAP CDN proxy if mapped
    }
  }

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Unknown 3D organ pack requested." },
      { status: 404 }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const upstream = await fetch(targetUrl, {
      signal: controller.signal,
      headers: { Accept: "model/gltf-binary,application/octet-stream,*/*" },
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: `Upstream 3D asset unavailable (${upstream.status}).` },
        { status: 502 }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", "model/gltf-binary");
    headers.set(
      "Cache-Control",
      access.mode === "public"
        ? "public, max-age=604800, stale-while-revalidate=86400"
        : "private, max-age=604800"
    );
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) {
      headers.set("Content-Length", contentLength);
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers,
    });
  } catch {
    return NextResponse.json(
      { error: "Timed out or failed fetching 3D organ pack." },
      { status: 504 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
