import { engine } from '../strings-score/pitch.mjs';
import { analyzeString } from '../strings-score/strings.mjs';
export function detect(x, sr, id, hz) {
  if (id !== 'trombone') return analyzeString(x, sr, id, hz).events;
  // Original Intonation free-play parameters and segmentation, separate quality fields.
  const p = engine(),
    frames = p.frames(x, sr),
    events = p.notes(frames, [{ from: 0, to: Infinity }], hz);
  return events.map((e) => {
    const group = frames.filter((f) => f.t >= e.start && f.t <= e.end);
    return {
      ...e,
      brass: true,
      coverage: group.filter((f) => f.hz).length / Math.max(1, group.length),
    };
  });
}
export function drill(id) {
  const clef = id === 'violin' ? 'G2' : id === 'viola' ? 'C3' : 'F4',
    oct = ['violin', 'viola'].includes(id) ? 4 : 3;
  const attrs =
    '<attributes><divisions>1</divisions><key><fifths>2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>' +
    clef[0] +
    '</sign><line>' +
    clef[1] +
    '</line></clef></attributes>';
  return (
    '<score-partwise><part id="P">' +
    ['DEFG', 'AGFE', 'D']
      .map(
        (ns, i) =>
          '<measure number="' +
          (i + 1) +
          '">' +
          (i ? '' : attrs) +
          Array.from(
            ns,
            (s) =>
              '<note><pitch><step>' +
              s +
              '</step>' +
              (s === 'F' ? '<alter>1</alter>' : '') +
              '<octave>' +
              oct +
              '</octave></pitch><duration>' +
              (i === 2 ? 4 : 1) +
              '</duration><type>' +
              (i === 2 ? 'whole' : 'quarter') +
              '</type></note>',
          ).join('') +
          '</measure>',
      )
      .join('') +
    '</part></score-partwise>'
  );
}
export function cleanCode(name) {
  const m = /^s(\d{2,3})[-_ ]?([ab])$/i.exec(name.replace(/\.[a-z0-9]{1,5}$/i, ''));
  return m ? 'S' + m[1] + '-' + m[2].toUpperCase() : '';
}
export function classify(t, staff, alignScore) {
  const seq = staff.events.map((e) => ({
    ...e,
    midi: e.written + (e.shift ?? (t.inst === 'bass' ? -12 : 0)),
  }));
  const map = alignScore(seq, t.events, false, t.tol);
  if (!map.rows.length) return map;
  // A complete assignment is expected. Avoid confident labels on very partial takes.
  if (map.anchors / seq.length < 0.65 || t.events.length > seq.length * 1.45)
    return { rows: [], reason: '稳定对应音太少或分段过多，请听原声核对任务。' };
  return map;
}
