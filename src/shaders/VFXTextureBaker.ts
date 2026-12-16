import * as THREE from 'three';

export interface VFXTextures {
  texSoftGlow: THREE.CanvasTexture;
  texWispySmoke: THREE.CanvasTexture;
  texSparkStreak: THREE.CanvasTexture;
  texNoiseErode: THREE.CanvasTexture;
  texMagicRuneCircle: THREE.CanvasTexture;
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTex(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function hash2(x: number, y: number, period: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  const n = Math.sin(px * 127.1 + py * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(u: number, v: number, period: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, period);
  const b = hash2(ix + 1, iy, period);
  const c = hash2(ix, iy + 1, period);
  const d = hash2(ix + 1, iy + 1, period);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tileableFbm(u: number, v: number, basePeriod = 6): number {
  let sum = 0;
  let amp = 0.52;
  let p = basePeriod;
  for (let o = 0; o < 4; o++) {
    sum += tileableValueNoise(u, v, p) * amp;
    p *= 2;
    amp *= 0.48;
  }
  return Math.min(1, Math.max(0, sum));
}

/**
 * Startup Procedural VFX Texture Atlas Baker (256x256 offscreen canvases baked ONCE at startup):
 * - texSoftGlow: smooth exponential radial energy core + subtle 4-point star flare
 * - texWispySmoke: soft turbulent cloud puff for fire smoke, collapse dust, and frost mist
 * - texSparkStreak: sharp elongated high-velocity directional spark / slash needle
 * - texNoiseErode: seamless tileable turbulent Voronoi/Perlin noise for flame tongues, ribbons & shockwaves
 * - texMagicRuneCircle: intricate razor-sharp occult/celestial ring with concentric glyphs & star geometry
 */
export function bakeVFXTextures(): VFXTextures {
  // 1. texSoftGlow (256x256)
  const [cGlow, gGlow] = makeCanvas(256);
  const glowImg = gGlow.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const dx = (x / 255) * 2 - 1;
      const dy = (y / 255) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const core = Math.exp(-r * r * 6.5);
      const halo = Math.exp(-r * 3.1) * 0.55;
      // Subtle razor star-flare rays along axes
      const rayX = Math.exp(-Math.abs(dy) * 26.0) * Math.exp(-Math.abs(dx) * 2.6) * 0.65;
      const rayY = Math.exp(-Math.abs(dx) * 26.0) * Math.exp(-Math.abs(dy) * 2.6) * 0.65;
      const v = Math.min(1, (core + halo + rayX + rayY) * Math.max(0, 1 - r));
      const idx = (y * 256 + x) * 4;
      const cVal = Math.round(v * 255);
      glowImg.data[idx] = 255;
      glowImg.data[idx + 1] = 255;
      glowImg.data[idx + 2] = 255;
      glowImg.data[idx + 3] = cVal;
    }
  }
  gGlow.putImageData(glowImg, 0, 0);

  // 2. texWispySmoke (256x256)
  const [cSmoke, gSmoke] = makeCanvas(256);
  const smokeImg = gSmoke.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const dx = u * 2 - 1;
      const dy = v * 2 - 1;
      const r = Math.hypot(dx, dy);
      const radial = Math.max(0, 1 - r * 1.05);
      const radialSoft = radial * radial * (3 - 2 * radial);
      const n1 = tileableFbm(u + 0.13, v + 0.27, 4);
      const n2 = tileableFbm(u * 1.5 + n1 * 0.22, v * 1.5 - n1 * 0.18, 6);
      const wisp = Math.min(1, Math.max(0, (n2 - 0.18) * 1.45)) * radialSoft;
      const shade = Math.round((0.72 + n1 * 0.28) * 255);
      const idx = (y * 256 + x) * 4;
      smokeImg.data[idx] = shade;
      smokeImg.data[idx + 1] = shade;
      smokeImg.data[idx + 2] = shade;
      smokeImg.data[idx + 3] = Math.round(wisp * 255);
    }
  }
  gSmoke.putImageData(smokeImg, 0, 0);

  // 3. texSparkStreak (256x256 — sharp elongated directional needle along U axis)
  const [cSpark, gSpark] = makeCanvas(256);
  const sparkImg = gSpark.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 255; // 0 = tail, 1 = leading head
      const v = (y / 255) * 2 - 1; // -1..1 cross-section
      const widthAtU = 0.04 + Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.28;
      const cross = Math.exp(-(v * v) / Math.max(0.0004, widthAtU * widthAtU * 0.45));
      const along = Math.pow(u, 0.65) * Math.pow(Math.max(0, 1 - Math.max(0, u - 0.82) / 0.18), 1.4);
      const core = Math.exp(-(v * v) / 0.0035) * along;
      const alpha = Math.min(1, cross * along * 0.95 + core * 0.7);
      const bright = Math.min(255, Math.round((0.78 + core * 0.22) * 255));
      const idx = (y * 256 + x) * 4;
      sparkImg.data[idx] = bright;
      sparkImg.data[idx + 1] = bright;
      sparkImg.data[idx + 2] = bright;
      sparkImg.data[idx + 3] = Math.round(alpha * 255);
    }
  }
  gSpark.putImageData(sparkImg, 0, 0);

  // 4. texNoiseErode (256x256 seamless turbulent multi-channel noise: R=fbm, G=ridged, B=cellular)
  const [cNoise, gNoise] = makeCanvas(256);
  const noiseImg = gNoise.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const fbm = tileableFbm(u, v, 5);
      const ridge = 1 - Math.abs(tileableFbm(u + 0.41, v + 0.17, 7) * 2 - 1);
      const swirl = tileableFbm(u + fbm * 0.25, v - ridge * 0.25, 8);
      const idx = (y * 256 + x) * 4;
      noiseImg.data[idx] = Math.round(fbm * 255);
      noiseImg.data[idx + 1] = Math.round(ridge * ridge * 255);
      noiseImg.data[idx + 2] = Math.round(swirl * 255);
      noiseImg.data[idx + 3] = 255;
    }
  }
  gNoise.putImageData(noiseImg, 0, 0);

  // 5. texMagicRuneCircle (256x256 razor-sharp concentric occult/celestial rune circle)
  const [cRune, gRune] = makeCanvas(256);
  gRune.clearRect(0, 0, 256, 256);
  gRune.translate(128, 128);
  gRune.strokeStyle = '#ffffff';
  gRune.fillStyle = '#ffffff';
  gRune.shadowColor = '#ffffff';
  gRune.shadowBlur = 4;

  const drawRing = (r: number, lw: number) => {
    gRune.lineWidth = lw;
    gRune.beginPath();
    gRune.arc(0, 0, r, 0, Math.PI * 2);
    gRune.stroke();
  };
  drawRing(116, 3.2);
  drawRing(104, 1.4);
  drawRing(82, 2.2);
  drawRing(52, 1.5);
  drawRing(24, 1.8);

  // Inscribed hexagram & 12-point celestial spokes
  for (let tri = 0; tri < 2; tri++) {
    gRune.lineWidth = 1.8;
    gRune.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = (i / 3) * Math.PI * 2 + (tri * Math.PI) / 3;
      const px = Math.cos(a) * 102;
      const py = Math.sin(a) * 102;
      if (i === 0) gRune.moveTo(px, py);
      else gRune.lineTo(px, py);
    }
    gRune.stroke();
  }

  // Concentric occult rune glyphs between r=84 and r=102
  gRune.lineWidth = 1.7;
  for (let i = 0; i < 24; i++) {
    gRune.save();
    gRune.rotate((i / 24) * Math.PI * 2);
    gRune.beginPath();
    if (i % 3 === 0) {
      gRune.moveTo(0, -86);
      gRune.lineTo(0, -100);
      gRune.moveTo(-4, -93);
      gRune.lineTo(4, -98);
    } else if (i % 3 === 1) {
      gRune.moveTo(-4, -88);
      gRune.lineTo(0, -99);
      gRune.lineTo(4, -88);
    } else {
      gRune.moveTo(-3, -90);
      gRune.lineTo(3, -96);
      gRune.moveTo(3, -90);
      gRune.lineTo(-3, -96);
    }
    gRune.stroke();
    gRune.restore();
  }

  // Inner diamond nodes
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rx = Math.cos(a) * 82;
    const ry = Math.sin(a) * 82;
    gRune.beginPath();
    gRune.arc(rx, ry, 4.2, 0, Math.PI * 2);
    gRune.fill();
  }

  return {
    texSoftGlow: toTex(cGlow, false),
    texWispySmoke: toTex(cSmoke, false),
    texSparkStreak: toTex(cSpark, false),
    texNoiseErode: toTex(cNoise, true),
    texMagicRuneCircle: toTex(cRune, false),
  };
}
