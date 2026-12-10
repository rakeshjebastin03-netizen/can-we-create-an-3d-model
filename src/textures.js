import * as THREE from 'three';

/**
 * Deterministic PRNG for repeatable procedural surface detail.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Converts a grayscale height canvas into a tangent-space RGB normal map texture.
 */
function heightCanvasToNormalTexture(heightCanvas, strength = 2.0, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d');
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = makeCanvas(w, h);
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x, y) => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1 / Math.hypot(dx, dy, dz);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

function configureTexture(canvas, { colorSpace = THREE.NoColorSpace, repeatX = 1, repeatY = 1 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

/**
 * High-resolution fuselage livery, panel seams, rivets, roughness, and normal maps.
 * UV convention on side shells: u = longitudinal (0..1), v = circumferential from bottom (0) to top (1).
 */
export function createFuselageTextures() {
  const w = 2048;
  const h = 1024;
  const rand = mulberry32(7001);

  const albedo = makeCanvas(w, h);
  const aCtx = albedo.getContext('2d');

  const rough = makeCanvas(w, h);
  const rCtx = rough.getContext('2d');

  const metal = makeCanvas(w, h);
  const mCtx = metal.getContext('2d');

  const height = makeCanvas(w, h);
  const hCtx = height.getContext('2d');

  // Base pearl white fuselage gradient (top slightly brighter, lower belly satin grey)
  const bodyGrad = aCtx.createLinearGradient(0, 0, 0, h);
  bodyGrad.addColorStop(0.0, '#e5ebf2');
  bodyGrad.addColorStop(0.28, '#f6f8fc');
  bodyGrad.addColorStop(0.68, '#f1f5fa');
  bodyGrad.addColorStop(0.79, '#dce3ec');
  bodyGrad.addColorStop(0.81, '#2d3748');
  bodyGrad.addColorStop(1.0, '#1a202c');
  aCtx.fillStyle = bodyGrad;
  aCtx.fillRect(0, 0, w, h);

  // Roughness base: glossy clearcoat upper (dark = smooth), satin skirt (mid-bright)
  const roughGrad = rCtx.createLinearGradient(0, 0, 0, h);
  roughGrad.addColorStop(0.0, '#2a2a2a');
  roughGrad.addColorStop(0.79, '#333333');
  roughGrad.addColorStop(0.81, '#8c8c8c');
  roughGrad.addColorStop(1.0, '#a6a6a6');
  rCtx.fillStyle = roughGrad;
  rCtx.fillRect(0, 0, w, h);

  // Metalness base: subtle metallic pearl flake upper, anodized aluminum skirt
  const metalGrad = mCtx.createLinearGradient(0, 0, 0, h);
  metalGrad.addColorStop(0.0, '#282828');
  metalGrad.addColorStop(0.79, '#303030');
  metalGrad.addColorStop(0.81, '#9a9a9a');
  metalGrad.addColorStop(1.0, '#7a7a7a');
  mCtx.fillStyle = metalGrad;
  mCtx.fillRect(0, 0, w, h);

  // Neutral height
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);

  // Subtle metallic micro-flake / airframe variation
  for (let i = 0; i < 14000; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.8;
    const v = rand() > 0.5 ? 255 : 210;
    aCtx.fillStyle = `rgba(${v},${v},255,0.03)`;
    aCtx.fillRect(x, y, 2, 2);
  }

  // Signature Shinkansen Aero Stripes (double cobalt-cyan + warm gold accent)
  const stripeGrad = aCtx.createLinearGradient(0, 0, w, 0);
  stripeGrad.addColorStop(0, '#0b3b8c');
  stripeGrad.addColorStop(0.5, '#0284c7');
  stripeGrad.addColorStop(1, '#0b3b8c');

  // Upper belt stripe (below window line)
  aCtx.fillStyle = stripeGrad;
  aCtx.fillRect(0, h * 0.62, w, h * 0.036);

  // Thin crisp gold pin-stripe
  aCtx.fillStyle = '#f59e0b';
  aCtx.fillRect(0, h * 0.662, w, h * 0.01);

  // Lower deep navy accent stripe
  aCtx.fillStyle = '#0f2957';
  aCtx.fillRect(0, h * 0.678, w, h * 0.02);

  // Make stripes slightly glossier & metallic
  rCtx.fillStyle = '#202020';
  rCtx.fillRect(0, h * 0.62, w, h * 0.08);
  mCtx.fillStyle = '#686868';
  mCtx.fillRect(0, h * 0.62, w, h * 0.08);

  // Longitudinal & vertical airframe panel seams
  const panelCols = 16;
  for (let i = 1; i < panelCols; i++) {
    const px = Math.round((i / panelCols) * w);

    aCtx.strokeStyle = 'rgba(20, 32, 52, 0.22)';
    aCtx.lineWidth = 2;
    aCtx.beginPath();
    aCtx.moveTo(px, h * 0.08);
    aCtx.lineTo(px, h * 0.96);
    aCtx.stroke();

    hCtx.strokeStyle = '#383838';
    hCtx.lineWidth = 2.5;
    hCtx.beginPath();
    hCtx.moveTo(px, h * 0.08);
    hCtx.lineTo(px, h * 0.96);
    hCtx.stroke();

    rCtx.strokeStyle = '#909090';
    rCtx.lineWidth = 2;
    rCtx.beginPath();
    rCtx.moveTo(px, h * 0.08);
    rCtx.lineTo(px, h * 0.96);
    rCtx.stroke();
  }

  // Horizontal skin seams
  const seamYs = [0.22, 0.36, 0.59, 0.80];
  for (const sy of seamYs) {
    const y = Math.round(sy * h);
    aCtx.strokeStyle = 'rgba(18, 28, 45, 0.2)';
    aCtx.lineWidth = 2;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(w, y);
    aCtx.stroke();

    hCtx.strokeStyle = '#404040';
    hCtx.lineWidth = 2.5;
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(w, y);
    hCtx.stroke();
  }

  // Flush fastener rivets along skirt & roof seams
  for (let i = 0; i < w; i += 24) {
    for (const ry of [h * 0.212, h * 0.228, h * 0.808, h * 0.824]) {
      hCtx.fillStyle = '#9e9e9e';
      hCtx.beginPath();
      hCtx.arc(i, ry, 1.5, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  // Underbody service access hatches & louvered vents on dark skirt
  for (let i = 0; i < 8; i++) {
    const hx = 140 + i * 240;
    const hy = h * 0.84;
    const hw = 140;
    const hh = h * 0.11;

    aCtx.strokeStyle = 'rgba(255,255,255,0.14)';
    aCtx.lineWidth = 2;
    aCtx.strokeRect(hx, hy, hw, hh);

    hCtx.strokeStyle = '#252525';
    hCtx.lineWidth = 3;
    hCtx.strokeRect(hx, hy, hw, hh);

    // Vent louvers on alternating hatches
    if (i % 2 === 1) {
      for (let lx = hx + 14; lx < hx + hw - 14; lx += 10) {
        aCtx.fillStyle = '#0d1118';
        aCtx.fillRect(lx, hy + 18, 5, hh - 36);
        hCtx.fillStyle = '#181818';
        hCtx.fillRect(lx, hy + 18, 5, hh - 36);
      }
    }
  }

  // Technical markings & Shinkansen typography
  aCtx.save();
  aCtx.fillStyle = '#0f2957';
  aCtx.font = '700 26px Inter, system-ui, sans-serif';
  aCtx.fillText('SERIES X-700S', 140, h * 0.75);
  aCtx.fillText('SHINKANSEN SUPER EXPRESS', 1320, h * 0.75);

  aCtx.fillStyle = '#0284c7';
  aCtx.font = '700 20px Inter, system-ui, sans-serif';
  aCtx.fillText('JR CENTRAL / WEST · AERO ACTIVE', 680, h * 0.75);

  // Small technical caution stencil on skirt
  aCtx.fillStyle = '#f59e0b';
  aCtx.fillRect(90, h * 0.855, 22, 12);
  aCtx.fillStyle = 'rgba(255,255,255,0.65)';
  aCtx.font = '600 13px monospace';
  aCtx.fillText('25kV AC · BOGIE ACCESS', 120, h * 0.865);
  aCtx.restore();

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace }),
    roughnessMap: configureTexture(rough),
    metalnessMap: configureTexture(metal),
    normalMap: heightCanvasToNormalTexture(height, 2.4),
  };
}

/**
 * Brushed stainless steel & machined metal maps (pantograph, rails, wheel rims, trim).
 */
export function createBrushedMetalTextures(repeatX = 2, repeatY = 2) {
  const size = 512;
  const rand = mulberry32(4242);

  const albedo = makeCanvas(size, size);
  const aCtx = albedo.getContext('2d');
  const rough = makeCanvas(size, size);
  const rCtx = rough.getContext('2d');
  const height = makeCanvas(size, size);
  const hCtx = height.getContext('2d');

  aCtx.fillStyle = '#cfd7e3';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3600; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 30 + rand() * 140;
    const tone = Math.floor(185 + rand() * 60);
    const rTone = Math.floor(60 + rand() * 70);
    const hTone = Math.floor(112 + rand() * 32);

    aCtx.strokeStyle = `rgba(${tone},${tone + 4},${tone + 10},0.32)`;
    aCtx.lineWidth = 1;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + len, y);
    aCtx.stroke();

    rCtx.strokeStyle = `rgba(${rTone},${rTone},${rTone},0.35)`;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + len, y);
    rCtx.stroke();

    hCtx.strokeStyle = `rgba(${hTone},${hTone},${hTone},0.45)`;
    hCtx.beginPath();
    hCtx.moveTo(x, y);
    hCtx.lineTo(x + len, y);
    hCtx.stroke();
  }

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace, repeatX, repeatY }),
    roughnessMap: configureTexture(rough, { repeatX, repeatY }),
    normalMap: heightCanvasToNormalTexture(height, 1.8, repeatX, repeatY),
  };
}

/**
 * 2x2 Twill Carbon Fiber / Technical Composite texture for fairings & gangway bellows.
 */
export function createCarbonTextures(repeatX = 6, repeatY = 6) {
  const size = 128;
  const albedo = makeCanvas(size, size);
  const aCtx = albedo.getContext('2d');
  const rough = makeCanvas(size, size);
  const rCtx = rough.getContext('2d');
  const height = makeCanvas(size, size);
  const hCtx = height.getContext('2d');

  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const alt = ((x / cell + y / cell) % 2) === 0;
      aCtx.fillStyle = alt ? '#181e28' : '#262f3d';
      aCtx.fillRect(x, y, cell, cell);
      aCtx.fillStyle = 'rgba(255,255,255,0.04)';
      aCtx.fillRect(x + 2, y + 2, cell - 4, cell - 4);

      rCtx.fillStyle = alt ? '#3a3a3a' : '#707070';
      rCtx.fillRect(x, y, cell, cell);

      hCtx.fillStyle = alt ? '#6a6a6a' : '#9c9c9c';
      hCtx.fillRect(x, y, cell, cell);
    }
  }

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace, repeatX, repeatY }),
    roughnessMap: configureTexture(rough, { repeatX, repeatY }),
    normalMap: heightCanvasToNormalTexture(height, 2.2, repeatX, repeatY),
  };
}

/**
 * Warm illuminated passenger cabin silhouette texture visible inside tinted windows.
 */
export function createCabinWindowTextures() {
  const w = 1024;
  const h = 256;
  const albedo = makeCanvas(w, h);
  const aCtx = albedo.getContext('2d');
  const emissive = makeCanvas(w, h);
  const eCtx = emissive.getContext('2d');

  // Deep interior background
  const bg = aCtx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#3a3126');
  bg.addColorStop(0.25, '#1e2634');
  bg.addColorStop(1, '#0e131c');
  aCtx.fillStyle = bg;
  aCtx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#090c12';
  eCtx.fillRect(0, 0, w, h);

  // Warm overhead LED cove light strip
  eCtx.fillStyle = '#ffdf9e';
  eCtx.fillRect(0, 14, w, 24);
  const glowGrad = eCtx.createLinearGradient(0, 14, 0, h * 0.85);
  glowGrad.addColorStop(0, 'rgba(255, 220, 155, 0.85)');
  glowGrad.addColorStop(0.45, 'rgba(255, 198, 120, 0.28)');
  glowGrad.addColorStop(1, 'rgba(30, 50, 80, 0.05)');
  eCtx.fillStyle = glowGrad;
  eCtx.fillRect(0, 14, w, h * 0.85);

  // Seat backs & headrests along cabin
  for (let x = 24; x < w; x += 64) {
    aCtx.fillStyle = '#142238';
    aCtx.fillRect(x, h * 0.48, 30, h * 0.52);
    aCtx.fillStyle = '#e2e8f0';
    aCtx.fillRect(x + 4, h * 0.44, 22, 16);

    // Mask seat silhouettes out of emissive so seats read as dark shapes against warm wall
    eCtx.fillStyle = '#090d14';
    eCtx.fillRect(x, h * 0.48, 30, h * 0.52);
  }

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace }),
    emissiveMap: configureTexture(emissive, { colorSpace: THREE.SRGBColorSpace }),
  };
}

/**
 * Weathered pre-stressed concrete viaduct & brushed concrete texture.
 */
export function createConcreteTextures(repeatX = 12, repeatY = 2) {
  const size = 512;
  const rand = mulberry32(9901);

  const albedo = makeCanvas(size, size);
  const aCtx = albedo.getContext('2d');
  const rough = makeCanvas(size, size);
  const rCtx = rough.getContext('2d');
  const height = makeCanvas(size, size);
  const hCtx = height.getContext('2d');

  aCtx.fillStyle = '#8b929a';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  // Aggregate speckles & subtle streaks
  for (let i = 0; i < 16000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 3;
    const v = Math.floor(105 + rand() * 75);
    aCtx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    aCtx.fillRect(x, y, s, s);

    const hv = Math.floor(95 + rand() * 65);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.4)`;
    hCtx.fillRect(x, y, s, s);
  }

  // Expansion joint lines
  for (let x = 0; x < size; x += 256) {
    aCtx.fillStyle = 'rgba(40,45,52,0.45)';
    aCtx.fillRect(x, 0, 4, size);
    hCtx.fillStyle = '#303030';
    hCtx.fillRect(x, 0, 5, size);
  }

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace, repeatX, repeatY }),
    roughnessMap: configureTexture(rough, { repeatX, repeatY }),
    normalMap: heightCanvasToNormalTexture(height, 2.2, repeatX, repeatY),
  };
}

/**
 * Crushed granite railway ballast texture with high-contrast normal bumps.
 */
export function createBallastTextures(repeatX = 22, repeatY = 2) {
  const size = 512;
  const rand = mulberry32(31415);

  const albedo = makeCanvas(size, size);
  const aCtx = albedo.getContext('2d');
  const height = makeCanvas(size, size);
  const hCtx = height.getContext('2d');

  aCtx.fillStyle = '#3c4047';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#404040';
  hCtx.fillRect(0, 0, size, size);

  const stoneColors = ['#585d66', '#6b7079', '#4a4e56', '#767a82', '#33373e'];
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 2.5 + rand() * 5.5;
    const ry = 2 + rand() * 4.5;
    const rot = rand() * Math.PI;
    const col = stoneColors[Math.floor(rand() * stoneColors.length)];
    const hVal = Math.floor(110 + rand() * 145);

    aCtx.save();
    aCtx.translate(x, y);
    aCtx.rotate(rot);
    aCtx.fillStyle = col;
    aCtx.fillRect(-rx * 0.5, -ry * 0.5, rx, ry);
    aCtx.restore();

    hCtx.save();
    hCtx.translate(x, y);
    hCtx.rotate(rot);
    hCtx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
    hCtx.fillRect(-rx * 0.5, -ry * 0.5, rx, ry);
    hCtx.restore();
  }

  return {
    map: configureTexture(albedo, { colorSpace: THREE.SRGBColorSpace, repeatX, repeatY }),
    normalMap: heightCanvasToNormalTexture(height, 3.6, repeatX, repeatY),
  };
}
