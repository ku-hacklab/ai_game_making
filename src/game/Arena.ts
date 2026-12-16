import * as T from 'three';
import type { Engine } from '../core/Engine';
import type { InputManager } from '../core/InputManager';
import { loadHero } from './HeroRig';
import type { Duel } from './Duel';

function solid(parent: T.Object3D, geometry: T.BufferGeometry, color: number, y = 0, x = 0, z = 0, glow = 0) {
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({
    color, flatShading: true, emissive: color, emissiveIntensity: glow,
  }));
  mesh.position.set(x, y, z);
  mesh.castShadow = !glow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function fighter(dummy: boolean) {
  const root = new T.Group(), body = new T.Group(), arm = new T.Group();
  root.add(body);
  const cloth = dummy ? 0x78403b : 0x264662;
  const trim = 0xe89a44, dark = 0x241e30;
  const legs = [-1, 1].map(sign => solid(body, new T.BoxGeometry(0.22, 0.67, 0.3), dark, 0.36, sign * 0.17));
  solid(body, new T.CylinderGeometry(0.39, 0.26, 0.73, 7), cloth, 0.97);
  solid(body, new T.CylinderGeometry(0.36, 0.36, 0.09, 7), trim, 0.8);
  solid(body, new T.DodecahedronGeometry(0.36), dark, 1.6);
  solid(body, new T.BoxGeometry(0.35, 0.065, 0.1), dummy ? 0xff4913 : 0xffbf45, 1.62, 0, 0.31, 3);
  for (const sign of [-1, 1]) {
    solid(body, new T.DodecahedronGeometry(0.22), dummy ? trim : cloth, 1.21, sign * 0.39);
    if (dummy) solid(body, new T.ConeGeometry(0.13, 0.5, 5), trim, 1.92, sign * 0.28).rotation.z = -sign * 0.5;
  }
  if (!dummy) {
    solid(body, new T.CylinderGeometry(0.39, 0.42, 0.18, 8), 0xde3918, 1.35);
    solid(body, new T.BoxGeometry(0.62, 1.1, 0.09), 0xb22b14, 0.85, 0, -0.38).rotation.x = 0.28;
    solid(body, new T.OctahedronGeometry(0.13), 0xffbd45, 0.98, 0, -0.46, 1.6);
  }
  body.add(arm);
  arm.position.set(-0.44, 1.17, 0);
  solid(arm, new T.BoxGeometry(0.2, 0.58, 0.22), dark, -0.23);
  solid(arm, new T.CylinderGeometry(0.065, 0.065, 1.32, 7), 0x673827, -0.43, 0, 0.44).rotation.x = Math.PI / 2;
  solid(arm, new T.CylinderGeometry(0.18, 0.12, 0.64, 7), trim, -0.43, 0, 1.04).rotation.x = Math.PI / 2;
  arm.rotation.x = -0.55;
  if (dummy) root.scale.setScalar(1.26);
  return { root, body, arm, legs };
}

export class Arena {
  private rig?: Awaited<ReturnType<typeof loadHero>>;
  private diamond = new T.Mesh(new T.OctahedronGeometry(0.11), new T.MeshBasicMaterial({ color: 0xffda7e }));
  private hero = fighter(false);
  private foe = fighter(true);
  private warning = new T.Group();
  private rings = [0.018, 0.032].map(width => {
    const ring = new T.Mesh(new T.RingGeometry(1 - width, 1, 80), new T.MeshBasicMaterial());
    ring.rotation.x = -Math.PI / 2;
    this.warning.add(ring);
    return ring;
  });
  private target = new T.Vector3();
  private eye = new T.Vector3();
  private pitch = 0.39;
  yaw = 0;
  private camera: T.PerspectiveCamera;
  private motes: T.Points;

  constructor(engine: Engine) {
    const { scene, camera, sun } = engine;
    this.camera = camera;
    scene.add(this.hero.root, this.foe.root, this.warning, this.diamond);
    loadHero().then(rig => {
      this.rig = rig;
      this.hero.root.add(rig.skin);
      this.hero.body.visible = false;
    }).catch(error => console.warn('Using the training stand-in', error));
    scene.background = new T.Color(0xffab75);
    scene.fog = new T.FogExp2(0xc17b7b, 0.024);
    sun.position.set(-12, 18, -16);
    sun.intensity = 3.4;
    scene.add(new T.HemisphereLight(0xffe6ed, 0x9276a3, 1.25));
    const sky = new T.Mesh(new T.SphereGeometry(140, 48, 24), new T.ShaderMaterial({
      side: T.BackSide,
      vertexShader: `varying vec3 d;
        void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 d;
        void main(){
          vec3 n=normalize(d);
          float r=distance(n,normalize(vec3(.28,.24,-1.)));
          vec3 c=mix(vec3(1.6,.41,.17),vec3(.09,.055,.21),smoothstep(.01,.52,n.y));
          c+=vec3(1.,.56,.12)*(.09/max(.04,r)+3.*(1.-smoothstep(.09,.092,r)));
          gl_FragColor=vec4(c,1.);
        }`,
    }));
    scene.add(sky);
    solid(scene, new T.CylinderGeometry(14, 14, 1, 64), 0x504250, -0.5);
    for (const r of [3.6, 3.75, 10.85, 11]) {
      solid(scene, new T.RingGeometry(r - 0.045, r, 128), 0xe39652, 0.012, 0, 0, 0.55).rotation.x = -Math.PI / 2;
    }
    const marks = new T.InstancedMesh(new T.BoxGeometry(0.12, 0.03, 0.65),
      new T.MeshBasicMaterial({ color: 0xd59356 }), 24);
    const peaks = new T.InstancedMesh(new T.ConeGeometry(10, 1, 5),
      new T.MeshStandardMaterial({ color: 0x44334e, flatShading: true }), 24);
    const matrix = new T.Matrix4();
    scene.add(marks, peaks);
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12, x = Math.sin(a), z = Math.cos(a);
      const height = 12 + 9 * Math.sin(13 * a + 1);
      peaks.setMatrixAt(i, matrix.makeScale(1, height, 1).setPosition(35 * x, -3, 35 * z));
      marks.setMatrixAt(i, matrix.makeRotationY(a).setPosition(x * 10.2, 0.01, z * 10.2));
      if (i % 2) {
        const h = i % 3 ? 4.2 : 6;
        solid(scene, new T.CylinderGeometry(0.48, 0.8, h, 6), 0x302938, h / 2, x * 15, z * 15);
        solid(scene, new T.CylinderGeometry(0.65, 0.55, 0.24, 6), 0xdc7236, h, x * 15, z * 15);
        solid(scene, new T.OctahedronGeometry(0.45), 0xff721e, h + 0.7, x * 15, z * 15, 4).scale.y = 1.7;
      }
    }
    const coords = new Float32Array(900);
    for (let i = 0; i < coords.length; i++) coords[i] = (Math.random() - 0.5) * (i % 3 === 1 ? 10 : 30);
    const dust = new T.BufferGeometry();
    dust.setAttribute('position', new T.BufferAttribute(coords, 3));
    this.motes = new T.Points(dust, new T.PointsMaterial({ color: 0xffb75a, size: 0.048 }));
    scene.add(this.motes);
  }

  reset() {
    this.yaw = 0;
    this.pitch = 0.39;
    this.camera.position.set(0, 3.6, 8);
  }

  draw(game: Duel, input: InputManager, dt: number, time: number, title: boolean) {
    const h = game.hero, f = game.foe;
    this.rig?.pose(game, time);
    this.diamond.visible = game.locked && !title;
    this.diamond.position.set(f.x, 2.96 + Math.sin(time * 4) * 0.055, f.z);
    this.diamond.rotation.y = time * 2;
    this.hero.root.position.set(h.x, game.height, h.z);
    this.foe.root.position.set(f.x, 0, f.z);
    this.hero.root.rotation.y = h.yaw;
    this.foe.root.rotation.y = f.yaw;
    this.hero.body.rotation.x = game.dodge ? 0.85 : 0;
    this.hero.arm.rotation.x = game.parry ? -1.6 : -0.55;
    this.hero.arm.rotation.y = game.parry ? 1 : game.swing ? Math.cos(game.swing * 13) * 1.4 : 0;
    this.hero.legs[0].rotation.x = game.moving ? Math.sin(time * 14) * 0.57 : 0;
    this.hero.legs[1].rotation.x = -this.hero.legs[0].rotation.x;
    const recoil = game.event.startsWith('STRIKE') ? game.impact ** 2 * 0.19 : 0;
    this.foe.body.rotation.x = game.phase === 'stunned' ? 0.55 : -recoil;
    this.foe.arm.rotation.x = game.phase === 'windup' ? -1.9 : game.phase === 'recover' ? 0.2 : -0.55;
    this.warning.visible = game.phase === 'windup';
    if (this.warning.visible) {
      this.warning.position.set(f.x, 0.04, f.z);
      this.rings[0].scale.setScalar(game.attack.range);
      this.rings[1].scale.setScalar(game.attack.range * (1 - game.timer / game.attack.windup));
      for (const ring of this.rings) ring.material.color.setHex(game.attack.color).multiplyScalar(2);
    }
    this.motes.position.y = 4 + Math.sin(time * 0.5);
    this.motes.rotation.y = time * 0.035;
    const cam = this.camera;
    if (title) {
      cam.position.set(-2, 1.55, 7);
      cam.lookAt(-1.85, 1.45, 0);
      return;
    }
    if (game.locked) {
      const angle = Math.atan2(h.x - f.x, h.z - f.z) - this.yaw;
      this.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 12));
    } else this.yaw += input.axis('ArrowLeft', 'ArrowRight') * dt * 2.5 - input.lookX * 0.003;
    this.pitch = T.MathUtils.clamp(this.pitch + input.lookY * 0.002, 0.14, 0.95);
    input.lookX = input.lookY = 0;
    const x = Math.sin(this.yaw), z = Math.cos(this.yaw);
    this.target.set(h.x - x * 1.4, 1.1, h.z - z * 1.4);
    this.eye.set(h.x + 5 * x, 1.5 + this.pitch * 6, h.z + 5 * z);
    // Keep the camera inside the outer pillars, lifting it near the rim.
    const r = Math.hypot(this.eye.x, this.eye.z);
    if (r > 13.5) {
      this.eye.x *= 13.5 / r;
      this.eye.z *= 13.5 / r;
      this.eye.y += (r - 13.5) * 0.55;
    }
    cam.position.lerp(this.eye, 1 - Math.exp(-dt * 16));
    cam.lookAt(this.target);
    cam.rotateZ(Math.sin(time * 90) * game.impact ** 3 * 0.025);
  }
}
