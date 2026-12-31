// Pure DSP. Also serialized into the offline worker by the UI.
export function engine({ minHz = 44, maxHz = 1200, rate = 12000, windowSec = 0.072 } = {}) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const midi = (hz, a4 = 440) => 69 + 12 * Math.log2(hz / a4);
  const hz = (m, a4 = 440) => a4 * 2 ** ((m - 69) / 12);
  function median(xs) {
    if (!xs.length) return null;
    const a = [...xs].sort((a, b) => a - b),
      j = a.length >> 1;
    return (a[j] + a[(a.length - 1) >> 1]) / 2;
  }
  // FIR low-pass before integer decimation. Keep the original clock for timestamps.
  function reduce(x, sr) {
    const k = Math.max(1, Math.round(sr / rate));
    if (k === 1) return [x, sr];
    const n = 5 * k,
      taps = [],
      cut = 0.414 / k;
    for (let j = -n; j <= n; j++)
      taps.push(
        (j ? Math.sin(2 * Math.PI * cut * j) / (Math.PI * j) : 2 * cut) *
          (0.5 + 0.5 * Math.cos((Math.PI * j) / n)),
      );
    const y = new Float32Array(Math.floor(x.length / k));
    for (let i = 0; i < y.length; i++) {
      let v = 0,
        p = i * k - n;
      for (let j = 0; j < taps.length; j++, p++) if (p >= 0 && p < x.length) v += x[p] * taps[j];
      y[i] = v;
    }
    return [y, sr / k];
  }
  function estimate(y, sr, start, count, method = 'hybrid') {
    let sum = 0,
      energy = 0;
    for (let i = start; i < start + count; i++) {
      sum += y[i];
      energy += y[i] * y[i];
    }
    const mean = sum / count,
      rms = Math.sqrt(Math.max(0, energy / count - mean * mean));
    const empty = { rms, hz: null, q: 0 };
    if (rms < 0.00035) return empty;
    const lo = Math.max(2, Math.floor(sr / maxHz)),
      hi = Math.min(Math.ceil(sr / minHz), Math.floor(count * 0.45));
    if (hi <= lo + 2) return empty;
    const diff = new Float64Array(hi + 2),
      norm = new Float64Array(hi + 2),
      cmnd = new Float64Array(hi + 2);
    let acc = 0;
    for (let d = 1; d <= hi + 1; d++) {
      let v = 0,
        e = 0;
      const end = start + count - d;
      for (let i = start; i < end; i++) {
        const a = y[i] - mean,
          b = y[i + d] - mean;
        v += (a - b) * (a - b);
        e += a * a + b * b;
      }
      diff[d] = v / (count - d);
      norm[d] = v / (e + 1e-18);
      acc += diff[d];
      cmnd[d] = (diff[d] * d) / (acc + 1e-18);
    }
    let candidates = [],
      best = Infinity;
    const cost = method === 'yin' ? cmnd : norm;
    for (let d = lo; d <= hi; d++) {
      if (cost[d] <= cost[d - 1] && cost[d] < cost[d + 1]) {
        candidates.push(d);
        best = Math.min(best, cost[d]);
      }
    }
    let d = candidates.find((j) =>
      method === 'yin'
        ? cmnd[j] < 0.17
        : norm[j] <= best + 0.055 && (method === 'mpm' || cmnd[j] < 0.24),
    );
    if (!d) d = candidates.find((j) => cost[j] === best);
    if (!d || norm[d] > 0.21 || cmnd[d] > 0.32) return empty;
    function refine(j) {
      const a = diff[j - 1],
        b = diff[j],
        c = diff[j + 1];
      return j + clamp((0.5 * (a - c)) / (a + c - 2 * b || 1), -0.7, 0.7);
    }
    // A weak fundamental can make alternating periods look identical.
    // Compare the two candidates at fractional lags: integer rounding alone
    // may make twice the period look spuriously better, especially on brass.
    if (method === 'hybrid' && 2 * d <= hi && norm[d] > 0.008) {
      const first = refine(d);
      const p = candidates.find((j) => Math.abs(j - 2 * first) < 1.6);
      if (p && norm[p] < norm[d]) {
        function residual(lag) {
          const h = Math.floor(lag),
            t = lag - h;
          let sum = 0;
          for (let i = start; i < start + count - h - 1; i++) {
            const v = y[i] - (y[i + h] * (1 - t) + y[i + h + 1] * t);
            sum += v * v;
          }
          return sum / ((count - h - 1) * 2 * rms * rms);
        }
        const e1 = residual(first),
          e2 = residual(refine(p));
        if (e2 < e1 * 0.46 && e1 - e2 > 0.008) d = p;
      }
    }
    // A bright spectrum can put the first true minimum between samples.
    // Check plausible divisors with windowed-sinc fractional delay. Only
    // test when the long lag has a substantially shorter candidate.
    if (method === 'hybrid' && d >= 2 * lo - 1) {
      const base = refine(d);
      function fractionalCost(lag) {
        const ip = Math.floor(lag),
          fr = lag - ip;
        const taps = [];
        for (let k = -11; k <= 12; k++) {
          const u = k - fr;
          taps.push(
            (u ? Math.sin(Math.PI * u) / (Math.PI * u) : 1) *
              (0.5 + 0.5 * Math.cos((Math.PI * u) / 12)),
          );
        }
        let num = 0,
          den = 0;
        for (let i = start + Math.max(0, 11 - ip); i < start + count - ip - 12; i += 2) {
          let shifted = 0;
          for (let k = 0; k < 24; k++) shifted += taps[k] * y[i + ip + k - 11];
          const a = y[i] - mean,
            b = shifted - mean;
          num += (a - b) * (a - b);
          den += a * a + b * b;
        }
        return num / (den + 1e-18);
      }
      let limit;
      for (const j of candidates) {
        if (j > d * 0.51) break;
        const mult = Math.round(base / j),
          lag = base / mult;
        if (norm[j] > 0.55 || Math.abs(j - lag) > 0.65 || lag < sr / maxHz || lag > sr / 200)
          continue;
        limit ??= Math.min(0.035, fractionalCost(base) + 0.008);
        if (fractionalCost(lag) < limit) {
          d = j;
          break;
        }
      }
    }
    let lag = refine(d);
    if (method === 'hybrid' || method === 'baseline') {
      const periods = [lag];
      for (let k = 2; k <= 6 && k * lag < hi; k++) {
        const p = candidates.find(
          (j) => Math.abs(j - k * lag) < 1.6 && norm[j] < norm[d] + 0.035,
        );
        if (p) periods.push(refine(p) / k);
      }
      lag = median(periods);
    }
    return { rms, hz: sr / lag, q: 1 - norm[d] };
  }
  // Project onto the app's active reference fundamentals only. A strong line
  // that cannot be separated from the player's harmonics is inconclusive.
  function interference(y, sr, start, n, f, t, guard) {
    if (!guard || f.rms < 0.00035 || n < sr * 0.045) return false;
    const part = guard.plan.find((p) => !p.skip && p.from <= t && t < p.to);
    if (part?.goal == null) return false;
    const target = hz(part.goal, guard.a4);
    const width = (2.1 * sr) / n;
    const overlaps = (ref, base) =>
      Math.abs(ref - Math.max(1, Math.round(ref / base)) * base) < width;
    for (const tone of guard.tones) {
      if (tone.answer || t < tone.time || t >= tone.time + tone.len + 0.08) continue;
      const ref = hz(tone.m, guard.a4);
      if (ref >= 0.45 * sr || overlaps(ref, target)) continue;
      if (
        f.hz &&
        Math.abs(Math.log2(f.hz / target)) < 0.125 &&
        overlaps(ref, f.hz) &&
        Math.abs(Math.log2(ref / f.hz)) > 0.01
      )
        continue;
      // Hann-windowed Goertzel. For a pure sine at ref, the energy
      // fraction is ~1. This is a rejection heuristic, not a probability.
      const c = 2 * Math.cos((2 * Math.PI * ref) / sr),
        d = 2 * Math.cos((2 * Math.PI) / n);
      let u = 0,
        v = 0,
        w = 1,
        prev = d / 2;
      for (let i = 0; i < n; i++) {
        const z = y[start + i] * (1 - w) * 0.5 + c * u - v;
        v = u;
        u = z;
        const next = d * w - prev;
        prev = w;
        w = next;
      }
      if (8 * (u * u + v * v - c * u * v) > 0.035 * n * n * f.rms * f.rms) return true;
    }
    return false;
  }
  function frames(x, sr, method = 'hybrid', step = 0.012, guard = null) {
    const [y, r] = reduce(x, sr),
      n = Math.round(windowSec * r),
      hop = Math.round(step * r),
      result = [];
    for (let i = 0; i < y.length; i += hop) {
      const a = Math.max(0, i - (n >> 1)),
        b = Math.min(y.length, i + (n >> 1));
      const f = estimate(y, r, a, b - a, method);
      f.t = i / r;
      if (interference(y, r, a, b - a, f, f.t, guard)) {
        f.masked = true;
        f.hz = null;
      }
      result.push(f);
    }
    // Reject isolated estimates and low-level room residue.
    const peak = result.reduce((a, f) => Math.max(a, f.rms), 0);
    for (const f of result)
      if (f.rms < peak * 0.009) {
        f.hz = null;
        delete f.masked;
      }
    const values = result.map((f) => f.hz);
    result.forEach((f, i) => {
      if (!f.hz) return;
      const close = values
        .slice(Math.max(0, i - 2), i + 3)
        .filter((v) => v && Math.abs(Math.log2(v / f.hz)) < 0.06);
      f.hz = close.length >= 3 ? median(close) : null;
    });
    return result;
  }
  function summarize(fs, goal, a4, tol) {
    const ct = fs.map((f) => 100 * (midi(f.hz, a4) - goal)),
      n = fs.length;
    const start = fs[0].t,
      end = fs[n - 1].t;
    const trim = Math.min(Math.floor(n / 4), 8),
      stable = ct.slice(trim, n - trim);
    const center = median(stable),
      mean = stable.reduce((a, b) => a + b, 0) / stable.length;
    const sd = Math.sqrt(stable.reduce((s, c) => s + (c - mean) ** 2, 0) / stable.length);
    const width = Math.max(1, Math.min(6, Math.floor(n / 4)));
    let settle = null;
    for (let i = 0; i < n; i++) {
      if (Math.abs(ct[i]) > tol) continue;
      let j = i;
      while (
        j + 1 < n &&
        Math.abs(ct[j + 1]) <= tol &&
        fs[j + 1].t - fs[j].t < 0.025 &&
        fs[j].t - fs[i].t < 0.1
      )
        j++;
      if (fs[j].t - fs[i].t >= 0.1) {
        settle = fs[i].t - start;
        break;
      }
    }
    const drift =
      end - start < 0.32 ? null : median(stable.slice(-width)) - median(stable.slice(0, width));
    return {
      start,
      end,
      goal,
      center,
      sd,
      settle,
      drift,
      first: median(ct.slice(0, width)),
      last: median(ct.slice(-width)),
      q: median(fs.map((f) => f.q)),
    };
  }
  function notes(track, plan, a4 = 440, tol = 10) {
    let fs = [],
      events = [],
      part;
    function flush() {
      if (fs.length >= 6 && fs.at(-1).t - fs[0].t >= 0.065) {
        const goal = part?.goal ?? Math.round(midi(median(fs.map((f) => f.hz)), a4));
        const stats = summarize(fs, goal, a4, tol);
        events.push({ ...stats, role: part?.label || '', part: part?.from ?? 0 });
      }
      fs = [];
    }
    for (let i = 0; i < track.length; i++) {
      const f = track[i];
      const p = plan.find((p) => f.t >= p.from && f.t < p.to);
      if (p !== part) {
        flush();
        part = p;
      }
      if (f.masked) {
        flush();
        continue;
      }
      if (!f.hz || !p || p.skip) continue;
      const last = fs.at(-1);
      const quietGap =
        last &&
        f.t - last.t > 0.03 &&
        (Math.abs(12 * Math.log2(f.hz / last.hz)) > 0.4 ||
          track.slice(i - 2, i).some((s) => s.rms < Math.min(last.rms, f.rms) * 0.2));
      if (
        last &&
        (quietGap || f.t - last.t > 0.056 || Math.abs(12 * Math.log2(f.hz / last.hz)) > 0.68)
      )
        flush();
      // A legato semitone can pass through several intermediate pitches.
      // Split at the midpoint only if both sides form distinct plateaus.
      if (fs.length >= 10 && i + 10 < track.length) {
        const left = fs.slice(-10, -4),
          right = track.slice(i + 4, i + 10);
        if (right.every((x) => x.hz && x.t < part.to)) {
          const a = midi(median(left.map((x) => x.hz))),
            b = midi(median(right.map((x) => x.hz)));
          if (
            Math.abs(a - b) > 0.78 &&
            Math.abs(midi(f.hz) - a) >= Math.abs(a - b) / 2 &&
            [left, right].every(
              (side) => Math.abs(midi(side[0].hz) - midi(side.at(-1).hz)) < 0.25,
            )
          )
            flush();
        }
      }
      fs.push(f);
    }
    flush();
    return events;
  }
  return { hz, midi, median, estimate, reduce, frames, notes, interference };
}
export const dsp = engine();

// Group nearby detections for the review controls. Never bridge a valid frame.
export function maskedRanges(frames, plan, seconds) {
  const ranges = [];
  let range;
  for (const f of frames) {
    if (!f.masked) {
      range = null;
      continue;
    }
    const part = plan.find((p) => !p.skip && p.from <= f.t && f.t < p.to);
    if (!part) continue;
    if (!range || range.part !== part.from) {
      range = { part: part.from, start: Math.max(part.from, f.t - 0.006) };
      ranges.push(range);
    }
    range.end = Math.min(seconds, part.to, f.t + 0.006);
  }
  return ranges;
}
