const $ = (id) => document.getElementById(id),
  names = {
    ...Object.fromEntries(Object.entries(profiles).map(([k, p]) => [k, p.name])),
    trombone: '长号',
  };
const decisions = ['未标', '认可提示', '误报', '漏报', '对位有误', '无法判断', '已听无异'];
for (const [k, name] of Object.entries(names)) $('inst').add(new Option(name, k));
let staff,
  comments = new Map(),
  batch = [],
  index = -1,
  busy = false,
  custom = null,
  dirty = false,
  ctx,
  source,
  raf,
  serial = 0;
const now = () => batch[index],
  user = () => $('inst').value,
  hz = () => Number($('hz').value),
  tol = () => Number($('tol').value);
function configure() {
  const id = user(),
    use = $('task').value === 'xml';
  $('xml').hidden = !use;
  staff = null;
  try {
    if (!use || custom) {
      const doc = use ? custom : readParts(drill(id), 'D');
      if (doc.parts.length !== 1) throw Error('请导入只有一个声部的分谱。');
      const s = parseStaff(doc.parts[0].part, id);
      if (s.events.length > 32 || s.bars.length > 16)
        throw Error('请截取不超过 32 个起音且不超过 16 小节的单声部谱。');
      staff = s;
    }
    $('info').textContent = staff
      ? (use
          ? '自选分谱 · ' + staff.events.length + ' 音'
          : 'D E F♯ G ｜ A G F♯ E ｜ D（四拍）') +
        '　·　同组一次选多条，按 S01-A、S01-B 命名　·　每条 ≤ 30 秒'
      : '请选择单声部分谱。';
  } catch (e) {
    $('info').textContent = e.message;
  }
  draw();
}
function draw() {
  const t = now(),
    groups = new Map();
  comments.clear();
  if (t?.open) {
    for (const r of t.map.rows) {
      const i = r.extra ? r.at : r.e.i;
      if (!groups.has(i)) groups.set(i, []);
      groups.get(i).push(r);
    }
    for (const [i, v] of t.marks) if (v !== '未标') comments.set(i, v);
  }
  $('sheet').innerHTML = staff ? drawMusic(staff.bars, groups, 870, t?.open ? t.focus : -1) : '';
}
function stop() {
  serial++;
  cancelAnimationFrame(raf);
  if (source) {
    source.onended = null;
    try {
      source.stop();
    } catch {}
    source = null;
  }
  $('seek').value = 0;
}
const audio = () => (ctx ??= new AudioContext({ sampleRate: 48000 }));
async function listen(t, a = 0, b, after) {
  if (!t?.buf) return;
  stop();
  const token = serial;
  try {
    const ac = audio();
    await ac.resume();
    if (token !== serial) return;
    const snd = (source = ac.createBufferSource());
    snd.buffer = t.buf;
    snd.connect(ac.destination);
    const start = ac.currentTime,
      limit = Math.min(b ?? t.buf.duration, t.buf.duration);
    snd.onended = () => {
      if (token === serial) {
        stop();
        after?.();
      }
    };
    snd.start(0, a, Math.max(0.01, limit - a));
    function tick() {
      if (token !== serial) return;
      $('seek').value = (100 * (a + ac.currentTime - start)) / t.buf.duration;
      raf = requestAnimationFrame(tick);
    }
    tick();
  } catch {
    $('notice').textContent = '播放失败。请检查播放设备。';
  }
}
function pairFor(t) {
  return t && batch.find((u) => u !== t && u.code.slice(0, -1) === t.code.slice(0, -1));
}
$('pair').onclick = () => {
  const [a, b] = [now(), pairFor(now())].sort((a, b) => a.code.localeCompare(b.code));
  listen(a, 0, undefined, () => listen(b));
};
$('play').onclick = () => listen(now());
$('stop').onclick = stop;
$('seek').onchange = () =>
  listen(
    now(),
    Math.min(now().buf.duration - 0.05, (now().buf.duration * Number($('seek').value)) / 100),
  );
function controls() {
  const has = !!batch.length;
  for (const id of ['inst', 'hz', 'task', 'xml', 'scorefile']) $(id).disabled = busy || has;
  syncSettings();
  $('load').disabled = busy || !staff || !!batch[0]?.demo;
  $('demo').disabled = busy || has || !staff || $('task').value === 'xml';
  $('clear').disabled = busy || !has;
  $('csv').disabled = busy || !has || batch[0].demo || !batch.some((t) => t.open);
  $('prev').disabled = index <= 0;
  $('next').disabled = index >= batch.length - 1;
  $('pair').hidden = !pairFor(now());
  $('meta').textContent = batch.length + ' 条';
  $('totals').textContent = has
    ? new Set(batch.map((t) => t.code.split('-')[0])).size +
      ' 个编号　·　已复核 ' +
      batch.filter((t) => t.out !== '未复核').length +
      ' 条'
    : '按编号 A、B 排列';
  $('queue').replaceChildren(
    ...batch.map((t, i) => {
      const b = document.createElement('button');
      b.innerHTML =
        esc(t.code) +
        ' <span>' +
        (!t.open ? '待初听' : t.out === '未复核' ? '待复核' : '已复核') +
        '</span>';
      b.className = i === index ? 'active' : '';
      b.onclick = () => select(i);
      return b;
    }),
  );
}
function select(i) {
  stop();
  index = i;
  controls();
  const t = now();
  $('feedback').textContent = '';
  $('prompt').hidden = !!t;
  $('take').hidden = !t;
  $('inspect').hidden = !t?.open;
  if (t) {
    $('code').textContent = t.code + '　·　' + names[t.inst];
    $('status').textContent =
      t.buf.duration.toFixed(1) +
      ' 秒　/　' +
      (t.demo ? '示例，清空后可导入学生录音' : t.open ? '复核中' : '仅原声，初听后再揭示');
    $('show').hidden = t.open;
    $('first').value = t.first;
    $('spot').replaceChildren(
      new Option('未指定', ''),
      ...staff.events.map((e) => new Option(e.label + ' 小节 ' + e.ordinal + ' 音', e.i)),
    );
    $('spot').value = t.spot;
    $('first').disabled = $('spot').disabled = t.open;
    $('time').textContent = t.open ? '已锁定初听记录' : '可不填';
    $('notes').value = t.notes;
    $('outcome').value = t.out;
    if (t.open) detail();
  }
  draw();
}
function change() {
  if (now() && !now().demo) dirty = true;
}
$('first').onchange = (e) => {
  now().first = e.target.value;
  change();
};
$('spot').onchange = (e) => {
  now().spot = e.target.value;
  change();
};
$('outcome').onchange = (e) => {
  now().out = e.target.value;
  change();
  controls();
};
$('notes').oninput = (e) => {
  now().notes = e.target.value;
  change();
};
$('prev').onclick = () => select(index - 1);
$('next').onclick = () => select(index + 1);
$('done').onclick = () => {
  if (now().out === '未复核') return ($('feedback').textContent = '请选择本条结论。');
  const i = batch.findIndex((t, j) => j > index && t.out === '未复核'),
    j = batch.findIndex((t) => t.out === '未复核');
  if (j < 0)
    return ($('feedback').textContent = now().demo
      ? '示例已完成，请清空本轮。'
      : '本轮复核完成，请导出。');
  select(i < 0 ? j : i);
};
const at = (t, i) => t.map.rows.filter((r) => (r.extra ? r.at : r.e.i) === i);
const flags = (t) =>
  staff.events.filter((e) => at(t, e.i).some((r) => r.issues.length)).map((e) => e.i);
$('show').onclick = () => {
  const t = now();
  if (!t || t.open) return;
  t.open = true;
  t.focus = t.spot !== '' ? +t.spot : (flags(t)[0] ?? 0);
  change();
  select(index);
};
function detail() {
  const t = now(),
    i = t.focus,
    e = staff.events[i],
    list = at(t, i),
    r = list.find((r) => !r.extra),
    ev = t.events[r?.j];
  $('match').textContent =
    t.map.reason ||
    '对应 ' +
      t.map.rows.filter((r) => r.e && r.j != null).length +
      ' / ' +
      staff.events.length +
      ' 音　·　' +
      flags(t).length +
      ' 处提示（含待核）';
  $('jump').disabled = !flags(t).length;
  $('loc').textContent =
    '第 ' +
    e.label +
    ' 小节，第 ' +
    e.ordinal +
    ' 音　' +
    e.spell +
    (ev ? '　·　' + ev.start.toFixed(2) + ' s' : '');
  $('snippet').disabled = !ev;
  $('context').disabled = !r;
  $('extra').hidden = !list.some((r) => r.extra);
  const msgs = list.flatMap((r) =>
    r.raw.filter((x) => x.type !== 'interval').map((x) => x.detail),
  );
  if (list.some((r) => r.raw.length && !r.issues.length)) msgs.unshift('当前密度下未主动提示。');
  if (t.unresolved?.length) msgs.push('有连续滑动或大幅波动段，需听原声核对。');
  renderSteps(t, r);
  renderPrior(t);
  if (ev && !r.raw.some((x) => x.type === 'check')) {
    msgs.push('音高中心 ' + (r.diff > 0 ? '+' : '') + Math.round(r.diff) + ' 音分');
    msgs.push(
      ev.brass
        ? '起音相对目标 ' +
            Math.round(ev.first + r.diff - ev.center) +
            ' 音分' +
            (ev.drift == null ? '' : '，漂移 ' + Math.round(ev.drift) + ' 音分')
        : '中段起伏 ' +
            Math.round(ev.width) +
            ' 音分' +
            (ev.rate ? '，周期约 ' + ev.rate.toFixed(1) + ' Hz' : ''),
    );
  }
  if (!msgs.length && r?.step) msgs.push('音程读数见下方。');
  $('why').textContent = msgs.join('　') || '定位依据不足。请听整段，保留人工判断。';
  $('review').replaceChildren(
    ...decisions.map((s) => {
      const b = document.createElement('button');
      b.textContent = s;
      b.className = (t.marks.get(i) || '未标') === s ? 'active' : '';
      b.disabled = (s === '认可提示' || s === '误报') && !list.some((q) => q.raw.length);
      b.onclick = () => {
        if (s === '未标') t.marks.delete(i);
        else t.marks.set(i, s);
        t.history ??= new Map();
        if (s === '未标') t.history.delete(i);
        else t.history.set(i, JSON.stringify({ role: t.settings.role, ...t.p }));
        change();
        detail();
        draw();
      };
      return b;
    }),
  );
}
function choose(i) {
  if (!now()?.open) return;
  stop();
  now().focus = i;
  detail();
  draw();
}
function snippet(ctx = false, extra = false) {
  const t = now(),
    r = at(t, t.focus).find((r) => !!r.extra === extra);
  if (!r) return;
  const es = t.events,
    a = r.j ?? r.left ?? r.right,
    b = r.j ?? r.right ?? r.left;
  if (a == null) return;
  listen(
    t,
    Math.max(0, es[Math.max(0, a - (ctx ? 1 : 0))].start - 0.06),
    es[Math.min(es.length - 1, b + (ctx ? 1 : 0))].end + 0.085,
  );
}
$('snippet').onclick = () => snippet();
$('context').onclick = () => snippet(true);
$('extra').onclick = () => snippet(false, true);
$('jump').onclick = () => {
  const ids = flags(now());
  choose(ids.find((i) => i > now().focus) ?? ids[0]);
  snippet(true);
};
$('sheet').onclick = (e) => {
  const el = e.target.closest('[data-i]');
  if (el && now()?.open) {
    choose(+el.dataset.i);
    snippet();
  }
};
$('sheet').onkeydown = (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    $('sheet').onclick(e);
  }
};
$('copy').onclick = async () => {
  const t = now(),
    s = t.code + '　' + t.notes.trim();
  if (!t.notes.trim()) return ($('feedback').textContent = '请先写一句建议。');
  try {
    await navigator.clipboard.writeText(s);
    $('feedback').textContent = '已复制，请检查后自行发送。';
  } catch {
    $('notes').select();
    $('feedback').textContent = '请按 Ctrl+C 复制。';
  }
};

async function prepare(buf, code, demo = false) {
  if (buf.duration > 30.25 || buf.duration < 0.5) throw Error('需 0.5 至 30 秒音频');
  const x = new Float32Array(buf.length);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const y = buf.getChannelData(ch);
    for (let i = 0; i < x.length; i++) x[i] += y[i] / buf.numberOfChannels;
  }
  const inst = user();
  const t = {
    code,
    inst,
    hz: hz(),
    tol: tol(),
    buf,
    demo,
    open: false,
    focus: 0,
    marks: new Map(),
    first: '未记录',
    spot: '',
    notes: '',
    out: '未复核',
  };
  const result =
    inst === 'violin'
      ? analyzeString(x, buf.sampleRate, inst, t.hz)
      : { events: detect(x, buf.sampleRate, inst, t.hz) };
  t.events = result.events;
  if (result.frames) t.frames = result.frames;
  t.unresolved = result.unresolved || [];
  attach(t);
  return t;
}
const valid = () => staff && $('hz').checkValidity() && hz() >= 415 && hz() <= 466;
async function incoming(files) {
  if (busy || batch[0]?.demo || !files.length) return;
  if (!valid()) return ($('notice').textContent = '请先选择有效分谱和定音。');
  if (files.length + batch.length > 30)
    return ($('notice').textContent = '一轮最多 30 条，请分批。');
  const failures = [],
    prev = now();
  busy = true;
  controls();
  try {
    for (const [k, f] of files.entries()) {
      const code = cleanCode(f.name) || (files.length === 1 ? nextAnon() : '');
      $('notice').textContent = '在本机处理 ' + (k + 1) + ' / ' + files.length;
      await new Promise((r) => setTimeout(r, 18));
      try {
        if (!code) throw Error('请改为 S01-A、S01-B 等编号，保留扩展名');
        if (batch.some((t) => t.code === code)) throw Error('编号重复，未覆盖已导入的录音');
        if (f.size > 32 * 1024 * 1024) throw Error('超过 32 MB');
        const buf = await audio().decodeAudioData(await f.arrayBuffer());
        batch.push(await prepare(buf, code));
      } catch (e) {
        failures.push(
          (code || '第 ' + (k + 1) + ' 个文件') +
            ' · ' +
            (e.name === 'EncodingError' ? '解码失败，请转换为 WAV 或 MP3' : e.message),
        );
      }
    }
    batch.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    $('notice').textContent =
      '成功 ' +
      (files.length - failures.length) +
      ' 条，未导入 ' +
      failures.length +
      ' 条。' +
      (failures.length ? '\n' + failures.join('\n') : '');
  } finally {
    busy = false;
    select(prev ? batch.indexOf(prev) : batch.length ? 0 : -1);
  }
}
$('load').onclick = () => $('files').click();
$('files').onchange = (e) => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  incoming(files);
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  incoming([...e.dataTransfer.files]);
};
$('xml').onclick = () => $('scorefile').click();
$('scorefile').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = '';
  busy = true;
  controls();
  try {
    custom = await readScore(f);
    $('notice').textContent = '';
  } catch (e) {
    custom = null;
    $('notice').textContent = e.message;
  } finally {
    busy = false;
    configure();
    controls();
  }
};
for (const id of ['inst', 'task'])
  $(id).onchange = () => {
    configure();
    controls();
  };
$('clear').onclick = () => {
  if (dirty && !confirm('有尚未导出的记录，仍要清空吗？')) return;
  settingsBank.clear();
  resetLab();
  dirty = false;
  batch = [];
  custom = null;
  $('notice').textContent = '';
  $('first').value = '未记录';
  $('spot').replaceChildren();
  $('notes').value = '';
  $('task').value = 'basic';
  select(-1);
  configure();
  controls();
};
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
};
function makeSample(deviation) {
  const sr = 48000,
    b = audio().createBuffer(1, sr * 11, sr),
    x = b.getChannelData(0);
  for (const e of staff.events) {
    const pitch = e.written + (user() === 'bass' ? -12 : 0) + (e.i === 2 ? deviation / 100 : 0);
    const freq = hz() * 2 ** ((pitch - 69) / 12),
      dur = Math.floor((e.len * 0.85 - 0.14) * sr);
    for (let i = 0; i < dur; i++) {
      const v = (2 * Math.PI * freq * i) / sr;
      x[Math.floor((e.beat * 0.85 + 0.25) * sr) + i] =
        0.24 *
        Math.min(1, i / 800, (dur - i) / 800) *
        (Math.sin(v) + 0.4 * Math.sin(2 * v) + 0.12 * Math.sin(3 * v));
    }
  }
  return b;
}
$('demo').onclick = async () => {
  if (!valid()) return ($('notice').textContent = '请检查定音。');
  busy = true;
  controls();
  try {
    batch = [
      await prepare(makeSample(36), '示例-A', true),
      await prepare(makeSample(0), '示例-B', true),
    ];
    $('notice').textContent = '合成练习用于熟悉流程，不计入导出。';
  } finally {
    busy = false;
    select(batch.length ? 0 : -1);
  }
};
function table() {
  const rows = [
    [
      '版本',
      '编号',
      '乐器',
      'A4',
      '阈值',
      '分谱',
      '时长秒',
      '初听',
      '初听序号',
      '结论',
      '反馈',
      '定位',
      '谱序',
      '小节',
      '小节内序号',
      '记谱音',
      '录音起点秒',
      '中心偏差音分',
      '系统提示',
      '教师复核',
      '备注类型',
      '反馈配置',
      '维度',
      '最多提示处数',
      '显示起音间隔',
      '上一个音',
      '方向音程实测¢',
      '方向音程目标¢',
      '音程宽窄差¢',
      '完整候选',
      '补点窗口数',
      '插值MAE',
      '模型MAE',
      '人工复核时设置',
      '恢复区段数',
    ],
  ];
  for (const t of batch) {
    if (!t.open || t.demo) continue;
    staff.events.forEach((e, i) => {
      const group = at(t, i),
        r = group.find((v) => !v.extra),
        ev = t.events[r?.j];
      const show = ev && !r.raw.some((u) => u.type === 'check');
      rows.push([
        '0.4.1',
        t.code,
        names[t.inst],
        t.hz,
        t.tol,
        $('task').value,
        t.buf.duration.toFixed(2),
        t.first,
        t.spot === '' ? '' : +t.spot + 1,
        t.out,
        i ? '' : t.notes,
        t.map.reason || '有对应',
        i + 1,
        e.label,
        e.ordinal,
        e.spell,
        ev?.start.toFixed(3) ?? '',
        show ? Math.round(r.diff) : '',
        group.flatMap((q) => q.issues.map((x) => x.short)).join(' / ') ||
          (r ? '无提示' : '未定位'),
        t.marks.get(i) || '未标',
        i ? '' : '每条反馈仅写入首行',
        t.settings.role,
        t.p.mode,
        t.p.limit || '全部',
        t.p.rhythm ? '是' : '否',
        r?.step?.from ?? '',
        r?.step?.actual.toFixed(2) ?? '',
        r?.step?.target ?? '',
        r?.step?.error.toFixed(2) ?? '',
        group.flatMap((q) => q.raw.map((x) => x.short)).join(' / '),
        ...csvModel(t, i),
        t.history?.get(i) ?? '',
        t.unresolved?.length ?? 0,
      ]);
    });
  }
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v);
            if (typeof v === 'string' && /^\s*[=+@-]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
$('csv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([table()], { type: 'text/csv;charset=utf-8' }));
  a.download = 'Tutti-' + user() + '-' + Date.now() + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  dirty = false;
  $('notice').textContent =
    '已请求下载 ' +
    batch.filter((t) => t.open).length +
    ' 条，请核对文件。未揭示 ' +
    batch.filter((t) => !t.open).length +
    ' 条不导出。';
};
