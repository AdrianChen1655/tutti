const defaults = {
  role: 'teach',
  teach: { tol: 20, mode: 'both', limit: 3, rhythm: true },
  self: { tol: 15, mode: 'both', limit: 0, rhythm: false },
};
const settingsBank = new Map(),
  studentKey = (t) => t.code.split('-')[0];
const currentSettings = () => now()?.settings || defaults;
function nextAnon() {
  for (let i = 1; i < 100; i++) {
    const code = '独奏' + String(i).padStart(2, '0');
    if (!batch.some((t) => studentKey(t) === code)) return code + '-A';
  }
}
function refreshMap(t) {
  t.p = t.settings[t.settings.role];
  t.tol = t.p.tol;
  t.map = policy(classify(t, staff, alignScore), t.p);
}
function attach(t) {
  const key = studentKey(t);
  if (!settingsBank.has(key)) settingsBank.set(key, structuredClone(defaults));
  t.settings = settingsBank.get(key);
  refreshMap(t);
}
function syncSettings() {
  const s = currentSettings(),
    p = s[s.role];
  $('scope').textContent = now() ? studentKey(now()) + ' · 两遍共用反馈设置' : '新录音的反馈设置';
  for (const id of ['self', 'teach']) {
    $(id).classList.toggle('active', s.role === id);
    $(id).setAttribute('aria-pressed', s.role === id);
  }
  $('tol').value = p.tol;
  $('limit').value = p.limit;
  $('rhythm').checked = p.rhythm;
  $('dimension').value = p.mode;
  $('spread').hidden = !batch.length || !!batch[0]?.demo;
  for (const id of ['self', 'teach', 'tol', 'limit', 'rhythm', 'dimension', 'spread'])
    $(id).disabled = busy;
  $('policyNote').textContent =
    '两套要求独立保存至本轮结束。容差 1–60 音分，可随时改。重点模式按疑点幅度排序，灰色待核只供回听。';
}
function applyChoice(role, spread = false) {
  const s = currentSettings();
  if (role) s.role = role;
  else {
    if (!$('tol').checkValidity() || !tol()) {
      $('tol').value = s[s.role].tol;
      $('policyNote').textContent = '请输入 1 至 60 的整数。已保留原容差。';
      return;
    }
    s[s.role] = {
      tol: tol(),
      mode: $('dimension').value,
      limit: +$('limit').value,
      rhythm: $('rhythm').checked,
    };
  }
  if (spread) {
    if (!confirm('把当前模式和这一套要求应用至本轮所有编号及后续导入？另一套要求会保留。'))
      return;
    for (const o of [defaults, ...settingsBank.values()]) {
      o.role = s.role;
      o[o.role] = { ...s[s.role] };
    }
  }
  for (const t of batch) if (spread || t.settings === s) refreshMap(t);
  if (batch.some((t) => t.open)) change();
  syncSettings();
  if (now()?.open) {
    detail();
    draw();
  }
}
for (const k of ['self', 'teach']) $(k).onclick = () => applyChoice(k);
for (const k of ['tol', 'dimension', 'limit', 'rhythm']) $(k).onchange = () => applyChoice();
$('spread').onclick = () => applyChoice(null, true);
const tone = (x) => (x > 0 ? 'high' : 'low');
function renderSteps(t, r) {
  compareNotes(t);
  const d = $('distances');
  $('stepRead').textContent = r?.step ? describeStep(r.step) : '';
  const steps = t.map.rows.filter((x) => x.step);
  if (!steps.length) {
    d.replaceChildren();
    return;
  }
  const pair = pairFor(t),
    other = pair?.open ? pair : null;
  let h =
    '<div class="top"><b>相邻音程</b><small>单位为音分 · 点音名听两音</small></div><table><thead><tr><th>音程</th><th>目标</th><th>本遍</th><th>宽窄差</th>' +
    (other ? '<th>' + esc(other.code) + '</th>' : '') +
    '</tr></thead><tbody>';
  for (const row of steps) {
    const s = row.step,
      i = row.e.i,
      peer = other && at(other, i).find((q) => q.step);
    h +=
      '<tr class="' +
      (i === t.focus ? 'here' : '') +
      '"><td><button data-step="' +
      i +
      '">' +
      esc(s.from + ' → ' + s.to) +
      '</button></td><td>' +
      Math.abs(s.target) +
      '</td><td>' +
      Math.abs(s.actual).toFixed(1) +
      '</td><td class="' +
      (Math.abs(s.error) >= t.tol ? 'interval' : '') +
      '">' +
      (s.target
        ? (s.error > 0 ? '宽 ' : s.error < 0 ? '窄 ' : '') + Math.abs(s.error).toFixed(1)
        : signed(s.error)) +
      '</td>' +
      (other
        ? '<td>' +
          (peer
            ? '<button data-peer="' +
              i +
              '">' +
              Math.abs(peer.step.actual).toFixed(1) +
              ' ▶</button>'
            : '—') +
          '</td>'
        : '') +
      '</tr>';
  }
  d.innerHTML =
    h +
    '</tbody></table><small>按谱面十二平均律比较，宽窄差与上、下行方向无关。同音按有符号变化显示。' +
    (pair && !other ? '揭示另一遍后可对照。' : '') +
    '</small>';
  d.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const u = b.hasAttribute('data-peer') ? other : t,
      i = +(b.dataset.step ?? b.dataset.peer);
    const x = at(u, i).find((q) => q.step);
    if (!x) return;
    if (u === t) choose(i);
    listen(u, Math.max(0, u.events[x.j - 1].start - 0.05), u.events[x.j].end + 0.06);
  };
}
function metrics(t) {
  if (!t?.frames || !$('modelOn').checked) return null;
  return (t.evalStats ??= priorStats(t.frames, t.events));
}
function csvModel(t, i) {
  const m = i ? null : metrics(t);
  return m ? [m.n, m.base?.toFixed(4) ?? '', m.ridge?.toFixed(4) ?? ''] : ['', '', ''];
}
function priorPanel(t) {
  const s = metrics(t);
  if (!s) return '';
  if (!s.n) return '<small>恢复段不参加补点实验。当前没有其他满足条件的完整窗口。</small>';
  return (
    '<div class="metric"><b>巴赫补点实验</b><span>线性插值 <strong>' +
    s.base.toFixed(3) +
    '</strong> ¢</span><span>模型 <strong>' +
    s.ridge.toFixed(3) +
    '</strong> ¢</span><span>' +
    s.n +
    ' 个窗口</span></div><small>同一段录音的遮挡补点误差，越低越好。仅供研究，不计入提示。</small>'
  );
}
function renderPrior(t) {
  $('prior').innerHTML = priorPanel(t);
}
$('modelOn').onchange = () => {
  if (now()?.open) {
    renderPrior(now());
    change();
  }
  if (selectedLab) $('labModel').innerHTML = priorPanel(selectedLab);
};
