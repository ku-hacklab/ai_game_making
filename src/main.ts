import { Engine } from './core/Engine';
import { AudioEngine } from './core/AudioEngine';
import { InputManager } from './core/InputManager';
import { Arena } from './game/Arena';
import { Duel } from './game/Duel';

type Screen = 'title' | 'playing' | 'paused' | 'won' | 'lost';
const el = (id: string) => document.getElementById(id)!;
const canvas = el('game') as HTMLCanvasElement;
function showError() { el('err').hidden = false; }

function init() {
  const engine = new Engine(canvas, el('fps'));
  const arena = new Arena(engine);
  const audio = new AudioEngine();
  let screen: Screen = 'title';
  let story = true;
  let game = new Duel(story, audio.play);
  const input = new InputManager(canvas, () => screen === 'playing', () => show('paused'));
  const meters = ['hp', 'stamina', 'aether', 'boss'].map(id => el(id) as HTMLMeterElement);
  const hint = el('hint'), event = el('event');
  const style = el('style');
  const grades = ['D', 'C', 'B', 'A', 'S'];
  let time = 0;

  function show(next: Screen) {
    screen = next;
    input.clear();
    const title = next === 'title', playing = next === 'playing';
    el('menu').hidden = playing;
    el('hud').hidden = !playing;
    if (playing) {
      audio.start();
      return;
    }
    document.exitPointerLock?.();
    audio.pause();
    el('title').textContent = { title: 'Emberbound', paused: 'Paused', won: 'Victory', lost: 'Defeat' }[next];
    el('subtitle').textContent = title ? 'Rewind the World' : 'Training grounds';
    el('goal').textContent = next === 'won' ? 'Sentinel defeated. Try a harder duel or return to the title.'
      : next === 'lost' ? 'Time your defense as the inner ring reaches the edge.'
      : 'Defeat the sentinel. Chain three strikes. Defend when the two rings meet.';
    el('difficulty').hidden = !title;
    el('restart').hidden = next !== 'paused';
    el('back').hidden = title;
    el('play').textContent = title ? 'Start training' : next === 'paused' ? 'Resume' : 'Restart';
  }
  function reset() {
    game = new Duel(story, audio.play);
    arena.reset();
    time = 0;
  }
  function difficulty(value: boolean) {
    story = value;
    el('story').setAttribute('aria-pressed', String(value));
    el('hard').setAttribute('aria-pressed', String(!value));
  }
  el('story').onclick = () => difficulty(true);
  el('hard').onclick = () => difficulty(false);
  el('play').onclick = () => {
    if (screen !== 'paused') reset();
    show('playing');
  };
  el('restart').onclick = () => { reset(); show('playing'); };
  el('back').onclick = () => { reset(); show('title'); };
  el('audio').onclick = () => {
    audio.muted = !audio.muted;
    el('audio').textContent = audio.muted ? 'Sound off' : 'Sound on';
  };

  engine.onUpdate((dt, t) => {
    if (screen === 'playing') {
      game.update(dt, input, arena.yaw);
      audio.update();
      time += dt;
      meters[0].value = game.hero.hp;
      meters[1].value = game.stamina;
      meters[2].value = game.aether;
      meters[3].value = game.foe.hp;
      const rank = grades[Math.min(4, Math.floor(game.streak / 2))];
      if (style.textContent !== rank) style.textContent = rank;
      const warning = game.phase === 'windup';
      const message = warning ? game.attack.hint : game.phase === 'stunned' ? 'Stunned' : game.locked ? '◇ Locked' : 'Free camera';
      if (hint.textContent !== message) {
        hint.textContent = message;
        hint.style.color = warning ? '#' + game.attack.color.toString(16) : '';
      }
      if (event.textContent !== game.event) event.textContent = game.event;
      event.style.opacity = String(game.impact);
      if (game.finished) show(game.foe.hp <= 0 ? 'won' : 'lost');
    }
    engine.impact.value = screen === 'playing' ? game.impact ** 5 * 0.45 : 0;
    if (screen === 'playing' || screen === 'title') {
      arena.draw(game, input, dt, screen === 'title' ? t : time, screen === 'title');
    }
  });
  canvas.addEventListener('webglcontextlost', showError);
  engine.start();
}

try { init(); } catch (error) { console.error(error); showError(); }
