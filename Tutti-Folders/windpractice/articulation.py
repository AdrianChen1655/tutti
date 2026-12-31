"""Acoustic observations for a monophonic instrument. Never infer tongue or intent."""

import numpy as np
from scipy.ndimage import uniform_filter1d

from .rhythm import first_run


def envelope(y, sr, hop=0.0025):
    stride = round(sr * hop)
    env = np.sqrt(
        np.maximum(
            0, uniform_filter1d(np.square(y, dtype=np.float64), round(0.015 * sr))
        )
    )[::stride]
    return env, stride / sr


def boundary(env, h, l, r):
    # Find a trough between the end of one pitch and the beginning of the next.
    a, b = l
    c, d = r
    if not (0 <= a < b <= c + 0.001 and c < d) or min(b - a, d - c) < 0.045:
        return {}

    def idx(t):
        return int(round(t / h))

    pre = env[idx(max(a, b - 0.16)) : idx(b - 0.01)]
    post = env[idx(c + 0.01) : idx(min(d, c + 0.22))]
    if min(len(pre), len(post)) < 5:
        return {}
    rp = np.percentile(pre, 85)
    rn = np.percentile(post, 85)
    if min(rp, rn) < 1e-7:
        return {}
    left = idx(max((a + b) / 2, b - 0.078))
    right = idx(min((c + d) / 2, c + 0.048))
    if right - left < 4:
        return {}
    valley = left + int(np.argmin(env[left:right]))
    floor = env[valley]
    depth = max(0.0, 20 * np.log10(min(rp, rn) / max(floor, 1e-9)))
    out = dict(dip=round(depth, 1), gap=None, fall=None, rise80=None, on=None, off=None)
    # A smooth transition has no independently identifiable release / attack.
    if depth < 12:
        return out
    nxt = env[valley : idx(min(c + 0.22, d))]
    prev = env[idx(max(a, b - 0.18)) : valley + 1][::-1]

    def cross(y, t):
        return first_run(y >= t, max(2, round(0.010 / h)))

    lo, high = cross(nxt, 0.20 * rn), cross(nxt, 0.80 * rn)
    tail, body = cross(prev, 0.20 * rp), cross(prev, 0.80 * rp)
    if lo is not None and high is not None and floor < 0.2 * rn:
        out.update(on=round((valley + lo) * h, 4), rise80=round((high - lo) * h * 1000))
    if tail is not None and body is not None and floor < 0.2 * rp:
        out.update(
            off=round((valley - tail) * h, 4), fall=round((body - tail) * h * 1000)
        )
    if out["on"] is not None and out["off"] is not None:
        out["gap"] = round(1000 * (out["on"] - out["off"]))
    return out


def onset_features(y, sr, env, hop, fast, step, span):
    a, b = span
    start = round(a / hop)
    u = env[start : round(min(a + 0.18, b) / hop)]
    if len(u) < 16 or max(u) < 1e-6:
        return {}
    ref = np.percentile(u, 85)
    first = slice(round(a / step), round(min(b, a + 0.045) / step))
    per = float(np.mean(fast[first, 1]))

    def spectrum(t):
        v = y[round(t * sr) : round(t * sr) + round(0.032 * sr)]
        m = np.abs(np.fft.rfft(v * np.hanning(len(v)), 2048))[:300]
        return m / (np.linalg.norm(m) + 1e-10)

    early = spectrum(a)
    middle = spectrum(min(a + 0.092, (a + b) / 2 - 0.016))
    return dict(
        period=round(per, 3),
        flux=round(float(np.linalg.norm(early - middle)), 3),
        head=round(float(20 * np.log10(max(1e-6, np.mean(u[:8]) / ref))), 2),
        body=round(float(20 * np.log10(max(1e-7, ref))), 2),
    )


def three_point(t0, t1, t2, left, right):
    if min(left, right, t1 - t0, t2 - t1) <= 0:
        raise ValueError("non increasing anchors")
    return 1000 * (t1 - t0 - (t2 - t0) * left / (left + right))


def trends(bars):
    """Contiguous windows of three bars. No interpolation across unobserved spans."""
    index = {g["b"]: g for g in bars}
    for b, g in index.items():
        g.update(drift=None, pace=None)
        if b - 1 not in index or b + 1 not in index:
            continue
        prev, nxt = index[b - 1], index[b + 1]
        if not (prev["end"] == g["start"] and g["end"] == nxt["start"]):
            continue
        seq = [x["bpm"] for x in (prev, g, nxt)]
        g["pace"] = seq
        if all(x.get("safe", False) for x in (prev, g, nxt)):
            g["drift"] = round(100 * (seq[-1] / seq[0] - 1), 1)
