import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../src/game/Duel.ts';

function fixture(story = false) {
  const duel = new Duel(story, () => {});
  duel.hero.z = 0;
  const actions = new Set();
  const input = { axis: () => 0, take: action => actions.delete(action) };
  function step(frames, action) {
    if (action) actions.add(action);
    for (let i = 0; i < frames; i++) duel.update(1 / 60, input, 0);
  }
  return { duel, step };
}

test('unanswered attacks cycle and defeat the player', () => {
  const { duel, step } = fixture();
  step(60);
  assert.equal(duel.hero.hp, 80);
  assert.equal(duel.pattern, 1);
  step(900);
  assert.equal(duel.hero.hp, 0);
});
test('story extends the gold parry window', () => {
  for (const story of [true, false]) {
    const { duel, step } = fixture(story);
    step(42);
    step(18, 'parry');
    assert.equal(duel.phase, story ? 'stunned' : 'recover');
    assert.equal(duel.hero.hp, story ? 100 : 80);
  }
});
test('dodge and jump avoid red and cyan', () => {
  for (const [pattern, action, delay] of [[1, 'dodge', 60], [2, 'jump', 52]]) {
    const { duel, step } = fixture();
    duel.pattern = pattern;
    step(delay);
    step(22, action);
    assert.equal(duel.event, 'EVADED');
  }
});
test('combo damages once per attack and cannot hit from across the arena', () => {
  const { duel, step } = fixture();
  for (let i = 0; i < 3; i++) step(25, 'attack');
  assert.equal(duel.foe.hp, 118);
  duel.hero.z = 9;
  step(60, 'attack');
  assert.equal(duel.foe.hp, 118);
});
test('winning freezes the result and a fresh duel resets all combat resources', () => {
  const { duel, step } = fixture(true);
  for (let i = 0; i < 25 && !duel.finished; i++) step(30, 'attack');
  assert.equal(duel.foe.hp, 0);
  const hp = duel.hero.hp;
  step(600);
  assert.equal(duel.hero.hp, hp);
  const next = fixture(true).duel;
  assert.deepEqual([next.hero.hp, next.foe.hp, next.stamina, next.aether, next.streak], [100, 180, 100, 0, 0]);
});
test('red breaks a guard and clears the hit streak', () => {
  const { duel, step } = fixture();
  duel.pattern = 1;
  step(58, 'attack');
  assert.equal(duel.streak, 1);
  step(10, 'parry');
  assert.equal(duel.hero.hp, 80);
  assert.equal(duel.streak, 0);
});
test('diagonal sprint is normalized and cannot leave the arena', () => {
  const { duel } = fixture();
  const input = { sprint: true, axis: () => -1, take: () => false };
  const start = { ...duel.hero };
  for (let i = 0; i < 30; i++) duel.update(1 / 60, input, 0);
  const h = duel.hero;
  assert.ok(Math.abs(Math.hypot(h.x - start.x, h.z - start.z) - 3.5) < 0.001);
  assert.ok(duel.stamina < 100);
  for (let i = 0; i < 120; i++) duel.update(1 / 60, input, 0);
  assert.ok(Math.abs(Math.hypot(h.x, h.z) - 11) < 0.001);
});
test('releasing lock lets a strike miss a target behind the player', () => {
  const { duel } = fixture();
  const actions = new Set(['attack', 'lock']);
  const input = { axis: key => key === 'KeyW' ? -1 : 0, take: key => actions.delete(key) };
  for (let i = 0; i < 12; i++) duel.update(1 / 60, input, 0);
  assert.equal(duel.locked, false);
  assert.equal(duel.foe.hp, 180);
});
