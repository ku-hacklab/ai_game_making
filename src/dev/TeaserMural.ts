/**
 * DEV ONLY: the teaser's opening — the legend of the Ember Stone painted on an old
 * stone wall, lit by a flickering torch. Painted once into an offscreen canvas,
 * then a slow camera pans across it.
 */

const MW = 4200;
const MH = 1800;
let mural: HTMLCanvasElement | null = null;

const rnd = (i: number, k: number): number => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function paint(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = MW;
  cv.height = MH;
  const g = cv.getContext('2d')!;

  // stone blocks
  g.fillStyle = '#4a3b2e';
  g.fillRect(0, 0, MW, MH);
  let n = 0;
  for (let row = 0, y = 0; y < MH; row++) {
    const h = 150 + rnd(row, 1) * 60;
    for (let x = -rnd(row, 2) * 200; x < MW; n++) {
      const w = 220 + rnd(n, 3) * 260;
      const l = 0.82 + rnd(n, 4) * 0.3;
      g.fillStyle = `rgb(${Math.round(92 * l)},${Math.round(74 * l)},${Math.round(56 * l)})`;
      g.fillRect(x + 4, y + 4, w - 8, h - 8);
      x += w;
    }
    y += h;
  }
  // grain
  for (let i = 0; i < 26000; i++) {
    const a = rnd(i, 5) * 0.16;
    g.fillStyle = rnd(i, 6) > 0.5 ? `rgba(255,235,200,${a})` : `rgba(20,12,6,${a})`;
    g.fillRect(rnd(i, 7) * MW, rnd(i, 8) * MH, 2 + rnd(i, 9) * 5, 2 + rnd(i, 10) * 5);
  }

  const ochre = 'rgba(196,128,62,0.92)';
  const rust = 'rgba(150,52,32,0.92)';
  const gold = 'rgba(232,186,96,0.95)';
  const dark = 'rgba(32,20,14,0.9)';

  // rune bands top and bottom
  for (const by of [90, MH - 150]) {
    g.fillStyle = 'rgba(40,26,16,0.55)';
    g.fillRect(0, by, MW, 60);
    g.strokeStyle = gold;
    g.lineWidth = 5;
    for (let x = 40, i = 0; x < MW; x += 70, i++) {
      g.beginPath();
      const k = Math.floor(rnd(i, by) * 4);
      if (k === 0) { g.moveTo(x, by + 12); g.lineTo(x + 18, by + 48); g.lineTo(x + 36, by + 12); }
      else if (k === 1) { g.arc(x + 18, by + 30, 16, 0, Math.PI * 2); }
      else if (k === 2) { g.moveTo(x + 18, by + 10); g.lineTo(x + 18, by + 50); g.moveTo(x, by + 30); g.lineTo(x + 36, by + 30); }
      else { g.moveTo(x, by + 48); g.lineTo(x + 18, by + 12); g.lineTo(x + 36, by + 48); g.closePath(); }
      g.stroke();
    }
  }

  const ground = MH - 330;
  // panel 1 (left): the village under the sun
  g.fillStyle = ochre;
  g.beginPath();
  g.arc(620, 470, 130, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = ochre;
  g.lineWidth = 10;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(620 + Math.cos(a) * 160, 470 + Math.sin(a) * 160);
    g.lineTo(620 + Math.cos(a) * 220, 470 + Math.sin(a) * 220);
    g.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const x = 260 + i * 190;
    const w = 140 + (i % 2) * 30;
    const h = 120 + (i % 3) * 30;
    g.fillStyle = i % 2 ? rust : ochre;
    g.fillRect(x, ground - h, w, h);
    g.beginPath();
    g.moveTo(x - 20, ground - h);
    g.lineTo(x + w / 2, ground - h - 90);
    g.lineTo(x + w + 20, ground - h);
    g.closePath();
    g.fill();
    g.fillStyle = dark;
    g.fillRect(x + w / 2 - 18, ground - 60, 36, 60);
  }

  // figures kneeling toward the stone
  const figure = (x: number, kneel: boolean, flip: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, ground - (kneel ? 175 : 245), 26, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(x - 34, ground - (kneel ? 145 : 215));
    g.lineTo(x + 34, ground - (kneel ? 145 : 215));
    g.lineTo(x + 48, ground - (kneel ? 40 : 0));
    g.lineTo(x - 48, ground - (kneel ? 40 : 0));
    g.closePath();
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(x + flip * 20, ground - (kneel ? 140 : 205));
    g.lineTo(x + flip * 80, ground - (kneel ? 230 : 300));
    g.stroke();
  };
  figure(1300, true, 1, ochre);
  figure(1440, true, 1, rust);
  figure(1580, false, 1, ochre);
  figure(2620, false, -1, ochre);
  figure(2760, true, -1, rust);
  figure(2900, true, -1, ochre);

  // centre: the Ember Stone on its altar, rays and three gold orbits
  const cx = 2100;
  const cy = 760;
  g.fillStyle = dark;
  g.fillRect(cx - 230, ground - 140, 460, 140);
  g.fillRect(cx - 160, ground - 230, 320, 90);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    g.strokeStyle = i % 2 ? 'rgba(232,186,96,0.5)' : 'rgba(232,186,96,0.85)';
    g.lineWidth = i % 2 ? 6 : 12;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 290, cy + Math.sin(a) * 290);
    g.lineTo(cx + Math.cos(a) * (i % 2 ? 420 : 520), cy + Math.sin(a) * (i % 2 ? 420 : 520));
    g.stroke();
  }
  g.strokeStyle = gold;
  g.lineWidth = 9;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.ellipse(cx, cy, 250 + i * 18, 110 + i * 40, (i - 1) * 0.7, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = 'rgba(26,18,30,0.95)';
  g.beginPath();
  g.moveTo(cx, cy - 190);
  g.lineTo(cx + 110, cy - 60);
  g.lineTo(cx + 80, cy + 140);
  g.lineTo(cx, cy + 200);
  g.lineTo(cx - 80, cy + 140);
  g.lineTo(cx - 110, cy - 60);
  g.closePath();
  g.fill();
  g.strokeStyle = gold;
  g.lineWidth = 6;
  g.stroke();

  // panel 3 (right): the red dragon over flames
  g.fillStyle = rust;
  g.beginPath();
  const dx = 3500;
  const dy = 560;
  g.moveTo(dx - 420, dy + 40);
  g.quadraticCurveTo(dx - 200, dy - 330, dx - 40, dy - 60);
  g.lineTo(dx + 20, dy - 120);
  g.quadraticCurveTo(dx + 260, dy - 360, dx + 470, dy - 20);
  g.quadraticCurveTo(dx + 250, dy - 60, dx + 120, dy + 40);
  g.quadraticCurveTo(dx + 320, dy + 70, dx + 420, dy + 200);
  g.quadraticCurveTo(dx + 180, dy + 140, dx + 40, dy + 90);
  g.quadraticCurveTo(dx - 120, dy + 120, dx - 220, dy + 70);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(dx - 40, dy - 60);
  g.quadraticCurveTo(dx - 120, dy - 160, dx - 220, dy - 150);
  g.lineTo(dx - 180, dy - 110);
  g.closePath();
  g.fill();
  for (let i = 0; i < 9; i++) {
    const x = 3080 + i * 110;
    const h = 160 + rnd(i, 30) * 180;
    g.fillStyle = i % 2 ? ochre : rust;
    g.beginPath();
    g.moveTo(x - 60, ground);
    g.quadraticCurveTo(x - 30, ground - h * 0.5, x, ground - h);
    g.quadraticCurveTo(x + 30, ground - h * 0.5, x + 60, ground);
    g.closePath();
    g.fill();
  }

  // weathering: cracks and flaked paint
  g.strokeStyle = 'rgba(24,14,8,0.6)';
  g.lineWidth = 3;
  for (let i = 0; i < 40; i++) {
    let x = rnd(i, 40) * MW;
    let y = rnd(i, 41) * MH;
    g.beginPath();
    g.moveTo(x, y);
    for (let j = 0; j < 7; j++) {
      x += (rnd(i * 9 + j, 42) - 0.5) * 120;
      y += rnd(i * 9 + j, 43) * 70;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(92,74,56,${0.5 + rnd(i, 50) * 0.5})`;
    g.beginPath();
    g.arc(rnd(i, 51) * MW, rnd(i, 52) * MH, 4 + rnd(i, 53) * 18, 0, Math.PI * 2);
    g.fill();
  }
  return cv;
}

/** Draw the mural shot at time t (0..8 s). */
export function drawMural(g: CanvasRenderingContext2D, t: number, W: number, H: number): void {
  mural ??= paint();
  const k = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / 8));
  // pan from the sunlit village (left) to the Ember Stone (centre), slowly pushing in
  const viewW = MW * (0.52 - 0.12 * k);
  const viewH = viewW * (H / W);
  const cx = MW * (0.25 + 0.25 * k);
  const cy = MH * (0.47 - 0.02 * k);
  g.drawImage(mural, cx - viewW / 2, cy - viewH / 2, viewW, viewH, 0, 0, W, H);
  g.save();
  g.globalCompositeOperation = 'screen';
  g.fillStyle = 'rgba(120,70,30,0.35)';
  g.fillRect(0, 0, W, H);
  g.restore();

  // the stone's paint glows as the line names it
  const glowA = Math.max(0, Math.min(1, (t - 4.5) / 2)) * (0.75 + 0.25 * Math.sin(t * 5));
  if (glowA > 0) {
    const sx = ((2100 - (cx - viewW / 2)) / viewW) * W;
    const sy = ((760 - (cy - viewH / 2)) / viewH) * H;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.55);
    gr.addColorStop(0, `rgba(255,190,90,${0.5 * glowA})`);
    gr.addColorStop(0.4, `rgba(255,120,40,${0.18 * glowA})`);
    gr.addColorStop(1, 'rgba(255,80,20,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  // torchlight: warm pool that flickers and drifts, darkness beyond it
  const fl = 0.9 + 0.06 * Math.sin(t * 13.1) + 0.04 * Math.sin(t * 29.7 + 1);
  const lx = W * (0.32 + 0.3 * k);
  const ly = H * 0.42;
  g.save();
  g.globalCompositeOperation = 'multiply';
  const tg = g.createRadialGradient(lx, ly, H * 0.15, lx, ly, H * 1.4 * fl);
  tg.addColorStop(0, 'rgb(255,240,215)');
  tg.addColorStop(0.5, 'rgb(215,150,95)');
  tg.addColorStop(1, 'rgb(40,24,16)');
  g.fillStyle = tg;
  g.fillRect(0, 0, W, H);
  g.restore();
}
