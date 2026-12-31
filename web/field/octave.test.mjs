import test from 'node:test';
import assert from 'node:assert/strict';
import { guard } from '../octave.mjs';

test('two trackers agree on both sides of a brief octave dip', () => {
  const reference = Array.from({ length: 60 }, () => ({ c: 6900 }));
  const estimate = reference.slice();
  estimate[28] = { c: 5700 };
  const output = guard(estimate, reference);
  assert.equal(output[28].c, 6900);
  assert.equal(estimate[28].c, 5700);
});
test('keep a disagreement without enough support on the right', () => {
  const reference = Array.from({ length: 60 }, () => ({ c: 6900 }));
  const estimate = reference.map((r, i) => (i < 28 ? r : { c: 5700 }));
  assert.equal(guard(estimate, reference)[28].c, 5700);
});
