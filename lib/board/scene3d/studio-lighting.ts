"use client";

import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { LabCameraPreset } from "@/types/lesson-board";

export function configureStudioRenderer(renderer: THREE.WebGLRenderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.localClippingEnabled = true;
}

/**
 * Generates a softbox studio HDR-like environment texture via PMREMGenerator
 * for realistic wet-organ specular highlights and metallic/glass atomic luster.
 */
export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c0d12);

  const keyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.25, 2.1) })
  );
  keyPanel.position.set(3.5, 4.2, 4.2);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 1.35, 1.85) })
  );
  fillPanel.position.set(-4.5, 2.4, 2.2);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 2.2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.95, 2.2) })
  );
  rimStrip.position.set(0, 2.6, -5.2);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  const topSoftbox = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.55, 1.65) })
  );
  topSoftbox.rotation.x = Math.PI / 2;
  topSoftbox.position.set(0, 5.5, 0);
  envScene.add(topSoftbox);

  const target = pmrem.fromScene(envScene, 0.045);

  envScene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry.dispose();
      const mat = m.material as THREE.Material;
      mat.dispose();
    }
  });
  pmrem.dispose();

  return target.texture;
}

export function createStudioLightingAndFloor(): {
  lights: THREE.Group;
  floor: THREE.Group;
} {
  const lights = new THREE.Group();
  const hemi = new THREE.HemisphereLight(0xfefefe, 0x16161d, 1.25);
  lights.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.85);
  keyLight.position.set(2.2, 3.2, 2.8);
  lights.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.85);
  fillLight.position.set(-2.6, 1.4, 1.6);
  lights.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xf8fafc, 0.95);
  rimLight.position.set(-0.6, 1.6, -2.9);
  lights.add(rimLight);

  const floor = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.42, 64),
    new THREE.MeshStandardMaterial({
      color: 0x101116,
      roughness: 0.92,
      metalness: 0.08,
      transparent: true,
      opacity: 0.56,
    })
  );
  disc.rotation.x = -Math.PI / 2;
  floor.add(disc);

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(1.402, 1.42, 72),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
    })
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.002;
  floor.add(rim);

  floor.position.y = -0.96;
  return { lights, floor };
}

/**
 * Automatically frames any 3D object into the PerspectiveCamera + OrbitControls
 * using exact Box3 bounding sphere math so models never clip off-screen.
 */
export function frameObjectToCamera(
  object: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  preset: LabCameraPreset,
  floorGroup?: THREE.Group,
  padding = 1.26
) {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) {
    controls.target.set(0, 0.08, 0);
    camera.position.set(1.85, 1.05, 2.05);
    controls.update();
    return;
  }

  const center = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  box.getCenter(center);
  box.getBoundingSphere(sphere);

  const radius = Math.max(0.35, sphere.radius);
  const vFov = (camera.fov * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.5, camera.aspect));
  const limitingFov = Math.min(vFov, hFov);
  const dist = (radius * padding) / Math.sin(limitingFov / 2);

  const dir = new THREE.Vector3();
  if (preset === "front") dir.set(0, 0.08, 1);
  else if (preset === "side") dir.set(1, 0.1, 0.04);
  else if (preset === "top") dir.set(0, 1, 0.22);
  else dir.set(0.68, 0.42, 0.78);

  dir.normalize();
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, dist);
  controls.minDistance = Math.max(0.45, radius * 0.75);
  controls.maxDistance = Math.max(6, dist * 3.2);
  controls.update();

  if (floorGroup) {
    floorGroup.position.y = Math.min(-0.85, box.min.y - 0.12);
  }
}

export function createSegmentCylinder(
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  material: THREE.Material,
  topFactor = 0.92
): THREE.Mesh {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.01, dir.length());
  const geom = new THREE.CylinderGeometry(radius * topFactor, radius, len, 18);
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

export function createBandTube(
  points: [number, number, number][],
  radius: number,
  material: THREE.Material,
  tubularSegments = 28,
  radialSegments = 12
): THREE.Mesh {
  const vecs = points.map((p) => new THREE.Vector3(...p));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return new THREE.Mesh(geom, material);
}

export function disposeObject3D(root: THREE.Object3D) {
  const disposedMats = new Set<THREE.Material>();
  const disposedGeoms = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeoms.has(mesh.geometry)) {
      disposedGeoms.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const rawMat = mesh.material;
    if (rawMat) {
      const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
      for (const m of mats) {
        if (m && !disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    }
  });
}
