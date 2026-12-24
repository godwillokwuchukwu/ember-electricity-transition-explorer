import * as THREE from "three";

function configureTex(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createMeadowGrassTextures() {
  const size = 256;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d");

  if (!ctx || !bCtx) return { map: null, bumpMap: null };

  const rand = seededRand(42);
  ctx.fillStyle = "#6fa34f";
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, size, size);

  // Soft sunlit meadow patches
  for (let i = 0; i < 90; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 26;
    ctx.fillStyle = rand() > 0.45 ? "rgba(134, 186, 94, 0.28)" : "rgba(74, 120, 52, 0.22)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine organic grass blades
  for (let i = 0; i < 3600; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 5;
    const tone = rand();
    ctx.strokeStyle =
      tone < 0.35
        ? "rgba(86, 134, 58, 0.55)"
        : tone < 0.72
          ? "rgba(122, 174, 82, 0.55)"
          : "rgba(164, 206, 114, 0.42)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 2.2, y - len);
    ctx.stroke();

    const bv = Math.floor(95 + rand() * 110);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 1.5, 2.5);
  }

  return {
    map: configureTex(colorCanvas, 10, 7, true),
    bumpMap: configureTex(bumpCanvas, 10, 7, false),
  };
}

export function createAsphaltRoadTexture() {
  const w = 512;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(101);
  ctx.fillStyle = "#334155";
  ctx.fillRect(0, 0, w, h);

  // Subtle aggregate asphalt speckle
  for (let i = 0; i < 5500; i += 1) {
    const v = 42 + Math.floor(rand() * 38);
    ctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
    ctx.fillRect(rand() * w, rand() * h, 1.8, 1.8);
  }

  // Concrete edge curbs
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 6, w, 6);

  // Dashed center line
  ctx.fillStyle = "rgba(248, 250, 252, 0.85)";
  for (let x = 16; x < w; x += 68) {
    ctx.fillRect(x, h / 2 - 2.5, 34, 5);
  }

  return configureTex(canvas, 2, 1, true);
}

export function createConcretePadTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(202);
  ctx.fillStyle = "#d4dce4";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3200; i += 1) {
    const v = 185 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 4},0.45)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  // Expansion joint grid
  ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  return configureTex(canvas, 2, 2, true);
}

export function createGravelTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(303);
  ctx.fillStyle = "#a3adb8";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i += 1) {
    const v = 115 + Math.floor(rand() * 105);
    ctx.fillStyle = `rgb(${v},${v - 2},${v - 4})`;
    const r = 1.4 + rand() * 2.4;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTex(canvas, 3, 3, true);
}

export function createRoofShingleTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(404);
  ctx.fillStyle = "#2b384c";
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rh = size / rows;
  const cols = 6;
  const cw = size / cols;

  for (let r = 0; r < rows; r += 1) {
    const offset = r % 2 === 0 ? 0 : cw / 2;
    for (let c = -1; c <= cols; c += 1) {
      const shade = 38 + Math.floor(rand() * 28);
      ctx.fillStyle = `rgb(${shade},${shade + 10},${shade + 24})`;
      ctx.fillRect(c * cw + offset + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
      ctx.fillRect(c * cw + offset, (r + 1) * rh - 3, cw, 3);
    }
  }

  return configureTex(canvas, 3, 2, true);
}

export function createHouseFacadeTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(505);
  ctx.fillStyle = "#f4eee3";
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural stucco grain + horizontal clapboard shadow lines
  for (let i = 0; i < 2200; i += 1) {
    const v = 224 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgba(${v},${v - 5},${v - 13},0.35)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  ctx.strokeStyle = "rgba(180, 168, 150, 0.28)";
  ctx.lineWidth = 1.5;
  for (let y = 0; y < size; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  return configureTex(canvas, 2, 2, true);
}

export function createWoodFloorTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(606);
  const plankH = 32;
  for (let y = 0; y < size; y += plankH) {
    const baseR = 192 + Math.floor(rand() * 28);
    const baseG = 152 + Math.floor(rand() * 24);
    const baseB = 104 + Math.floor(rand() * 20);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(0, y, size, plankH - 1);

    // Wood grain streaks
    ctx.strokeStyle = "rgba(120, 78, 36, 0.16)";
    ctx.lineWidth = 1;
    for (let g = 0; g < 6; g += 1) {
      ctx.beginPath();
      ctx.moveTo(0, y + 4 + rand() * (plankH - 8));
      ctx.lineTo(size, y + 4 + rand() * (plankH - 8));
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(92, 60, 28, 0.28)";
    ctx.fillRect(0, y + plankH - 1, size, 1);
    const jointX = Math.floor(rand() * size);
    ctx.fillRect(jointX, y, 1, plankH);
  }

  return configureTex(canvas, 2, 2, true);
}

export function createCorrugatedSteelTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, size, size);

  // Vertical industrial container ribs
  for (let x = 0; x < size; x += 12) {
    const grad = ctx.createLinearGradient(x, 0, x + 12, 0);
    grad.addColorStop(0, "#cbd5e1");
    grad.addColorStop(0.35, "#f8fafc");
    grad.addColorStop(0.75, "#e2e8f0");
    grad.addColorStop(1, "#94a3b8");
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 12, size);
  }

  // Subtle recessed door frame & top vent band
  ctx.strokeStyle = "rgba(71, 85, 105, 0.4)";
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 14, size - 20, size - 28);
  ctx.fillStyle = "rgba(51, 65, 85, 0.25)";
  ctx.fillRect(22, 26, size - 44, 18);

  return configureTex(canvas, 1, 1, true);
}

export function createSolarCellTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Anodized silver aluminum outer frame
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(0, 0, w, h);

  const pad = 10;
  const grad = ctx.createLinearGradient(pad, pad, w - pad, h - pad);
  grad.addColorStop(0, "#0f275c");
  grad.addColorStop(0.45, "#1d4ed8");
  grad.addColorStop(1, "#0b1e49");
  ctx.fillStyle = grad;
  ctx.fillRect(pad, pad, w - pad * 2, h - pad * 2);

  // Monocrystalline cell grid + corner diamonds + silver micro-busbars
  const cols = 10;
  const rows = 5;
  const cw = (w - pad * 2) / cols;
  const ch = (h - pad * 2) / rows;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = pad + c * cw;
      const y = pad + r * ch;
      ctx.strokeStyle = "rgba(224, 242, 254, 0.78)";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x, y, cw, ch);

      // Horizontal silver fingers
      ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
      ctx.lineWidth = 0.8;
      for (let fy = y + 8; fy < y + ch; fy += 8) {
        ctx.beginPath();
        ctx.moveTo(x + 2, fy);
        ctx.lineTo(x + cw - 2, fy);
        ctx.stroke();
      }
    }
  }

  return configureTex(canvas, 1, 1, true);
}

export function createTransformerTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#64748b");
  grad.addColorStop(0.5, "#475569");
  grad.addColorStop(1, "#334155");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Riveted industrial steel seam lines
  ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, size - 16, size - 16);
  ctx.beginPath();
  ctx.moveTo(size / 2, 8);
  ctx.lineTo(size / 2, size - 8);
  ctx.stroke();

  // Yellow/black high-voltage warning diamond placard
  ctx.save();
  ctx.translate(size * 0.72, size * 0.42);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#facc15";
  ctx.fillRect(-18, -18, 36, 36);
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 3;
  ctx.strokeRect(-18, -18, 36, 36);
  ctx.restore();

  // Lightning bolt inside placard
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.moveTo(size * 0.72 + 2, size * 0.42 - 10);
  ctx.lineTo(size * 0.72 - 6, size * 0.42 + 1);
  ctx.lineTo(size * 0.72, size * 0.42 + 1);
  ctx.lineTo(size * 0.72 - 2, size * 0.42 + 10);
  ctx.lineTo(size * 0.72 + 6, size * 0.42 - 1);
  ctx.lineTo(size * 0.72, size * 0.42 - 1);
  ctx.closePath();
  ctx.fill();

  return configureTex(canvas, 1, 1, true);
}
