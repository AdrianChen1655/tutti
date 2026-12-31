const esc = (x) =>
  String(x)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const palette = {
  high: '#be492c',
  low: '#205bb7',
  interval: '#7452aa',
  pitch: '#ac5b09',
  wrong: '#bc3f31',
  missing: '#b93435',
  extra: '#7d439d',
  time: '#2264a1',
  check: '#697379',
  manual: '#007969',
};
const lineSVG = (x, y, a, b, width = 1, color = '#243c36') =>
  '<path d="M' +
  x +
  ' ' +
  y +
  'L' +
  a +
  ' ' +
  b +
  '" stroke="' +
  color +
  '" stroke-width="' +
  width +
  '"/>';
const txtSVG = (x, y, str, color, size = 12) =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" fill="' +
  color +
  '" text-anchor="middle" font-size="' +
  size +
  '" font-weight="600">' +
  esc(str) +
  '</text>';
function symbol(k, x, y, color = '#1d332e', center = false) {
  const [path, advance] = symbols[k];
  return (
    '<path transform="translate(' +
    (x - (center ? advance * 0.022 : 0)) +
    ' ' +
    y +
    ') scale(.044 -.044)" fill="' +
    color +
    '" d="' +
    path +
    '"/>'
  );
}
const staffData = {
  G2: [0xe050, 32, 30],
  F4: [0xe062, 24, 18],
  C3: [0xe05c, 28, 24],
  C4: [0xe05c, 28, 22],
};
function marksFor(i, groups) {
  const rows = groups.get(i) || [];
  const tags = rows.flatMap((r) => r.issues);
  if (comments.has(i)) tags.push({ type: 'manual', short: '笔记' });
  return tags;
}
function drawMusic(bars, groups, maxWidth = 940, active = -1) {
  let systems = [],
    row = [],
    width = 0;
  for (const b of bars) {
    const same =
      row.length &&
      ['time', 'clef', 'fifths'].every((k) => row[0].clef === b.clef && row[0][k] === b[k]);
    const base = 81 + Math.abs(b.fifths) * 12;
    const need = 12 + b.items.reduce((s, u) => s + (u.rest ? 32 : 50) + (u.dots || 0) * 4, 0);
    if (row.length && (!same || width + need > maxWidth)) {
      systems.push(row);
      row = [];
      width = 0;
    }
    if (!row.length) width = base;
    row.push(b);
    width += need;
  }
  if (row.length) systems.push(row);
  return systems
    .map((row) => {
      const b = row[0],
        [clef, ref, bottom] = staffData[b.clef],
        sign = b.fifths;
      const step = 5.5;
      const slots = row.flatMap((m) => m.items);
      const heights = slots.filter((u) => !u.rest).map((u) => (u.line - bottom) * step);
      const top = Math.max(56, Math.max(44, ...heights) - 44 + 46);
      const H = top + Math.max(90, 88 - Math.min(0, ...heights));
      const yy = (l) => top + 44 - step * (l - bottom);
      const left = 81 + Math.abs(sign) * 12;
      const need =
        left + 12 * row.length + slots.reduce((s, u) => s + (u.rest ? 32 : 50) + u.dots * 4, 0);
      const W = Math.max(need, Math.min(maxWidth, need * 1.55));
      let html = '',
        x = left,
        stretch = (W - left - 12 * row.length) / (need - left - 12 * row.length);
      for (let l = 0; l < 5; l++) html += lineSVG(2, top + 11 * l, W - 2, top + 11 * l, 0.95);
      html += lineSVG(2, top, 2, top + 44) + symbol(clef, 9, yy(ref));
      const adj = { G2: 0, F4: -2, C3: -1, C4: 1 }[b.clef];
      const positions = sign > 0 ? [8, 5, 9, 6, 3, 7, 4] : [4, 7, 3, 6, 2, 5, 1];
      for (let k = 0; k < Math.abs(sign); k++) {
        let pos = positions[k] + adj;
        if (b.clef === 'C4' && sign > 0 && pos > 8) pos -= 7;
        html += symbol(sign > 0 ? 0xe262 : 0xe260, 43 + 12 * k, yy(bottom + pos));
      }
      b.time
        .split('/')
        .forEach((v, j) =>
          [...v].forEach(
            (d, k) =>
              (html += symbol(
                0xe080 + Number(d),
                left - 19 + (k - (v.length - 1) / 2) * 14,
                top + 11 + 22 * j,
                undefined,
                true,
              )),
          ),
        );
      for (const bar of row) {
        html += txtSVG(x + 7, top - 15, bar.label, '#70847b', 11);
        x += 6;
        for (const u of bar.items) {
          const w = ((u.rest ? 32 : 50) + 4 * u.dots) * stretch,
            cx = x + w / 2;
          const y = u.rest ? top + (u.type === 0 ? 11 : 22) : yy(u.line);
          let g = '';
          if (u.rest) g += symbol(0xe4e3 + u.type, cx, y, undefined, true);
          else {
            const tags = u.cont ? [] : marksFor(u.i, groups);
            const event = staff.events[u.i],
              t = tags[0],
              color = t ? palette[t.type] : groups.has(u.i) ? '#123d35' : '#73827d';
            const pos = u.line - bottom,
              up = pos < 4,
              dy = up ? -1 : 1;
            const end = y + dy * (u.type >= 5 ? 45 : 36);
            g +=
              '<rect class="hit" x="' +
              (x + 0.6) +
              '" width="' +
              (w - 1.2) +
              '" y="3" height="' +
              (H - 6) +
              '" rx="8" fill="' +
              (u.i === active ? '#e0efe4' : 'transparent') +
              '" fill-opacity=".7"/>';
            for (let p = -2; p >= pos; p -= 2)
              g += lineSVG(cx - 11, yy(bottom + p), cx + 11, yy(bottom + p));
            for (let p = 10; p <= pos; p += 2)
              g += lineSVG(cx - 11, yy(bottom + p), cx + 11, yy(bottom + p));
            if (u.alter != null)
              g += symbol(
                [0xe264, 0xe260, 0xe261, 0xe262, 0xe263][u.alter + 2],
                cx - 16,
                y,
                color,
                true,
              );
            const head = 0xe0a2 + Math.min(2, u.type);
            g += symbol(head, cx, y, color, true);
            if (u.type > 0) {
              const sx = cx - dy * (symbols[head][1] * 0.022 - 0.65);
              g += lineSVG(sx, y + dy * 1.8, sx, end, 1.35, color);
              if (u.type >= 3)
                g += symbol(0xe240 + 2 * (u.type - 3) + (up ? 0 : 1), sx - 0.7, end, color);
            }
            if (u.tuplet) g += txtSVG(cx, up ? end - 4 : y - 13, u.tuplet, '#3a4841', 10);
            if (u.start || u.cont) {
              const a = u.cont ? x : cx + 4,
                z = u.cont ? cx - 4 : x + w;
              const tie = (l, r) =>
                '<path d="M' +
                l +
                ' ' +
                (y - 9 * dy) +
                ' Q' +
                (l + r) / 2 +
                ' ' +
                (y - 18 * dy) +
                ' ' +
                r +
                ' ' +
                (y - 9 * dy) +
                '" fill="none" stroke="' +
                color +
                '" stroke-width="1.6"/>';
              g += tie(a, z);
              if (u.cont && u.start) g += tie(cx + 4, x + w);
            }
            if (t) {
              const tint = palette[t.type],
                label = t.short;
              const tw = Math.min(w - 1, Math.max(45, label.length * 8 + 12));
              g +=
                '<rect x="' +
                (cx - tw / 2) +
                '" y="' +
                (H - 32) +
                '" width="' +
                tw +
                '" height="23" rx="6" fill="' +
                tint +
                '" opacity=".11"/>';
              g += txtSVG(cx, H - 16, label, tint, 12);
              if (tags.length > 1)
                g += txtSVG(
                  cx,
                  19,
                  tags
                    .slice(1)
                    .map((q) => q.short)
                    .join('·')
                    .slice(0, 4),
                  palette[tags[1].type],
                  11,
                );
            }
            const title =
              '第 ' +
              event.label +
              ' 小节 · ' +
              event.spell +
              ' ' +
              tags.map((a) => a.short).join(' ');
            g =
              '<g class="mn" role="button" tabindex="0" data-i="' +
              u.i +
              '" aria-label="' +
              esc(title) +
              '"><title>' +
              esc(title) +
              '</title>' +
              g +
              '</g>';
          }
          for (let d = 0; d < u.dots; d++)
            g +=
              '<circle cx="' +
              (cx + 13 + 5 * d) +
              '" cy="' +
              (y - (u.rest || (u.line - bottom) % 2 === 0 ? step : 0)) +
              '" r="1.9" fill="#1d332e"/>';
          html += g;
          x += w;
        }
        x += 6;
        html += lineSVG(x - 1, top, x - 1, top + 44, 1.4);
      }
      return (
        '<div class="system"><svg xmlns="http://www.w3.org/2000/svg" width="' +
        W +
        '" height="' +
        H +
        '" viewBox="0 0 ' +
        W +
        ' ' +
        H +
        '">' +
        html +
        '</svg></div>'
      );
    })
    .join('');
}
