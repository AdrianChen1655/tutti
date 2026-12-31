"""Match (start, end, MIDI) tuples by pitch and onset within a window in ms."""

import numpy as np
from scipy.optimize import linear_sum_assignment


def pair(a, b, window):
    if not a or not b:
        return {}
    t, _, p = np.array(a).T
    s, _, q = np.array(b).T
    dt = (s[None, :] - t[:, None]) * 1000
    valid = (p[:, None] == q[None, :]) & (abs(dt) <= window + 1e-8)
    # One disallowed match costs more than the sum of all allowed distances.
    penalty = (min(len(a), len(b)) + 1) * (window + 1)
    i, j = linear_sum_assignment(np.where(valid, abs(dt), penalty))
    return {int(u): (int(v), float(dt[u, v])) for u, v in zip(i, j) if valid[u, v]}
