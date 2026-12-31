let selectedLab = null;
function pitchLabel(cents) {
  const m = Math.round(cents / 100);
  return (
    ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][((m % 12) + 12) % 12] +
    (Math.floor(m / 12) - 1)
  );
}
function showLab(t, raw = false) {
  if (t !== selectedLab) stop();
  selectedLab = t;
  const review = reviewCurve(t.frames),
    frames = raw ? t.frames : review.view;
  const ranges = review.ranges;
  $('octaveNote').hidden = !ranges.length;
  $('octaveText').textContent =
    ranges
      .map((r) => (r.from + t.offset).toFixed(2) + '–' + (r.to + t.offset).toFixed(2) + ' 秒')
      .join('、') +
    (raw ? ' · 当前为原始估计，短暂的低八度待核。' : ' · 疑似八度误判，曲线留空。');
  $('rawCurve').textContent = raw ? '返回复核曲线' : '查看原始曲线';
  $('rawCurve').onclick = () => showLab(t, !raw);
  $('curveName').textContent = t.title + ' · A4 = ' + t.ref + ' Hz';
  $('labBody').hidden = false;
  $('labModel').innerHTML = priorPanel(t);
  const W = 920,
    H = 220,
    F = frames.filter((f) => Number.isFinite(f.c)),
    evs = t.events;
  const values = F.map((f) => f.c),
    lo = Math.floor((Math.min(...values) - 35) / 100) * 100,
    hi = Math.ceil((Math.max(...values) + 35) / 100) * 100;
  const sx = (x) => 53 + (x / t.buf.duration) * (W - 74),
    sy = (c) => 15 + ((hi - c) / (hi - lo)) * (H - 53);
  if (!F.length) {
    $('curve').textContent = '未提取到稳定音高。';
    $('plateaus').replaceChildren();
    $('shiftInfo').textContent = '';
    return;
  }
  let svg =
    '<svg viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="逐帧音高与稳定区段，横轴为秒">';
  for (let y = lo; y <= hi; y += 100 * Math.max(1, Math.ceil((hi - lo) / 600))) {
    svg +=
      lineSVG(49, sy(y), W - 18, sy(y), 1, '#d5dfd8') +
      txtSVG(24, sy(y) + 5, pitchLabel(y), '#35534e', 15);
  }
  for (const e of evs) {
    const x = sx(e.start),
      c = e.recovered ? '#ca8539' : '#1a7b69';
    svg +=
      '<rect x="' +
      x +
      '" y="10" width="' +
      (sx(e.end) - x) +
      '" height="177" fill="' +
      c +
      '" opacity=".10"/>';
  }
  if (!raw)
    for (const r of ranges) {
      const x = sx(r.from - 0.005);
      svg +=
        '<rect x="' +
        x +
        '" y="10" width="' +
        Math.max(2, sx(r.to + 0.005) - x) +
        '" height="177" fill="#8762be" opacity=".24"/>';
    }
  const pts = frames
    .map((f, i) =>
      Number.isFinite(f.c)
        ? (Number.isFinite(frames[i - 1]?.c) ? 'L' : 'M') +
          sx(f.t).toFixed(1) +
          ' ' +
          sy(f.c).toFixed(1)
        : '',
    )
    .join('');
  svg += '<path d="' + pts + '" fill="none" stroke="#146257" stroke-width="2"/>';
  for (let j = 0; j <= 5; j++) {
    const q = (t.buf.duration * j) / 5;
    svg += txtSVG(sx(q), 211, (t.offset + q).toFixed(1) + 's', '#426461', 14);
  }
  $('curve').innerHTML = '<div class="curveBox">' + svg + '</svg></div>';
  $('plateaus').replaceChildren(
    ...evs.map((e, i) => {
      const b = document.createElement('button'),
        c = e.goal * 100 + e.center;
      b.textContent =
        '▶ ' +
        (t.offset + e.start).toFixed(2) +
        's  ·  ' +
        pitchLabel(c) +
        '  ' +
        (t.ref * 2 ** ((c - 6900) / 1200)).toFixed(1) +
        ' Hz' +
        (e.recovered ? '　待听' : '');
      b.onclick = () => listen(t, Math.max(0, e.start - 0.05), e.end + 0.05);
      return b;
    }),
  );
  const spans = t.unresolved || [],
    msg = [];
  for (const s of spans) {
    const es = evs.filter((e) => e.recovered && e.start >= s.start && e.end <= s.end);
    if (es.length < 2) {
      msg.push('此处变化过大，无法可靠分段。');
      continue;
    }
    const dif = es
      .slice(1)
      .map((v, i) => signed((v.goal - es[i].goal) * 100 + v.center - es[i].center) + ' ¢');
    msg.push(
      '橙色区间恢复了 ' +
        es.length +
        ' 个稳定落点，相邻变化为 ' +
        dif.join('、') +
        '。连续滑动中的停留需复听，不自动判多音。',
    );
  }
  $('shiftInfo').textContent =
    msg.join(' ') || '绿色为常规分段。音名按最接近的半音标记，稳定区段不一定对应独立起音。';
}
function setLab(arr, k) {
  $('clips').replaceChildren(
    ...arr.map((t, i) => {
      const b = document.createElement('button');
      b.textContent = t.title;
      b.classList.toggle('active', i === k);
      b.onclick = () => setLab(arr, i);
      return b;
    }),
  );
  showLab(arr[k]);
}
$('curvePlay').onclick = () => listen(selectedLab);
$('curveStop').onclick = () => stop();
async function labLoad(fn) {
  if (!Number.isFinite(hz()) || hz() < 415 || hz() > 466) {
    $('labStatus').textContent = '请先核对上方定音。';
    return;
  }
  $('free').disabled = true;
  $('labStatus').textContent = '正在本机分析…';
  try {
    await new Promise((r) => setTimeout(r, 35));
    await fn();
    $('labStatus').textContent = '';
  } catch (e) {
    $('labStatus').textContent = '无法分析，请检查音频。' + e.message;
  } finally {
    $('free').disabled = false;
  }
}
$('free').onclick = () => $('freefile').click();
$('freefile').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  labLoad(async () => {
    if (file.size > 32 * 1024 * 1024) throw Error('文件应小于 32 MB。');
    const buf = await audio().decodeAudioData(await file.arrayBuffer());
    if (buf.duration > 30.25 || buf.duration < 0.5) throw Error('请选择 0.5–30 秒片段。');
    const data = new Float32Array(buf.length);
    for (let k = 0; k < buf.numberOfChannels; k++) {
      const samples = buf.getChannelData(k);
      for (let i = 0; i < samples.length; i++) data[i] += samples[i] / buf.numberOfChannels;
    }
    setLab(
      [
        {
          ...analyzeString(data, buf.sampleRate, 'violin', hz()),
          title: '本地独奏',
          buf,
          offset: 0,
          ref: hz(),
        },
      ],
      0,
    );
  });
};
function resetLab() {
  stop();
  selectedLab = null;
  $('rawCurve').onclick = null;
  $('labBody').hidden = true;
  for (const k of [
    'clips',
    'curve',
    'plateaus',
    'shiftInfo',
    'labModel',
    'curveName',
    'labStatus',
  ])
    $(k).replaceChildren();
}
$('resetLab').onclick = resetLab;
$('exportLab').onclick = () => {
  const t = selectedLab;
  if (!t) return;
  const review = reviewCurve(t.frames);
  const payload = {
    version: '0.4.1',
    reviewGaps: review.ranges,
    reviewTrack: review.view.map((f) => [f.t, f.hz ?? null, f.q]),
    a4: t.ref,
    clip: t.title,
    sourceOffsetSeconds: t.offset,
    duration: t.buf.duration,
    events: t.events,
    reviewOnly: t.unresolved,
    maskedPointError: metrics(t),
    track: t.frames.map((f) => [f.t, f.hz ?? null, f.q]),
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Tutti-Curve-' + Date.now() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
};
configure();
select(-1);
