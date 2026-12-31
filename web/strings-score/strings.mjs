import { engine } from './pitch.mjs';
export const profiles = {
  violin: {
    name: '小提琴',
    open: [55, 62, 69, 76],
    minHz: 177,
    maxHz: 2400,
    rate: 48000,
    windowSec: 0.035,
  },
  viola: {
    name: '中提琴',
    open: [48, 55, 62, 69],
    minHz: 118,
    maxHz: 1700,
    rate: 24000,
    windowSec: 0.042,
  },
  cello: {
    name: '大提琴',
    open: [36, 43, 50, 57],
    minHz: 58,
    maxHz: 1250,
    rate: 12000,
    windowSec: 0.052,
  },
  bass: {
    name: '低音提琴',
    open: [28, 33, 38, 43],
    minHz: 37,
    maxHz: 740,
    rate: 12000,
    windowSec: 0.08,
  },
};
export function analyzeString(x, sr, id, a4 = 440) {
  const p = profiles[id],
    { frames: track, median, midi } = engine(p);
  const frames = track(x, sr, 'hybrid', 0.01);
  for (const f of frames) {
    if (!f.hz || f.hz < p.minHz || f.hz > p.maxHz) f.hz = null;
    else f.c = midi(f.hz, a4) * 100;
  }
  return segmentStrings(frames, id);
}
export function segmentStrings(frames, id = 'violin') {
  const { median } = engine();
  const events = [],
    unresolved = [];
  const mid = (a) => median(a.map((f) => f.c));
  function summarize(a, recovered = false) {
    if (a.length < 15) return;
    const start = a[0].t,
      end = a.at(-1).t,
      span = end - start,
      coverage = (a.length * 0.01) / (span + 0.01);
    if (span < 0.15 || coverage < 0.64) return;
    const trim = Math.min(10, Math.floor(a.length * 0.18)),
      core = a.slice(trim, a.length - trim);
    const sorted = core.map((f) => f.c).sort((a, b) => a - b),
      q = (t) => sorted[Math.floor((sorted.length - 1) * t)];
    const width = q(0.95) - q(0.05);
    if (width > 150) {
      if (id === 'violin' && !recovered) recover(a);
      return;
    }
    const centerC = mid(core),
      goal = Math.round(centerC / 100);
    // Look for a consistent pitch oscillation after removing a slow linear trend.
    let rate = null;
    const dur = core.at(-1).t - core[0].t;
    if (dur >= 0.85 && width > 12 && coverage > 0.8) {
      const t0 = core.reduce((s, f) => s + f.t, 0) / core.length;
      const mean = core.reduce((s, f) => s + f.c, 0) / core.length;
      const slope =
        core.reduce((s, f) => s + (f.t - t0) * (f.c - mean), 0) /
        core.reduce((s, f) => s + (f.t - t0) ** 2, 0);
      const y = core.map((f) => f.c - mean - slope * (f.t - t0));
      const power = y.reduce((s, v) => s + v * v, 0);
      let best = 0.48;
      for (let i = 35; i <= 90; i++) {
        let u = 0,
          v = 0;
        core.forEach((f, j) => {
          let r = (f.t * Math.PI * i) / 5;
          u += y[j] * Math.sin(r);
          v += y[j] * Math.cos(r);
        });
        const share = (2 * (u * u + v * v)) / (power * core.length);
        if (share > best && (dur * i) / 10 >= 4) {
          rate = i / 10;
          best = share;
        }
      }
    }
    events.push({
      start,
      end,
      goal,
      center: centerC - goal * 100,
      width,
      rate,
      coverage,
      ...(recovered ? { recovered: true } : {}),
    });
  }
  // Fallback only for broad sections the old segmenter discarded entirely.
  // Seed a plateau with ~170 ms of low local spread; never classify a glide as a scored note.
  function recover(a) {
    const spans = [];
    let run = [];
    function flush() {
      if (run.length >= 18) {
        const c = mid(run),
          dev = run.map((f) => Math.abs(f.c - c)).sort((x, y) => x - y);
        if (dev[Math.floor(0.9 * run.length)] < 28) spans.push(run);
      }
      run = [];
    }
    for (let i = 8; i < a.length - 8; i++) {
      const f = a[i],
        w = a.slice(i - 8, i + 9),
        v = w.map((x) => x.c).sort((x, y) => x - y);
      const stable = w[16].t - w[0].t <= 0.19 && v[15] - v[1] <= 22 && f.q >= 0.8;
      if (!stable) {
        flush();
        continue;
      }
      if (run.length && (f.t - run.at(-1).t > 0.035 || Math.abs(f.c - run[0].c) > 45)) flush();
      run.push(f);
    }
    flush();
    const group = { start: a[0].t, end: a.at(-1).t, kind: 'wide', count: 0 };
    if (spans.length >= 2 && Math.max(...spans.map(mid)) - Math.min(...spans.map(mid)) >= 90) {
      for (const r of spans) summarize(r, true);
      group.count = spans.length;
    }
    unresolved.push(group);
  }
  function segment(a) {
    if (a.length < 15) return;
    // Compare plateaus on both sides for a sustained step, not just a single crossing.
    const candidates = [];
    for (let i = 15; i <= a.length - 15; i++) {
      const l = a.slice(Math.max(0, i - 21), i - 2),
        r = a.slice(i + 2, i + 21);
      const jump = Math.abs(mid(l) - mid(r));
      if (jump < 74) continue;
      const contrast = Math.abs(mid(a.slice(i - 4, i)) - mid(a.slice(i, i + 4)));
      if (contrast >= 32) candidates.push({ i, s: jump + 0.6 * contrast });
    }
    const cuts = [0, a.length];
    for (const c of candidates.sort((a, b) => b.s - a.s))
      if (cuts.every((j) => Math.abs(c.i - j) >= 15)) cuts.push(c.i);
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) summarize(a.slice(cuts[i - 1], cuts[i]));
  }
  let run = [];
  for (const f of frames) {
    if (!f.hz) continue;
    if (run.length && f.t - run.at(-1).t > 0.108) {
      segment(run);
      run = [];
    }
    run.push(f);
  }
  segment(run);
  return { frames, events, unresolved };
}
