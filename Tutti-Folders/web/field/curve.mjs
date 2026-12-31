// 100 Hz violin lab only. Keep the estimator and scoring data immutable.
// A very short octave dip surrounded by a continuous stable pitch is ambiguous.
// Mark the affected samples as unavailable instead of inventing an upper octave.
export function reviewCurve(frames) {
  const ranges = [],
    view = frames.slice();
  const voiced = (f) => Number.isFinite(f?.c) && f.hz > 0 && Number.isFinite(f.q) && f.q >= 0.8;
  for (let i = 5; i + 5 < frames.length; i++) {
    if (!voiced(frames[i]) || !voiced(frames[i - 1])) continue;
    const base = frames[i - 1].c;
    if (Math.abs(base - frames[i].c - 1200) > 35) continue;
    let end = i;
    while (
      end < frames.length &&
      voiced(frames[end]) &&
      Math.abs(base - frames[end].c - 1200) <= 35
    )
      end++;
    if (end - i > 4 || end + 5 > frames.length) continue;
    const all = frames.slice(i - 5, end + 5);
    if (
      !all.every(
        (f, j) =>
          voiced(f) &&
          Number.isFinite(f.t) &&
          (!j || Math.abs(f.t - all[j - 1].t - 0.01) < 0.00001),
      )
    )
      continue;
    const sides = all
      .slice(0, 5)
      .concat(all.slice(-5))
      .map((f) => f.c);
    if (Math.max(...sides) - Math.min(...sides) > 30) continue;
    ranges.push({
      first: i,
      last: end - 1,
      from: frames[i].t,
      to: frames[end - 1].t,
      reason: 'short-octave-dip',
    });
    for (let k = i; k < end; k++) view[k] = { ...frames[k], hz: null, c: null };
    i = end - 1;
  }
  return { view, ranges };
}
