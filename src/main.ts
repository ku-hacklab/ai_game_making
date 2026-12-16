import * as THREE from 'three';
import { Engine } from './core/Engine';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const fpsEl = document.getElementById('fps') as HTMLElement;

function showError(): void {
  (document.getElementById('err') as HTMLElement).style.display = 'grid';
}

try {
  const engine = new Engine(canvas, fpsEl);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showError();
  });

  // M0 placeholder scene: ground + spinning cube (replaced in M1)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  engine.scene.add(ground);

  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0xff8a33, roughness: 0.5, metalness: 0.2 }),
  );
  cube.position.y = 1.5;
  cube.castShadow = true;
  engine.scene.add(cube);

  engine.onUpdate((dt) => {
    cube.rotation.y += dt * 0.8;
    cube.rotation.x += dt * 0.3;
  });
  engine.start();
} catch (err) {
  console.error(err);
  showError();
}
