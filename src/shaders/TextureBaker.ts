import * as THREE from 'three';

export interface BakedTextures {
  noise: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  foamMask: THREE.CanvasTexture;
  // 512x512 PBR terrain & environment sets
  grassAlbedo: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  cobbleAlbedo: THREE.CanvasTexture;
  cobbleNormal: THREE.CanvasTexture;
  pebbleAlbedo: THREE.CanvasTexture;
  pebbleNormal: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  // Alpha cards & decals
  foliageCard: THREE.CanvasTexture;
  grassTuftCard: THREE.CanvasTexture;
  wildflowerCard: THREE.CanvasTexture;
  fernCard: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  softParticle: THREE.CanvasTexture;
  scorchDecal: THREE.CanvasTexture;
  runeCircle: THREE.CanvasTexture;
}

function hash2(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let n = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2(x0, y0, freq, seed);
  const n10 = hash2(x0 + 1, y0, freq, seed);
  const n01 = hash2(x0, y0 + 1, freq, seed);
  const n11 = hash2(x0 + 1, y0 + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileValueNoise(u, v, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function bakeHeightToSobelNormal(heights: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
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
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function finalizeRepeatTexture(canvas: HTMLCanvasElement, isSRGB: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Bakes crisp 512x512 seamless PBR terrain textures (Albedo + Sobel Normal + Roughness),
 * Water ripples, Foam, Bark, Grass/Wildflower/Fern alpha-cards, and Contact Shadow decals ONCE at startup.
 */
export function bakeAllTextures(): BakedTextures {
  // 1. Multi-channel Seamless Noise (512x512: R=macro FBM, G=detail FBM, B=cloud/wisps)
  const nSize = 512;
  const noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = nSize;
  noiseCanvas.height = nSize;
  const nCtx = noiseCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(nSize, nSize);
  for (let y = 0; y < nSize; y++) {
    for (let x = 0; x < nSize; x++) {
      const u = x / nSize;
      const v = y / nSize;
      const n1 = tileFbm(u, v, 6, 4, 11);
      const n2 = tileFbm(u, v, 16, 3, 73);
      const n3 = tileFbm(u, v, 4, 4, 199);
      const i = (y * nSize + x) * 4;
      nImg.data[i] = Math.round(n1 * 255);
      nImg.data[i + 1] = Math.round(n2 * 255);
      nImg.data[i + 2] = Math.round(n3 * 255);
      nImg.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  const noise = finalizeRepeatTexture(noiseCanvas, false);

  // 2. Sobel Water Ripple Normal Map (512x512)
  const wSize = 256;
  const wHeights = new Float32Array(wSize * wSize);
  for (let y = 0; y < wSize; y++) {
    for (let x = 0; x < wSize; x++) {
      const u = x / wSize;
      const v = y / wSize;
      // Pure tileable FBM + ridged swells: organic ripples, ZERO periodic sine stripes (no zebra banding)
      const swell = tileFbm(u, v, 5, 5, 211);
      const chop = tileFbm(u, v, 13, 3, 307);
      const ridged = 1.0 - Math.abs(chop * 2.0 - 1.0);
      wHeights[y * wSize + x] = swell * 0.7 + ridged * ridged * 0.3;
    }
  }
  const waterNormal = bakeHeightToSobelNormal(wHeights, wSize, 3.2);

  // 3. Frothy Water Foam Mask (256x256)
  const foamCanvas = document.createElement('canvas');
  foamCanvas.width = 256;
  foamCanvas.height = 256;
  const fCtx = foamCanvas.getContext('2d')!;
  const fImg = fCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const base = tileFbm(u, v, 10, 4, 307);
      const bubbles = tileValueNoise(u, v, 30, 409);
      const ridge = 1.0 - Math.abs(base * 2.0 - 1.0);
      const val = Math.min(1, Math.max(0, Math.pow(ridge, 1.8) * 0.85 + bubbles * 0.35));
      const c = Math.round(val * 255);
      const i = (y * 256 + x) * 4;
      fImg.data[i] = c;
      fImg.data[i + 1] = c;
      fImg.data[i + 2] = c;
      fImg.data[i + 3] = 255;
    }
  }
  fCtx.putImageData(fImg, 0, 0);
  const foamMask = finalizeRepeatTexture(foamCanvas, false);

  // 4. 512x512 Lush Meadow / Mossy Grass Albedo + Sobel Normal
  const gSize = 512;
  const gHeights = new Float32Array(gSize * gSize);
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gSize;
  gCanvas.height = gSize;
  const gCtx = gCanvas.getContext('2d')!;
  const gImg = gCtx.createImageData(gSize, gSize);
  for (let y = 0; y < gSize; y++) {
    for (let x = 0; x < gSize; x++) {
      const u = x / gSize;
      const v = y / gSize;
      const turf = tileFbm(u, v, 8, 4, 911);
      const blades = tileValueNoise(u, v, 48, 977);
      const moss = tileFbm(u, v, 4, 3, 1031);
      const h = turf * 0.5 + blades * 0.5;
      gHeights[y * gSize + x] = h;
      const idx = (y * gSize + x) * 4;
      // Rich dark-fantasy earthy meadow greens (never neon or washed out)
      const r = 52 + turf * 34 + blades * 16 + moss * 14;
      const g = 74 + turf * 44 + blades * 22 + moss * 12;
      const b = 32 + turf * 18 + blades * 10;
      gImg.data[idx] = Math.min(255, Math.round(r));
      gImg.data[idx + 1] = Math.min(255, Math.round(g));
      gImg.data[idx + 2] = Math.min(255, Math.round(b));
      gImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);
  const grassAlbedo = finalizeRepeatTexture(gCanvas, true);
  const grassNormal = bakeHeightToSobelNormal(gHeights, gSize, 3.0);

  // 5. 512x512 Stratified Dark Cliff Rock Albedo + Sobel Normal + Roughness
  const rSize = 512;
  const rHeights = new Float32Array(rSize * rSize);
  const rAlbedoCanvas = document.createElement('canvas');
  rAlbedoCanvas.width = rSize;
  rAlbedoCanvas.height = rSize;
  const raCtx = rAlbedoCanvas.getContext('2d')!;
  const raImg = raCtx.createImageData(rSize, rSize);

  const rRoughCanvas = document.createElement('canvas');
  rRoughCanvas.width = rSize;
  rRoughCanvas.height = rSize;
  const rrCtx = rRoughCanvas.getContext('2d')!;
  const rrImg = rrCtx.createImageData(rSize, rSize);

  for (let y = 0; y < rSize; y++) {
    for (let x = 0; x < rSize; x++) {
      const u = x / rSize;
      const v = y / rSize;
      const warp = tileFbm(u, v, 6, 3, 503) * 0.14;
      // Horizontal geological strata + sharp fracture crevices
      const strata = Math.sin((v + warp) * Math.PI * 14) * 0.5 + 0.5;
      const macro = tileFbm(u, v, 8, 4, 521);
      const crack = Math.abs(tileFbm(u, v, 18, 3, 613) * 2 - 1);
      const h = macro * 0.45 + strata * 0.35 + Math.min(1, crack * 2.4) * 0.2;
      rHeights[y * rSize + x] = h;

      const idx = (y * rSize + x) * 4;
      const shade = 44 + h * 76;
      const creviceDark = crack < 0.14 ? 0.55 : 1.0;
      raImg.data[idx] = Math.round(shade * 1.02 * creviceDark);
      raImg.data[idx + 1] = Math.round(shade * 0.99 * creviceDark);
      raImg.data[idx + 2] = Math.round(shade * 1.04 * creviceDark);
      raImg.data[idx + 3] = 255;

      const rough = Math.round((0.68 + (1 - h) * 0.28) * 255);
      rrImg.data[idx] = rough;
      rrImg.data[idx + 1] = rough;
      rrImg.data[idx + 2] = rough;
      rrImg.data[idx + 3] = 255;
    }
  }
  raCtx.putImageData(raImg, 0, 0);
  rrCtx.putImageData(rrImg, 0, 0);
  const rockAlbedo = finalizeRepeatTexture(rAlbedoCanvas, true);
  const rockRoughness = finalizeRepeatTexture(rRoughCanvas, false);
  const rockNormal = bakeHeightToSobelNormal(rHeights, rSize, 4.6);

  // 6. 512x512 Worn Medieval Cobblestone Road Albedo + Sobel Normal
  const cSize = 512;
  const cHeights = new Float32Array(cSize * cSize);
  const cCanvas = document.createElement('canvas');
  cCanvas.width = cSize;
  cCanvas.height = cSize;
  const cCtx = cCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(cSize, cSize);
  const cols = 10;
  const rows = 10;
  for (let y = 0; y < cSize; y++) {
    for (let x = 0; x < cSize; x++) {
      const u = x / cSize;
      const v = y / cSize;
      const rowIdx = Math.floor(v * rows);
      const stagger = (rowIdx % 2) * 0.5;
      const gu = (u * cols + stagger) % 1;
      const gv = (v * rows) % 1;
      const cellX = Math.floor(u * cols + stagger);
      const stoneRnd = hash2(cellX, rowIdx, cols, 1217);
      const dx = Math.abs(gu - 0.5) * 2;
      const dy = Math.abs(gv - 0.5) * 2;
      const edge = Math.max(dx * dx, dy * dy);
      const mortar = Math.max(0, Math.min(1, (0.86 - edge) * 5.2));
      const grain = tileFbm(u, v, 24, 3, 1301);
      const h = mortar * (0.65 + grain * 0.35);
      cHeights[y * cSize + x] = h;

      const idx = (y * cSize + x) * 4;
      const base = 78 + stoneRnd * 38 + grain * 24;
      const dirtR = 62 + grain * 22;
      const dirtG = 56 + grain * 18;
      const dirtB = 44 + grain * 12;
      cImg.data[idx] = Math.round(dirtR + (base * 1.05 - dirtR) * mortar);
      cImg.data[idx + 1] = Math.round(dirtG + (base * 0.99 - dirtG) * mortar);
      cImg.data[idx + 2] = Math.round(dirtB + (base * 0.9 - dirtB) * mortar);
      cImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  const cobbleAlbedo = finalizeRepeatTexture(cCanvas, true);
  const cobbleNormal = bakeHeightToSobelNormal(cHeights, cSize, 5.2);

  // 7. 512x512 Wet Riverbed Pebbles & Mud Albedo + Sobel Normal
  const pSize = 256;
  const pHeights = new Float32Array(pSize * pSize);
  const pCanvas = document.createElement('canvas');
  pCanvas.width = pSize;
  pCanvas.height = pSize;
  const pCtx = pCanvas.getContext('2d')!;
  const pImg = pCtx.createImageData(pSize, pSize);
  const pGrid = 14;
  for (let y = 0; y < pSize; y++) {
    for (let x = 0; x < pSize; x++) {
      const u = x / pSize;
      const v = y / pSize;
      const gx = u * pGrid;
      const gy = v * pGrid;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let minD = 9;
      let cellTone = 0.5;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ix + ox;
          const cy = iy + oy;
          const rx = ox + 0.18 + hash2(cx, cy, pGrid, 1511) * 0.64 - (gx - ix);
          const ry = oy + 0.18 + hash2(cx, cy, pGrid, 1607) * 0.64 - (gy - iy);
          const d = Math.hypot(rx, ry);
          if (d < minD) {
            minD = d;
            cellTone = hash2(cx, cy, pGrid, 1709);
          }
        }
      }
      const dome = Math.max(0, 1 - minD * 1.45);
      pHeights[y * pSize + x] = dome;
      const idx = (y * pSize + x) * 4;
      const s = 34 + dome * (38 + cellTone * 38);
      pImg.data[idx] = Math.round(s * 0.96);
      pImg.data[idx + 1] = Math.round(s * 0.92);
      pImg.data[idx + 2] = Math.round(s * 0.86);
      pImg.data[idx + 3] = 255;
    }
  }
  pCtx.putImageData(pImg, 0, 0);
  const pebbleAlbedo = finalizeRepeatTexture(pCanvas, true);
  const pebbleNormal = bakeHeightToSobelNormal(pHeights, pSize, 4.4);

  // 8. Deep-Fissure Bark Albedo + Normal (256x256)
  const bSize = 256;
  const bHeights = new Float32Array(bSize * bSize);
  const bCanvas = document.createElement('canvas');
  bCanvas.width = bSize;
  bCanvas.height = bSize;
  const bCtx = bCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(bSize, bSize);
  for (let y = 0; y < bSize; y++) {
    for (let x = 0; x < bSize; x++) {
      const u = x / bSize;
      const v = y / bSize;
      const warp = tileFbm(u, v, 6, 3, 701) * 0.15;
      const ridges = Math.abs(Math.sin((u + warp) * Math.PI * 16));
      const detail = tileFbm(u, v * 0.5, 16, 4, 809);
      const h = Math.pow(ridges, 0.7) * 0.68 + detail * 0.32;
      bHeights[y * bSize + x] = h;
      const idx = (y * bSize + x) * 4;
      bImg.data[idx] = Math.round(46 + h * 64);
      bImg.data[idx + 1] = Math.round(33 + h * 46);
      bImg.data[idx + 2] = Math.round(23 + h * 32);
      bImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  const barkAlbedo = finalizeRepeatTexture(bCanvas, true);
  const barkNormal = bakeHeightToSobelNormal(bHeights, bSize, 4.4);

  // 9. High-Res Alpha-Cutout Foliage Branch Card (512x512)
  const fCanvas = document.createElement('canvas');
  fCanvas.width = 512;
  fCanvas.height = 512;
  const fc = fCanvas.getContext('2d')!;
  fc.clearRect(0, 0, 512, 512);
  fc.strokeStyle = '#4c3522';
  fc.lineWidth = 8;
  fc.lineCap = 'round';
  fc.beginPath();
  fc.moveTo(256, 490);
  fc.quadraticCurveTo(246, 320, 260, 72);
  fc.stroke();
  const drawLeaf = (cx: number, cy: number, ang: number, len: number, wid: number, hue: number, lit: number) => {
    fc.save();
    fc.translate(cx, cy);
    fc.rotate(ang);
    const grad = fc.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, `hsl(${hue}, 38%, ${lit - 8}%)`);
    grad.addColorStop(0.55, `hsl(${hue + 6}, 44%, ${lit}%)`);
    grad.addColorStop(1, `hsl(${hue + 14}, 50%, ${lit + 10}%)`);
    fc.fillStyle = grad;
    fc.beginPath();
    fc.moveTo(0, 0);
    fc.bezierCurveTo(wid, -len * 0.3, wid * 0.8, -len * 0.78, 0, -len);
    fc.bezierCurveTo(-wid * 0.8, -len * 0.78, -wid, -len * 0.3, 0, 0);
    fc.fill();
    fc.restore();
  };
  for (let i = 0; i < 46; i++) {
    const t = i / 45;
    const y = 445 - t * 370;
    const spread = Math.sin(t * Math.PI) * 170 + 26;
    const side = i % 2 === 0 ? 1 : -1;
    const x = 256 + side * (spread * (0.22 + ((i * 37) % 100) / 130));
    const ang = side * (0.35 + ((i * 19) % 50) / 70) + (t - 0.5) * 0.3;
    const len = 60 + ((i * 29) % 44);
    drawLeaf(x, y, ang, len, len * 0.44, 92 + ((i * 13) % 24), 28 + ((i * 17) % 16));
  }
  const foliageCard = new THREE.CanvasTexture(fCanvas);
  foliageCard.colorSpace = THREE.SRGBColorSpace;
  foliageCard.generateMipmaps = true;
  foliageCard.needsUpdate = true;

  // 10. Sculpted Curved Grass Tuft Alpha Card (256x256)
  const gtCanvas = document.createElement('canvas');
  gtCanvas.width = 256;
  gtCanvas.height = 256;
  const gtc = gtCanvas.getContext('2d')!;
  gtc.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 15; i++) {
    const bx = 26 + (i / 14) * 204 + ((i * 31) % 14 - 7);
    const lean = ((i - 7) * 9) + ((i * 17) % 18 - 9);
    const h = 150 + ((i * 29) % 92);
    const w = 8 + (i % 3) * 2.5;
    const grad = gtc.createLinearGradient(bx, 256, bx + lean, 256 - h);
    grad.addColorStop(0, '#2a3d1c');
    grad.addColorStop(0.55, '#4c6d2c');
    grad.addColorStop(1, '#98b44c');
    gtc.fillStyle = grad;
    gtc.beginPath();
    gtc.moveTo(bx - w, 256);
    gtc.quadraticCurveTo(bx + lean * 0.35 - w * 0.4, 256 - h * 0.55, bx + lean, 256 - h);
    gtc.quadraticCurveTo(bx + lean * 0.35 + w * 0.4, 256 - h * 0.55, bx + w, 256);
    gtc.closePath();
    gtc.fill();
  }
  const grassTuftCard = new THREE.CanvasTexture(gtCanvas);
  grassTuftCard.colorSpace = THREE.SRGBColorSpace;
  grassTuftCard.generateMipmaps = true;
  grassTuftCard.needsUpdate = true;

  // 11. Wildflower Tuft Alpha Card (256x256)
  const wfCanvas = document.createElement('canvas');
  wfCanvas.width = 256;
  wfCanvas.height = 256;
  const wfc = wfCanvas.getContext('2d')!;
  wfc.drawImage(gtCanvas, 0, 0);
  const petals = ['#ffe27a', '#fff6dc', '#9be4ff', '#ffb86c'];
  for (let i = 0; i < 9; i++) {
    const fx = 42 + ((i * 53) % 172);
    const fy = 46 + ((i * 37) % 96);
    wfc.fillStyle = petals[i % petals.length];
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      wfc.beginPath();
      wfc.ellipse(fx + Math.cos(a) * 7, fy + Math.sin(a) * 7, 6, 4, a, 0, Math.PI * 2);
      wfc.fill();
    }
    wfc.fillStyle = '#d98a1c';
    wfc.beginPath();
    wfc.arc(fx, fy, 4, 0, Math.PI * 2);
    wfc.fill();
  }
  const wildflowerCard = new THREE.CanvasTexture(wfCanvas);
  wildflowerCard.colorSpace = THREE.SRGBColorSpace;
  wildflowerCard.generateMipmaps = true;
  wildflowerCard.needsUpdate = true;

  // 12. Forest Fern Frond Alpha Card (256x256)
  const fnCanvas = document.createElement('canvas');
  fnCanvas.width = 256;
  fnCanvas.height = 256;
  const fnc = fnCanvas.getContext('2d')!;
  fnc.clearRect(0, 0, 256, 256);
  fnc.strokeStyle = '#334d22';
  fnc.lineWidth = 4;
  fnc.beginPath();
  fnc.moveTo(128, 254);
  fnc.quadraticCurveTo(122, 140, 132, 18);
  fnc.stroke();
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const y = 232 - t * 204;
    const span = Math.sin(t * Math.PI * 0.92 + 0.15) * 96;
    for (const side of [-1, 1]) {
      fnc.fillStyle = i % 2 === 0 ? '#3e5e27' : '#537a32';
      fnc.beginPath();
      fnc.moveTo(128, y);
      fnc.quadraticCurveTo(128 + side * span * 0.55, y - 10, 128 + side * span, y - 4);
      fnc.quadraticCurveTo(128 + side * span * 0.55, y + 6, 128, y + 4);
      fnc.closePath();
      fnc.fill();
    }
  }
  const fernCard = new THREE.CanvasTexture(fnCanvas);
  fernCard.colorSpace = THREE.SRGBColorSpace;
  fernCard.generateMipmaps = true;
  fernCard.needsUpdate = true;

  // 13. Soft Dark Contact Shadow Radial Decal (128x128)
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 128;
  csCanvas.height = 128;
  const csc = csCanvas.getContext('2d')!;
  const csGrad = csc.createRadialGradient(64, 64, 8, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(6, 7, 12, 0.72)');
  csGrad.addColorStop(0.55, 'rgba(8, 10, 16, 0.36)');
  csGrad.addColorStop(1, 'rgba(8, 10, 16, 0.0)');
  csc.fillStyle = csGrad;
  csc.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(csCanvas);
  contactShadow.needsUpdate = true;

  // 14. Soft Radial Particle Sprite (128x128)
  const spCanvas = document.createElement('canvas');
  spCanvas.width = 128;
  spCanvas.height = 128;
  const spc = spCanvas.getContext('2d')!;
  const spGrad = spc.createRadialGradient(64, 64, 2, 64, 64, 62);
  spGrad.addColorStop(0, 'rgba(255,255,255,1)');
  spGrad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  spGrad.addColorStop(0.75, 'rgba(255,255,255,0.18)');
  spGrad.addColorStop(1, 'rgba(255,255,255,0)');
  spc.fillStyle = spGrad;
  spc.fillRect(0, 0, 128, 128);
  const softParticle = new THREE.CanvasTexture(spCanvas);
  softParticle.needsUpdate = true;

  // 15. Scorched Crack Decal (256x256)
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 256;
  const sc = sCanvas.getContext('2d')!;
  const sGrad = sc.createRadialGradient(128, 128, 6, 128, 128, 122);
  sGrad.addColorStop(0, 'rgba(255,110,30,0.95)');
  sGrad.addColorStop(0.35, 'rgba(30,12,8,0.88)');
  sGrad.addColorStop(0.75, 'rgba(12,8,8,0.45)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  sc.fillStyle = sGrad;
  sc.fillRect(0, 0, 256, 256);
  const scorchDecal = new THREE.CanvasTexture(sCanvas);
  scorchDecal.colorSpace = THREE.SRGBColorSpace;
  scorchDecal.needsUpdate = true;

  // 16. Sacred Rune Circle (256x256)
  const ruCanvas = document.createElement('canvas');
  ruCanvas.width = 256;
  ruCanvas.height = 256;
  const rc = ruCanvas.getContext('2d')!;
  rc.strokeStyle = '#ffffff';
  rc.lineWidth = 4;
  rc.beginPath();
  rc.arc(128, 128, 114, 0, Math.PI * 2);
  rc.stroke();
  rc.lineWidth = 2.5;
  rc.beginPath();
  rc.arc(128, 128, 92, 0, Math.PI * 2);
  rc.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = ((i + 3) / 8) * Math.PI * 2;
    rc.beginPath();
    rc.moveTo(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92);
    rc.lineTo(128 + Math.cos(b) * 92, 128 + Math.sin(b) * 92);
    rc.stroke();
  }
  const runeCircle = new THREE.CanvasTexture(ruCanvas);
  runeCircle.needsUpdate = true;

  return {
    noise,
    waterNormal,
    foamMask,
    grassAlbedo,
    grassNormal,
    rockAlbedo,
    rockNormal,
    rockRoughness,
    cobbleAlbedo,
    cobbleNormal,
    pebbleAlbedo,
    pebbleNormal,
    barkAlbedo,
    barkNormal,
    foliageCard,
    grassTuftCard,
    wildflowerCard,
    fernCard,
    contactShadow,
    softParticle,
    scorchDecal,
    runeCircle,
  };
}
