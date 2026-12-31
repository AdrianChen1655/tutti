"""Violin 0.8 ablations. Times in seconds. Inputs are cached observations.

vpred compares raw, pooled and corroborated candidates. path adds re-bowing
candidates using local pitch and energy. See tests/test_violin.py for a
minimal input. The exploratory tags are preserved for comparison with logs.
"""

from collections import defaultdict

import numpy as np


def nearest(v, t, d):
    return min(
        (x for x in v if abs(x - t) <= d), key=lambda x: abs(x - t), default=None
    )


def mono(rows, lim=0.5):
    keep = []
    for a, b, m, q in sorted(rows, key=lambda r: -r[3]):
        if q >= lim and all(
            min(b, d) - max(a, c) < 0.4 * min(b - a, d - c) for c, d, _, _ in keep
        ):
            keep.append((a, b, m, q))
    return sorted(keep)


def mix(X, Y, dist=0.08):
    return sorted(X + [x for x in Y if all(abs(x - y) > dist for y in X)])


def vpred(h, u, mod, dur=0.35, gap=0.12):
    def points(z):
        return [p["at"] for p in z["points"][1:] if p["at"] is not None]

    s = points(u)
    b = mod["bp"]
    m = mono(b)
    f = [x[0] for x in mod["flux"][1:]]
    ons = lambda rows: [e[0] for e in rows[1:]]
    p = dict(
        H=points(h),
        U=s,
        BP=ons(b),
        short=ons(mod["short"]),
        mono=ons(m),
        SF=f,
        union=mix(s, ons(b)),
        agree=[x for x in s if nearest(ons(b), x, 0.08) is not None],
    )
    extra = defaultdict(list)
    for a, z, pt in zip(u["events"], u["events"][1:], u["points"][1:]):
        t = z["start"]
        if (
            pt["at"] is not None
            or a["goal"] == z["goal"]
            or min(a["end"] - a["start"], z["end"] - t) < dur
            or t - a["end"] > gap
        ):
            continue
        if any(g["start"] - 0.25 <= t <= g["end"] + 0.25 for g in u["glides"]):
            continue
        if min(a["coverage"], z["coverage"]) < 0.75:
            continue
        bp = nearest(
            [j for j, k, l, q in b if l == z["goal"] and k - j >= 0.14], t, 0.08
        )
        sf1 = nearest(f, t, 0.06)
        extra["self"].append(t)
        if bp is not None:
            extra["withBP"].append(t)
        if sf1 is not None:
            extra["withSF"].append(t)
        if bp is not None or sf1 is not None:
            extra["either"].append(t)
        if bp is not None and sf1 is not None:
            extra["both"].append(t)
    for name in ["self", "withBP", "withSF", "either", "both"]:
        p[name] = mix(s, extra[name])
    for a, z, pt in zip(u["events"], u["events"][1:], u["points"][1:]):
        t = z["start"]
        l = a["end"]
        if (
            pt["at"] is not None
            or a["goal"] == z["goal"]
            or min(l - a["start"], z["end"] - t) < dur
            or t - l > gap
        ):
            continue
        if any(g["start"] - 0.25 <= t <= g["end"] + 0.25 for g in u["glides"]):
            continue
        if min(a["coverage"], z["coverage"]) < 0.75:
            continue
        # Require sustained estimates of both endpoints. Reject slow migration via intermediate tones.
        old = [
            e
            for j, e, m, q in b
            if m == a["goal"] and j < l - 0.10 and abs(e - l) <= 0.10
        ]
        new = [
            j
            for j, e, m, q in b
            if m == z["goal"] and e > t + 0.10 and abs(j - t) <= 0.10
        ]
        if not old or not new:
            continue
        if any(
            l - 0.12 < j < t + 0.12 and m not in (a["goal"], z["goal"]) and q >= 0.45
            for j, e, m, q in b
        ):
            continue
        extra["pair"].append(t)
        if nearest(f, t, 0.06) is not None:
            extra["pairSF"].append(t)
    for name in ["pair", "pairSF"]:
        p[name] = mix(s, extra[name])
    p["combo"] = mix(p["both"], extra["pair"])
    return p


def vmatch(refs, times):
    seen = set()
    for t in sorted(times):
        j = next(
            (j for j, (a, b) in enumerate(refs) if a <= t <= b and j not in seen), None
        )
        if j is not None:
            seen.add(j)
    return sorted(seen), len(times) - len(seen)


def path(u, frames, mod, base, deep=15, hold=0.35, window=0.08):
    fs = np.array(frames, float)
    ts, c, q, e = fs.T
    out = defaultdict(list)
    b = mod["bp"]
    s = [t for t, v in mod["flux"]]

    def samples(a, b):
        return slice(np.searchsorted(ts, a), np.searchsorted(ts, b))

    for x, y, j in zip(u["events"], u["events"][1:], u["points"][1:]):
        t = y["start"]
        l = x["end"]
        a = x["goal"]
        d = y["goal"]
        if (
            j["at"] is not None
            or a == d
            or min(l - x["start"], y["end"] - t) < hold
            or t - l > 0.30
        ):
            continue
        if any(g["start"] - 0.25 <= t <= g["end"] + 0.25 for g in u["glides"]):
            continue
        if min(x["coverage"], y["coverage"]) < 0.75:
            continue
        left = c[samples(l - 0.10, l + 0.005)]
        right = c[samples(t, t + 0.105)]
        if min(sum(abs(left - 100 * a) < 80), sum(abs(right - 100 * d) < 80)) < 5:
            continue
        mid = c[samples(l - 0.09, t + 0.09)]
        if np.sum((mid > min(a, d) * 100 + 90) & (mid < max(a, d) * 100 - 90)) >= 3:
            continue
        ok = any(m == d and abs(k - t) <= window and h - k >= 0.14 for k, h, m, v in b)
        peak = nearest(s, t, 0.06) is not None
        out["path"].append(t)
        if ok:
            out["pathBP"].append(t)
        if peak:
            out["pathSF"].append(t)
        if ok and peak:
            out["strict"].append(t)
    # Same stable pitch on both sides of a local valley. Test the energy and two external cues separately.
    for t in s:
        if t < 0.6 or t > ts[-1] - 0.45:
            continue
        if nearest(base["U"], t, 0.45) is not None:
            continue
        left = samples(t - 0.55, t - 0.33)
        right = samples(t + 0.15, t + 0.37)
        x = c[left]
        y = c[right]
        if np.isfinite(x).sum() < 14 or np.isfinite(y).sum() < 14:
            continue
        m = round(np.nanmedian(x) / 100)
        if min(np.sum(abs(x - 100 * m) < 80), np.sum(abs(y - 100 * m) < 80)) < 14:
            continue
        lo = samples(t - 0.28, t + 0.01)
        ratio = min(np.median(e[left]), np.median(e[right])) / max(1e-10, min(e[lo]))
        if ratio < 10 ** (deep / 20):
            continue
        out["sameSF"].append(t)
        if any(j == m and abs(a - t) <= window and h - a >= 0.18 for a, h, j, v in b):
            out["repeat"].append(t)
    for n in ["sameSF", "repeat"]:
        kept = []
        for t in out[n]:
            if nearest(kept, t, 0.45) is None:
                kept.append(t)
        out[n] = kept
    for n in ("path", "pathBP", "pathSF", "strict", "sameSF", "repeat"):
        out[n] = mix(base["U"], out[n])
    for n, m in [
        ("pairPlus", "pairSF"),
        ("bothPlus", "both"),
        ("pathPlus", "pathBP"),
        ("strictPlus", "strict"),
    ]:
        out[n] = mix(base[m] if m in base else out[m], out["repeat"])
    out["dual"] = mix(mix(base["pairSF"], base["both"]), out["sameSF"])
    out["safe"] = [
        t
        for t in out["dual"]
        if t in base["U"]
        or not any(
            abs(a["goal"] - b["goal"]) == 12 and abs(t - b["start"]) <= 0.12
            for a, b in zip(u["events"], u["events"][1:])
        )
    ]
    out["light"] = mix(out["pathSF"], out["sameSF"])
    out["pairLight"] = mix(base["pairSF"], out["sameSF"])
    return dict(out)
