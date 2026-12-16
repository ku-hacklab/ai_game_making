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
