// Align a short take to a selected passage. Outside the passage costs nothing.
// Automatic mode also permits arbitrary leading and trailing score notes.
export function alignScore(score, take, auto = true, tolerance = 15) {
  const n = score.length,
    m = take.length,
    w = m + 1,
    N = (n + 1) * w;
  const quiet = (reason) => ({ rows: [], reason });
  if (!n || !m) return quiet('请先选有音符的小节并录入单声部练习。');
  if (auto && m < 4 && n > m) return quiet('录音较短，请手动指定小节范围。');
  if (N > 1500000) return quiet('请缩小小节范围。');
  const F = new Float64Array(N),
    R = new Float64Array(N),
    C = new Float64Array(N);
  const cents = (i, j) => 100 * (take[j].goal - score[i].midi) + take[j].center;
  for (let i = 0; i <= n; i++) {
    F[i * w] = auto ? 0 : i;
    R[i * w + m] = auto ? 0 : n - i;
  }
  for (let j = 0; j <= m; j++) {
    F[j] = j;
    R[n * w + j] = m - j;
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const k = i * w + j,
        d = Math.abs(cents(i, j));
      const c = (C[k] = d <= 50 ? d / 180 : Math.min(1.56, 0.65 + d / 280));
      F[k + w + 1] = Math.min(F[k] + c, F[k + 1] + 1, F[k + w] + 1);
    }
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const k = i * w + j;
      R[k] = Math.min(R[k + w + 1] + C[k], R[k + w] + 1, R[k + 1] + 1);
    }
  let i = n,
    j = m;
  if (auto) for (let a = 0; a < n; a++) if (F[a * w + m] < F[i * w + m]) i = a;
  const best = F[i * w + m],
    path = [];
  // Best complete competing path that reassigns or skips the recording event.
  function margin(ii, jj) {
    let alt = Infinity;
    for (let h = 0; h <= n; h++) {
      const k = h * w + jj;
      alt = Math.min(alt, F[k] + 1 + R[k + 1]);
      if (h < n && h !== ii) alt = Math.min(alt, F[k] + C[k] + R[k + w + 1]);
    }
    return alt - best;
  }
  while (j > 0 || (!auto && i > 0)) {
    const k = i * w + j;
    if (i && j && Math.abs(F[k] - F[k - w - 1] - C[k - w - 1]) < 1e-6) {
      i--;
      j--;
      path.push({ e: score[i], j, diff: cents(i, j), margin: margin(i, j), issues: [] });
    } else if (j && Math.abs(F[k] - F[k - 1] - 1) < 1e-6) {
      path.push({ extra: true, j: --j, issues: [] });
    } else if (i) {
      path.push({ e: score[--i], missing: true, issues: [] });
    } else throw Error('无法定位录音。');
  }
  path.reverse();
  const good = (r) => {
    const t = take[r?.j];
    return (
      !!t &&
      !t.recovered &&
      Number.isFinite(t.coverage) &&
      t.coverage >= 0.72 &&
      t.coverage <= 1.001 &&
      (!t.brass || (Number.isFinite(t.q) && t.q >= 0.85))
    );
  };
  const anchor = (r) => r && good(r) && r.margin >= 0.26 && Math.abs(r.diff) <= 60;
  const anchors = path.filter(anchor).length;
  const min = Math.max(m, path.filter((r) => r.e).length);
  if (anchors < Math.max(Math.min(3, min), Math.ceil(min * 0.52)))
    return quiet('有效对应音不足或有重复乐句。请选择实际演奏的小节，并检查声部和八度。');
  const mark = (r, type, short, detail) => r.issues.push({ type, short, detail });
  const med = (a) => {
    a.sort((x, y) => x - y);
    return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
  };
  const fmt = (x) => (Math.round(x) > 0 ? '+' : '') + Math.round(x);
  for (const [k, r] of path.entries()) {
    const prev = path[k - 1],
      next = path[k + 1],
      bounded = anchor(prev) && anchor(next) && (!r.extra || good(r));
    if (r.extra) {
      r.at = prev?.e?.i ?? next?.e?.i;
      r.before = !prev?.e;
      if (r.at == null) {
        r.at = path.slice(k).find((u) => u.e)?.e.i ?? path.findLast((u) => u.e)?.e.i;
        r.before = !!path.slice(k).find((u) => u.e);
      }
      mark(
        r,
        bounded ? 'extra' : 'check',
        bounded ? '多音？' : '多段？',
        bounded
          ? '两音之间有额外音段，可能是多拉、滑音或切分误差。'
          : '有未对应的音段，位置待核。',
      );
    } else if (r.missing) {
      r.left = path.slice(0, k).findLast((u) => u.j != null)?.j;
      r.right = path.slice(k + 1).find((u) => u.j != null)?.j;
      mark(
        r,
        bounded ? 'missing' : 'check',
        bounded ? '漏音？' : '待核',
        bounded
          ? '两侧音已对齐，中间未检出独立音段。请复听是否漏拉或连成一音。'
          : '未找到明确对应，可能是同音合并、片段边界或弱起音。',
      );
    } else if (r.margin < 0.26 || (Math.abs(r.diff) > 60 && !bounded) || !good(r)) {
      mark(r, 'check', '待核', '位置或音高证据不足，只提供候选回听。');
    } else if (Math.abs(r.diff) > 60) {
      mark(r, 'wrong', '错音？', '疑似错音，中心与谱面实音相差 ' + fmt(r.diff) + ' 音分。');
    } else if (Math.abs(r.diff) >= tolerance) {
      mark(
        r,
        'pitch',
        fmt(r.diff) + '¢',
        '相对谱面十二平均律偏' +
          (r.diff > 0 ? '高 ' : '低 ') +
          Math.round(Math.abs(r.diff)) +
          ' 音分。',
      );
    }
    if (
      anchor(r) &&
      anchor(next) &&
      !r.e.hold &&
      r.e.tempo === next.e.tempo &&
      Math.abs(next.e.beat - r.e.beat - r.e.len) < 1e-5
    ) {
      r.ioi = take[next.j].start - take[r.j].start;
      r.unit = r.ioi / r.e.len;
    }
  }
  for (const [k, r] of path.entries()) {
    if (!r.unit || r.issues.some((a) => a.type === 'check')) continue;
    const units = path
      .slice(Math.max(0, k - 5), k + 6)
      .filter((o) => o !== r && o.unit && o.e.tempo === r.e.tempo)
      .map((o) => o.unit);
    if (units.length < 3) continue;
    const u = med(units),
      dt = r.ioi - u * r.e.len;
    if (
      med(units.map((x) => Math.abs(x - u))) > 0.16 * u ||
      Math.abs(dt) < Math.max(0.09, 0.23 * u * r.e.len)
    )
      continue;
    mark(
      r,
      'time',
      dt > 0 ? '间隔长' : '间隔短',
      '从这个音到下一个起音，比附近速度推算的间隔' +
        (dt > 0 ? '长 ' : '短 ') +
        Math.round(Math.abs(dt) * 1000) +
        ' ms。',
    );
  }
  return { rows: path, anchors };
}
