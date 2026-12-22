import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

function detectWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl"))
    );
  } catch {
    return false;
  }
}

function createBladeGeometry() {
  // Sculpted tapered airfoil blade pointing upward along +Y
  const shape = new THREE.Shape();
  shape.moveTo(-0.08, 0);
  shape.quadraticCurveTo(-0.24, 0.75, -0.14, 1.9);
  shape.quadraticCurveTo(-0.06, 2.75, -0.025, 3.25);
  shape.quadraticCurveTo(0.0, 3.34, 0.032, 3.25);
  shape.quadraticCurveTo(0.095, 2.45, 0.14, 1.5);
  shape.quadraticCurveTo(0.18, 0.55, 0.09, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.03,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.05);

  // Subtle aerodynamic twist and taper from root to tip
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 3.3));
    const twist = t * 0.36;
    const thicknessScale = 1.0 - t * 0.58;
    const zScaled = z * thicknessScale;
    const rx = x * Math.cos(twist) - zScaled * Math.sin(twist);
    const rz = x * Math.sin(twist) + zScaled * Math.cos(twist);
    pos.setXYZ(i, rx, y, rz - t * 0.08);
  }
  geo.computeVertexNormals();
  return geo;
}

export default function HeroTurbine3D({ paused = false }) {
  const mountRef = useRef(null);
  const pausedRef = useRef(paused);
  const [webglOk, setWebglOk] = useState(() =>
    typeof window !== "undefined" ? detectWebGL() : false
  );
  const [prefersReduced, setPrefersReduced] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e) => setPrefersReduced(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!webglOk || !mountRef.current) return undefined;
    const container = mountRef.current;
    const width = container.clientWidth || 720;
    const height = container.clientHeight || 540;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglOk(false);
      return undefined;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0.3, 0.35, 7.6);
    camera.lookAt(0.15, -0.05, 0);

    // Cinematic dual-tone lighting: midnight cyan left + golden-amber sunrise rim right
    scene.add(new THREE.AmbientLight(0x8bb4e8, 0.55));
    const hemi = new THREE.HemisphereLight(0x60a5fa, 0x0b1220, 0.65);
    scene.add(hemi);

    const cyanKey = new THREE.DirectionalLight(0x67d3ff, 1.35);
    cyanKey.position.set(-5.5, 4.0, 5.2);
    scene.add(cyanKey);

    const sunriseRim = new THREE.DirectionalLight(0xf59e0b, 2.25);
    sunriseRim.position.set(6.5, -0.4, -2.0);
    scene.add(sunriseRim);

    const softFront = new THREE.DirectionalLight(0xe2ecf8, 0.72);
    softFront.position.set(0.5, 2.0, 7.0);
    scene.add(softFront);

    const hubGlowLight = new THREE.PointLight(0x38bdf8, 1.6, 5.5);
    hubGlowLight.position.set(0, 0.15, 1.55);
    scene.add(hubGlowLight);

    const disposables = [];
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      roughness: 0.26,
      metalness: 0.18,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.6,
    });
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0xedf2f7,
      roughness: 0.22,
      metalness: 0.12,
    });
    disposables.push(whiteMat, darkMetalMat, bladeMat);

    // Root turbine rig angled subtly like the reference
    const rig = new THREE.Group();
    rig.position.set(0.45, -0.1, 0);
    const baseRotY = -0.34;
    const baseRotX = 0.06;
    rig.rotation.set(baseRotX, baseRotY, 0);
    scene.add(rig);

    // Tower extending downward behind nacelle
    const towerGeo = new THREE.CylinderGeometry(0.32, 0.48, 5.2, 32);
    const tower = new THREE.Mesh(towerGeo, whiteMat);
    tower.position.set(0, -2.8, -0.95);
    rig.add(tower);
    disposables.push(towerGeo);

    // Nacelle main body
    const nacelleGeo = new THREE.CylinderGeometry(0.48, 0.44, 2.25, 32);
    nacelleGeo.rotateX(Math.PI / 2);
    const nacelle = new THREE.Mesh(nacelleGeo, whiteMat);
    nacelle.position.set(0, 0, -0.95);
    rig.add(nacelle);
    disposables.push(nacelleGeo);

    // Nacelle rear rounded cap
    const rearCapGeo = new THREE.SphereGeometry(0.44, 28, 20);
    const rearCap = new THREE.Mesh(rearCapGeo, whiteMat);
    rearCap.scale.set(1, 0.96, 0.85);
    rearCap.position.set(0, 0, -2.05);
    rig.add(rearCap);
    disposables.push(rearCapGeo);

    // Top nacelle cooling cowl & anemometer mast silhouette
    const cowlGeo = new THREE.BoxGeometry(0.34, 0.16, 0.8);
    const cowl = new THREE.Mesh(cowlGeo, darkMetalMat);
    cowl.position.set(0, 0.48, -1.35);
    rig.add(cowl);
    disposables.push(cowlGeo);

    const mastGeo = new THREE.CylinderGeometry(0.018, 0.025, 0.65, 8);
    const mast = new THREE.Mesh(mastGeo, darkMetalMat);
    mast.position.set(0.05, 0.8, -1.7);
    rig.add(mast);
    disposables.push(mastGeo);

    const barGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6);
    barGeo.rotateZ(Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, darkMetalMat);
    bar.position.set(0.05, 1.05, -1.7);
    rig.add(bar);
    disposables.push(barGeo);

    // Hub collar & glowing cyan ring
    const collarGeo = new THREE.CylinderGeometry(0.5, 0.51, 0.2, 48);
    collarGeo.rotateX(Math.PI / 2);
    const collar = new THREE.Mesh(collarGeo, darkMetalMat);
    collar.position.set(0, 0, 0.22);
    rig.add(collar);
    disposables.push(collarGeo);

    const ringCoreGeo = new THREE.TorusGeometry(0.515, 0.032, 20, 96);
    const ringCoreMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.98,
    });
    const ringCore = new THREE.Mesh(ringCoreGeo, ringCoreMat);
    ringCore.position.set(0, 0, 0.34);
    rig.add(ringCore);
    disposables.push(ringCoreGeo, ringCoreMat);

    const ringGlowGeo = new THREE.TorusGeometry(0.515, 0.105, 18, 96);
    const ringGlowMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringGlow = new THREE.Mesh(ringGlowGeo, ringGlowMat);
    ringGlow.position.set(0, 0, 0.34);
    rig.add(ringGlow);
    disposables.push(ringGlowGeo, ringGlowMat);

    // Rotor group (spinner + 3 aerodynamic blades)
    const rotor = new THREE.Group();
    rotor.position.set(0, 0, 0.34);
    rig.add(rotor);

    const noseGeo = new THREE.SphereGeometry(0.5, 48, 32);
    const nose = new THREE.Mesh(noseGeo, whiteMat);
    nose.scale.set(1, 1, 1.44);
    nose.position.set(0, 0, 0.14);
    rotor.add(nose);
    disposables.push(noseGeo);

    // Subtle machined seam ring near hub collar
    const seamGeo = new THREE.TorusGeometry(0.495, 0.012, 12, 64);
    const seam = new THREE.Mesh(seamGeo, darkMetalMat);
    seam.position.set(0, 0, 0.02);
    rotor.add(seam);
    disposables.push(seamGeo);

    const bladeGeo = createBladeGeometry();
    disposables.push(bladeGeo);

    for (let i = 0; i < 3; i += 1) {
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = (i * Math.PI * 2) / 3 + 0.32;
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.position.set(0, 0.36, 0.18);
      blade.rotation.y = 0.22;
      bladeWrap.add(blade);
      rotor.add(bladeWrap);
    }

    // Subtle interactive pointer parallax & drag rotation
    let targetYaw = 0;
    let targetPitch = 0;
    let currentYaw = 0;
    let currentPitch = 0;
    let dragging = false;
    let dragStartX = 0;
    let dragOffset = 0;

    const onPointerMove = (e) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (dragging) {
        dragOffset += (e.clientX - dragStartX) * 0.005;
        dragStartX = e.clientX;
        return;
      }
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      targetYaw = nx * 0.22;
      targetPitch = ny * 0.09;
    };

    const onPointerDown = (e) => {
      dragging = true;
      dragStartX = e.clientX;
    };
    const onPointerUp = () => {
      dragging = false;
    };

    window.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      const nw = container.clientWidth || 720;
      const nh = container.clientHeight || 540;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (!pausedRef.current && !prefersReduced) {
        rotor.rotation.z -= dt * 0.34;
        const pulse = 0.26 + Math.sin(now * 0.0022) * 0.12;
        ringGlowMat.opacity = pulse;
        hubGlowLight.intensity = 1.35 + Math.sin(now * 0.0022) * 0.45;
      }

      currentYaw += (targetYaw + dragOffset - currentYaw) * 0.06;
      currentPitch += (targetPitch - currentPitch) * 0.06;
      rig.rotation.y = baseRotY + currentYaw;
      rig.rotation.x = baseRotX + currentPitch;

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
    };
  }, [webglOk, prefersReduced]);

  if (!webglOk) {
    return (
      <div
        className="turbine-fallback"
        role="img"
        aria-label="Stylized rotating wind turbine with glowing cyan hub ring"
      >
        <svg viewBox="0 0 360 360" className="turbine-fallback-svg" aria-hidden="true">
          <defs>
            <radialGradient id="hubGlowGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.6" />
              <stop offset="70%" stopColor="#22d3ee" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="bladeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f1f5f9" />
              <stop offset="100%" stopColor="#94a3b8" />
            </linearGradient>
          </defs>
          {/* Tower */}
          <path d="M170 185 L160 360 L200 360 L190 185 Z" fill="#cbd5e1" opacity="0.72" />
          {/* Ambient glow */}
          <circle cx="180" cy="175" r="56" fill="url(#hubGlowGrad)" />
          {/* Rotating blades */}
          <g
            className={paused || prefersReduced ? "turbine-rotor paused" : "turbine-rotor"}
            style={{ transformOrigin: "180px 175px" }}
          >
            <path d="M180 175 Q168 100 177 20 Q180 10 183 20 Q192 100 180 175 Z" fill="url(#bladeGrad)" />
            <path
              d="M180 175 Q168 100 177 20 Q180 10 183 20 Q192 100 180 175 Z"
              fill="url(#bladeGrad)"
              transform="rotate(120 180 175)"
            />
            <path
              d="M180 175 Q168 100 177 20 Q180 10 183 20 Q192 100 180 175 Z"
              fill="url(#bladeGrad)"
              transform="rotate(240 180 175)"
            />
          </g>
          {/* Hub & glowing cyan ring */}
          <circle cx="180" cy="175" r="24" fill="#1e293b" />
          <circle
            cx="180"
            cy="175"
            r="22"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="3.5"
          />
          <circle cx="180" cy="175" r="16" fill="#e2e8f0" />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="turbine-canvas"
      role="img"
      aria-label="Interactive rotating 3D wind turbine with glowing cyan hub ring"
    />
  );
}
