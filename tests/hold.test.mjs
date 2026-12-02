// After a selection, noise around the same spot must not trigger the next action there.
import test from 'node:test';
import assert from 'node:assert/strict';
import {GazeHold} from '../site/gaze-hold.js';

const rect = {left:100, right:200, top:100, bottom:160};
const el = {getBoundingClientRect: () => rect};
const target = {id:'confirm', el, dwellMs:850};

test('шум у прежней цели не снимает защиту', () => {
  const hold = new GazeHold();
  hold.afterAction(rect, 30);
  let fired = 0;
  for (let t = 0; t < 12000; t += 66) {
    const p = {x:150 + (Math.random() - .5) * 70, y:130 + (Math.random() - .5) * 70};
    const inside = p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
    if (hold.update(inside ? target : null, p, t).activate) fired++;
  }
  assert.equal(fired, 0);
});

test('явный уход и возврат снова позволяют выбрать', () => {
  const hold = new GazeHold();
  hold.afterAction(rect, 30);
  let t = 0, fired = 0;
  for (; t < 600; t += 66) hold.update(null, {x:500, y:500}, t);
  for (; t < 3000; t += 66) if (hold.update(target, {x:150, y:130}, t).activate) fired++;
  assert.ok(fired >= 1);
});
