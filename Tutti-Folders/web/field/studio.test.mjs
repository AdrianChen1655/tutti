import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentStrings } from '../strings-score/strings.mjs';
import { priorStats, stepBetween, policy } from './analysis.mjs';
import { alignScore } from './align.mjs';
function trajectory(glide) {
  return glide.map((c, i) => ({ c, q: 0.97, t: i / 100, hz: 440 * 2 ** ((c - 6900) / 1200) }));
}
const ramp = (a, b, n) => Array.from({ length: n }, (_, i) => a + (i * (b - a)) / n);
const hold = (v, n) => Array(n).fill(v);
test('slow connected move preserves distinct plateaus, tagged only for review', () => {
  const f = trajectory([
    ...hold(7091, 100),
    ...ramp(7091, 7308, 50),
    ...hold(7308, 70),
    ...ramp(7308, 7409, 50),
    ...hold(7409, 160),
  ]);
  const { events, unresolved } = segmentStrings(f);
  assert.equal(unresolved.length, 1);
  assert.deepEqual(
    events.map((x) => x.goal),
    [71, 73, 74],
  );
  assert.ok(events.every((x) => x.recovered));
  assert.equal(priorStats(f, events).n, 0);
});
test('wide unbroken ramp has no invented landing', () => {
  const d = segmentStrings(trajectory(ramp(6800, 7300, 180)));
  assert.equal(d.events.length, 0);
});
test('low confidence cannot create recovered plateaus', () => {
  const f = trajectory([...hold(7010, 100), ...ramp(7010, 7310, 70), ...hold(7310, 100)]);
  assert.equal(segmentStrings(f.map((x) => ({ ...x, q: 0.1 }))).events.length, 0);
});
test('recovered events do not trigger wrong note or anchor', () => {
  const score = Array.from({ length: 9 }, (_, i) => ({
    midi: 60 + i,
    i,
    beat: i,
    len: 1,
    tempo: 80,
  }));
  const takes = score.map(({ midi: goal, i }) => ({
    goal,
    center: 0,
    coverage: 1,
    start: i,
    end: i + 0.9,
    recovered: i === 4,
  }));
  const map = alignScore(score, takes, false, 10);
  assert.equal(map.anchors, 8);
  assert.deepEqual(
    map.rows[4].issues.map((x) => x.type),
    ['check'],
  );
});
const row = (j, midi, diff) => ({
  e: { i: j, beat: j, len: 1, midi, spell: String(midi) },
  j,
  diff,
  issues: [],
});
test('narrowing uses direction, constant tuning offsets cancel', () => {
  assert.equal(stepBetween(row(0, 66, 52), row(1, 67, 32)).error, -20);
  assert.equal(stepBetween(row(0, 67, 38), row(1, 66, 58)).error, -20);
  assert.equal(stepBetween(row(0, 62, 15), row(1, 64, 15)).actual, 200);
});
test('skip across rests, unreliable pitches, or missed alignment', () => {
  const a = row(0, 62, 2),
    b = row(1, 64, -2);
  assert.equal(stepBetween(a, { ...b, j: 2 }), null);
  assert.equal(stepBetween(a, { ...b, issues: [{ type: 'check' }] }), null);
  assert.equal(stepBetween(a, { ...b, e: { ...b.e, beat: 3 } }), null);
});
test('display filter preserves evidence and orders changes', () => {
  const map = { rows: [row(0, 60, 20), row(1, 62, -30), row(2, 64, 0)] };
  const view = policy(map, { limit: 1, mode: 'interval', tol: 20 });
  assert.deepEqual(
    view.rows.map((x) => x.issues.length),
    [0, 1, 0],
  );
  assert.equal(view.rows[2].raw.length, 1);
  assert.equal(map.rows[1].issues.length, 0);
  assert.equal(policy(map, { limit: 0, mode: 'interval', tol: 51 }).rows[1].issues.length, 0);
});
test('baseline and ridge use same complete windows, frames intact', () => {
  const f = trajectory(hold(6200, 81)),
    e = [{ start: 0, end: 0.8, coverage: 1 }];
  assert.deepEqual(priorStats(f, e), { n: 21, used: 1, base: 0, ridge: 0 });
  f[40].c = undefined;
  const copy = structuredClone(f);
  assert.equal(priorStats(f, e).n, 10);
  assert.deepEqual(f, copy);
});
