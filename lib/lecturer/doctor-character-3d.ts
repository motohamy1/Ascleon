import * as THREE from "three";
import type { DoctorMood } from "@/types/lecturer";

export interface DoctorCharacterRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Group;
  lowerLip: THREE.Mesh;
  moustacheGroup: THREE.Group;
  moustacheLeftWing: THREE.Group;
  moustacheRightWing: THREE.Group;
  browLeft: THREE.Mesh;
  browRight: THREE.Mesh;
  eyelidLeft: THREE.Mesh;
  eyelidRight: THREE.Mesh;
  eyeGazeGroup: THREE.Group;
  glassesGroup: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  stethoscopeChestpiece: THREE.Group;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
  animState: {
    speechEnv: number;
    blinkTimer: number;
    blinkPhase: number;
    smoothedInput: number;
  };
}

export interface DoctorAnimationParams {
  timeSec: number;
  dt: number;
  outputRms: number;
  inputRms: number;
  mood: DoctorMood;
  isSpeaking: boolean;
  isListening: boolean;
  isPaused: boolean;
}

export function buildDoctorAscleonCharacter(): DoctorCharacterRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Materials
  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6b692,
      roughness: 0.48,
      metalness: 0.04,
    })
  );
  const lipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc97b6b,
      roughness: 0.45,
      metalness: 0.02,
    })
  );
  const mouthCavityMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3b1216,
    })
  );
  const teethMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7f4ef,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x363b47,
      roughness: 0.62,
      metalness: 0.08,
    })
  );
  const silverStreakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.48,
      metalness: 0.14,
    })
  );
  const moustacheMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262933,
      roughness: 0.56,
      metalness: 0.09,
    })
  );
  const moustacheHighlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.48,
      metalness: 0.12,
    })
  );
  const coatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.68,
      metalness: 0.04,
    })
  );
  const shirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.6,
      metalness: 0.06,
    })
  );
  const tieMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.42,
      metalness: 0.14,
    })
  );
  const orangePinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff4c00,
      emissive: new THREE.Color(0xff4c00),
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.55,
    })
  );
  const stethoscopeTubeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.42,
      metalness: 0.12,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.88,
    })
  );
  const frameGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a348,
      roughness: 0.22,
      metalness: 0.85,
    })
  );
  const lensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.65,
    })
  );
  const scleraMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.18,
      metalness: 0.02,
    })
  );
  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2618,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  const pupilMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x09090b,
    })
  );
  const catchlightMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    })
  );

  const root = new THREE.Group();
  root.name = "DrAscleonRoot";

  // ---------------------------------------------------------------------------
  // TORSO: Tailored White Medical Lab Coat + Navy Shirt + Tie + Ascleon Pin
  // ---------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, -0.58, 0);
  root.add(torso);

  const coatBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.42, 0.52, 0.92, 32)),
    coatMat
  );
  coatBody.scale.set(1.22, 1, 0.72);
  torso.add(coatBody);

  const shoulders = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.22, 0.74, 12, 24)),
    coatMat
  );
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.set(1, 1, 0.72);
  shoulders.position.set(0, 0.34, -0.02);
  torso.add(shoulders);

  // V-neck shirt insert
  const shirtInsert = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.21, 0.58, 16)),
    shirtMat
  );
  shirtInsert.rotation.x = Math.PI;
  shirtInsert.scale.set(1.05, 1, 0.45);
  shirtInsert.position.set(0, 0.24, 0.28);
  torso.add(shirtInsert);

  // Coat lapels
  const lapelGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.44, 0.05));
  const leftLapel = new THREE.Mesh(lapelGeo, coatMat);
  leftLapel.position.set(-0.14, 0.26, 0.33);
  leftLapel.rotation.set(-0.12, 0.16, 0.24);
  torso.add(leftLapel);

  const rightLapel = new THREE.Mesh(lapelGeo, coatMat);
  rightLapel.position.set(0.14, 0.26, 0.33);
  rightLapel.rotation.set(-0.12, -0.16, -0.24);
  torso.add(rightLapel);

  // Coat stand collar around neck
  const collarRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.22, 0.055, 12, 28, Math.PI * 1.45)),
    coatMat
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.rotation.z = Math.PI * 0.78;
  collarRing.position.set(0, 0.52, -0.02);
  torso.add(collarRing);

  // Tie knot & blade
  const tieKnot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.085, 0.075, 0.06)),
    tieMat
  );
  tieKnot.position.set(0, 0.44, 0.32);
  torso.add(tieKnot);

  const tieBlade = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.064, 0.38, 12)),
    tieMat
  );
  tieBlade.scale.set(1, 1, 0.35);
  tieBlade.position.set(0, 0.21, 0.32);
  torso.add(tieBlade);

  // Ascleon Orange Emblem Lapel Pin on left chest
  const pinGroup = new THREE.Group();
  pinGroup.position.set(0.22, 0.26, 0.35);
  const pinDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.018, 20)),
    orangePinMat
  );
  pinDisc.rotation.x = Math.PI / 2;
  pinGroup.add(pinDisc);
  const pinRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.044, 0.008, 8, 20)),
    frameGoldMat
  );
  pinGroup.add(pinRing);
  torso.add(pinGroup);

  // Coat breast pocket on left chest
  const pocket = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.02)),
    coatMat
  );
  pocket.position.set(0.24, 0.09, 0.34);
  torso.add(pocket);

  // Pen clipped in pocket
  const pocketPen = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.13, 10)),
    orangePinMat
  );
  pocketPen.position.set(0.28, 0.16, 0.355);
  pocketPen.rotation.z = -0.1;
  torso.add(pocketPen);

  // ---------------------------------------------------------------------------
  // 3D STETHOSCOPE draped over collar
  // ---------------------------------------------------------------------------
  const stethCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.49, -0.08),
    new THREE.Vector3(-0.25, 0.56, 0.12),
    new THREE.Vector3(-0.21, 0.32, 0.33),
    new THREE.Vector3(-0.18, 0.04, 0.36),
  ]);
  const stethLeftTube = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(stethCurve, 28, 0.022, 10, false)),
    stethoscopeTubeMat
  );
  torso.add(stethLeftTube);

  const stethRightCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, 0.49, -0.08),
    new THREE.Vector3(0.25, 0.56, 0.12),
    new THREE.Vector3(0.21, 0.34, 0.33),
    new THREE.Vector3(0.19, 0.12, 0.35),
  ]);
  const stethRightTube = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(stethRightCurve, 28, 0.022, 10, false)),
    stethoscopeTubeMat
  );
  torso.add(stethRightTube);

  const stethBackCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.49, -0.08),
    new THREE.Vector3(0, 0.47, -0.22),
    new THREE.Vector3(0.22, 0.49, -0.08),
  ]);
  const stethBackTube = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(stethBackCurve, 20, 0.022, 10, false)),
    stethoscopeTubeMat
  );
  torso.add(stethBackTube);

  const stethoscopeChestpiece = new THREE.Group();
  stethoscopeChestpiece.position.set(-0.18, 0.01, 0.37);
  const bellBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.058, 0.05, 0.024, 24)),
    chromeMat
  );
  bellBase.rotation.x = Math.PI / 2;
  stethoscopeChestpiece.add(bellBase);
  const bellRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.056, 0.008, 8, 24)),
    stethoscopeTubeMat
  );
  bellRim.position.z = 0.012;
  stethoscopeChestpiece.add(bellRim);
  torso.add(stethoscopeChestpiece);

  // Articulated lecturing arms
  const rightArm = new THREE.Group();
  rightArm.position.set(0.52, 0.33, 0.02);
  const rUpper = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.11, 0.32, 8, 16)),
    coatMat
  );
  rUpper.position.set(0.04, -0.2, 0.06);
  rUpper.rotation.z = -0.18;
  rUpper.rotation.x = -0.24;
  rightArm.add(rUpper);
  const rHand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.085, 16, 16)), skinMat);
  rHand.position.set(0.08, -0.4, 0.24);
  rightArm.add(rHand);
  torso.add(rightArm);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.52, 0.33, 0.02);
  const lUpper = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.11, 0.32, 8, 16)),
    coatMat
  );
  lUpper.position.set(-0.04, -0.2, 0.06);
  lUpper.rotation.z = 0.18;
  lUpper.rotation.x = -0.24;
  leftArm.add(lUpper);
  const lHand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.085, 16, 16)), skinMat);
  lHand.position.set(-0.08, -0.4, 0.24);
  leftArm.add(lHand);
  torso.add(leftArm);

  // Neck
  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.145, 0.165, 0.26, 24)),
    skinMat
  );
  neck.position.set(0, 0.56, 0);
  torso.add(neck);

  // ---------------------------------------------------------------------------
  // HEAD, HAIR, EYES, SPECTACLES & LANDMARK GREAT MOUSTACHE
  // ---------------------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, 0.22, 0.02);
  root.add(head);

  // Cranium + sculpted cheekbones
  const cranium = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.37, 36, 32)),
    skinMat
  );
  cranium.scale.set(0.94, 1.12, 0.98);
  head.add(cranium);

  // Ears
  const earGeo = trackGeo(new THREE.SphereGeometry(0.075, 16, 16));
  const leftEar = new THREE.Mesh(earGeo, skinMat);
  leftEar.scale.set(0.45, 1.15, 0.72);
  leftEar.position.set(-0.35, -0.02, -0.02);
  head.add(leftEar);

  const rightEar = new THREE.Mesh(earGeo, skinMat);
  rightEar.scale.set(0.45, 1.15, 0.72);
  rightEar.position.set(0.35, -0.02, -0.02);
  head.add(rightEar);

  // Distinguished Nose
  const noseBridge = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.042, 0.085, 10, 16)),
    skinMat
  );
  noseBridge.position.set(0, -0.015, 0.365);
  noseBridge.rotation.x = -0.26;
  head.add(noseBridge);

  const noseTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.056, 18, 16)),
    skinMat
  );
  noseTip.scale.set(1.08, 0.86, 0.96);
  noseTip.position.set(0, -0.055, 0.39);
  head.add(noseTip);

  // Distinguished Swept Hair + Silver Temple Streaks
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.382, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    hairMat
  );
  hairCap.scale.set(0.97, 1.08, 1.02);
  hairCap.rotation.x = -0.22;
  hairCap.position.set(0, 0.05, -0.02);
  head.add(hairCap);

  const hairPompadour = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.14, 0.24, 10, 20)),
    hairMat
  );
  hairPompadour.rotation.z = Math.PI / 2;
  hairPompadour.rotation.y = 0.08;
  hairPompadour.scale.set(0.95, 0.85, 1.08);
  hairPompadour.position.set(0.02, 0.33, 0.14);
  head.add(hairPompadour);

  const silverWave = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.045, 0.22, 8, 16)),
    silverStreakMat
  );
  silverWave.rotation.z = Math.PI / 2 - 0.12;
  silverWave.position.set(-0.04, 0.35, 0.21);
  head.add(silverWave);

  // Distinguished sideburns
  const sideburnGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.16, 0.095));
  const leftSideburn = new THREE.Mesh(sideburnGeo, silverStreakMat);
  leftSideburn.position.set(-0.33, 0.05, 0.07);
  head.add(leftSideburn);
  const rightSideburn = new THREE.Mesh(sideburnGeo, silverStreakMat);
  rightSideburn.position.set(0.33, 0.05, 0.07);
  head.add(rightSideburn);

  // ---------------------------------------------------------------------------
  // EYES, EYELIDS, EYEBROWS & HALF-RIM SPECTACLES
  // ---------------------------------------------------------------------------
  const eyeGazeGroup = new THREE.Group();
  eyeGazeGroup.position.set(0, 0.055, 0.315);
  head.add(eyeGazeGroup);

  const makeEye = (x: number) => {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(x, 0, 0);

    const sclera = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.056, 20, 20)),
      scleraMat
    );
    sclera.scale.set(1.05, 0.94, 0.72);
    eyeSocket.add(sclera);

    const iris = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.032, 16, 16)),
      irisMat
    );
    iris.scale.set(1, 1, 0.45);
    iris.position.set(0, 0, 0.034);
    eyeSocket.add(iris);

    const pupil = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.017, 14, 14)),
      pupilMat
    );
    pupil.scale.set(1, 1, 0.4);
    pupil.position.set(0, 0, 0.044);
    eyeSocket.add(pupil);

    const catchlight = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.007, 10, 10)),
      catchlightMat
    );
    catchlight.position.set(0.011, 0.011, 0.048);
    eyeSocket.add(catchlight);

    const eyelid = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.059, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      skinMat
    );
    eyelid.scale.set(1.06, 0.96, 0.76);
    eyelid.rotation.x = -Math.PI * 0.46; // open by default
    eyeSocket.add(eyelid);

    eyeGazeGroup.add(eyeSocket);
    return eyelid;
  };

  const eyelidLeft = makeEye(-0.125);
  const eyelidRight = makeEye(0.125);

  // Expressive senior professor eyebrows
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.022, 0.11, 8, 14));
  const browLeft = new THREE.Mesh(browGeo, moustacheMat);
  browLeft.rotation.z = Math.PI / 2 - 0.08;
  browLeft.position.set(-0.13, 0.145, 0.345);
  head.add(browLeft);

  const browRight = new THREE.Mesh(browGeo, moustacheMat);
  browRight.rotation.z = Math.PI / 2 + 0.08;
  browRight.position.set(0.13, 0.145, 0.345);
  head.add(browRight);

  // Half-rim spectacles
  const glassesGroup = new THREE.Group();
  glassesGroup.position.set(0, 0.052, 0.382);
  head.add(glassesGroup);

  const rimGeo = trackGeo(new THREE.TorusGeometry(0.078, 0.009, 10, 28));
  const lensGeo = trackGeo(new THREE.CircleGeometry(0.074, 24));

  const leftRim = new THREE.Mesh(rimGeo, frameGoldMat);
  leftRim.position.set(-0.125, 0, 0);
  leftRim.scale.set(1.12, 0.88, 1);
  glassesGroup.add(leftRim);

  const rightRim = new THREE.Mesh(rimGeo, frameGoldMat);
  rightRim.position.set(0.125, 0, 0);
  rightRim.scale.set(1.12, 0.88, 1);
  glassesGroup.add(rightRim);

  const leftLens = new THREE.Mesh(lensGeo, lensMat);
  leftLens.position.set(-0.125, 0, -0.002);
  leftLens.scale.set(1.1, 0.86, 1);
  glassesGroup.add(leftLens);

  const rightLens = new THREE.Mesh(lensGeo, lensMat);
  rightLens.position.set(0.125, 0, -0.002);
  rightLens.scale.set(1.1, 0.86, 1);
  glassesGroup.add(rightLens);

  const bridge = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.08, 10)),
    frameGoldMat
  );
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.015, 0);
  glassesGroup.add(bridge);

  const templeGeo = trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.36, 8));
  const leftTemple = new THREE.Mesh(templeGeo, frameGoldMat);
  leftTemple.rotation.x = Math.PI / 2;
  leftTemple.position.set(-0.215, 0.01, -0.18);
  glassesGroup.add(leftTemple);

  const rightTemple = new THREE.Mesh(templeGeo, frameGoldMat);
  rightTemple.rotation.x = Math.PI / 2;
  rightTemple.position.set(0.215, 0.01, -0.18);
  glassesGroup.add(rightTemple);

  // ---------------------------------------------------------------------------
  // LANDMARK GREAT MOUSTACHE (Unmistakable Senior Lecturer Signature)
  // ---------------------------------------------------------------------------
  const moustacheGroup = new THREE.Group();
  moustacheGroup.name = "GreatMoustache";
  moustacheGroup.position.set(0, -0.125, 0.355);
  head.add(moustacheGroup);

  // Lush central philtrum tuft
  const moustacheCenter = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.052, 18, 14)),
    moustacheMat
  );
  moustacheCenter.scale.set(1.45, 0.78, 0.82);
  moustacheCenter.position.set(0, 0.012, 0.012);
  moustacheGroup.add(moustacheCenter);

  const makeMoustacheWing = (sign: -1 | 1): THREE.Group => {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(sign * 0.025, 0.005, 0.008);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.008, 0.006),
      new THREE.Vector3(sign * 0.075, 0.005, 0.012),
      new THREE.Vector3(sign * 0.145, -0.02, -0.014),
      new THREE.Vector3(sign * 0.195, -0.002, -0.048),
      new THREE.Vector3(sign * 0.215, 0.026, -0.068),
    ]);

    const mainWing = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(curve, 24, 0.036, 12, false)),
      moustacheMat
    );
    mainWing.scale.set(1, 0.92, 0.78);
    wingGroup.add(mainWing);

    // Tapered sculptural volume near center-mid
    const bodyBulge = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.044, 16, 14)),
      moustacheMat
    );
    bodyBulge.scale.set(1.85, 0.88, 0.82);
    bodyBulge.position.set(sign * 0.078, -0.004, 0.006);
    bodyBulge.rotation.z = sign * -0.18;
    wingGroup.add(bodyBulge);

    // Subtle distinguished silver streak inside moustache
    const silverStreak = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.024, 12, 12)),
      moustacheHighlightMat
    );
    silverStreak.scale.set(1.9, 0.6, 0.7);
    silverStreak.position.set(sign * 0.11, -0.008, 0.012);
    silverStreak.rotation.z = sign * -0.22;
    wingGroup.add(silverStreak);

    // Upturned handlebar tip
    const tip = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.025, 0.07, 12)),
      moustacheMat
    );
    tip.position.set(sign * 0.208, 0.018, -0.062);
    tip.rotation.z = sign * -0.58;
    wingGroup.add(tip);

    return wingGroup;
  };

  const moustacheLeftWing = makeMoustacheWing(-1);
  const moustacheRightWing = makeMoustacheWing(1);
  moustacheGroup.add(moustacheLeftWing);
  moustacheGroup.add(moustacheRightWing);

  // ---------------------------------------------------------------------------
  // ARTICULATED JAW & MOUTH (Drives 60fps Audio RMS Lip-Sync)
  // ---------------------------------------------------------------------------
  const upperTeeth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.13, 0.022, 0.04)),
    teethMat
  );
  upperTeeth.position.set(0, -0.165, 0.312);
  head.add(upperTeeth);

  const mouthCavity = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.085, 16, 14)),
    mouthCavityMat
  );
  mouthCavity.scale.set(1.15, 0.68, 0.65);
  mouthCavity.position.set(0, -0.185, 0.275);
  head.add(mouthCavity);

  const jaw = new THREE.Group();
  jaw.name = "ArticulatedJaw";
  jaw.position.set(0, -0.06, 0.08);
  head.add(jaw);

  const chinMesh = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.24, 24, 20)),
    skinMat
  );
  chinMesh.scale.set(0.95, 0.92, 0.92);
  chinMesh.position.set(0, -0.22, 0.11);
  jaw.add(chinMesh);

  const lowerLip = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.022, 0.095, 8, 14)),
    lipMat
  );
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, -0.155, 0.265);
  jaw.add(lowerLip);

  return {
    root,
    torso,
    head,
    jaw,
    lowerLip,
    moustacheGroup,
    moustacheLeftWing,
    moustacheRightWing,
    browLeft,
    browRight,
    eyelidLeft,
    eyelidRight,
    eyeGazeGroup,
    glassesGroup,
    rightArm,
    leftArm,
    stethoscopeChestpiece,
    disposables: { geometries, materials },
    animState: {
      speechEnv: 0,
      blinkTimer: 2.2,
      blinkPhase: 0,
      smoothedInput: 0,
    },
  };
}

export function updateDoctorCharacterAnimation(
  rig: DoctorCharacterRig,
  params: DoctorAnimationParams
): void {
  const { timeSec, dt, outputRms, inputRms, mood, isSpeaking, isListening, isPaused } = params;
  const safeDt = Math.min(0.1, Math.max(0.001, dt || 0.016));

  // 1. Speech Envelope & Articulated Jaw + Great Moustache Flex
  const targetSpeech =
    !isPaused && isSpeaking && outputRms > 0.006
      ? Math.min(1, Math.pow(outputRms * 5.2, 0.78))
      : 0;

  const lerpRate = targetSpeech > rig.animState.speechEnv ? 18 : 11;
  rig.animState.speechEnv +=
    (targetSpeech - rig.animState.speechEnv) * Math.min(1, safeDt * lerpRate);

  const syllableWave =
    0.58 + 0.42 * Math.sin(timeSec * 16.5 + Math.cos(timeSec * 6.3) * 0.8);
  const mouthOpen = rig.animState.speechEnv * syllableWave;

  rig.jaw.rotation.x = mouthOpen * 0.28;
  rig.lowerLip.position.y = -0.155 - mouthOpen * 0.012;

  // Moustache gently lifts and wings flare when talking or emphasizing
  rig.moustacheGroup.position.y = -0.125 + mouthOpen * 0.018;
  const wingFlare = mouthOpen * 0.095 + (mood === "emphasizing" ? 0.035 : 0);
  rig.moustacheLeftWing.rotation.z = -wingFlare;
  rig.moustacheRightWing.rotation.z = wingFlare;

  // 2. Smooth InputRMS for active listening feedback
  rig.animState.smoothedInput +=
    (Math.min(1, inputRms * 6) - rig.animState.smoothedInput) * Math.min(1, safeDt * 10);

  // 3. Breathing & Posture
  const breath = Math.sin(timeSec * 1.55);
  rig.torso.position.y = -0.58 + breath * 0.008;
  rig.torso.rotation.x = breath * 0.012 + (isListening ? 0.045 : 0);

  // 4. Mood-Driven Head & Arm Choreography
  let targetHeadYaw = Math.sin(timeSec * 0.55) * 0.06;
  let targetHeadPitch = Math.sin(timeSec * 0.85) * 0.025 + rig.animState.speechEnv * -0.025;
  let targetHeadRoll = Math.sin(timeSec * 0.42) * 0.025;

  let targetRightArmX = -0.05 + mouthOpen * -0.14;
  let targetRightArmZ = 0.06;
  let targetLeftArmX = -0.04 + mouthOpen * -0.08;
  const targetLeftArmZ = -0.05;

  if (isPaused) {
    targetHeadYaw = 0;
    targetHeadPitch = 0.03;
    targetHeadRoll = 0;
  } else if (isListening) {
    targetHeadPitch = 0.06 + Math.sin(timeSec * 3.1) * 0.035 * rig.animState.smoothedInput;
    targetHeadYaw = 0.05;
    targetHeadRoll = 0.06;
  } else if (mood === "drawing") {
    targetHeadYaw = 0.24;
    targetHeadPitch = -0.04;
    targetRightArmX = -0.34 + Math.sin(timeSec * 3.2) * 0.08;
    targetRightArmZ = 0.24;
  } else if (mood === "thinking") {
    targetHeadYaw = -0.14;
    targetHeadPitch = -0.08;
    targetHeadRoll = 0.07;
    targetRightArmX = -0.42;
    targetRightArmZ = -0.12;
  } else if (mood === "questioning") {
    targetHeadYaw = 0.08;
    targetHeadPitch = -0.04;
    targetHeadRoll = -0.08;
    targetLeftArmX = -0.22;
  } else if (mood === "emphasizing") {
    targetHeadPitch = mouthOpen * 0.06;
    targetRightArmX = -0.26;
    targetLeftArmX = -0.22;
  }

  const poseLerp = Math.min(1, safeDt * 6);
  rig.head.rotation.y += (targetHeadYaw - rig.head.rotation.y) * poseLerp;
  rig.head.rotation.x += (targetHeadPitch - rig.head.rotation.x) * poseLerp;
  rig.head.rotation.z += (targetHeadRoll - rig.head.rotation.z) * poseLerp;

  rig.rightArm.rotation.x += (targetRightArmX - rig.rightArm.rotation.x) * poseLerp;
  rig.rightArm.rotation.z += (targetRightArmZ - rig.rightArm.rotation.z) * poseLerp;
  rig.leftArm.rotation.x += (targetLeftArmX - rig.leftArm.rotation.x) * poseLerp;
  rig.leftArm.rotation.z += (targetLeftArmZ - rig.leftArm.rotation.z) * poseLerp;

  // 5. Eyebrows per Mood
  const browLift =
    mood === "questioning"
      ? 0.022
      : mood === "emphasizing"
        ? 0.016
        : mood === "thinking"
          ? 0.012
          : mouthOpen * 0.008;
  rig.browLeft.position.y = 0.145 + browLift;
  rig.browRight.position.y =
    0.145 + (mood === "questioning" ? browLift * 1.45 : browLift);

  // 6. Periodic Natural Eye Blinking (~every 3.4s)
  rig.animState.blinkTimer -= safeDt;
  if (rig.animState.blinkTimer <= 0 && rig.animState.blinkPhase === 0) {
    rig.animState.blinkPhase = 1;
    rig.animState.blinkTimer = 2.8 + ((Math.sin(timeSec * 7.3) + 1) * 0.9);
  }
  let eyelidPitch = -Math.PI * 0.46; // open
  if (rig.animState.blinkPhase > 0) {
    rig.animState.blinkPhase -= safeDt * 7.5;
    if (rig.animState.blinkPhase <= 0) {
      rig.animState.blinkPhase = 0;
    } else {
      const closedAmt = Math.sin(rig.animState.blinkPhase * Math.PI);
      eyelidPitch = -Math.PI * 0.46 + closedAmt * (Math.PI * 0.44);
    }
  }
  rig.eyelidLeft.rotation.x = eyelidPitch;
  rig.eyelidRight.rotation.x = eyelidPitch;

  // Subtle eye gaze micro-saccades
  rig.eyeGazeGroup.position.x =
    mood === "thinking"
      ? -0.012
      : Math.sin(timeSec * 0.7) * 0.005;
  rig.eyeGazeGroup.position.y =
    mood === "thinking"
      ? 0.068
      : 0.055 + Math.cos(timeSec * 1.1) * 0.003;
}

export function disposeDoctorCharacter(rig: DoctorCharacterRig): void {
  for (const geo of rig.disposables.geometries) {
    geo.dispose();
  }
  for (const mat of rig.disposables.materials) {
    mat.dispose();
  }
}
