import * as THREE from 'three';

/**
 * Beat 6 Temporal Reversal spectacle (HOLD [T]):
 *  - 80m golden-cyan celestial astrolabe dial (baked 1024² canvas: Roman numerals, fine ticks, sun/moon
 *    astrolabe arcs, filigree) projected in the sky, with separate hour & minute hands spinning
 *    COUNTER-CLOCKWISE faster as the rewind climbs;
 *  - soft golden light shafts streaming down from the dial;
 *  - 140 pooled glowing volcanic rock shards lifting off the ground and accelerating backward along
 *    curved arcs into the sky (reverse gravity).
 * 5 draw calls, no lights, GPU-cheap; all transforms CPU-updated with zero allocations.
 */
export class RewindFX {
  readonly group = new THREE.Group();
  private readonly dialMat: THREE.ShaderMaterial;
  private readonly handMat: THREE.ShaderMaterial;
  private readonly hourPivot = new THREE.Group();
  private readonly minutePivot = new THREE.Group();
  private readonly dial: THREE.Mesh;
  private readonly shafts: THREE.InstancedMesh;
  private readonly shaftMat: THREE.MeshBasicMaterial;
  private readonly rocks: THREE.InstancedMesh;
  private readonly rockSeeds: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private hourAngle = 0;
  private minuteAngle = 0;
  private static readonly ROCKS = 140;

  constructor(scene: THREE.Scene) {
    const dialTex = new THREE.CanvasTexture(bakeDial());
    dialTex.colorSpace = THREE.SRGBColorSpace;
    dialTex.anisotropy = 4;
    this.dialMat = makeAdditive(dialTex);
    this.dial = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), this.dialMat);
    this.dial.rotation.x = Math.PI / 2; // face the ground
    this.dial.frustumCulled = false;
    this.group.add(this.dial);

    const handTex = new THREE.CanvasTexture(bakeHand());
    handTex.colorSpace = THREE.SRGBColorSpace;
    this.handMat = makeAdditive(handTex);
    for (const [pivot, len, w, dy] of [[this.hourPivot, 22, 5.5, -0.3], [this.minutePivot, 34, 4.2, -0.6]] as const) {
      const g = new THREE.PlaneGeometry(w, len);
      g.translate(0, len * 0.42, 0);
      const m = new THREE.Mesh(g, this.handMat);
      m.rotation.x = Math.PI / 2;
      m.frustumCulled = false;
      pivot.position.y = dy;
      pivot.add(m);
      this.group.add(pivot);
    }

    // Golden god-ray shafts falling from the dial
    this.shaftMat = new THREE.MeshBasicMaterial({ map: shaftTexture(), color: 0xffd894, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.shafts = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.shaftMat, 8);
    const q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      q.setFromEuler(new THREE.Euler(0.22 * Math.sin(a * 3), a, 0.18 * Math.cos(a), 'YXZ'));
      this.shafts.setMatrixAt(i, m4.compose(v.set(Math.cos(a) * 18, -24, Math.sin(a) * 18), q, s.set(4 + (i % 3) * 2.5, 48, 1)));
    }
    this.shafts.frustumCulled = false;
    this.group.add(this.shafts);

    // Reverse-gravity rock shards with molten-gold cracks
    const rockGeo = new THREE.DodecahedronGeometry(0.3, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a2c26, roughness: 0.85, flatShading: true,
      emissive: 0xffa040, emissiveIntensity: 0.55 });
    this.rocks = new THREE.InstancedMesh(rockGeo, rockMat, RewindFX.ROCKS);
    this.rocks.frustumCulled = false;
    this.rockSeeds = new Float32Array(RewindFX.ROCKS * 4);
    let a = 3;
    const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (let i = 0; i < RewindFX.ROCKS; i++) {
      this.rockSeeds[i * 4] = rnd() * Math.PI * 2; // start angle
      this.rockSeeds[i * 4 + 1] = 3 + rnd() * 26; // start radius
      this.rockSeeds[i * 4 + 2] = rnd(); // launch delay / speed
      this.rockSeeds[i * 4 + 3] = 0.35 + rnd() * 0.9; // size
    }
    this.group.add(this.rocks);

    this.group.visible = false;
    scene.add(this.group);
  }

  /** `center` = ground point under the dial (the relic). `k` 0..1 rewind progress, `holding` speeds everything up. */
  update(dt: number, elapsed: number, center: THREE.Vector3, groundY: number, k: number, holding: boolean, fade = 1): void {
    const vis = fade > 0.001;
    this.group.visible = vis;
    if (!vis) return;
    const { smoothstep } = THREE.MathUtils;
    this.group.position.set(center.x, groundY + 34 - k * 4, center.z);

    const reveal = smoothstep(k, 0, 0.12) * fade + 0.25 * fade * (1 - smoothstep(k, 0, 0.12));
    this.dialMat.uniforms.uOpacity.value = 0.55 * reveal * (0.9 + 0.1 * Math.sin(elapsed * 2.2));
    this.dialMat.uniforms.uTime.value = elapsed;
    this.dialMat.uniforms.uWarm.value = k;
    this.handMat.uniforms.uOpacity.value = 0.85 * reveal;
    this.handMat.uniforms.uTime.value = elapsed;
    this.handMat.uniforms.uWarm.value = k;
    // Counter-clockwise as seen from below: positive rotation about +Y on a downward-facing dial
    const speed = holding ? 0.4 + k * k * 9 : 0.08;
    this.minuteAngle += dt * speed * 3.2;
    this.hourAngle += dt * speed * 0.55;
    this.minutePivot.rotation.y = this.minuteAngle;
    this.hourPivot.rotation.y = this.hourAngle;
    this.dial.rotation.z = -this.hourAngle * 0.08;
    this.shaftMat.opacity = 0.14 * reveal * (0.5 + 0.5 * k);

    // Rocks: each lifts after its delay, spirals backward (against the old wind) and accelerates upward
    const n = RewindFX.ROCKS;
    for (let i = 0; i < n; i++) {
      const a0 = this.rockSeeds[i * 4], r0 = this.rockSeeds[i * 4 + 1], d = this.rockSeeds[i * 4 + 2], sz = this.rockSeeds[i * 4 + 3];
      const local = Math.max(0, (k - d * 0.55) / (1 - d * 0.55 + 0.0001));
      const e = local * local; // accelerating
      const ang = a0 + e * (2.2 + d * 2.5); // curved counter-clockwise arc
      const r = r0 * (1 - 0.55 * e);
      const y = (groundY - this.group.position.y) + 0.3 + e * (38 + d * 14) + Math.sin(elapsed * 2 + i) * 0.15 * local;
      this.dummy.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      const spin = elapsed * (0.3 + d) * (0.2 + local * 3) + a0;
      this.dummy.rotation.set(spin, spin * 0.7, spin * 1.3);
      const shrink = 1 - smoothstep(e, 0.85, 1);
      this.dummy.scale.setScalar(Math.max(0.0001, sz * shrink));
      this.dummy.updateMatrix();
      this.rocks.setMatrixAt(i, this.dummy.matrix);
    }
    this.rocks.instanceMatrix.needsUpdate = true;
  }

  /** World position of shard `i` (for ribbon trails). */
  rockWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    this.rocks.getMatrixAt(i % RewindFX.ROCKS, _m4);
    out.setFromMatrixPosition(_m4);
    return this.group.localToWorld(out);
  }
}

const _m4 = new THREE.Matrix4();

function makeAdditive(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uMap: { value: map }, uOpacity: { value: 0 }, uTime: { value: 0 }, uWarm: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uOpacity; uniform float uTime; uniform float uWarm; varying vec2 vUv;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        // Gold lines vs cyan lines baked in R/B; shimmer sweeps around the dial
        vec2 c = vUv - 0.5;
        float ang = atan(c.y, c.x);
        float sweep = 0.75 + 0.25 * sin(ang * 3.0 + uTime * 1.5);
        vec3 gold = vec3(1.0, 0.8, 0.42), cyan = vec3(0.42, 0.9, 1.0);
        vec3 col = gold * t.r + mix(cyan, vec3(1.0, 0.92, 0.7), uWarm) * t.b;
        float a = max(t.r, t.b) * t.a * uOpacity * sweep;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
}

/** 1024² astrolabe: R = gold strokes, B = cyan strokes, A = coverage. */
function bakeDial(): HTMLCanvasElement {
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2, cy = S / 2;
  const gold = 'rgba(255,0,0,1)', cyan = 'rgba(0,0,255,1)', both = 'rgba(255,0,255,1)';
  g.lineCap = 'round';
  const ring = (r: number, w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); };
  ring(500, 6, gold); ring(486, 2, cyan); ring(420, 3, gold); ring(330, 2, cyan); ring(180, 3, gold); ring(60, 4, both);
  // Fine ticks: 240 minor, 60 mid, 12 major
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * Math.PI * 2, major = i % 20 === 0, mid = i % 4 === 0;
    const r1 = 484, r2 = major ? 436 : mid ? 452 : 470;
    g.strokeStyle = major ? both : mid ? gold : cyan;
    g.lineWidth = major ? 5 : mid ? 2.5 : 1.2;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g.stroke();
  }
  // Roman numerals
  const R = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.fillStyle = gold;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 46px Georgia, serif';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.save(); g.translate(cx + Math.cos(a) * 382, cy + Math.sin(a) * 382); g.rotate(a + Math.PI / 2); g.fillText(R[i], 0, 0); g.restore();
  }
  // Astrolabe arcs: tilted ecliptic + tropic circles + almucantars
  g.strokeStyle = cyan; g.lineWidth = 2;
  for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(cx, cy + 40 + i * 18, 300 - i * 34, 230 - i * 30, 0, 0, Math.PI * 2); g.stroke(); }
  g.strokeStyle = gold; g.lineWidth = 3;
  g.beginPath(); g.arc(cx + 70, cy - 40, 250, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.strokeStyle = i % 3 ? cyan : gold; g.lineWidth = i % 3 ? 1.2 : 2.2;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * 64, cy + Math.sin(a) * 64); g.lineTo(cx + Math.cos(a) * 328, cy + Math.sin(a) * 328); g.stroke();
  }
  // Sun & moon medallions
  const medal = (x: number, y: number, r: number, sun: boolean) => {
    g.strokeStyle = sun ? gold : cyan; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    if (sun) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15); g.lineTo(x + Math.cos(a) * r * (i % 2 ? 1.4 : 1.6), y + Math.sin(a) * r * (i % 2 ? 1.4 : 1.6)); g.stroke(); }
    else { g.fillStyle = cyan; g.beginPath(); g.arc(x, y, r, -Math.PI / 2, Math.PI / 2); g.arc(x - r * 0.35, y, r * 0.95, Math.PI / 2, -Math.PI / 2, true); g.fill(); }
  };
  medal(cx, cy - 250, 34, true); medal(cx, cy + 250, 30, false);
  // Filigree scrolls between numerals
  g.strokeStyle = gold; g.lineWidth = 1.6;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = cx + Math.cos(a) * 345, y = cy + Math.sin(a) * 345;
    g.beginPath();
    for (let s = 0; s <= 20; s++) {
      const u = s / 20, rr = 6 + u * 16, aa = a + u * 4.2;
      const px = x + Math.cos(aa) * rr, py = y + Math.sin(aa) * rr;
      if (s) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.stroke();
  }
  return c;
}

/** Ornate filigree clock hand pointing +V (up the texture), pivot near the bottom. */
function bakeHand(): HTMLCanvasElement {
  const W = 128, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const cx = W / 2;
  g.fillStyle = 'rgba(255,0,255,1)';
  g.strokeStyle = 'rgba(255,0,0,1)';
  g.lineWidth = 4;
  // Blade
  g.beginPath(); g.moveTo(cx, 6); g.lineTo(cx + 12, 120); g.lineTo(cx + 5, 380); g.lineTo(cx - 5, 380); g.lineTo(cx - 12, 120); g.closePath(); g.fill();
  // Open filigree diamond + rings
  g.beginPath(); g.moveTo(cx, 150); g.lineTo(cx + 34, 220); g.lineTo(cx, 290); g.lineTo(cx - 34, 220); g.closePath(); g.stroke();
  g.beginPath(); g.arc(cx, 220, 16, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(cx, 420, 30, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(cx, 420, 12, 0, Math.PI * 2); g.fill();
  // Counterweight tail
  g.beginPath(); g.moveTo(cx - 8, 450); g.lineTo(cx + 8, 450); g.lineTo(cx, 506); g.closePath(); g.fill();
  return c;
}

function shaftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const g = c.getContext('2d')!;
  const v = g.createLinearGradient(0, 0, 0, 128);
  v.addColorStop(0, 'rgba(255,255,255,0.9)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v; g.fillRect(0, 0, 32, 128);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 32, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h; g.fillRect(0, 0, 32, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
