import { animations, type CharacterAnimator } from '../game/CharacterAnimator';
import type { MobManager } from '../game/MobManager';
import type { MobMotion } from '../game/MobRig';

export function animationPanel(actors: CharacterAnimator[], canvas: HTMLCanvasElement, mobs: MobManager) {
  const panel = document.createElement('div');
  panel.id = 'anim-preview';
  panel.hidden = true;
  panel.innerHTML = `<b>Animation · F4</b>
    <select aria-label="Character"></select><select aria-label="Animation"></select>
    <button>Play</button><button>Gameplay</button>
    <div hidden><button>Hit</button><button>Freeze</button><button>Death</button><button>Respawn</button></div>
    <label><input type="checkbox"> 12-mob test</label>`;
  const [actor, motion] = panel.querySelectorAll('select');
  const [play, stop, hit, freeze, death, respawn] = panel.querySelectorAll('button');
  const tools = panel.querySelector('div')!;
  const crowd = panel.querySelector('input')!;
  const options = [...actors, ...mobs.actors.map(m => m.animator)];
  for (const a of options) actor.add(new Option(a.model, a.model));
  const selected = () => mobs.actors[actor.selectedIndex - actors.length];
  const clear = () => {
    for (const a of actors) a.play();
    mobs.show();
    motion.selectedIndex = 0;
  };
  actor.onchange = () => {
    clear();
    tools.hidden = !selected();
    motion.replaceChildren(new Option('Gameplay', ''));
    for (const name of animations[options[actor.selectedIndex].model]) motion.add(new Option(name, name));
    if (selected()) {
      motion.value = 'idle';
      mobs.show(selected());
    }
  };
  const start = () => {
    if (!motion.selectedIndex) return clear();
    const a = options[actor.selectedIndex];
    const name = animations[a.model][motion.selectedIndex - 1];
    if (selected()) mobs.show(selected(), name as MobMotion);
    else a.play(name);
  };
  motion.onchange = start;
  play.onclick = start;
  stop.onclick = clear;
  hit.onclick = () => { if (!motion.selectedIndex) startIdle(); selected().takeHit(); };
  freeze.onclick = () => { if (!motion.selectedIndex) startIdle(); selected().freeze(2); };
  death.onclick = () => { if (!motion.selectedIndex) startIdle(); selected().kill(); };
  function startIdle() {
    motion.value = 'idle';
    mobs.show(selected());
  }
  respawn.onclick = startIdle;
  crowd.onchange = async () => {
    clear();
    for (const control of panel.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button,select')) control.disabled = crowd.checked;
    crowd.disabled = true;
    try { await mobs.stress(crowd.checked); }
    finally { crowd.disabled = false; }
  };
  document.body.append(panel);
  actor.dispatchEvent(new Event('change'));
  let locked = false;
  addEventListener('keydown', e => {
    if (e.code !== 'F4' || e.repeat || e.altKey || e.metaKey) return;
    e.preventDefault();
    panel.hidden = !panel.hidden;
    if (panel.hidden) {
      clear();
      if (crowd.checked) {
        crowd.checked = false;
        crowd.dispatchEvent(new Event('change'));
      }
      if (locked) canvas.requestPointerLock?.()?.catch(() => {});
    } else {
      locked = document.pointerLockElement === canvas;
      if (locked) document.exitPointerLock();
    }
  });
}
