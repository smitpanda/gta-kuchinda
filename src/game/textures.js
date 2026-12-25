import * as THREE from 'three';

const trackedTextures = [];

function registerTex(tex) {
  trackedTextures.push(tex);
  return tex;
}

export function setGlobalTextureAnisotropy(aniso) {
  const clamped = Math.max(1, aniso | 0);
  for (const t of trackedTextures) {
    if (t && t.anisotropy !== clamped) {
      t.anisotropy = clamped;
      t.needsUpdate = true;
    }
  }
}

function makeCanvas(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(canvas, repeat = false, anisotropy = 4) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return registerTex(tex);
}

// Converts a grayscale heightfield canvas into a true tangent-space RGB normalMap (zero downloads!)
function heightCanvasToNormalMap(heightCanvas, strength = 2.0, repeat = true, aniso = 4) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  const dst = oCtx.createImageData(w, h);
  const sample = (x, y) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      dst.data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst.data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst.data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dst.data[i + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.anisotropy = aniso;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return registerTex(tex);
}

export function createWaterNormalTexture() {
  const { canvas, ctx } = makeCanvas(256);
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const h =
        Math.sin(u * 3 + v * 2) * 0.35 +
        Math.cos(u * 5 - v * 4) * 0.25 +
        Math.sin(u * 8 + v * 7) * 0.2 +
        Math.cos(u * 2 - v * 9) * 0.2;
      const c = Math.max(0, Math.min(255, Math.round((h * 0.5 + 0.5) * 255)));
      const idx = (y * 256 + x) * 4;
      img.data[idx] = c;
      img.data[idx + 1] = c;
      img.data[idx + 2] = c;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return heightCanvasToNormalMap(canvas, 2.2, true, 4);
}

export function createPlasterNormalTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 613;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i += 1) {
    const v = 104 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  return heightCanvasToNormalMap(canvas, 1.4, true, 4);
}

export function createAsphaltNormalTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 907;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 12000; i += 1) {
    const v = 88 + Math.floor(rand() * 88);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  ctx.strokeStyle = 'rgb(52,52,52)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(256, 68);
  ctx.moveTo(0, 192);
  ctx.lineTo(256, 188);
  ctx.stroke();
  return heightCanvasToNormalMap(canvas, 2.4, true, 8);
}

export function createShutterNormalTexture() {
  const { canvas, ctx } = makeCanvas(256);
  for (let y = 0; y < 256; y += 1) {
    const wave = Math.sin((y / 12) * Math.PI * 2) * 0.5 + 0.5;
    const v = Math.round(70 + wave * 150);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  return heightCanvasToNormalMap(canvas, 3.0, false, 4);
}

export function createGroundNormalTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 433;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6000; i += 1) {
    const v = 96 + Math.floor(rand() * 68);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  return heightCanvasToNormalMap(canvas, 1.5, true, 4);
}

export function createCurbPBRTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#bfb9ae';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 179;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2400; i += 1) {
    const v = 152 + Math.floor(rand() * 60);
    ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  ctx.strokeStyle = 'rgba(70,64,58,0.45)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  return finalizeTexture(canvas, true, 4);
}

export function createLabelSprite(text, options = {}) {
  const {
    bg = 'rgba(18, 16, 14, 0.84)',
    fg = '#fef3c7',
    border = 'rgba(245, 158, 11, 0.78)',
    scale = 1,
    fontSize = 26,
  } = options;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const label = text.length > 28 ? `${text.slice(0, 26)}…` : text;
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const padX = 24;
  canvas.width = Math.min(512, Math.max(128, Math.ceil(textWidth + padX * 2)));
  canvas.height = 56;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  roundRect(ctx, 4, 4, canvas.width - 8, canvas.height - 8, 12);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set((canvas.width / 42) * scale, (canvas.height / 42) * scale, 1);
  return sprite;
}

export function createSignTexture(title, subtitle, bg = '#7c2d12', fg = '#fef3c7', accent = '#f59e0b') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, '#1c100a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  // Subtle decorative inner sheen
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, 484, 100);

  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = fg;
  ctx.font = '800 35px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, subtitle ? 48 : 66);

  if (subtitle) {
    ctx.shadowBlur = 3;
    ctx.fillStyle = accent;
    ctx.font = '700 21px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, 256, 88);
  }

  return finalizeTexture(canvas, false, 4);
}

export function createShutterTexture() {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0, '#cbd5e1');
    g.addColorStop(0.55, '#64748b');
    g.addColorStop(1, '#334155');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, 22);
  }
  // Vertical side rails & bottom lock bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 18, 512);
  ctx.fillRect(494, 0, 18, 512);
  ctx.fillRect(0, 482, 512, 30);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(236, 488, 40, 12);
  return finalizeTexture(canvas, false, 4);
}

export function createAsphaltTexture(isHighway = false) {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = isHighway ? '#2a313c' : '#373e48';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle longitudinal tire-wear darker tracks
  const trackGrad = ctx.createLinearGradient(0, 0, 512, 0);
  trackGrad.addColorStop(0, 'rgba(0,0,0,0.18)');
  trackGrad.addColorStop(0.18, 'rgba(255,255,255,0.02)');
  trackGrad.addColorStop(0.32, 'rgba(0,0,0,0.16)');
  trackGrad.addColorStop(0.5, 'rgba(255,255,255,0.03)');
  trackGrad.addColorStop(0.68, 'rgba(0,0,0,0.16)');
  trackGrad.addColorStop(0.84, 'rgba(255,255,255,0.02)');
  trackGrad.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = trackGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine stone aggregate grain (fast seeded speckle)
  let seed = isHighway ? 101 : 202;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i += 1) {
    const shade = 38 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
    const sz = rand() > 0.8 ? 3 : 2;
    ctx.fillRect(rand() * 512, rand() * 512, sz, sz);
  }

  // Faint weathered kerb edges
  ctx.fillStyle = 'rgba(214,211,209,0.22)';
  ctx.fillRect(0, 0, 12, 512);
  ctx.fillRect(500, 0, 12, 512);

  if (isHighway) {
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(20, 0, 14, 512);
    ctx.fillRect(478, 0, 14, 512);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(238, 0, 12, 512);
    ctx.fillRect(262, 0, 12, 512);
  } else {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(247, 24, 18, 128);
    ctx.fillRect(247, 280, 18, 128);
  }

  return finalizeTexture(canvas, true, 4);
}

export function createAsphaltBumpTexture() {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  let seed = 404;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 14000; i += 1) {
    const v = 90 + Math.floor(rand() * 88);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltRoughnessTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#cfcfcf';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 887;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Slightly smoother tyre-wear lanes vs rougher matte edges
  for (const lx of [76, 180]) {
    const g = ctx.createLinearGradient(lx - 26, 0, lx + 26, 0);
    g.addColorStop(0, 'rgba(130,130,130,0)');
    g.addColorStop(0.5, 'rgba(130,130,130,0.42)');
    g.addColorStop(1, 'rgba(130,130,130,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 26, 0, 52, 256);
  }
  for (let i = 0; i < 4800; i += 1) {
    const v = 165 + Math.floor(rand() * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createPaverTexture() {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = '#736f67';
  ctx.fillRect(0, 0, 512, 512);
  const bw = 64;
  const bh = 32;
  for (let row = 0; row < 512 / bh; row += 1) {
    const offset = row % 2 === 0 ? 0 : bw / 2;
    for (let col = -1; col < 512 / bw + 1; col += 1) {
      const shade = 104 + ((row * 17 + col * 31) % 24);
      ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 10})`;
      ctx.fillRect(col * bw + offset + 2, row * bh + 2, bw - 4, bh - 4);
    }
  }
  return finalizeTexture(canvas, true, 4);
}

export function createGroundTexture() {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = '#68844c';
  ctx.fillRect(0, 0, 512, 512);

  let seed = 777;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Soft organic Odisha grass & warm laterite patches
  for (let i = 0; i < 65; i += 1) {
    const gx = rand() * 512;
    const gy = rand() * 512;
    const r = 24 + rand() * 56;
    const warm = rand() > 0.72;
    const col = warm ? 'rgba(138,118,74,0.13)' : 'rgba(78,112,56,0.15)';
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const xw = gx + ox;
        const yw = gy + oy;
        if (xw + r < 0 || xw - r > 512 || yw + r < 0 || yw - r > 512) continue;
        const g = ctx.createRadialGradient(xw, yw, 2, xw, yw, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(xw, yw, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 4200; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(145,168,96,0.16)' : 'rgba(54,78,38,0.18)';
    ctx.fillRect(rand() * 512, rand() * 512, 3, 3);
  }
  return finalizeTexture(canvas, true, 4);
}

export function createRoofTexture() {
  const { canvas, ctx } = makeCanvas(512);
  ctx.fillStyle = '#9b958a';
  ctx.fillRect(0, 0, 512, 512);
  // Concrete slab expansion grid
  ctx.strokeStyle = 'rgba(55,52,48,0.28)';
  ctx.lineWidth = 4;
  for (let p = 0; p <= 512; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }
  // Subtle roof edge shadow border
  ctx.strokeStyle = 'rgba(30,28,26,0.35)';
  ctx.lineWidth = 28;
  ctx.strokeRect(0, 0, 512, 512);

  let seed = 313;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2400; i += 1) {
    const s = 120 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${s},${s - 4},${s - 10},0.22)`;
    ctx.fillRect(rand() * 512, rand() * 512, 4, 4);
  }
  return finalizeTexture(canvas, true, 4);
}

export function createBuildingFacadeTexture(variant = 'market') {
  const { canvas, ctx } = makeCanvas(512);
  const palettes = {
    market: { base: '#eadcc3', plinth: '#7c6f5f', accent: '#b45309', winLit: '#fde68a', shutter: true, floors: 2 },
    home: { base: '#f3e5d8', plinth: '#6b655e', accent: '#78716c', winLit: '#fef3c7', shutter: false, floors: 2 },
    home2F: { base: '#f2ece1', plinth: '#645f59', accent: '#5c6b73', winLit: '#fef3c7', shutter: false, floors: 2 },
    shop1F: { base: '#e8e0cf', plinth: '#57534e', accent: '#0f766e', winLit: '#fde68a', shutter: true, floors: 1 },
    apt3F: { base: '#e4e8ec', plinth: '#475569', accent: '#64748b', winLit: '#e0f2fe', shutter: false, floors: 3 },
    hotel: { base: '#f5e6cf', plinth: '#5c4b3b', accent: '#c2410c', winLit: '#fde047', shutter: false, floors: 3 },
    office: { base: '#e6edf3', plinth: '#52606d', accent: '#1e3a8a', winLit: '#bae6fd', shutter: false, floors: 3 },
  };
  const pal = palettes[variant] || palettes.market;

  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle plaster grain
  let seed = variant.length * 919 + (variant.charCodeAt(0) || 7);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2800; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(90,75,60,0.08)';
    ctx.fillRect(rand() * 512, rand() * 512, 3, 3);
  }

  // Grounded plinth foundation band (prevents "floating box" look!)
  ctx.fillStyle = pal.plinth;
  ctx.fillRect(0, 474, 512, 38);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 468, 512, 6);

  if (pal.floors === 1) {
    // Authentic 1-floor Kuchinda roadside shopfront: parapet + fascia signboard + roll-up shutters
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, 0, 512, 62);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(16, 12, 480, 38);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(0, 62, 512, 12);
    // Decorative signboard strip
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(42, 86, 428, 72);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 6;
    ctx.strokeRect(46, 90, 420, 64);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(120, 114, 272, 16);
    // Tall wide ground-floor shutters
    for (const sx of [32, 200, 368]) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(sx, 210, 112, 260);
      for (let sy = 222; sy < 466; sy += 20) {
        ctx.fillStyle = sy % 40 === 0 ? '#94a3b8' : '#64748b';
        ctx.fillRect(sx + 6, sy, 100, 9);
      }
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(sx, 202, 112, 12);
    }
    return finalizeTexture(canvas, false, 4);
  }

  // Floor cornice bands (subtle & varied by floor count)
  const corniceYs = pal.floors === 2 ? [232] : [168, 336];
  for (const fy of corniceYs) {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, fy, 512, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(0, fy + 12, 512, 6);
  }

  // Upper floor recessed windows with mullions & subtle chajja lintels
  const rows = pal.floors === 2 ? [76] : [48, 218];
  const cols = pal.floors === 2 ? [56, 206, 356] : [42, 166, 290, 404];
  const winW = pal.floors === 2 ? 92 : 66;
  const winH = pal.floors === 2 ? 104 : 82;
  for (const ry of rows) {
    for (const cx of cols) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(cx - 8, ry - 9, winW + 16, 10);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(cx - 8, ry - 13, winW + 16, 6);
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx, ry, winW, winH);
      const wg = ctx.createLinearGradient(cx, ry, cx, ry + winH);
      wg.addColorStop(0, '#0f172a');
      wg.addColorStop(0.65, rand() > 0.35 ? '#1e293b' : pal.winLit);
      wg.addColorStop(1, '#334155');
      ctx.fillStyle = wg;
      ctx.fillRect(cx + 6, ry + 6, winW - 12, winH - 12);
      ctx.fillStyle = '#475569';
      ctx.fillRect(cx + winW / 2 - 2, ry + 6, 4, winH - 12);
      ctx.fillRect(cx + 6, ry + winH / 2 - 2, winW - 12, 4);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(cx - 4, ry + winH, winW + 8, 6);
    }
  }

  // Balcony railing accent on 3-floor apartments
  if (variant === 'apt3F') {
    for (const by of [126, 296]) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(28, by + 28, 456, 8);
      for (let bx = 36; bx < 480; bx += 22) {
        ctx.fillRect(bx, by, 4, 30);
      }
    }
  }

  // Ground floor: shopfront shutters OR home doorway/veranda windows
  if (pal.shutter) {
    for (const sx of [38, 202, 366]) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(sx, 372, 108, 100);
      for (let sy = 380; sy < 470; sy += 12) {
        ctx.fillStyle = sy % 24 === 0 ? '#94a3b8' : '#64748b';
        ctx.fillRect(sx + 6, sy, 96, 6);
      }
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(sx, 368, 108, 8);
    }
  } else {
    ctx.fillStyle = '#3f2e1f';
    ctx.fillRect(216, 368, 80, 104);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(224, 376, 64, 96);
    for (const cx of [54, 390]) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(cx, 374, 72, 74);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(cx - 4, 448, 80, 7);
    }
  }

  return finalizeTexture(canvas, false, 4);
}

export function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.48)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function createWaterCausticsTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 256, 256);
  const img = ctx.getImageData(0, 0, 256, 256);
  const data = img.data;
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const w1 = Math.sin(u * 4 + Math.cos(v * 3) * 1.4);
      const w2 = Math.cos(v * 5 + Math.sin(u * 4) * 1.3);
      const w3 = Math.sin((u + v) * 3 - Math.cos(u * 2 - v * 3));
      const ridge = 1.0 - Math.abs(w1 + w2 * 0.7 + w3 * 0.5) * 0.5;
      const bright = Math.pow(Math.max(0, ridge), 3.4);
      const val = Math.min(255, Math.round(bright * 255));
      const idx = (y * 256 + x) * 4;
      data[idx] = Math.round(val * 0.85);
      data[idx + 1] = val;
      data[idx + 2] = Math.min(255, Math.round(val * 1.1));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return registerTex(tex);
}

export function createBuildingRoughnessTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#cfcfcf';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i += 1) {
    const v = 175 + Math.floor(rand() * 70);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 4, 4);
  }
  // Slightly smoother horizontal cornice/trim lines & subtle vertical rain streaks
  ctx.fillStyle = 'rgba(130,130,130,0.45)';
  for (const ry of [60, 128, 192]) ctx.fillRect(0, ry, 256, 6);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return registerTex(tex);
}

export function createGroundRoughnessTexture() {
  const { canvas, ctx } = makeCanvas(256);
  ctx.fillStyle = '#e5e5e5';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 521;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 3600; i += 1) {
    const v = 195 + Math.floor(rand() * 58);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 5, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return registerTex(tex);
}

export function createRubberRoughnessTexture() {
  const { canvas, ctx } = makeCanvas(128);
  ctx.fillStyle = '#e2e2e2';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#b4b4b4';
  for (let y = 0; y < 128; y += 16) {
    ctx.fillRect(0, y, 128, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return registerTex(tex);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
