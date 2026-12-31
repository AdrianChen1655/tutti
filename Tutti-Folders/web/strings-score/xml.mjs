function xmlRoot(text) {
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text)) throw Error('乐谱包含不支持的 XML 声明。');
  const clean = text.replace(/<!DOCTYPE[^>]*>/gi, '');
  const doc = new DOMParser().parseFromString(clean, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('XML 文件无法解析。');
  return doc.documentElement;
}
async function readMxl(buffer) {
  const bytes = new Uint8Array(buffer),
    v = new DataView(buffer);
  const u16 = (i) => v.getUint16(i, true),
    u32 = (i) => v.getUint32(i, true);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 10) > 512)
    throw Error('压缩分谱目录无效。');
  const entries = new Map();
  let ptr = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(ptr) !== 0x02014b50) throw Error('压缩谱目录损坏。');
    const n = u16(ptr + 28),
      name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + n)).replaceAll('\\', '/');
    if (entries.has(name)) throw Error('压缩谱中有同名文件。');
    entries.set(name, ptr);
    ptr += 46 + n + u16(ptr + 30) + u16(ptr + 32);
  }
  async function extract(name) {
    const p = entries.get(name?.replaceAll('\\', '/'));
    if (p == null || u16(p + 8) & 1) throw Error('压缩谱缺少必需文件或设有密码。');
    const method = u16(p + 10),
      actual = u32(p + 24),
      compressed = u32(p + 20),
      offset = u32(p + 42);
    if (actual > 4 * 1024 * 1024 || u32(offset) !== 0x04034b50)
      throw Error('解压后分谱超出 4 MB 或结构损坏。');
    const pos = offset + 30 + u16(offset + 26) + u16(offset + 28);
    let raw = bytes.subarray(pos, pos + compressed);
    if (method === 8) {
      const reader = new Blob([raw])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader();
      const target = new Uint8Array(actual);
      let used = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.length > actual) {
          await reader.cancel();
          throw Error('压缩谱长度不符。');
        }
        target.set(value, used);
        used += value.length;
      }
      raw = target.subarray(0, used);
    } else if (method !== 0) throw Error('请导出未压缩的 MusicXML。');
    let crc = 0xffffffff;
    for (const byte of raw) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    if (raw.length !== actual || ~crc >>> 0 !== u32(p + 16)) throw Error('压缩分谱校验失败。');
    return decoder.decode(raw);
  }
  const container = xmlRoot(await extract('META-INF/container.xml'));
  return extract(container.querySelector('rootfile')?.getAttribute('full-path'));
}
export async function readScore(file) {
  if (file.size > 4 * 1024 * 1024) throw Error('请选择小于 4 MB 的单声部分谱。');
  const data = await file.arrayBuffer();
  const text =
    new Uint8Array(data)[0] === 80
      ? await readMxl(data)
      : new TextDecoder('utf-8', { fatal: true }).decode(data);
  return readParts(text, file.name);
}

export function readParts(text, filename) {
  const root = xmlRoot(text);
  if (root.localName !== 'score-partwise') throw Error('请导入 MusicXML 分部式乐谱。');
  const parts = Array.from(root.children).filter((e) => e.localName === 'part');
  if (!parts.length) throw Error('谱中没有可选声部。');
  const names = new Map(
    Array.from(root.querySelectorAll('score-part'), (e) => [
      e.id,
      e.querySelector('part-name')?.textContent,
    ]),
  );
  return {
    filename,
    parts: parts.map((part, i) => ({
      part,
      name: names.get(part.id) || part.id || '声部 ' + (i + 1),
    })),
  };
}
export function parseStaff(part, id) {
  if (
    part.querySelector(
      'backup,forward,chord,grace,unpitched,repeat,ending,measure-repeat,multiple-rest,octave-shift,segno,coda,sound[dacapo],sound[dalsegno],cue,staff-tuning,scordatura',
    )
  )
    throw Error('该声部含和弦、多声部、装饰音、反复或特殊记号。请展开反复并导出单旋律分谱。');
  if (
    new Set(Array.from(part.querySelectorAll('note > voice'), (n) => n.textContent.trim())).size >
    1
  )
    throw Error('请先导出单声部。');
  const events = [],
    bars = [],
    value = (n, q, d = '') => n.querySelector(q)?.textContent.trim() ?? d;
  let div = 0,
    beat = 0,
    pending = null,
    clef = id === 'viola' ? 'C3' : id === 'violin' ? 'G2' : 'F4',
    fifths = 0,
    time = '4/4',
    shift = null,
    tempo = 0;
  for (const m of part.children) {
    if (m.localName !== 'measure') continue;
    let ordinal = 0,
      acc = new Map(),
      bar = {
        index: bars.length,
        label: (m.getAttribute('number') || String(bars.length + 1)).slice(0, 12),
        items: [],
      };
    for (const n of m.children) {
      if (n.localName === 'attributes') {
        if (bar.items.length && n.querySelector('clef,key,time,transpose'))
          throw Error('暂不支持小节内更改调号、拍号或谱号。');
        div = Number(value(n, 'divisions', div));
        if (n.querySelector('transpose')) {
          if (n.querySelector('transpose double')) throw Error('请先导出实音乐谱。');
          shift =
            Number(value(n, 'transpose chromatic', 0)) +
            12 * Number(value(n, 'transpose octave-change', 0));
          if (!Number.isInteger(shift) || Math.abs(shift) > 48) throw Error('移调信息无法读取。');
        }
        if (n.querySelector('clef')) {
          clef = value(n, 'clef sign') + value(n, 'clef line');
          if (!/^(G2|F4|C3|C4)$/.test(clef) || Number(value(n, 'clef-octave-change', 0)))
            throw Error('仅支持普通高音、中音、次中音和低音谱号。');
        }
        if (n.querySelector('key')) {
          fifths = Number(value(n, 'key fifths', '?'));
          if (!Number.isInteger(fifths) || Math.abs(fifths) > 7) throw Error('暂不支持该调号。');
        }
        if (n.querySelector('time')) {
          time = value(n, 'time beats') + '/' + value(n, 'time beat-type');
          if (
            !/^[1-9]\d?\/(1|2|4|8|16|32)$/.test(time) ||
            n.querySelectorAll('time beats').length > 1
          )
            throw Error('暂不支持复合拍号写法。');
        }
      }
      const sound = n.querySelector('sound[tempo]') || (n.matches('sound[tempo]') && n);
      if (sound) tempo = Number(sound.getAttribute('tempo'));
      if (n.localName !== 'note') continue;
      const len = Number(value(n, 'duration')) / div;
      if (!Number.isFinite(len) || len <= 0 || len > 128) throw Error('音符或休止时值无效。');
      const rest = !!n.querySelector('rest'),
        whole = !!n.querySelector('rest[measure="yes"]');
      const ds = [4, 2, 1, 0.5, 0.25, 0.125, 0.0625, 0.03125];
      let type = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'].indexOf(
          value(n, 'type'),
        ),
        dots = n.querySelectorAll('dot').length;
      if (whole) {
        type = 0;
        dots = 0;
      }
      if (type < 0) type = ds.findIndex((d) => Math.abs(d * (2 - 2 ** -dots) - len) < 0.0001);
      if (type < 0 || dots > 3) throw Error('存在无法显示的音符时值。');
      const unit = { rest, type, dots, len, beat, tuplet: Number(value(n, 'actual-notes', 0)) };
      bar.items.push(unit);
      if (rest) {
        if (pending) throw Error('请检查跨休止的延音线。');
      } else {
        const step = value(n, 'pitch step'),
          oct = Number(value(n, 'pitch octave', '?')),
          alt = Number(value(n, 'pitch alter', 0));
        const di = 'CDEFGAB'.indexOf(step),
          written = 12 * (oct + 1) + [0, 2, 4, 5, 7, 9, 11][di] + alt;
        if (
          !/^[A-G]$/.test(step) ||
          !Number.isInteger(oct) ||
          oct < 0 ||
          oct > 9 ||
          !Number.isInteger(alt) ||
          Math.abs(alt) > 2 ||
          written > 127
        )
          throw Error('无法识别此音高或微分音。');
        const line = 7 * oct + di;
        const implicit = (fifths > 0 ? 'FCGDAEB' : 'BEADGCF')
          .slice(0, Math.abs(fifths))
          .includes(step)
          ? Math.sign(fifths)
          : 0;
        const show = alt !== (acc.get(line) ?? implicit) || !!n.querySelector('accidental');
        acc.set(line, alt);
        const links = Array.from(n.querySelectorAll('tie,tied'), (t) => t.getAttribute('type'));
        const cont = links.includes('stop') || links.includes('continue'),
          start = links.includes('start') || links.includes('continue');
        const hold = !!n.querySelector('fermata');
        if (cont) {
          if (!pending || pending.written !== written || pending.shift !== shift)
            throw Error('延音线与前音不匹配。');
          pending.len += len;
          pending.hold ||= hold;
        } else {
          if (pending) throw Error('延音线未闭合。');
          pending = {
            i: events.length,
            bar: bar.index,
            label: bar.label,
            ordinal: ++ordinal,
            written,
            shift,
            beat,
            len,
            hold,
            tempo,
            spell: step + ['𝄫', '♭', '', '♯', '𝄪'][alt + 2] + oct,
          };
          events.push(pending);
        }
        Object.assign(unit, {
          line,
          alter: show && !cont ? alt : null,
          i: pending.i,
          start,
          cont,
        });
        if (!start) pending = null;
      }
      beat += len;
    }
    if (!bar.items.length) throw Error('空小节需要明确写出休止符。');
    bars.push({ ...bar, clef, time, fifths });
  }
  if (!events.length || pending || bars.length > 800 || events.length > 4000)
    throw Error('请检查分谱内容和延音线，限 800 小节、4000 个音。');
  return { events, bars };
}
