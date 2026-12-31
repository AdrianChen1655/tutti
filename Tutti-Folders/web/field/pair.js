function compareNotes(t) {
  const other = pairFor(t),
    el = $('noteCompare');
  el.replaceChildren();
  if (!other?.open || !t.open) return;
  const [a, b] = [t, other].sort((x, y) => x.code.localeCompare(y.code));
  const validRow = (take, i) =>
    at(take, i).find(
      (r) => !r.extra && r.j != null && !r.raw.some((q) => ['check', 'wrong'].includes(q.type)),
    );
  let count = 0;
  const buttons = document.createElement('div');
  buttons.className = 'pairs';
  for (const e of staff.events) {
    const x = validRow(a, e.i),
      y = validRow(b, e.i);
    if (!x || !y) continue;
    const d = y.diff - x.diff;
    const q = document.createElement('button');
    q.className = 'diff' + (e.i === t.focus ? ' selected' : '');
    const val = document.createElement('strong');
    val.textContent = (d > 0 ? '+' : '') + d.toFixed(1);
    if (Math.abs(d) >= 0.5) val.className = tone(d);
    q.append(e.spell, val);
    q.title = '按 A、B 顺序试听第 ' + (e.i + 1) + ' 音';
    q.onclick = () => {
      choose(e.i);
      const u = a.events[x.j],
        v = b.events[y.j];
      listen(a, Math.max(0, u.start - 0.04), u.end + 0.04, () =>
        listen(b, Math.max(0, v.start - 0.04), v.end + 0.04),
      );
    };
    buttons.append(q);
    count++;
  }
  if (count) {
    const title = document.createElement('b'),
      desc = document.createElement('small');
    title.textContent = '同一谱音 · B 相对 A 的变化';
    desc.textContent =
      '单位为音分。点数字依次听 A、B。红色代表升高，蓝色代表降低。此处只比较两遍。';
    el.append(title, buttons, desc);
  }
}
