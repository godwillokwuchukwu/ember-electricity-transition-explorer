import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DEFAULT_WORLD_CAMERA, MACHINES } from "../data/electricityFlowData";
import {
  createAsphaltRoadTexture,
  createConcretePadTexture,
  createCorrugatedSteelTexture,
  createGravelTexture,
  createHouseFacadeTexture,
  createMeadowGrassTextures,
  createRoofShingleTexture,
  createSolarCellTexture,
  createTransformerTexture,
  createWoodFloorTexture,
} from "../data/pbrTextures";

function createBladeGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.07, 0);
  shape.quadraticCurveTo(-0.2, 0.6, -0.11, 1.7);
  shape.quadraticCurveTo(-0.05, 2.3, -0.02, 2.65);
  shape.quadraticCurveTo(0, 2.74, 0.025, 2.65);
  shape.quadraticCurveTo(0.08, 2.0, 0.12, 1.2);
  shape.quadraticCurveTo(0.14, 0.45, 0.07, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.035);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 2.7));
    const twist = t * 0.34;
    const zScaled = z * (1 - t * 0.55);
    pos.setXYZ(
      i,
      x * Math.cos(twist) - zScaled * Math.sin(twist),
      y,
      x * Math.sin(twist) + zScaled * Math.cos(twist) - t * 0.06
    );
  }
  geo.computeVertexNormals();
  return geo;
}

function terrainHeight(x, z) {
  const hill = x < -4.5 ? Math.exp(-(((x + 10.6) ** 2) / 30 + ((z + 1.5) ** 2) / 36)) * 1.45 : 0;
  const backRidge = z < -5.5 ? Math.sin(x * 0.22) * 0.35 + (-z - 5.5) * 0.18 : 0;
  return Math.max(0, hill + backRidge * 0.55);
}

function tagMachine(obj, machineId) {
  obj.userData.machineId = machineId;
  obj.traverse((child) => {
    child.userData.machineId = machineId;
  });
}

function addStrut(parent, p1, p2, radius, mat, disposables) {
  const start = new THREE.Vector3(...p1);
  const end = new THREE.Vector3(...p2);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  parent.add(mesh);
  disposables.push(geo);
}

function addMultiDiscBushing(parent, x, y, z, matCeramic, disposables, discs = 3, height = 0.92) {
  const coreGeo = new THREE.CylinderGeometry(0.055, 0.075, height, 10);
  const core = new THREE.Mesh(coreGeo, matCeramic);
  core.position.set(x, y, z);
  core.castShadow = true;
  parent.add(core);
  disposables.push(coreGeo);

  const discGeo = new THREE.CylinderGeometry(0.145, 0.12, 0.06, 12);
  disposables.push(discGeo);
  for (let i = 0; i < discs; i += 1) {
    const disc = new THREE.Mesh(discGeo, matCeramic);
    disc.position.set(x, y - height * 0.25 + (i * height * 0.5) / Math.max(1, discs - 1), z);
    parent.add(disc);
  }
}

function buildLatticeTower(x, baseY, z, matSteel, matCeramic, disposables) {
  const tower = new THREE.Group();
  tower.position.set(x, baseY, z);
  const h = 6.2;
  const levels = [
    { y: 0, w: 1.05 },
    { y: 1.9, w: 0.78 },
    { y: 3.8, w: 0.54 },
    { y: 5.4, w: 0.36 },
    { y: h, w: 0.18 },
  ];

  const corners = (w, y) => [
    [-w, y, -w],
    [w, y, -w],
    [w, y, w],
    [-w, y, w],
  ];

  for (let i = 0; i < levels.length - 1; i += 1) {
    const bot = corners(levels[i].w, levels[i].y);
    const top = corners(levels[i + 1].w, levels[i + 1].y);
    for (let c = 0; c < 4; c += 1) {
      const next = (c + 1) % 4;
      addStrut(tower, bot[c], top[c], 0.045, matSteel, disposables);
      addStrut(tower, top[c], top[next], 0.028, matSteel, disposables);
      addStrut(tower, bot[c], top[next], 0.022, matSteel, disposables);
      addStrut(tower, bot[next], top[c], 0.022, matSteel, disposables);
    }
  }

  [3.95, 5.15].forEach((armY, idx) => {
    const span = idx === 0 ? 1.85 : 1.4;
    addStrut(tower, [-span, armY, 0], [span, armY, 0], 0.042, matSteel, disposables);
    addStrut(tower, [-span, armY, 0], [0, armY + 0.45, 0], 0.025, matSteel, disposables);
    addStrut(tower, [span, armY, 0], [0, armY + 0.45, 0], 0.025, matSteel, disposables);

    [-span + 0.15, 0, span - 0.15].forEach((ix) => {
      if (ix === 0 && idx === 1) return;
      addMultiDiscBushing(tower, ix, armY - 0.28, 0, matCeramic, disposables, 3, 0.52);
    });
  });

  const padGeo = new THREE.BoxGeometry(0.45, 0.25, 0.45);
  const padMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.9 });
  disposables.push(padGeo, padMat);
  corners(1.05, 0.08).forEach((pt) => {
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(...pt);
    tower.add(pad);
  });

  return tower;
}

function addFence(group, w, d, h, mat, disposables) {
  const posts = [
    [-w / 2, -d / 2],
    [0, -d / 2],
    [w / 2, -d / 2],
    [w / 2, 0],
    [w / 2, d / 2],
    [0, d / 2],
    [-w / 2, d / 2],
    [-w / 2, 0],
  ];
  posts.forEach(([px, pz]) => addStrut(group, [px, 0, pz], [px, h, pz], 0.032, mat, disposables));
  const rails = [
    [[-w / 2, h * 0.92, -d / 2], [w / 2, h * 0.92, -d / 2]],
    [[w / 2, h * 0.92, -d / 2], [w / 2, h * 0.92, d / 2]],
    [[w / 2, h * 0.92, d / 2], [-w / 2, h * 0.92, d / 2]],
    [[-w / 2, h * 0.92, d / 2], [-w / 2, h * 0.92, -d / 2]],
    [[-w / 2, h * 0.48, -d / 2], [w / 2, h * 0.48, -d / 2]],
    [[w / 2, h * 0.48, -d / 2], [w / 2, h * 0.48, d / 2]],
    [[w / 2, h * 0.48, d / 2], [-w / 2, h * 0.48, d / 2]],
    [[-w / 2, h * 0.48, d / 2], [-w / 2, h * 0.48, -d / 2]],
  ];
  rails.forEach(([a, b]) => addStrut(group, a, b, 0.018, mat, disposables));
}

function buildTree(x, y, z, scale, matTrunk, matLeaf, matLeafDark, disposables) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  const tGeo = new THREE.CylinderGeometry(0.1, 0.16, 1.0, 8);
  const tMesh = new THREE.Mesh(tGeo, matTrunk);
  tMesh.position.y = 0.5;
  tMesh.castShadow = true;
  g.add(tMesh);

  const c1Geo = new THREE.DodecahedronGeometry(0.65, 1);
  const c1 = new THREE.Mesh(c1Geo, matLeaf);
  c1.position.set(0, 1.24, 0);
  c1.castShadow = true;
  g.add(c1);

  const c2Geo = new THREE.DodecahedronGeometry(0.46, 1);
  const c2 = new THREE.Mesh(c2Geo, matLeafDark);
  c2.position.set(0.36, 1.02, 0.22);
  c2.castShadow = true;
  g.add(c2);

  disposables.push(tGeo, c1Geo, c2Geo);
  return g;
}

export default function InteractivePowerGrid3D({
  activeMachineId = "wind",
  activeCables = [],
  paused = false,
  resetSignal = 0,
  timeOfDay = 13.5,
  windSpeed = 10,
  onSelectMachine,
}) {
  const mountRef = useRef(null);
  const labelElsRef = useRef({});
  const pausedRef = useRef(paused);
  const activeIdRef = useRef(activeMachineId);
  const activeCablesRef = useRef(activeCables);
  const timeOfDayRef = useRef(timeOfDay);
  const windSpeedRef = useRef(windSpeed);
  const onSelectRef = useRef(onSelectMachine);
  const flyTargetRef = useRef(null);
  const lastResetRef = useRef(resetSignal);
  const keysRef = useRef({});
  const [hasInteracted, setHasInteracted] = useState(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    activeCablesRef.current = activeCables;
  }, [activeCables]);

  useEffect(() => {
    timeOfDayRef.current = timeOfDay;
  }, [timeOfDay]);

  useEffect(() => {
    windSpeedRef.current = windSpeed;
  }, [windSpeed]);

  useEffect(() => {
    onSelectRef.current = onSelectMachine;
  }, [onSelectMachine]);

  useEffect(() => {
    const prev = activeIdRef.current;
    activeIdRef.current = activeMachineId;
    if (!prev || prev === activeMachineId) return;
    const m = MACHINES.find((item) => item.id === activeMachineId);
    if (!m) return;
    flyTargetRef.current = {
      pos: new THREE.Vector3(...m.camPos),
      target: new THREE.Vector3(...m.camTarget),
    };
  }, [activeMachineId]);

  useEffect(() => {
    if (resetSignal === lastResetRef.current) return;
    lastResetRef.current = resetSignal;
    flyTargetRef.current = {
      pos: new THREE.Vector3(...DEFAULT_WORLD_CAMERA.pos),
      target: new THREE.Vector3(...DEFAULT_WORLD_CAMERA.target),
    };
  }, [resetSignal]);

  useEffect(() => {
    if (!mountRef.current) return undefined;
    const container = mountRef.current;
    const width = container.clientWidth || 980;
    const height = container.clientHeight || 540;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      return undefined;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fog = new THREE.Fog("#dff0fc", 32, 88);
    scene.fog = fog;

    // Zero-NaN Dynamic Gradient Sky Dome (GPU & SwiftShader safe)
    const skyGeo = new THREE.SphereGeometry(140, 32, 20);
    const skyUniforms = {
      topColor: { value: new THREE.Color("#3b82f6") },
      horizonColor: { value: new THREE.Color("#dbeafe") },
      bottomColor: { value: new THREE.Color("#a7d7a9") },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.58))
            : mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.45));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // Glowing 3D Sun / Moon Disc + Outer Halo
    const sunCoreGeo = new THREE.SphereGeometry(2.6, 20, 16);
    const sunCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff7d6 });
    const sunCore = new THREE.Mesh(sunCoreGeo, sunCoreMat);
    scene.add(sunCore);

    const sunHaloGeo = new THREE.SphereGeometry(4.4, 20, 16);
    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const sunHalo = new THREE.Mesh(sunHaloGeo, sunHaloMat);
    scene.add(sunHalo);

    // 3D Starfield (fades in smoothly at dusk / night)
    const starCount = 160;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const r = 120 + Math.random() * 10;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * (Math.PI * 0.44);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 0.7,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    const sunVec = new THREE.Vector3();
    const moonVec = new THREE.Vector3();
    const tmpTop = new THREE.Color();
    const tmpHor = new THREE.Color();
    const tmpBot = new THREE.Color();
    const tmpFog = new THREE.Color();
    const tmpBg = new THREE.Color();

    const updateSkyEnv = (tod) => {
      const clamped = Math.max(5.5, Math.min(23.5, tod));
      const daylight = Math.sin(((clamped - 6) / 12) * Math.PI);
      const isNight = clamped < 6.4 || clamped >= 19.2;
      const isDusk = !isNight && (clamped < 7.8 || clamped >= 17.4);

      const elevDeg = isNight ? 18 : Math.max(6, daylight * 58);
      const azimDeg = -135 + ((clamped - 6) / 13) * 140;
      const phi = THREE.MathUtils.degToRad(90 - elevDeg);
      const theta = THREE.MathUtils.degToRad(azimDeg);
      sunVec.setFromSphericalCoords(1, phi, theta);

      if (isNight) {
        tmpTop.set("#060d1f");
        tmpHor.set("#172a4d");
        tmpBot.set("#0b162a");
        tmpFog.set("#0f1d36");
        tmpBg.set("#0d1b33");
        starMat.opacity = 0.88;
        moonVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(52), THREE.MathUtils.degToRad(-40));
        sunCore.position.copy(moonVec).multiplyScalar(88);
        sunHalo.position.copy(sunCore.position);
        sunCoreMat.color.set("#e2e8f0");
        sunHaloMat.color.set("#93c5fd");
        sunHaloMat.opacity = 0.2;
        sunVec.copy(moonVec);
      } else if (isDusk) {
        const isDawn = clamped < 12;
        tmpTop.set(isDawn ? "#4f46e5" : "#3b4c8b");
        tmpHor.set("#fb923c");
        tmpBot.set("#fed7aa");
        tmpFog.set("#f6d5b8");
        tmpBg.set("#f5cba7");
        starMat.opacity = 0.25;
        sunCore.position.copy(sunVec).multiplyScalar(88);
        sunHalo.position.copy(sunCore.position);
        sunCoreMat.color.set("#ffedd5");
        sunHaloMat.color.set("#fb923c");
        sunHaloMat.opacity = 0.36;
      } else {
        tmpTop.set("#3b82f6");
        tmpHor.set("#dbeafe");
        tmpBot.set("#a7d7a9");
        tmpFog.set("#dff0fc");
        tmpBg.set("#cfe7fc");
        starMat.opacity = 0;
        sunCore.position.copy(sunVec).multiplyScalar(88);
        sunHalo.position.copy(sunCore.position);
        sunCoreMat.color.set("#fff7d6");
        sunHaloMat.color.set("#fde68a");
        sunHaloMat.opacity = 0.28;
      }

      skyUniforms.topColor.value.copy(tmpTop);
      skyUniforms.horizonColor.value.copy(tmpHor);
      skyUniforms.bottomColor.value.copy(tmpBot);
      fog.color.copy(tmpFog);
      if (!scene.background) {
        scene.background = tmpBg.clone();
      } else {
        scene.background.copy(tmpBg);
      }

      return { daylight: Math.max(0, daylight), isNight, isDusk };
    };

    const camera = new THREE.PerspectiveCamera(41, width / height, 0.2, 220);
    camera.position.set(...DEFAULT_WORLD_CAMERA.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...DEFAULT_WORLD_CAMERA.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.8;
    controls.maxDistance = 38;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.update();

    controls.addEventListener("start", () => {
      flyTargetRef.current = null;
      setHasInteracted(true);
    });

    // Dynamic Daylight / Sunset / Night Lighting Rig
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.42);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x7cb361, 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 56;
    sunLight.shadow.camera.left = -21;
    sunLight.shadow.camera.right = 21;
    sunLight.shadow.camera.top = 15;
    sunLight.shadow.camera.bottom = -15;
    sunLight.shadow.bias = -0.0004;
    scene.add(sunLight);

    const skyFill = new THREE.DirectionalLight(0x93c5fd, 0.6);
    skyFill.position.set(14, 9, -10);
    scene.add(skyFill);

    // Initialize sky dome & lighting immediately before first render
    const initSky = updateSkyEnv(timeOfDayRef.current);
    sunLight.position.copy(sunVec).multiplyScalar(28);
    if (initSky.isNight) {
      ambientLight.intensity = 0.24;
      hemiLight.intensity = 0.42;
      hemiLight.color.set("#60a5fa");
      sunLight.intensity = 0.45;
      sunLight.color.set("#bfdbfe");
      skyFill.intensity = 0.32;
    } else if (initSky.isDusk) {
      ambientLight.intensity = 0.3;
      hemiLight.intensity = 0.68;
      hemiLight.color.set("#fed7aa");
      sunLight.intensity = 1.35;
      sunLight.color.set("#fdba74");
      skyFill.intensity = 0.4;
    } else {
      ambientLight.intensity = 0.42;
      hemiLight.intensity = 0.95;
      hemiLight.color.set("#f0f9ff");
      sunLight.intensity = 1.65 + initSky.daylight * 0.45;
      sunLight.color.set("#fffbeb");
      skyFill.intensity = 0.6;
    }

    // Build Procedural PBR Textures (all tracked for clean disposal)
    const grassSet = createMeadowGrassTextures();
    const asphaltTex = createAsphaltRoadTexture();
    const concreteTex = createConcretePadTexture();
    const gravelTex = createGravelTexture();
    const roofTex = createRoofShingleTexture();
    const facadeTex = createHouseFacadeTexture();
    const floorTex = createWoodFloorTexture();
    const bessTex = createCorrugatedSteelTexture();
    const solarTex = createSolarCellTexture();
    const transformerTex = createTransformerTexture();

    const disposables = [
      skyGeo,
      skyMat,
      sunCoreGeo,
      sunCoreMat,
      sunHaloGeo,
      sunHaloMat,
      starGeo,
      starMat,
    ];
    [
      grassSet.map,
      grassSet.bumpMap,
      asphaltTex,
      concreteTex,
      gravelTex,
      roofTex,
      facadeTex,
      floorTex,
      bessTex,
      solarTex,
      transformerTex,
    ].forEach((t) => {
      if (t) disposables.push(t);
    });

    // Physically Based Materials
    const matWhite = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.25, metalness: 0.1 });
    const matConcrete = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.92, metalness: 0.04 });
    const matGravel = new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 0.98, metalness: 0 });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0xb0bcc9, roughness: 0.34, metalness: 0.38 });
    const matDarkSteel = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.32 });
    const matTransTank = new THREE.MeshStandardMaterial({ map: transformerTex, roughness: 0.44, metalness: 0.3 });
    const matCeramic = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.2, metalness: 0.16 });
    const matWood = new THREE.MeshStandardMaterial({ color: 0x6f4a2d, roughness: 0.88 });
    const matTrunk = new THREE.MeshStandardMaterial({ color: 0x6d4728, roughness: 0.94 });
    const matLeaf = new THREE.MeshStandardMaterial({ color: 0x4b893b, roughness: 0.82 });
    const matLeafDark = new THREE.MeshStandardMaterial({ color: 0x386f2c, roughness: 0.86 });
    const matGrass = new THREE.MeshStandardMaterial({
      map: grassSet.map,
      bumpMap: grassSet.bumpMap,
      bumpScale: 0.06,
      roughness: 0.95,
      metalness: 0,
    });
    const matFacade = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.82 });
    const matRoof = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.68, metalness: 0.08 });
    const matWarmFloor = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62 });
    const matAsphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.9 });
    const matBess = new THREE.MeshStandardMaterial({ map: bessTex, roughness: 0.34, metalness: 0.28 });
    const matSolarFace = new THREE.MeshStandardMaterial({ map: solarTex, roughness: 0.24, metalness: 0.28 });
    const matGlass = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      roughness: 0.14,
      metalness: 0.32,
      transparent: true,
      opacity: 0.62,
    });
    const matYellowSafety = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });

    disposables.push(
      matWhite,
      matConcrete,
      matGravel,
      matSteel,
      matDarkSteel,
      matTransTank,
      matCeramic,
      matWood,
      matTrunk,
      matLeaf,
      matLeafDark,
      matGrass,
      matFacade,
      matRoof,
      matWarmFloor,
      matAsphalt,
      matBess,
      matSolarFace,
      matGlass,
      matYellowSafety
    );

    const clickableRoots = [];

    // Sculpted Textured Meadow Terrain
    const terrainGeo = new THREE.PlaneGeometry(66, 44, 72, 46);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position;
    for (let i = 0; i < tPos.count; i += 1) {
      tPos.setY(i, terrainHeight(tPos.getX(i), tPos.getZ(i)));
    }
    terrainGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(terrainGeo, matGrass);
    terrain.receiveShadow = true;
    scene.add(terrain);
    disposables.push(terrainGeo);

    // Drifting 3D Cumulus Clouds
    const clouds = [];
    const cloudGeo = new THREE.SphereGeometry(1, 14, 10);
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    disposables.push(cloudGeo, cloudMat);
    [
      [-10, 12.2, -13, 1.35],
      [3, 13.4, -15, 1.6],
      [14, 11.4, -12, 1.2],
    ].forEach(([cx, cy, cz, sc]) => {
      const cg = new THREE.Group();
      cg.position.set(cx, cy, cz);
      [
        [0, 0, 0, 1.25],
        [1.15, -0.15, 0.2, 0.95],
        [-1.05, -0.2, 0.1, 0.9],
      ].forEach(([ox, oy, oz, r]) => {
        const puff = new THREE.Mesh(cloudGeo, cloudMat);
        puff.position.set(ox * sc, oy * sc, oz * sc);
        puff.scale.set(r * sc * 1.35, r * sc * 0.68, r * sc);
        cg.add(puff);
      });
      scene.add(cg);
      clouds.push(cg);
    });

    // Trees Framing the Valley
    [
      [-15.2, 1.4],
      [-13.5, -5.6],
      [-5.6, -4.8],
      [-1.5, 7.6],
      [4.5, -5.2],
      [8.2, -4.4],
      [15.4, -2.6],
      [15.8, 4.9],
    ].forEach(([tx, tz], i) => {
      scene.add(
        buildTree(tx, terrainHeight(tx, tz), tz, 0.9 + (i % 3) * 0.22, matTrunk, matLeaf, matLeafDark, disposables)
      );
    });

    // Textured Asphalt Road & Concrete Driveway
    const roadGeo = new THREE.BoxGeometry(15.5, 0.08, 2.5);
    const road = new THREE.Mesh(roadGeo, matAsphalt);
    road.position.set(11.0, 0.04, 6.2);
    road.receiveShadow = true;
    scene.add(road);

    const driveGeo = new THREE.BoxGeometry(3.4, 0.09, 3.1);
    const drive = new THREE.Mesh(driveGeo, matConcrete);
    drive.position.set(12.8, 0.045, 3.85);
    drive.receiveShadow = true;
    scene.add(drive);
    disposables.push(roadGeo, driveGeo);

    // =========================================================================
    // MACHINE 1: Two Realistic Wind Turbines + Access Doors + Aviation Beacons
    // =========================================================================
    const windGroup = new THREE.Group();
    const rotors = [];
    const beacons = [];
    const bladeGeo = createBladeGeometry();
    const beaconGeo = new THREE.SphereGeometry(0.085, 10, 10);
    const doorGeo = new THREE.BoxGeometry(0.24, 0.42, 0.08);
    disposables.push(bladeGeo, beaconGeo, doorGeo);

    const buildTurbine = (tx, tz, scale) => {
      const ty = terrainHeight(tx, tz);
      const t = new THREE.Group();
      t.position.set(tx, ty, tz);
      t.scale.setScalar(scale);

      const baseGeo = new THREE.CylinderGeometry(0.72, 0.88, 0.36, 10);
      const base = new THREE.Mesh(baseGeo, matConcrete);
      base.position.y = 0.18;
      base.receiveShadow = true;
      t.add(base);

      const towerGeo = new THREE.CylinderGeometry(0.145, 0.3, 5.2, 22);
      const tower = new THREE.Mesh(towerGeo, matWhite);
      tower.position.y = 2.75;
      tower.castShadow = true;
      t.add(tower);

      const door = new THREE.Mesh(doorGeo, matDarkSteel);
      door.position.set(0, 0.56, 0.28);
      t.add(door);

      const nacGeo = new THREE.BoxGeometry(0.48, 0.46, 1.32);
      const nac = new THREE.Mesh(nacGeo, matWhite);
      nac.position.set(0, 5.38, -0.22);
      nac.castShadow = true;
      t.add(nac);

      const mastGeo = new THREE.CylinderGeometry(0.015, 0.02, 0.48, 6);
      const mast = new THREE.Mesh(mastGeo, matDarkSteel);
      mast.position.set(0, 5.76, -0.64);
      t.add(mast);

      // Red aviation warning beacon on top of nacelle
      const bMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const beacon = new THREE.Mesh(beaconGeo, bMat);
      beacon.position.set(0, 6.02, -0.64);
      t.add(beacon);
      beacons.push(bMat);

      const rotor = new THREE.Group();
      rotor.position.set(0, 5.38, 0.5);
      const noseGeo = new THREE.SphereGeometry(0.24, 20, 14);
      const nose = new THREE.Mesh(noseGeo, matWhite);
      nose.scale.set(1, 1, 1.48);
      rotor.add(nose);

      for (let b = 0; b < 3; b += 1) {
        const bw = new THREE.Group();
        bw.rotation.z = (b * Math.PI * 2) / 3 + 0.25;
        const bm = new THREE.Mesh(bladeGeo, matWhite);
        bm.position.set(0, 0.18, 0.06);
        bm.castShadow = true;
        bw.add(bm);
        rotor.add(bw);
      }
      t.add(rotor);
      rotors.push(rotor);
      disposables.push(baseGeo, towerGeo, nacGeo, mastGeo, noseGeo, bMat);
      return t;
    };

    windGroup.add(buildTurbine(-11.4, -1.0, 1.05));
    windGroup.add(buildTurbine(-8.4, -2.0, 0.88));
    tagMachine(windGroup, "wind");
    scene.add(windGroup);
    clickableRoots.push(windGroup);

    // 3D Wind Breeze Streaks
    const windParticles = [];
    const wPartGeo = new THREE.BoxGeometry(0.85, 0.04, 0.04);
    const wPartMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
    disposables.push(wPartGeo, wPartMat);
    for (let i = 0; i < 18; i += 1) {
      const m = new THREE.Mesh(wPartGeo, wPartMat);
      const y = 3.1 + (i % 5) * 1.15;
      const z = -2.8 + (i % 4) * 0.9;
      m.position.set(-16 + ((i * 0.95) % 10), y, z);
      scene.add(m);
      windParticles.push({ mesh: m, speed: 1.0 + (i % 3) * 0.28, baseY: y });
    }

    // =========================================================================
    // MACHINE 2: Monocrystalline Solar Farm with Aluminum Frames & Junction Boxes
    // =========================================================================
    const solarGroup = new THREE.Group();
    const panelGeo = new THREE.BoxGeometry(1.58, 0.07, 1.08);
    const legGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.68, 6);
    const jboxGeo = new THREE.BoxGeometry(0.24, 0.16, 0.14);
    disposables.push(panelGeo, legGeo, jboxGeo);

    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const px = -12.1 + col * 1.78;
        const pz = 3.6 + row * 1.68;
        const py = terrainHeight(px, pz);
        const unit = new THREE.Group();
        unit.position.set(px, py, pz);

        const leg1 = new THREE.Mesh(legGeo, matSteel);
        leg1.position.set(-0.54, 0.34, 0);
        const leg2 = new THREE.Mesh(legGeo, matSteel);
        leg2.position.set(0.54, 0.34, 0);
        const jbox = new THREE.Mesh(jboxGeo, matDarkSteel);
        jbox.position.set(0, 0.45, -0.18);
        unit.add(leg1, leg2, jbox);

        const panel = new THREE.Mesh(panelGeo, matSolarFace);
        panel.position.y = 0.7;
        panel.rotation.x = 0.42;
        panel.castShadow = true;
        panel.receiveShadow = true;
        unit.add(panel);
        solarGroup.add(unit);
      }
    }
    tagMachine(solarGroup, "solar");
    scene.add(solarGroup);
    clickableRoots.push(solarGroup);

    // =========================================================================
    // MACHINE 3: Real Fenced Step-Up Transformer Substation + Steel Gantry Portal
    // =========================================================================
    const transGroup = new THREE.Group();
    transGroup.position.set(-5.0, terrainHeight(-5.0, 1.4), 1.4);

    const tGravelGeo = new THREE.BoxGeometry(4.8, 0.1, 3.8);
    const tGravel = new THREE.Mesh(tGravelGeo, matGravel);
    tGravel.position.y = 0.05;
    tGravel.receiveShadow = true;
    transGroup.add(tGravel);

    const tPadGeo = new THREE.BoxGeometry(3.8, 0.22, 2.8);
    const tPad = new THREE.Mesh(tPadGeo, matConcrete);
    tPad.position.y = 0.16;
    tPad.receiveShadow = true;
    transGroup.add(tPad);

    addFence(transGroup, 4.5, 3.55, 1.0, matSteel, disposables);

    // H-Frame Steel Busbar Gantry Portal
    addStrut(transGroup, [-0.55, 0.2, -1.05], [-0.55, 3.3, -1.05], 0.075, matSteel, disposables);
    addStrut(transGroup, [1.45, 0.2, -1.05], [1.45, 3.3, -1.05], 0.075, matSteel, disposables);
    addStrut(transGroup, [-0.7, 3.15, -1.05], [1.6, 3.15, -1.05], 0.065, matSteel, disposables);

    // Main HV Transformer Tank (textured with warning placard) + 10 Cooling Fins
    const tankGeo = new THREE.BoxGeometry(1.52, 1.58, 1.22);
    const tank = new THREE.Mesh(tankGeo, matTransTank);
    tank.position.set(0.45, 1.06, -0.05);
    tank.castShadow = true;
    transGroup.add(tank);

    const finGeo = new THREE.BoxGeometry(0.06, 1.18, 0.3);
    for (let f = 0; f < 5; f += 1) {
      const fFront = new THREE.Mesh(finGeo, matSteel);
      fFront.position.set(-0.15 + f * 0.3, 1.02, 0.68);
      const fBack = new THREE.Mesh(finGeo, matSteel);
      fBack.position.set(-0.15 + f * 0.3, 1.02, -0.78);
      transGroup.add(fFront, fBack);
    }

    const drumGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.28, 16);
    drumGeo.rotateZ(Math.PI / 2);
    const drum = new THREE.Mesh(drumGeo, matSteel);
    drum.position.set(0.45, 2.08, -0.4);
    transGroup.add(drum);

    [-0.08, 0.45, 0.98].forEach((bx) => {
      addMultiDiscBushing(transGroup, bx, 2.3, 0.08, matCeramic, disposables, 3, 0.98);
    });

    // Solar Inverter Cabinet + Status Screen
    const invGeo = new THREE.BoxGeometry(0.88, 1.4, 0.74);
    const inv = new THREE.Mesh(invGeo, matWhite);
    inv.position.set(-1.15, 0.96, 0.16);
    inv.castShadow = true;
    transGroup.add(inv);
    const invLedGeo = new THREE.BoxGeometry(0.56, 0.12, 0.05);
    const invLedMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
    const invLed = new THREE.Mesh(invLedGeo, invLedMat);
    invLed.position.set(-1.15, 1.38, 0.54);
    transGroup.add(invLed);

    disposables.push(tGravelGeo, tPadGeo, tankGeo, finGeo, drumGeo, invGeo, invLedGeo, invLedMat);
    tagMachine(transGroup, "transformer");
    scene.add(transGroup);
    clickableRoots.push(transGroup);

    // =========================================================================
    // MACHINE 4: Corrugated Steel BESS Battery Containers + Safety Bollards
    // =========================================================================
    const battGroup = new THREE.Group();
    battGroup.position.set(0.2, 0, 4.6);

    const bGravelGeo = new THREE.BoxGeometry(5.8, 0.1, 3.6);
    const bGravel = new THREE.Mesh(bGravelGeo, matGravel);
    bGravel.position.y = 0.05;
    bGravel.receiveShadow = true;
    battGroup.add(bGravel);

    const bPadGeo = new THREE.BoxGeometry(5.1, 0.2, 2.85);
    const bPad = new THREE.Mesh(bPadGeo, matConcrete);
    bPad.position.y = 0.15;
    bPad.receiveShadow = true;
    battGroup.add(bPad);

    const bessGeo = new THREE.BoxGeometry(1.42, 1.5, 2.15);
    const hvacGeo = new THREE.BoxGeometry(0.76, 0.26, 0.76);
    const stripeGeo = new THREE.BoxGeometry(1.44, 0.1, 0.04);
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const ledGeo = new THREE.BoxGeometry(0.95, 0.11, 0.05);
    const bollardGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.65, 8);
    const ledBars = [];
    disposables.push(bGravelGeo, bPadGeo, bessGeo, hvacGeo, stripeGeo, stripeMat, ledGeo, bollardGeo);

    [-2.4, -0.8, 0.8, 2.4].forEach((bx) => {
      const boll = new THREE.Mesh(bollardGeo, matYellowSafety);
      boll.position.set(bx, 0.35, 1.55);
      boll.castShadow = true;
      battGroup.add(boll);
    });

    [-1.6, 0, 1.6].forEach((bx) => {
      const box = new THREE.Mesh(bessGeo, matBess);
      box.position.set(bx, 1.0, 0);
      box.castShadow = true;
      box.receiveShadow = true;
      battGroup.add(box);

      const hvac = new THREE.Mesh(hvacGeo, matSteel);
      hvac.position.set(bx, 1.88, -0.35);
      battGroup.add(hvac);

      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(bx, 0.44, 1.08);
      battGroup.add(stripe);

      const ledMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(bx, 1.44, 1.08);
      battGroup.add(led);
      ledBars.push(ledMat);
      disposables.push(ledMat);
    });

    tagMachine(battGroup, "battery");
    scene.add(battGroup);
    clickableRoots.push(battGroup);

    // =========================================================================
    // MACHINE 5: Two Reflective Steel-Lattice High-Voltage Transmission Towers
    // =========================================================================
    const pylonsGroup = new THREE.Group();
    const p1 = buildLatticeTower(-1.4, terrainHeight(-1.4, -2.1), -2.1, matSteel, matCeramic, disposables);
    const p2 = buildLatticeTower(3.0, terrainHeight(3.0, -2.1), -2.1, matSteel, matCeramic, disposables);
    pylonsGroup.add(p1, p2);
    tagMachine(pylonsGroup, "pylons");
    scene.add(pylonsGroup);
    clickableRoots.push(pylonsGroup);

    // =========================================================================
    // MACHINE 6: Distribution Substation + Utility Pole + Working Street Lamp
    // =========================================================================
    const subGroup = new THREE.Group();
    subGroup.position.set(6.4, 0, 0.8);

    const sGravelGeo = new THREE.BoxGeometry(3.2, 0.1, 2.9);
    const sGravel = new THREE.Mesh(sGravelGeo, matGravel);
    sGravel.position.y = 0.05;
    sGravel.receiveShadow = true;
    subGroup.add(sGravel);

    const sPadGeo = new THREE.BoxGeometry(2.4, 0.2, 2.1);
    const sPad = new THREE.Mesh(sPadGeo, matConcrete);
    sPad.position.y = 0.15;
    sPad.receiveShadow = true;
    subGroup.add(sPad);
    addFence(subGroup, 2.9, 2.6, 0.9, matSteel, disposables);

    const sTankGeo = new THREE.BoxGeometry(1.16, 1.28, 1.06);
    const sTank = new THREE.Mesh(sTankGeo, matTransTank);
    sTank.position.set(-0.08, 0.88, 0);
    sTank.castShadow = true;
    subGroup.add(sTank);

    [-0.36, -0.08, 0.2].forEach((bx) => {
      addMultiDiscBushing(subGroup, bx, 1.82, 0, matCeramic, disposables, 2, 0.65);
    });

    const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 4.2, 10);
    const pole = new THREE.Mesh(poleGeo, matWood);
    pole.position.set(1.9, 2.1, 0.4);
    pole.castShadow = true;
    subGroup.add(pole);

    const armGeo = new THREE.BoxGeometry(1.35, 0.1, 0.12);
    const arm = new THREE.Mesh(armGeo, matWood);
    arm.position.set(1.9, 3.88, 0.4);
    subGroup.add(arm);

    const drumPoleGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.72, 16);
    const drumPole = new THREE.Mesh(drumPoleGeo, matSteel);
    drumPole.position.set(1.9, 3.0, 0.68);
    drumPole.castShadow = true;
    subGroup.add(drumPole);

    // Working Roadside Street Lamp (auto-lights at dusk/night)
    const slPoleGeo = new THREE.CylinderGeometry(0.045, 0.065, 3.2, 8);
    const slPole = new THREE.Mesh(slPoleGeo, matDarkSteel);
    slPole.position.set(2.35, 1.6, 4.2);
    slPole.castShadow = true;
    subGroup.add(slPole);

    const slArmGeo = new THREE.BoxGeometry(0.65, 0.05, 0.06);
    const slArm = new THREE.Mesh(slArmGeo, matDarkSteel);
    slArm.position.set(2.6, 3.18, 4.2);
    subGroup.add(slArm);

    const slBulbGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const slBulbMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
    const slBulb = new THREE.Mesh(slBulbGeo, slBulbMat);
    slBulb.position.set(2.88, 3.1, 4.2);
    subGroup.add(slBulb);

    const streetLight = new THREE.PointLight(0xfcd34d, 0.0, 7.5);
    streetLight.position.set(2.88, 2.95, 4.2);
    subGroup.add(streetLight);

    disposables.push(sGravelGeo, sPadGeo, sTankGeo, poleGeo, armGeo, drumPoleGeo, slPoleGeo, slArmGeo, slBulbGeo, slBulbMat);
    tagMachine(subGroup, "substation");
    scene.add(subGroup);
    clickableRoots.push(subGroup);

    // =========================================================================
    // MACHINE 7: Architectural Cutaway Two-Story House + 4-Wheeled EV
    // =========================================================================
    const houseGroup = new THREE.Group();
    houseGroup.position.set(11.2, 0, 1.2);
    const hw = 4.65;
    const hd = 3.25;
    const hh = 3.85;

    const hBaseGeo = new THREE.BoxGeometry(hw + 0.4, 0.22, hd + 0.4);
    const hBase = new THREE.Mesh(hBaseGeo, matConcrete);
    hBase.position.y = 0.11;
    hBase.receiveShadow = true;
    houseGroup.add(hBase);

    // Stucco/Brick Exterior Cutaway Shell
    const backGeo = new THREE.BoxGeometry(hw, hh, 0.18);
    const backWall = new THREE.Mesh(backGeo, matFacade);
    backWall.position.set(0, 0.22 + hh / 2, -hd / 2 + 0.09);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    houseGroup.add(backWall);

    const sideGeo = new THREE.BoxGeometry(0.18, hh, hd);
    const leftWall = new THREE.Mesh(sideGeo, matFacade);
    leftWall.position.set(-hw / 2 + 0.09, 0.22 + hh / 2, 0);
    leftWall.castShadow = true;
    houseGroup.add(leftWall);

    const rightWall = new THREE.Mesh(sideGeo, matFacade);
    rightWall.position.set(hw / 2 - 0.09, 0.22 + hh / 2, 0);
    rightWall.castShadow = true;
    houseGroup.add(rightWall);

    // Reflective Framed Glass Side Windows
    const winGeo = new THREE.BoxGeometry(0.06, 0.9, 1.05);
    const win1 = new THREE.Mesh(winGeo, matGlass);
    win1.position.set(hw / 2 + 0.02, 2.95, 0.1);
    const win2 = new THREE.Mesh(winGeo, matGlass);
    win2.position.set(-hw / 2 - 0.02, 2.95, 0.1);
    houseGroup.add(win1, win2);

    // Hardwood Floors & Center Partition
    const floorGeo = new THREE.BoxGeometry(hw - 0.12, 0.16, hd - 0.12);
    const midFloor = new THREE.Mesh(floorGeo, matWarmFloor);
    midFloor.position.set(0, 2.1, 0);
    midFloor.receiveShadow = true;
    const gFloor = new THREE.Mesh(floorGeo, matWarmFloor);
    gFloor.position.set(0, 0.26, 0);
    gFloor.receiveShadow = true;
    houseGroup.add(midFloor, gFloor);

    const divGeo = new THREE.BoxGeometry(0.14, hh - 0.1, hd - 0.35);
    const div = new THREE.Mesh(divGeo, matFacade);
    div.position.set(0, 0.22 + hh / 2, -0.1);
    houseGroup.add(div);

    // Shingled Pitched Roof + Chimney
    const roofSlopeGeo = new THREE.BoxGeometry(hw + 0.9, 0.16, hd * 0.7);
    const roofFront = new THREE.Mesh(roofSlopeGeo, matRoof);
    roofFront.position.set(0, 4.5, 0.92);
    roofFront.rotation.x = 0.42;
    roofFront.castShadow = true;
    const roofBack = new THREE.Mesh(roofSlopeGeo, matRoof);
    roofBack.position.set(0, 4.5, -0.92);
    roofBack.rotation.x = -0.42;
    roofBack.castShadow = true;
    const chimGeo = new THREE.BoxGeometry(0.45, 0.95, 0.45);
    const chim = new THREE.Mesh(chimGeo, matConcrete);
    chim.position.set(1.3, 5.15, -0.55);
    chim.castShadow = true;
    houseGroup.add(roofFront, roofBack, chim);

    // Furnished 4-Room Cutaway Interior
    const matSofa = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
    const matRug = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.98 });
    const matBed = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.82 });
    const matPillow = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const matCab = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
    const matLampGlow = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const matTvGlow = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    disposables.push(matSofa, matRug, matBed, matPillow, matCab, matLampGlow, matTvGlow);

    // Living room (downstairs left)
    const rugGeo = new THREE.BoxGeometry(1.6, 0.03, 1.35);
    const rug = new THREE.Mesh(rugGeo, matRug);
    rug.position.set(-1.15, 0.35, 0.25);
    const sofaGeo = new THREE.BoxGeometry(1.35, 0.42, 0.65);
    const sofa = new THREE.Mesh(sofaGeo, matSofa);
    sofa.position.set(-1.15, 0.56, 0.55);
    const tableGeo = new THREE.BoxGeometry(0.75, 0.24, 0.42);
    const table = new THREE.Mesh(tableGeo, matWood);
    table.position.set(-1.15, 0.46, -0.15);
    const tvGeo = new THREE.BoxGeometry(1.05, 0.58, 0.06);
    const tv = new THREE.Mesh(tvGeo, matTvGlow);
    tv.position.set(-1.15, 1.18, -1.38);
    houseGroup.add(rug, sofa, table, tv);

    // Kitchen (downstairs right)
    const fridgeGeo = new THREE.BoxGeometry(0.55, 1.38, 0.55);
    const fridge = new THREE.Mesh(fridgeGeo, matSteel);
    fridge.position.set(1.82, 1.0, -1.05);
    const counterGeo = new THREE.BoxGeometry(1.5, 0.62, 0.48);
    const counter = new THREE.Mesh(counterGeo, matCab);
    counter.position.set(0.85, 0.64, -1.12);
    const islandGeo = new THREE.BoxGeometry(1.25, 0.58, 0.58);
    const island = new THREE.Mesh(islandGeo, matCab);
    island.position.set(1.15, 0.62, 0.42);
    houseGroup.add(fridge, counter, island);

    // Upstairs Bedrooms (beds + headboards + pillows)
    const bedGeo = new THREE.BoxGeometry(1.28, 0.36, 1.48);
    const hbGeo = new THREE.BoxGeometry(1.28, 0.65, 0.1);
    const pilGeo = new THREE.BoxGeometry(0.42, 0.14, 0.28);
    [-1.15, 1.15].forEach((bx) => {
      const bed = new THREE.Mesh(bedGeo, matBed);
      bed.position.set(bx, 2.38, -0.45);
      const hb = new THREE.Mesh(hbGeo, matWood);
      hb.position.set(bx, 2.66, -1.18);
      const pL = new THREE.Mesh(pilGeo, matPillow);
      pL.position.set(bx - 0.3, 2.62, -0.96);
      const pR = new THREE.Mesh(pilGeo, matPillow);
      pR.position.set(bx + 0.3, 2.62, -0.96);
      houseGroup.add(bed, hb, pL, pR);
    });

    // Ceiling Lamps + Warm Dynamic PointLights
    const lampGeo = new THREE.SphereGeometry(0.16, 12, 12);
    const roomLights = [];
    [
      [-1.15, 3.74, 0],
      [1.15, 3.74, 0],
      [-1.15, 1.82, 0],
      [1.15, 1.82, 0],
    ].forEach(([lx, ly, lz]) => {
      const bulb = new THREE.Mesh(lampGeo, matLampGlow);
      bulb.position.set(lx, ly, lz);
      houseGroup.add(bulb);
      const pl = new THREE.PointLight(0xfbbf24, 1.1, 5.2);
      pl.position.set(lx, ly - 0.18, lz + 0.35);
      houseGroup.add(pl);
      roomLights.push(pl);
    });

    // External Meter / Breaker Box
    const meterGeo = new THREE.BoxGeometry(0.15, 0.6, 0.44);
    const meter = new THREE.Mesh(meterGeo, matDarkSteel);
    meter.position.set(-hw / 2 - 0.06, 1.56, 0.56);
    houseGroup.add(meter);

    // Wall EV Charger
    const evBoxGeo = new THREE.BoxGeometry(0.28, 0.54, 0.24);
    const evBox = new THREE.Mesh(evBoxGeo, matWhite);
    evBox.position.set(hw / 2 + 0.14, 1.12, 1.1);
    const evLedGeo = new THREE.BoxGeometry(0.05, 0.24, 0.08);
    const evLedMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
    const evLed = new THREE.Mesh(evLedGeo, evLedMat);
    evLed.position.set(hw / 2 + 0.3, 1.16, 1.1);
    houseGroup.add(evBox, evLed);

    // Realistic 4-Wheeled Electric Vehicle (body + cabin + tinted glass + wheels/rims + headlights)
    const carGroup = new THREE.Group();
    carGroup.position.set(1.6, 0.44, 2.75);
    const carBodyGeo = new THREE.BoxGeometry(1.12, 0.42, 2.25);
    const carBodyMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.24, metalness: 0.38 });
    const carBody = new THREE.Mesh(carBodyGeo, carBodyMat);
    carBody.castShadow = true;
    const carCabinGeo = new THREE.BoxGeometry(0.96, 0.36, 1.18);
    const carCabin = new THREE.Mesh(carCabinGeo, matGlass);
    carCabin.position.set(0, 0.36, -0.08);
    carGroup.add(carBody, carCabin);

    const tireGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.16, 16);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.17, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const matTire = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    [
      [-0.56, -0.18, 0.68],
      [0.56, -0.18, 0.68],
      [-0.56, -0.18, -0.68],
      [0.56, -0.18, -0.68],
    ].forEach(([wx, wy, wz]) => {
      const tire = new THREE.Mesh(tireGeo, matTire);
      tire.position.set(wx, wy, wz);
      const rim = new THREE.Mesh(rimGeo, matSteel);
      rim.position.set(wx, wy, wz);
      carGroup.add(tire, rim);
    });

    const hlGeo = new THREE.BoxGeometry(0.22, 0.08, 0.06);
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });
    const hlL = new THREE.Mesh(hlGeo, hlMat);
    hlL.position.set(-0.34, 0.02, 1.13);
    const hlR = new THREE.Mesh(hlGeo, hlMat);
    hlR.position.set(0.34, 0.02, 1.13);
    carGroup.add(hlL, hlR);
    houseGroup.add(carGroup);

    disposables.push(
      hBaseGeo,
      backGeo,
      sideGeo,
      winGeo,
      floorGeo,
      divGeo,
      roofSlopeGeo,
      chimGeo,
      rugGeo,
      sofaGeo,
      tableGeo,
      tvGeo,
      fridgeGeo,
      counterGeo,
      islandGeo,
      bedGeo,
      hbGeo,
      pilGeo,
      lampGeo,
      meterGeo,
      evBoxGeo,
      evLedGeo,
      evLedMat,
      carBodyGeo,
      carBodyMat,
      carCabinGeo,
      tireGeo,
      rimGeo,
      matTire,
      hlGeo,
      hlMat
    );
    tagMachine(houseGroup, "house");
    scene.add(houseGroup);
    clickableRoots.push(houseGroup);

    // =========================================================================
    // CONNECTED 3D POWER CABLES + 5D DYNAMIC ELECTRICITY PULSES
    // =========================================================================
    const pulseOrbs = [];
    const cableEntries = [];
    const orbGeo = new THREE.SphereGeometry(0.11, 10, 10);
    disposables.push(orbGeo);

    const addCable = (pts, colorHex, groupKey, radius = 0.042, orbCount = 4, speed = 0.24) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      const tubeGeo = new THREE.TubeGeometry(curve, 32, radius, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));
      cableEntries.push({ groupKey, mat: tubeMat });
      disposables.push(tubeGeo, tubeMat);

      const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      disposables.push(pMat);
      for (let i = 0; i < orbCount; i += 1) {
        const orb = new THREE.Mesh(orbGeo, pMat);
        scene.add(orb);
        pulseOrbs.push({ mesh: orb, curve, t: i / orbCount, speed, groupKey });
      }
    };

    // Wind -> Step-Up Transformer
    addCable([[-11.4, terrainHeight(-11.4, -1.0) + 0.22, -1.0], [-8.6, 0.55, 0.4], [-6.15, 0.9, 1.4]], 0x0ea5e9, "wind", 0.048, 4, 0.26);
    addCable([[-8.4, terrainHeight(-8.4, -2.0) + 0.22, -2.0], [-6.8, 0.45, -0.3], [-6.15, 0.9, 1.2]], 0x0ea5e9, "wind", 0.042, 3, 0.28);

    // Solar Farm -> Step-Up Transformer Inverter
    addCable([[-7.6, 0.4, 4.4], [-6.7, 0.35, 3.0], [-6.15, 0.85, 1.75]], 0xf59e0b, "solar", 0.048, 4, 0.27);

    // Transformer <-> Battery Storage <-> Substation (reverses at night in 5D!)
    addCable([[-4.2, 0.45, 2.8], [-2.8, 0.38, 4.0], [-1.8, 0.72, 4.6]], 0x10b981, "battery_in", 0.048, 4, 0.25);
    addCable([[2.2, 0.72, 4.6], [4.2, 0.42, 3.0], [5.3, 0.72, 1.4]], 0x10b981, "battery_out", 0.048, 4, 0.26);

    // High-Voltage Overhead 6-Conductor Lines
    const p1y = terrainHeight(-1.4, -2.1);
    const p2y = terrainHeight(3.0, -2.1);
    addCable([[-4.6, 2.7, 1.48], [-3.1, 3.2, -0.25], [-1.4 - 1.7, p1y + 3.65, -2.1]], 0x0284c7, "hv", 0.042, 4, 0.34);
    addCable([[-1.4 - 1.7, p1y + 3.65, -2.1], [0.8, Math.max(p1y, p2y) + 2.8, -2.1], [3.0 + 1.7, p2y + 3.65, -2.1]], 0x0284c7, "hv", 0.044, 5, 0.35);
    addCable([[-1.4 + 1.25, p1y + 4.85, -2.1], [0.8, Math.max(p1y, p2y) + 4.0, -2.1], [3.0 - 1.25, p2y + 4.85, -2.1]], 0x38bdf8, "hv", 0.036, 4, 0.32);
    addCable([[3.0 + 1.7, p2y + 3.65, -2.1], [5.0, 2.68, -0.6], [6.3, 2.08, 0.8]], 0x0284c7, "hv", 0.042, 4, 0.34);

    // Distribution Substation -> Utility Pole -> House Service Drop -> Rooms & EV
    addCable([[6.6, 2.08, 0.8], [7.45, 2.95, 1.0], [8.3, 3.88, 1.2]], 0xf97316, "dist", 0.046, 3, 0.36);
    addCable([[8.3, 3.1, 1.48], [8.65, 2.2, 1.6], [8.9, 1.56, 1.76]], 0xf97316, "house", 0.046, 3, 0.38);
    addCable([[8.9, 1.56, 1.76], [9.5, 1.85, 1.4], [10.05, 1.82, 1.2], [12.35, 1.82, 1.2]], 0xfbbf24, "house", 0.032, 3, 0.28);
    addCable([[8.9, 1.56, 1.76], [9.5, 3.4, 1.4], [10.05, 3.74, 1.2], [12.35, 3.74, 1.2]], 0xfbbf24, "house", 0.032, 3, 0.28);
    addCable([[13.68, 1.08, 2.3], [13.45, 0.56, 3.1], [12.95, 0.45, 3.55]], 0x10b981, "house", 0.036, 3, 0.32);

    // Click Raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = null;
    const onPointerDown = (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e) => {
      if (!downPos) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableRoots, true);
      if (hits.length > 0 && hits[0].object.userData.machineId) {
        onSelectRef.current?.(hits[0].object.userData.machineId);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onKeyDown = (e) => {
      keysRef.current[e.key.toLowerCase()] = true;
    };
    const onKeyUp = (e) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };
    container.addEventListener("keydown", onKeyDown);
    container.addEventListener("keyup", onKeyUp);

    const resizeObserver = new ResizeObserver(() => {
      const nw = container.clientWidth || 980;
      const nh = container.clientHeight || 540;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObserver.observe(container);

    const projVec = new THREE.Vector3();
    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Update 4D Time-of-Day Sky Dome, Sun/Moon, Stars & Lighting
      const tod = timeOfDayRef.current;
      const { daylight, isNight, isDusk } = updateSkyEnv(tod);
      sunLight.position.copy(sunVec).multiplyScalar(28);
      if (isNight) {
        ambientLight.intensity = 0.24;
        hemiLight.intensity = 0.42;
        hemiLight.color.set("#60a5fa");
        sunLight.intensity = 0.45;
        sunLight.color.set("#bfdbfe");
        skyFill.intensity = 0.32;
      } else if (isDusk) {
        ambientLight.intensity = 0.3;
        hemiLight.intensity = 0.68;
        hemiLight.color.set("#fed7aa");
        sunLight.intensity = 1.35;
        sunLight.color.set("#fdba74");
        skyFill.intensity = 0.4;
      } else {
        ambientLight.intensity = 0.42;
        hemiLight.intensity = 0.95;
        hemiLight.color.set("#f0f9ff");
        sunLight.intensity = 1.65 + daylight * 0.45;
        sunLight.color.set("#fffbeb");
        skyFill.intensity = 0.6;
      }

      // 5D Physics factors
      const wSpeed = windSpeedRef.current;
      const windFactor = Math.max(0.15, Math.min(1.4, wSpeed / 10));
      const solarFactor = Math.max(0, daylight);
      const batteryCharging = solarFactor > 0.35;

      // Nighttime auto-illumination for Home Lights, Street Lamp & Car Headlights
      const nightGlow = isNight ? 2.8 : isDusk ? 1.85 : 0.85;
      roomLights.forEach((pl, i) => {
        pl.intensity = nightGlow + Math.sin(now * 0.0026 + i * 0.9) * 0.28;
      });
      streetLight.intensity = isNight ? 4.2 : isDusk ? 2.2 : 0;
      slBulbMat.color.set(isNight || isDusk ? 0xfde047 : 0xf1f5f9);
      hlMat.color.set(isNight || isDusk ? 0xffffff : 0x94a3b8);

      // Keyboard WASD / Arrow panning
      const moveSpeed = 7.5 * dt;
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
      const keys = keysRef.current;
      if (keys.w || keys.arrowup) {
        camera.position.addScaledVector(fwd, moveSpeed);
        controls.target.addScaledVector(fwd, moveSpeed);
        flyTargetRef.current = null;
      }
      if (keys.s || keys.arrowdown) {
        camera.position.addScaledVector(fwd, -moveSpeed);
        controls.target.addScaledVector(fwd, -moveSpeed);
        flyTargetRef.current = null;
      }
      if (keys.d || keys.arrowright) {
        camera.position.addScaledVector(right, moveSpeed);
        controls.target.addScaledVector(right, moveSpeed);
        flyTargetRef.current = null;
      }
      if (keys.a || keys.arrowleft) {
        camera.position.addScaledVector(right, -moveSpeed);
        controls.target.addScaledVector(right, -moveSpeed);
        flyTargetRef.current = null;
      }

      if (!pausedRef.current) {
        rotors.forEach((r, i) => {
          r.rotation.z -= dt * (1.25 - i * 0.14) * windFactor;
        });
        windParticles.forEach((wp) => {
          wp.mesh.position.x += dt * wp.speed * wSpeed * 0.34;
          if (wp.mesh.position.x > -5.5) wp.mesh.position.x = -16;
          wp.mesh.position.y = wp.baseY + Math.sin(now * 0.002 + wp.mesh.position.x) * 0.14;
        });
        clouds.forEach((c, i) => {
          c.position.x += dt * (0.2 + i * 0.07) * windFactor;
          if (c.position.x > 24) c.position.x = -24;
        });
        beacons.forEach((bm) => {
          const blink = Math.sin(now * 0.006) > 0.2;
          bm.color.setHex(blink ? 0xef4444 : 0x450a0a);
        });
        ledBars.forEach((mat, i) => {
          const glow = 0.72 + Math.sin(now * 0.003 + i * 1.1) * 0.28;
          if (batteryCharging) {
            mat.color.setRGB(0.06 * glow, 0.73 * glow, 0.51 * glow); // emerald charge
          } else {
            mat.color.setRGB(0.98 * glow, 0.62 * glow, 0.1 * glow); // warm amber discharge
          }
        });
        pulseOrbs.forEach((p) => {
          let speedScale = 1;
          if (p.groupKey === "wind") speedScale = windFactor;
          if (p.groupKey === "solar") speedScale = Math.max(0.08, solarFactor * 1.25);
          if (p.groupKey === "battery_in") speedScale = batteryCharging ? 1.1 : 0.1;
          if (p.groupKey === "battery_out") speedScale = batteryCharging ? 0.2 : 1.35;

          p.t = (p.t + dt * p.speed * speedScale) % 1;
          p.curve.getPointAt(p.t, p.mesh.position);
          const isGroupLit =
            activeCablesRef.current.includes(p.groupKey) ||
            (activeCablesRef.current.includes("battery") &&
              (p.groupKey === "battery_in" || p.groupKey === "battery_out"));
          p.mesh.visible = !(p.groupKey === "solar" && solarFactor < 0.05);
          p.mesh.scale.setScalar(isGroupLit ? 1.18 : 0.68);
        });
      }

      cableEntries.forEach(({ groupKey, mat }) => {
        const isGroupLit =
          activeCablesRef.current.includes(groupKey) ||
          (activeCablesRef.current.includes("battery") &&
            (groupKey === "battery_in" || groupKey === "battery_out"));
        if (groupKey === "solar") {
          mat.opacity = Math.max(0.12, solarFactor * (isGroupLit ? 0.95 : 0.45));
        } else {
          mat.opacity = isGroupLit ? 0.95 : 0.34;
        }
      });

      if (flyTargetRef.current) {
        camera.position.lerp(flyTargetRef.current.pos, 0.07);
        controls.target.lerp(flyTargetRef.current.target, 0.07);
        if (
          camera.position.distanceTo(flyTargetRef.current.pos) < 0.08 &&
          controls.target.distanceTo(flyTargetRef.current.target) < 0.08
        ) {
          flyTargetRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      const cw = container.clientWidth || width;
      const ch = container.clientHeight || height;
      MACHINES.forEach((m) => {
        const el = labelElsRef.current[m.id];
        if (!el) return;
        projVec.set(...m.labelPos).project(camera);
        if (projVec.z > 1 || projVec.z < -1) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
          return;
        }
        const x = (projVec.x * 0.5 + 0.5) * cw;
        const y = (-projVec.y * 0.5 + 0.5) * ch;
        if (x < -40 || x > cw + 40 || y < -20 || y > ch + 20) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
        } else {
          el.style.opacity = "";
          el.style.pointerEvents = "auto";
          el.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        }
      });
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("keydown", onKeyDown);
      container.removeEventListener("keyup", onKeyUp);
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
    };
  }, []);

  return (
    <div
      className="flow3d-world-stage"
      tabIndex={0}
      aria-label="Interactive 5D electricity digital twin. Drag to orbit 360 degrees, scroll to zoom, right-drag or press WASD keys to move around, adjust time of day and wind speed, and click any machine to inspect how it is built."
    >
      <div ref={mountRef} className="flow3d-world-canvas" />

      {MACHINES.map((m) => {
        const isActive = m.id === activeMachineId;
        return (
          <button
            key={m.id}
            ref={(node) => {
              labelElsRef.current[m.id] = node;
            }}
            type="button"
            className={`flow3d-3d-label${isActive ? " is-active" : ""}`}
            style={{ "--hs-color": m.color }}
            aria-pressed={isActive}
            onClick={() => onSelectMachine?.(m.id)}
          >
            <span className="flow-hotspot-dot">{m.num}</span>
            <span className="flow-hotspot-label">{m.shortName}</span>
          </button>
        );
      })}

      <div className={`flow3d-nav-hint${hasInteracted ? " is-dim" : ""}`} aria-hidden="true">
        Drag to orbit 360° · Scroll to zoom · Right-drag or WASD to move · Click any machine
      </div>
    </div>
  );
}
