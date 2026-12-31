"""Local subdivision and attack evidence for aligned monophonic performances.

A boundary is a measured event, never an external clock. No target participates
in predicting its own onset. Run separately on each annotated metric span.
"""

import math
from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class Placement:
    grid: float
    nearby: float
    grid_ms: float
    nearby_ms: float
    quarter: float

    def support_ms(self):
        """Smallest same-direction offset. Not an error probability."""
        if self.grid_ms * self.nearby_ms <= 0:
            return 0.0
        return math.copysign(min(abs(self.grid_ms), abs(self.nearby_ms)), self.grid_ms)


def placement(beats, times, index):
    """Use both boundaries and the adjacent pair as two timing references."""
    b, t = (np.asarray(x, dtype=float) for x in (beats, times))
    if (
        b.ndim != 1
        or b.shape != t.shape
        or not np.isfinite(b).all()
        or not np.isfinite(t).all()
        or np.any(np.diff(b) <= 0)
        or np.any(np.diff(t) <= 0)
    ):
        raise ValueError("Expected matching, finite, strictly increasing coordinates")
    if not 0 < index < len(t) - 1:
        return None

    def predict(l, r):
        return t[l] + (b[index] - b[l]) * (t[r] - t[l]) / (b[r] - b[l])

    grid = predict(0, -1)
    near = predict(index - 1, index + 1)
    return Placement(
        grid,
        near,
        1000 * (t[index] - grid),
        1000 * (t[index] - near),
        (t[-1] - t[0]) / (b[-1] - b[0]),
    )


def compare_windows(long_window, short_window):
    """Signed ms supported by both clocks and both window sizes."""
    if long_window is None or short_window is None:
        return 0.0
    a, b = long_window.support_ms(), short_window.support_ms()
    if a * b <= 0:
        return 0.0
    return math.copysign(min(abs(a), abs(b)), a)


def first_run(mask, frames):
    if len(mask) < frames:
        return None
    valid = np.convolve(mask.astype(int), np.ones(frames, int), mode="valid")
    hits = np.flatnonzero(valid == frames)
    return int(hits[0]) if len(hits) else None


def attack_evidence(midi, confidence, rms, step, pitch, start, end, prev_end):
    """Centered short-window pitch track. Returns seconds or None.

    An RMS rise is only reported after a separate trough with enough dynamic
    range. It is a threshold crossing, not an estimate of breath or tongue time.
    """
    if (
        step <= 0
        or not 0 <= start < end
        or len(midi) != len(rms)
        or len(rms) != len(confidence)
    ):
        raise ValueError("Invalid track or interval")
    result = dict(rise=None, pitch_time=None, half=None)
    left = max(0, round((start - 0.115) / step), round((prev_end - 0.012) / step))
    right = min(len(rms), round(min(start + 0.22, end - 0.008) / step))
    center = round(start / step)
    n = max(2, round(0.025 / step))
    if right - max(left, center) < n:
        return result
    band = slice(left, right)
    level = rms[band]
    ref = np.percentile(rms[center:right], 85)
    if not ref > 1e-7:
        return result
    voiced = (
        (np.abs(midi[band] - pitch) <= 0.5)
        & (confidence[band] >= 0.8)
        & (level >= 0.035 * ref)
    )
    hit = first_run(voiced, n)
    if hit is None:
        return result
    result["pitch_time"] = (left + hit) * step
    if center - left < n or start - prev_end < 0.045:
        return result
    floor_index = int(np.argmin(level[: center - left]))
    floor = level[floor_index]
    if floor > 0.18 * ref or floor_index > hit:
        return result
    for key, threshold in [("rise", max(0.08 * ref, 2 * floor)), ("half", 0.5 * ref)]:
        loc = first_run(level[floor_index:] >= threshold, max(2, round(0.015 / step)))
        if loc is not None:
            result[key] = (left + floor_index + loc) * step
    return result
