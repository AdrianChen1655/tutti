import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewCurve } from './curve.mjs';
const track = (ys) =>
  ys.map((hz, i) => ({ hz, c: 6900 + 1200 * Math.log2(hz / 440), q: 0.92, t: i / 100 }));
const hold = (f, n) => Array(n).fill(f);
const burst = (n, f = 289.4) => track([...hold(577, 7), ...hold(f, n), ...hold(578, 6)]);
test('review marks three half-frequency frames, never changes source or fills the gap', () => {
  const data = burst(3),
    original = structuredClone(data);
  const { view, ranges } = reviewCurve(data);
  assert.deepEqual(data, original);
  assert.deepEqual(
    ranges.map((r) => [r.first, r.last]),
    [[7, 9]],
  );
  assert.deepEqual(
    view.filter((f) => !f.hz).map((f) => f.t),
    [0.07, 0.08, 0.09],
  );
  assert.deepEqual(view.slice(10), data.slice(10));
});
test('sustained octave, ordinary pitch change, vibrato and one-way descent remain visible', () => {
  for (const data of [
    burst(5),
    burst(30),
    burst(3, 330),
    burst(3, 570),
    burst(3).slice(0, 10),
    track(Array.from({ length: 150 }, (_, i) => 580 + 14 * Math.sin(0.35 * i))),
  ]) {
    assert.deepEqual(reviewCurve(data).view, data);
  }
});
test('no decision across silence, uncertain frames, timing gaps or unstable shoulders', () => {
  for (const patch of [{ hz: null, c: null }, { q: 0.3 }, { t: 3 }, { c: 7400 }]) {
    const data = burst(3);
    Object.assign(data[4], patch);
    assert.equal(reviewCurve(data).ranges.length, 0);
  }
});
