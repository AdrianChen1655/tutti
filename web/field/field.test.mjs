import test from 'node:test';
import assert from 'node:assert/strict';
import { alignScore } from './align.mjs';
import { detect, cleanCode } from './core.mjs';
import { dsp } from '../intonation/pitch.js';
const score = Array.from({ length: 12 }, (_, i) => ({
  midi: 60 + i,
  i,
  beat: i,
  len: 1,
  tempo: 80,
}));
const takes = () =>
  score.map(({ midi: goal, i }) => ({
    goal,
    center: 0,
    coverage: 0.98,
    start: i * 0.7,
    end: i * 0.7 + 0.55,
  }));
const tags = (t) => alignScore(score, t, false).rows.map((r) => r.issues.map((x) => x.type));
test('uncertain neighbors do not support a wrong note', () => {
  const b = takes();
  b[5].coverage = 0.66;
  b[7].coverage = 0.67;
  b[6].goal++;
  assert.deepEqual(tags(b).slice(5, 8), [['check'], ['check'], ['check']]);
});
test('uncertain onset is never a time reference', () => {
  const b = takes();
  b[4].coverage = 0.65;
  b[4].start += 0.3;
  assert.deepEqual(tags(b).flat(), ['check']);
});
test('missing or invalid quality abstains', () => {
  for (const x of [undefined, null, NaN, Infinity, 0.65, 2]) {
    const b = takes();
    b[6].center = 30;
    b[6].coverage = x;
    assert.deepEqual(tags(b)[6], ['check']);
  }
  const b = takes();
  b[6].brass = true;
  b[6].center = 30;
  assert.deepEqual(tags(b)[6], ['check']);
});
test('unreliable insertion is not marked extra', () => {
  const b = takes();
  b.splice(4, 0, { ...b[3], goal: 76, coverage: 0.65 });
  assert.equal(tags(b).flat().includes('extra'), false);
});
test('numbered filenames only', () => {
  assert.equal(cleanCode('S02-A.m4a'), 'S02-A');
  assert.equal(cleanCode('s02_b.WAV'), 'S02-B');
  for (const n of ['a.wav', 'S02-A (1).wav', 'name-S12-A.mp3', 'S02-A.mp3.wav'])
    assert.equal(cleanCode(n), '');
});
test('trombone free mode keeps original pitch and cuts', () => {
  const x = Float32Array.from(
    { length: 96000 },
    (_, i) => Math.sin((i / 48000) * Math.PI * 2 * (i < 48000 ? 146.83 : 220)) * 0.2,
  );
  const a = dsp.notes(dsp.frames(x, 48000), [{ from: 0, to: Infinity }], 440);
  const b = detect(x, 48000, 'trombone', 440).map(({ brass, coverage, ...e }) => e);
  assert.ok(a.length >= 2);
  assert.deepEqual(a, b);
});
