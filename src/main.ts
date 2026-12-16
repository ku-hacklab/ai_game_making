import { testScene } from './game/TestScene';
import { Engine } from './core/Engine';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const fpsEl = document.getElementById('fps') as HTMLElement;

function showError(): void {
  (document.getElementById('err') as HTMLElement).style.display = 'grid';
}

try {
  const engine = new Engine(canvas, fpsEl, 'ULTRA');
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showError();
  });

  testScene(engine, canvas).then(() => engine.start()).catch((error) => {
    console.error(error);
    document.getElementById('err')!.textContent = 'Could not load the test scene. Please reload.';
    showError();
  });
} catch (err) {
  console.error(err);
  showError();
}
