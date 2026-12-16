import * as THREE from 'three';
import type { BakedTextures } from '../shaders/TextureBaker';

const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();

/**
 * Orbiting Gold (Father) + Sky-Blue (Mother) Parental Wisps:
 * - Orbit hero smoothly in Act 1..4 with gentle light-ribbon pulse toward current objective
 * - Intercept lethal blow during Parents' Grace with expanding golden dome
 * - Transform in Act 4 Climax into towering luminous silhouettes of Mother & Father embracing inside a cracking golden shield dome!
 */
export class DualWispGuide {
  readonly group = new THREE.Group();
  private readonly goldWisp: THREE.Group;
  private readonly blueWisp: THREE.Group;
  private readonly guideRibbon: THREE.Mesh;
  private readonly graceDome: THREE.Mesh;
  private readonly climaxSilhouettes: THREE.Group;
  private readonly pointLight: THREE.PointLight; // Non-shadow warm fill only!

  visible = false;
  climaxMode = false;
  private phase = 0;
  private graceTimer = 0;
  private readonly objectivePos = new THREE.Vector3(-88, 3, 52);
  private readonly curGoldPos = new THREE.Vector3(0, 6, 140);
  private readonly curBluePos = new THREE.Vector3(0, 6, 140);
  private readonly climaxPos = new THREE.Vector3();

  constructor(scene: THREE.Scene, textures: BakedTextures) {
    // Gold Wisp (Father's light)
    this.goldWisp = this.createWispOrb(0xffd25a, 0xff9b26, textures.softParticle);
    // Sky-Blue Wisp (Mother's light)
    this.blueWisp = this.createWispOrb(0x6be8ff, 0x2ba8ff, textures.softParticle);

    // Non-shadow point light (strictly castShadow = false!)
    this.pointLight = new THREE.PointLight(0xffdca0, 1.3, 14, 1.8);
    this.pointLight.castShadow = false;

    // Pathfinding Light Ribbon pointing toward next objective
    const ribbonGeo = new THREE.PlaneGeometry(0.32, 6.5, 1, 8);
    ribbonGeo.rotateX(-Math.PI / 2);
    ribbonGeo.translate(0, 0, 3.25);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0xffe29a,
      map: textures.softParticle,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.guideRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);

    // Parents' Grace / Climax Protective Golden Dome
    const domeGeo = new THREE.SphereGeometry(3.2, 24, 18);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0xffe08a,
      transparent: true,
      opacity: 0,
      wireframe: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.graceDome = new THREE.Mesh(domeGeo, domeMat);
    this.graceDome.visible = false;

    // Climax Luminous Silhouettes (Mother & Father embracing to shield the hero)
    this.climaxSilhouettes = this.createClimaxSilhouettes();
    this.climaxSilhouettes.visible = false;

    this.group.add(this.goldWisp, this.blueWisp, this.pointLight, this.guideRibbon, this.graceDome, this.climaxSilhouettes);
    this.group.visible = false;
    scene.add(this.group);
  }

  private createWispOrb(coreHex: number, haloHex: number, spriteTex: THREE.Texture): THREE.Group {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 2),
      new THREE.MeshBasicMaterial({ color: coreHex }),
    );
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: spriteTex,
        color: haloHex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sprite.scale.set(1.25, 1.25, 1);
    g.add(core, sprite);
    return g;
  }

  private createClimaxSilhouettes(): THREE.Group {
    const g = new THREE.Group();
    const makeFigure = (colorHex: number, height: number, offsetX: number, leanZ: number) => {
      const pts = [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.58, 0.25),
        new THREE.Vector2(0.45, height * 0.48),
        new THREE.Vector2(0.62, height * 0.68),
        new THREE.Vector2(0.28, height * 0.78),
        new THREE.Vector2(0.32, height * 0.92),
        new THREE.Vector2(0.01, height),
      ];
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), mat);
      mesh.position.set(offsetX, 0, 0);
      mesh.rotation.z = leanZ;
      return mesh;
    };
    const father = makeFigure(0xffd76a, 4.4, -0.52, -0.09);
    const mother = makeFigure(0x6ae6ff, 4.1, 0.52, 0.09);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.09, 8, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfff0b8,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.y = 2.6;
    g.add(father, mother, halo);
    return g;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.group.visible = v;
  }

  setObjective(pos: THREE.Vector3): void {
    this.objectivePos.copy(pos);
  }

  triggerParentsGraceDome(heroPos: THREE.Vector3): void {
    this.graceTimer = 1.6;
    this.graceDome.position.copy(heroPos).add(new THREE.Vector3(0, 1.2, 0));
    this.graceDome.visible = true;
    this.graceDome.scale.setScalar(0.3);
  }

  enterClimaxShield(pos: THREE.Vector3, lookAtPos: THREE.Vector3): void {
    this.climaxMode = true;
    this.setVisible(true);
    this.climaxPos.copy(pos);
    this.climaxSilhouettes.visible = true;
    this.climaxSilhouettes.position.copy(pos);
    this.climaxSilhouettes.lookAt(lookAtPos.x, pos.y, lookAtPos.z);
    this.graceDome.visible = true;
    this.graceDome.position.copy(pos).add(new THREE.Vector3(0, 2.2, 0));
    this.graceDome.scale.setScalar(1.85);
    (this.graceDome.material as THREE.MeshBasicMaterial).opacity = 0.36;
    this.guideRibbon.visible = false;
  }

  exitClimaxShield(): void {
    this.climaxMode = false;
    this.climaxSilhouettes.visible = false;
    this.graceDome.visible = false;
    this.guideRibbon.visible = true;
  }

  update(dt: number, heroPos: THREE.Vector3): void {
    if (!this.visible) return;
    this.phase += dt * 2.2;

    if (this.climaxMode) {
      this.goldWisp.position.set(
        this.climaxPos.x - 0.9 + Math.cos(this.phase * 2) * 0.4,
        this.climaxPos.y + 3.4 + Math.sin(this.phase * 2.5) * 0.3,
        this.climaxPos.z,
      );
      this.blueWisp.position.set(
        this.climaxPos.x + 0.9 - Math.cos(this.phase * 2) * 0.4,
        this.climaxPos.y + 3.2 + Math.cos(this.phase * 2.3) * 0.3,
        this.climaxPos.z,
      );
      this.pointLight.position.copy(this.climaxPos).add(new THREE.Vector3(0, 3.0, 0));
      this.pointLight.intensity = 3.2 + Math.sin(this.phase * 7) * 0.5;
      this.climaxSilhouettes.scale.setScalar(1.0 + Math.sin(this.phase * 3) * 0.03);
      return;
    }

    // Orbit smoothly around hero's shoulder with double-helix figure-8 motion
    const r = 1.45;
    _target.set(
      heroPos.x + Math.cos(this.phase) * r,
      heroPos.y + 2.05 + Math.sin(this.phase * 1.6) * 0.32,
      heroPos.z + Math.sin(this.phase) * r,
    );
    this.curGoldPos.lerp(_target, Math.min(1, dt * 6.5));
    this.goldWisp.position.copy(this.curGoldPos);

    _target.set(
      heroPos.x + Math.cos(this.phase + Math.PI) * r,
      heroPos.y + 1.95 + Math.cos(this.phase * 1.6) * 0.32,
      heroPos.z + Math.sin(this.phase + Math.PI) * r,
    );
    this.curBluePos.lerp(_target, Math.min(1, dt * 6.5));
    this.blueWisp.position.copy(this.curBluePos);

    this.pointLight.position.set(heroPos.x, heroPos.y + 2.2, heroPos.z);

    // Pathfinding light ribbon pointing cleanly toward next objective
    _dir.subVectors(this.objectivePos, heroPos);
    const dist = _dir.length();
    if (dist > 8) {
      this.guideRibbon.visible = true;
      this.guideRibbon.position.set(heroPos.x, heroPos.y + 1.4, heroPos.z);
      const yaw = Math.atan2(_dir.x, _dir.z);
      const pitch = -Math.asin(THREE.MathUtils.clamp(_dir.y / Math.max(dist, 0.01), -0.8, 0.8));
      this.guideRibbon.rotation.set(pitch, yaw, 0, 'YXZ');
      (this.guideRibbon.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.22 * (0.5 + 0.5 * Math.sin(this.phase * 1.4));
    } else {
      this.guideRibbon.visible = false;
    }

    // Parents' Grace dome burst
    if (this.graceTimer > 0) {
      this.graceTimer = Math.max(0, this.graceTimer - dt);
      const t = 1 - this.graceTimer / 1.6;
      this.graceDome.scale.setScalar(0.5 + t * 2.2);
      (this.graceDome.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.55;
      if (this.graceTimer <= 0) this.graceDome.visible = false;
    }
  }
}
