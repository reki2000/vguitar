// コード名 → 押さえ方。形は6弦→1弦のフレット(null は弾かない)
import { OPEN } from './score.js';
const N = null;
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// tones: 根音からの半音。opt: 指が足りなければ省いてよい音
// e / a: 6弦・5弦に根音を置く定番のセーハの形。無い種類は search() が探す
const T = (g, name, tones, opt = [], e, a) => ({ g, name, tones, opt, e, a });
export const TYPES = {
  '': T('基本', 'メジャー', [0, 4, 7], [], [0, 2, 2, 1, 0, 0], [N, 0, 2, 2, 2, 0]),
  m: T('基本', 'm', [0, 3, 7], [], [0, 2, 2, 0, 0, 0], [N, 0, 2, 2, 1, 0]),
  7: T('基本', '7', [0, 4, 7, 10], [7], [0, 2, 0, 1, 0, 0], [N, 0, 2, 0, 2, 0]),
  m7: T('基本', 'm7', [0, 3, 7, 10], [7], [0, 2, 0, 0, 0, 0], [N, 0, 2, 0, 1, 0]),
  maj7: T('基本', 'maj7', [0, 4, 7, 11], [7], [0, N, 1, 1, 0, N], [N, 0, 2, 1, 2, 0]),
  mM7: T('基本', 'mM7', [0, 3, 7, 11], [7]),
  6: T('基本', '6', [0, 4, 7, 9], [7]),
  m6: T('基本', 'm6', [0, 3, 7, 9], [7]),
  5: T('基本', '5(パワーコード)', [0, 7], [], [0, 2, 2, N, N, N], [N, 0, 2, 2, N, N]),
  sus4: T('sus・add', 'sus4', [0, 5, 7], [], [0, 2, 2, 2, 0, 0], [N, 0, 2, 2, 3, 0]),
  sus2: T('sus・add', 'sus2', [0, 2, 7], [], N, [N, 0, 2, 2, 0, 0]),
  '7sus4': T('sus・add', '7sus4', [0, 5, 7, 10], [7], [0, 2, 0, 2, 0, 0], [N, 0, 2, 0, 3, 0]),
  add9: T('sus・add', 'add9', [0, 2, 4, 7], [7], [0, 2, 2, 1, 0, 2], [N, 0, 2, 4, 2, 0]),
  madd9: T('sus・add', 'madd9', [0, 2, 3, 7], [7]),
  dim: T('dim・aug', 'dim', [0, 3, 6]),
  dim7: T('dim・aug', 'dim7', [0, 3, 6, 9]),
  m7b5: T('dim・aug', 'm7b5', [0, 3, 6, 10]),
  aug: T('dim・aug', 'aug', [0, 4, 8]),
  aug7: T('dim・aug', 'aug7', [0, 4, 8, 10]),
  9: T('テンション', '9', [0, 2, 4, 7, 10], [7]),
  m9: T('テンション', 'm9', [0, 2, 3, 7, 10], [7]),
  maj9: T('テンション', 'maj9', [0, 2, 4, 7, 11], [7]),
  69: T('テンション', '6/9', [0, 2, 4, 7, 9], [7]),
  11: T('テンション', '11', [0, 2, 5, 7, 10], [7]),
  m11: T('テンション', 'm11', [0, 2, 3, 5, 7, 10], [2, 7]),
  13: T('テンション', '13', [0, 2, 4, 7, 9, 10], [2, 7]),
  '7b9': T('テンション', '7b9', [0, 1, 4, 7, 10], [7]),
  '7#9': T('テンション', '7#9', [0, 3, 4, 7, 10], [7]),
  '7#11': T('テンション', '7#11', [0, 4, 6, 7, 10], [7]),
  '7b13': T('テンション', '7b13', [0, 4, 7, 8, 10], [7]),
};
/** 選択肢に並べる順(数字の名前が先に来てしまうので別に持つ) */
export const TYPE_GROUPS = [
  ['基本', ['', 'm', '7', 'm7', 'maj7', 'mM7', '6', 'm6', '5']],
  ['テンション', ['9', 'm9', 'maj9', '69', '11', 'm11', '13', '7b9', '7#9', '7#11', '7b13']],
  ['dim・aug', ['dim', 'dim7', 'm7b5', 'aug', 'aug7']],
  ['sus・add', ['sus4', 'sus2', '7sus4', 'add9', 'madd9']],
];
const OPEN_FORM = {
  C: 'x32010', D: 'xx0232', G: '320003', Dm: 'xx0231', C7: 'x32310', D7: 'xx0212', G7: '320001', B7: 'x21202', Dm7: 'xx0211',
  Cmaj7: 'x32000', Dmaj7: 'xx0222', Gmaj7: '320002', Fmaj7: 'xx3210', Dsus4: 'xx0233', Dsus2: 'xx0230', Cadd9: 'x32030', D5: 'xx023x',
};

export const pc = r => { const i = SHARP.indexOf(r); return i >= 0 ? i : FLAT.indexOf(r); };
export function split(name) {
  const m = /^([A-G][#b]?)(.*)$/.exec(name);
  return m && pc(m[1]) >= 0 && Object.hasOwn(TYPES, m[2]) ? { root: m[1], type: m[2] } : null;
}
/** 画面に出す名前 */
export const label = name => name.replace(/69$/, '6/9');

const LOW = [...OPEN].reverse(); // 6弦→1弦の開放弦
/** いちばん低い押弦フレット。開放弦を使う形は 0 */
export const placeOf = v => v.includes(0) ? 0 : Math.min(...v.filter(f => f !== N));

/** 押さえるのに要る指の数。最低フレットは人差し指のセーハを認める */
export function fingers(v) {
  const fr = v.filter(f => f), low = Math.min(...fr), at = fr.filter(f => f === low).length;
  const first = v.indexOf(low), bar = at > 1 && !v.slice(first).includes(0);
  // 高音弦側に並ぶ同じフレットは、薬指か小指の1本で押さえられる
  const last = v.findLastIndex(f => f !== N);
  let run = 0;
  while (last - run >= 0 && v[last - run] === v[last] && v[last] > low) run++;
  return fr.length - at + (bar ? 1 : at) - Math.max(0, run - 1);
}

// 人差し指をフレット b に置き、4フレットの幅で最もよい形を探す
function search(root, type, b) {
  const t = TYPES[type], need = t.tones.filter(x => !t.opt.includes(x));
  const deg = (s, f) => (LOW[s] + f - root + 120) % 12;
  let best = null;
  const v = Array(6).fill(N);
  const judge = bass => {
    const used = v.map((f, s) => f === N ? -1 : deg(s, f)), n = v.filter(f => f !== N).length;
    if (n < Math.min(4, 6 - bass) || !v.includes(b) || need.some(x => !used.includes(x)) || fingers(v) > 4) return;
    const last = v.findLastIndex(f => f !== N), gaps = v.slice(bass, last).filter(f => f === N).length;
    const third = used.filter(x => x === 3 || x === 4).length;
    const cost = gaps * 2.2 + (5 - last) * 0.9 + bass * 0.5 + t.opt.filter(x => !used.includes(x)).length * 0.6
      + Math.max(0, third - 1) * 0.5 + fingers(v) * 0.25 + v.filter(f => f === 0).length * [0, 0.2, 0.7, 1.6][Math.min(b, 3)] + Math.max(...v) * 0.1;
    if (!best || cost < best.cost) best = { cost, v: [...v] };
  };
  const fill = (s, bass) => {
    if (s === 6) return judge(bass);
    for (const f of [N, ...(b <= 3 ? [0] : []), b, b + 1, b + 2, b + 3]) {
      if (f !== N && !t.tones.includes(deg(s, f))) continue;
      v[s] = f; fill(s + 1, bass);
    }
    v[s] = N;
  };
  for (const bass of [0, 1, 2]) for (const f of [...(b <= 3 ? [0] : []), b, b + 1, b + 2, b + 3]) {
    if (deg(bass, f)) continue;
    v.fill(N); v[bass] = f; fill(bass + 1, bass);
  }
  return best;
}

const cache = new Map();
/** 使える押さえ方を低い順に。先頭がいつもの形 */
export function voicings(name) {
  if (cache.has(name)) return cache.get(name);
  const c = split(name);
  if (!c) throw new Error(`知らないコード: ${name}`);
  const root = pc(c.root), t = TYPES[c.type], out = [];
  const add = v => { if (!out.some(o => Math.abs(placeOf(o) - placeOf(v)) < 2)) out.push(v); };
  const forms = [[t.e, (root + 8) % 12], [t.a, (root + 3) % 12]].filter(f => f[0]).map(([f, k]) => f.map(x => x === N ? N : x + k)).filter(v => fingers(v) <= 4).sort((p, q) => placeOf(p) - placeOf(q));
  if (OPEN_FORM[name]) add([...OPEN_FORM[name]].map(x => x === 'x' ? N : +x));
  forms.forEach(add);
  // 定番の形をさらに1オクターブ上へ
  for (const f of forms) { const u = f.map(x => x === N ? N : x + 12); if (Math.max(...u) <= 17 && fingers(u) <= 4) add(u); }
  if (c.type !== '5') {
    const found = Array.from({ length: 12 }, (_, i) => search(root, c.type, i + 1)).filter(Boolean).sort((p, q) => p.cost - q.cost);
    for (const f of found) if (f.cost < found[0].cost + 4) add(f.v);
  }
  out.sort((p, q) => placeOf(p) - placeOf(q));
  cache.set(name, out);
  return out;
}
/** ポジション place に最も近い押さえ方 */
export const voicing = (name, place = 0) => voicings(name).reduce((a, b) => Math.abs(placeOf(b) - place) < Math.abs(placeOf(a) - place) ? b : a);

/** キーに合う16個。前半8個が基本、後半8個がテンションとdim */
export function keyChords(key) {
  const minor = key.endsWith('m'), root = pc(minor ? key.slice(0, -1) : key);
  const major = (root + (minor ? 3 : 0)) % 12;
  const names = [5, 10, 3, 8, 1].includes(major) ? FLAT : SHARP;
  const set = minor
    ? [[0, 'm'], [8, ''], [3, ''], [10, ''], [5, 'm'], [7, 'm'], [7, '7'], [0, 'm7'],
      [0, 'm9'], [8, 'maj7'], [3, 'maj7'], [10, '9'], [5, 'm7'], [2, 'm7b5'], [7, '7b9'], [11, 'dim7']]
    : [[0, ''], [7, ''], [9, 'm'], [5, ''], [2, 'm'], [4, 'm'], [7, '7'], [0, 'maj7'],
      [0, 'maj9'], [7, '13'], [9, 'm7'], [5, 'maj7'], [2, 'm9'], [4, 'm7'], [11, 'm7b5'], [1, 'dim7']];
  return set.map(([d, t]) => names[(root + d) % 12] + t);
}
