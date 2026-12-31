// Tutti Bach pilot. Ridge weights frozen before evaluation, input 50 Hz. Never replace measured frames.
export const bachWeights = [
  0.1922306755104984, -0.163772803643527, -0.4866567318349265, -0.08362577841878183,
  0.08362577841884329, -0.7475500271186893, -0.01667528166825184, 0.14685175587328222,
];
export function priorStats(frames, events) {
  let n = 0,
    base = 0,
    ridge = 0,
    used = 0;
  for (const e of events) {
    if (e.recovered || e.coverage < 0.72) continue;
    const n0 = n;
    for (let a = Math.round(100 * e.start) + 10; a + 20 <= Math.round(100 * e.end) - 10; a += 2) {
      const w = Array.from({ length: 11 }, (_, i) => frames[a + 2 * i]?.c);
      if (!w.every(Number.isFinite)) continue;
      const ref = (w[3] + w[7]) / 2;
      const y = w[5] - ref;
      const pred = [0, 1, 2, 3, 7, 8, 9, 10].reduce(
        (s, j, k) => s + (w[j] - ref) * bachWeights[k],
        0,
      );
      n++;
      base += Math.abs(y);
      ridge += Math.abs(y - pred);
    }
    if (n > n0) used++;
  }
  return { n, used, base: n ? base / n : null, ridge: n ? ridge / n : null };
}
export function stepBetween(a, b) {
  if (
    !a?.e ||
    !b?.e ||
    a.j == null ||
    b.j !== a.j + 1 ||
    b.e.i !== a.e.i + 1 ||
    [a, b].some(
      (x) =>
        x.issues.some((u) => u.type === 'check' || u.type === 'wrong') ||
        !Number.isFinite(x.diff),
    ) ||
    Math.abs(b.e.beat - a.e.beat - a.e.len) > 1e-5 ||
    a.e.hold
  )
    return null;
  const target = (b.e.midi - a.e.midi) * 100,
    actual = target + b.diff - a.diff;
  const error = target ? (actual - target) * Math.sign(target) : actual;
  return { from: a.e.spell, to: b.e.spell, target, actual, error };
}
export const signed = (x) => (Math.round(x) > 0 ? '+' : '') + Math.round(x);
export function describeStep(s) {
  if (s.target && Math.abs(s.error) < 0.5)
    return (
      s.from +
      ' → ' +
      s.to +
      '　' +
      Math.abs(s.actual).toFixed(1) +
      ' ¢，接近目标 ' +
      Math.abs(s.target) +
      ' ¢'
    );
  return (
    s.from +
    ' → ' +
    s.to +
    '　' +
    Math.abs(s.actual).toFixed(1) +
    ' ¢ / 目标 ' +
    Math.abs(s.target) +
    ' ¢　' +
    (!s.target
      ? '同音变化 ' + signed(s.error)
      : Math.abs(s.error) < 0.5
        ? '接近目标'
        : (s.error > 0 ? '宽 ' : '窄 ') + Math.abs(s.error).toFixed(1)) +
    ' ¢'
  );
}
export function policy(map, p) {
  const rows = map.rows.map((r, i) => ({
    ...r,
    step: stepBetween(map.rows[i - 1], r),
    issues: r.issues.map((x) => ({ ...x })),
  }));
  for (const r of rows) {
    const out = [];
    for (const x of r.issues) {
      if (x.type === 'pitch') {
        if (p.mode !== 'interval')
          out.push({ ...x, type: r.diff > 0 ? 'high' : 'low', weight: Math.abs(r.diff) });
      } else if (x.type === 'time') {
        if (p.rhythm) out.push({ ...x, weight: 10 });
      } else out.push({ ...x, weight: x.type === 'check' ? 0 : 150 });
    }
    if (p.mode !== 'note' && r.step && Math.abs(r.step.error) >= p.tol) {
      const s = r.step;
      out.push({
        type: 'interval',
        weight: Math.abs(s.error),
        short: (s.target ? (s.error > 0 ? '宽' : '窄') : '差') + Math.round(Math.abs(s.error)),
        detail: describeStep(s),
      });
    }
    r.raw = out;
    r.issues = out.slice();
  }
  if (p.limit) {
    const ranking = new Map();
    for (const r of rows)
      for (const a of r.raw) {
        const k = r.extra ? r.at : r.e.i;
        ranking.set(k, Math.max(ranking.get(k) ?? -1, a.weight));
      }
    const kept = new Set(
      [...ranking]
        .sort((a, b) => b[1] - a[1])
        .slice(0, p.limit)
        .map((x) => x[0]),
    );
    for (const r of rows) if (!kept.has(r.extra ? r.at : r.e.i)) r.issues = [];
  }
  return { ...map, rows };
}
