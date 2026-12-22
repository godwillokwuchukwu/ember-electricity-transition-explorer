import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { formatNumber } from "../api/formatters";

const STAGES = [
  {
    id: "generation",
    label: "1. Generation Mix",
    viewId: "mix",
    cta: "Open Electricity Mix",
    color: "#d99b26",
    cameraPos: [-6.8, 3.6, 8.8],
    lookAt: [-3.4, 0.2, 0],
    summary:
      "Electricity enters the system from 9 mutually exclusive fuel sources: Clean (Solar, Wind, Hydro, Nuclear, Bioenergy, Other renewables) and Fossil (Coal, Gas, Other fossil).",
  },
  {
    id: "grid",
    label: "2. Grids & Flexibility",
    viewId: "overview",
    cta: "Open Overview",
    color: "#1c5d63",
    cameraPos: [0, 3.4, 8.2],
    lookAt: [0, 0.3, 0],
    summary:
      "Total generation aggregates the 9 fuels (never subtotals). As variable solar and wind grow, transmission grids, interconnections, and utility battery storage balance hourly demand.",
  },
  {
    id: "trade",
    label: "3. Trade & Demand",
    viewId: "geography",
    cta: "Open Geography",
    color: "#3b9ab2",
    cameraPos: [5.8, 3.6, 8.6],
    lookAt: [3.2, 0.1, 0],
    summary:
      "Demand equals Total generation + Net imports (negative = net exporter). Ember flags Net imports FALSE in Is aggregated source — filtering FALSE alone yields Demand, not generation.",
  },
  {
    id: "capacity",
    label: "4. Capacity & Utilisation",
    viewId: "capacity",
    cta: "Open Capacity",
    color: "#5b8c5a",
    cameraPos: [-2.6, 5.8, 7.6],
    lookAt: [-1.2, 0.2, 0],
    summary:
      "Installed capacity (GW) feeds generation (TWh). Because coal/gas report gross and solar mixes AC/DC ratings, gen / (cap × 8.76) is shown strictly as a rough annual utilisation proxy.",
  },
  {
    id: "quality",
    label: "5. Emissions & 20 Checks",
    viewId: "quality",
    cta: "Open 20-Problem Diagnosis",
    color: "#c77d4e",
    cameraPos: [4.6, 1.8, 9.2],
    lookAt: [1.5, -0.3, 0],
    summary:
      "Lifecycle emissions (MtCO2e) are modelled from emission factors — not stack sensors. Our validation layer checks all 104,169 rows and publishes 20 clickable diagnostic findings.",
  },
];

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

export default function ElectricityFlow3D({ overview, onNavigate }) {
  const mountRef = useRef(null);
  const [webglOk] = useState(() => (typeof window !== "undefined" ? detectWebGL() : false));
  const [activeStageIdx, setActiveStageIdx] = useState(1);
  const [paused, setPaused] = useState(false);

  const stageRef = useRef(activeStageIdx);
  const pausedRef = useRef(paused);
  const targetCamRef = useRef(null);

  useEffect(() => {
    stageRef.current = activeStageIdx;
    const st = STAGES[activeStageIdx];
    targetCamRef.current = {
      pos: new THREE.Vector3(...st.cameraPos),
      look: new THREE.Vector3(...st.lookAt),
    };
  }, [activeStageIdx]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!webglOk || !mountRef.current) return undefined;
    const container = mountRef.current;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 360;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return undefined;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#08101c");

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 3.8, 10.2);
    const currentLook = new THREE.Vector3(0, 0.2, 0);

    // Dark cinematic energy-studio lighting
    scene.add(new THREE.AmbientLight(0x8bb4e8, 0.52));
    const keyLight = new THREE.DirectionalLight(0x67d3ff, 1.15);
    keyLight.position.set(-6, 9, 8);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xf59e0b, 0.72);
    fillLight.position.set(8, 3.5, -4);
    scene.add(fillLight);

    // Subtle dark architectural grid floor
    const grid = new THREE.GridHelper(22, 22, 0x1e334d, 0x111f32);
    grid.position.y = -1.6;
    scene.add(grid);

    const disposables = [];
    const makeBlock = (w, h, d, color, x, y, z) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.3,
        metalness: 0.32,
        emissive: color,
        emissiveIntensity: 0.12,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      disposables.push(geo, mat);
      return mesh;
    };

    // Scale node heights loosely from live World shares when available
    const renShare = overview?.kpis?.renewables_share_pct ?? 33.7;
    const solShare = overview?.kpis?.solar_share_pct ?? 9.0;
    const wndShare = overview?.kpis?.wind_share_pct ?? 8.5;
    const fosShare = overview?.kpis?.fossil_share_pct ?? 57.9;

    const sources = [
      { color: 0xf59e0b, y: 1.5, z: -1.8, h: Math.max(0.55, solShare / 10) }, // Solar
      { color: 0x38bdf8, y: 0.8, z: -0.7, h: Math.max(0.55, wndShare / 10) }, // Wind
      { color: 0x34d399, y: 0.0, z: 0.3, h: Math.max(0.75, renShare / 28) }, // Hydro / Bio / Nuclear
      { color: 0x64748b, y: -0.8, z: 1.4, h: Math.max(0.95, fosShare / 35) }, // Fossil
    ];

    // Left: Generation source blocks
    const sourceMeshes = sources.map((s) => makeBlock(1.4, s.h, 0.9, s.color, -4.8, s.y * 0.6, s.z));

    // Center: Grid + Storage hub
    const hubGeo = new THREE.CylinderGeometry(1.15, 1.3, 1.5, 24);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x0f293d,
      roughness: 0.25,
      metalness: 0.52,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.16,
    });
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.position.set(0, 0.05, 0);
    scene.add(hub);
    disposables.push(hubGeo, hubMat);

    // Glowing cyan storage battery ring around hub
    const ringGeo = new THREE.TorusGeometry(1.75, 0.08, 12, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    scene.add(ring);
    disposables.push(ringGeo, ringMat);

    // Right: Demand, Net imports, Lifecycle Emissions
    const outputs = [
      { color: 0x22d3ee, y: 0.9, z: -1.1, h: 1.55 }, // Demand
      { color: 0x94a3b8, y: 0.0, z: 0.3, h: 0.85 }, // Net imports
      { color: 0xfb923c, y: -0.7, z: 1.6, h: 1.15 }, // Emissions (MtCO2e)
    ];
    outputs.forEach((o) => makeBlock(1.45, o.h, 0.95, o.color, 4.8, o.y * 0.55, o.z));

    // Flow curves + animated energy particles
    const curves = [];
    const particles = [];
    const sphereGeo = new THREE.SphereGeometry(0.115, 12, 12);
    disposables.push(sphereGeo);

    const addFlow = (p0, p1, colorHex, count = 3, speed = 0.22) => {
      const mid = new THREE.Vector3(
        (p0.x + p1.x) / 2,
        Math.max(p0.y, p1.y) + 0.55,
        (p0.z + p1.z) / 2
      );
      const curve = new THREE.CatmullRomCurve3([p0, mid, p1]);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.045, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.65,
      });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));
      disposables.push(tubeGeo, tubeMat);
      curves.push(curve);

      const pMat = new THREE.MeshBasicMaterial({ color: colorHex });
      disposables.push(pMat);
      for (let i = 0; i < count; i += 1) {
        const mesh = new THREE.Mesh(sphereGeo, pMat);
        scene.add(mesh);
        particles.push({ mesh, curve, t: i / count, speed });
      }
    };

    sources.forEach((s) => {
      addFlow(new THREE.Vector3(-4.1, s.y * 0.6, s.z), new THREE.Vector3(-1.05, 0.15, 0), s.color, 3, 0.22);
    });
    outputs.forEach((o) => {
      addFlow(new THREE.Vector3(1.05, 0.15, 0), new THREE.Vector3(4.05, o.y * 0.55, o.z), o.color, 3, 0.2);
    });

    // Pointer drag orbit support
    let isDragging = false;
    let lastX = 0;
    let userYaw = 0;

    const onDown = (e) => {
      isDragging = true;
      lastX = e.clientX;
      targetCamRef.current = null;
    };
    const onMove = (e) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      userYaw += dx * 0.008;
    };
    const onUp = () => {
      isDragging = false;
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    const resizeObserver = new ResizeObserver(() => {
      const nw = container.clientWidth || 800;
      const nh = container.clientHeight || 360;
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

      if (!pausedRef.current) {
        ring.rotation.z += dt * 0.28;
        sourceMeshes.forEach((m, idx) => {
          m.position.y = sources[idx].y * 0.6 + Math.sin(now * 0.0015 + idx) * 0.04;
        });
        particles.forEach((p) => {
          p.t = (p.t + dt * p.speed) % 1;
          p.curve.getPointAt(p.t, p.mesh.position);
        });
      }

      if (targetCamRef.current) {
        camera.position.lerp(targetCamRef.current.pos, 0.06);
        currentLook.lerp(targetCamRef.current.look, 0.06);
        camera.lookAt(currentLook);
      } else if (Math.abs(userYaw) > 0.0001) {
        const radius = Math.hypot(camera.position.x, camera.position.z);
        const angle = Math.atan2(camera.position.x, camera.position.z) - userYaw;
        camera.position.x = Math.sin(angle) * radius;
        camera.position.z = Math.cos(angle) * radius;
        camera.lookAt(currentLook);
        userYaw *= 0.85;
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
    };
  }, [webglOk, overview]);

  const activeStage = STAGES[activeStageIdx];
  const worldGen = overview?.kpis?.total_generation_twh;
  const renShare = overview?.kpis?.renewables_share_pct;

  return (
    <div className="flow3d-card">
      <div className="flow3d-toolbar">
        <div className="chip-row" style={{ marginTop: 0 }} role="tablist" aria-label="Electricity system stages">
          {STAGES.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={activeStageIdx === idx}
              className={`chip${activeStageIdx === idx ? " active-tab" : ""}`}
              aria-pressed={activeStageIdx === idx}
              onClick={() => setActiveStageIdx(idx)}
            >
              <span className="swatch" style={{ backgroundColor: st.color }} />
              {st.label}
            </button>
          ))}
        </div>
        {webglOk ? (
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" className="btn" onClick={() => setPaused((p) => !p)}>
              {paused ? "Resume flow" : "Pause flow"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setActiveStageIdx(1);
                targetCamRef.current = {
                  pos: new THREE.Vector3(0, 3.8, 10.2),
                  look: new THREE.Vector3(0, 0.2, 0),
                };
              }}
            >
              Reset view
            </button>
          </div>
        ) : null}
      </div>

      {webglOk ? (
        <div
          ref={mountRef}
          className="flow3d-canvas"
          role="img"
          aria-label="Interactive 3D electricity flow from generation sources through grid storage to demand, trade, and emissions"
        />
      ) : (
        <div className="flow3d-fallback" role="region" aria-label="Electricity system flow diagram">
          <div className="flow-step-row">
            <div className="flow-node">
              <strong>9 Fuel Sources</strong>
              <span>Solar · Wind · Hydro · Nuclear · Bio · Fossil</span>
            </div>
            <span className="flow-arrow" aria-hidden="true">→</span>
            <div className="flow-node hub">
              <strong>Grid &amp; Storage Hub</strong>
              <span>Total gen: {formatNumber(worldGen, 0)} TWh</span>
            </div>
            <span className="flow-arrow" aria-hidden="true">→</span>
            <div className="flow-node">
              <strong>Demand · Trade · Emissions</strong>
              <span>Renewables: {formatNumber(renShare, 1)}%</span>
            </div>
          </div>
        </div>
      )}

      <div className="flow3d-caption">
        <div>
          <strong style={{ color: "var(--text-primary)" }}>{activeStage.label}:</strong>{" "}
          {activeStage.summary}
        </div>
        {onNavigate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate(activeStage.viewId)}
          >
            {activeStage.cta} →
          </button>
        ) : null}
      </div>
    </div>
  );
}
