// Calibration must finish for a clean subject and never loop silently for a broken one.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ScreenCalibration} from '../site/screen-calibration.js';

const points = [{x:640,y:400},{x:128,y:130},{x:1152,y:130},{x:1152,y:680},{x:128,y:680},{x:500,y:600},{x:700,y:300}];
const eye = p => [p.x/1280*.25, p.y/800*.18, 0, 0];
function run(reading, limit = 20000) {
  const c = new ScreenCalibration(points, 0);
  let t = 0, reviews = 0, result;
  for (let i = 0; i < limit; i++) {
    t += 33;
    result = c.update(reading(c), t);
    if (result === 'review') { reviews++; t += 8000; c.retry(t); }
    if (result === 'complete') break;
  }
  return {c, result, reviews};
}

test('чистый взгляд: калибровка завершается без повторов', () => {
  const {result, reviews, c} = run(c => eye(c.points[c.id] || points[0]));
  assert.equal(result, 'complete');
  assert.equal(reviews, 0);
  assert.equal(typeof c.profile.nudge, 'function');
});

test('сломанные углы: каждый неудачный повтор учитывается', () => {
  const fold = {0:[0,0],1:[.03,-.02],2:[-.02,-.03],3:[.05,.04],4:[-.05,.04],5:[-.01,.02],6:[.01,-.01]};
  const {c, reviews} = run(c => [...fold[c.id], 0, 0], 4000);
  assert.ok(reviews >= 2);
  assert.equal(c.unmappedFailures, reviews, 'приложение по этому счётчику замедляет и в конце останавливает повторы');
});

test('поправка на смещение ограничена', () => {
  const {c} = run(c => eye(c.points[c.id] || points[0]));
  for (let k = 0; k < 50; k++) c.profile.nudge(-100, 0, 40, 120);
  assert.ok(Math.hypot(c.profile.offset.x, c.profile.offset.y) <= 120.0001);
});
