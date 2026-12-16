import { animations, type CharacterAnimator } from '../game/CharacterAnimator';

export function animationPanel(actors: CharacterAnimator[], canvas: HTMLCanvasElement) {
  const panel = document.createElement('div');
  panel.id = 'anim-preview';
  panel.hidden = true;
  panel.innerHTML = `<b>Animation · F4</b>
    <select aria-label="Character"></select><select aria-label="Animation"></select>
    <button>Play</button><button>Gameplay</button>`;
  const [actor, motion] = panel.querySelectorAll('select');
  const [play, stop] = panel.querySelectorAll('button');
  for (const a of actors) actor.add(new Option(a.model, a.model));
  const clear = () => {
    for (const a of actors) a.play();
    motion.selectedIndex = 0;
  };
  actor.onchange = () => {
    clear();
    motion.replaceChildren(new Option('Gameplay', ''));
    for (const name of animations[actors[actor.selectedIndex].model]) motion.add(new Option(name, name));
  };
  const start = () => {
    const a = actors[actor.selectedIndex];
    a.play(animations[a.model][motion.selectedIndex - 1]);
  };
  motion.onchange = start;
  play.onclick = start;
  stop.onclick = clear;
  document.body.append(panel);
  actor.dispatchEvent(new Event('change'));
  let locked = false;
  addEventListener('keydown', e => {
    if (e.code !== 'F4' || e.repeat || e.altKey || e.metaKey) return;
    e.preventDefault();
    panel.hidden = !panel.hidden;
    if (panel.hidden) {
      clear();
      if (locked) canvas.requestPointerLock?.()?.catch(() => {});
    } else {
      locked = document.pointerLockElement === canvas;
      if (locked) document.exitPointerLock();
    }
  });
}
