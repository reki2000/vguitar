// コード名 → 押さえ方。形は6弦→1弦のフレット(null は弾かない)
const N = null;
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// tones: 根音からの半音。e / a: 6弦・5弦に根音を置くセーハの形
export const TYPES = {
  '': { name: 'メジャー', tones: [0, 4, 7], e: [0, 2, 2, 1, 0, 0], a: [N, 0, 2, 2, 2, 0] },
  m: { name: 'マイナー', tones: [0, 3, 7], e: [0, 2, 2, 0, 0, 0], a: [N, 0, 2, 2, 1, 0] },
  7: { name: 'セブンス', tones: [0, 4, 7, 10], e: [0, 2, 0, 1, 0, 0], a: [N, 0, 2, 0, 2, 0] },
  m7: { name: 'マイナーセブンス', tones: [0, 3, 7, 10], e: [0, 2, 0, 0, 0, 0], a: [N, 0, 2, 0, 1, 0] },
  maj7: { name: 'メジャーセブンス', tones: [0, 4, 7, 11], e: [0, N, 1, 1, 0, N], a: [N, 0, 2, 1, 2, 0] },
  sus4: { name: 'サスフォー', tones: [0, 5, 7], e: [0, 2, 2, 2, 0, 0], a: [N, 0, 2, 2, 3, 0] },
  add9: { name: 'アドナインス', tones: [0, 2, 4, 7], e: [0, 2, 2, 1, 0, 2], a: [N, 0, 2, 4, 2, 0] },
  5: { name: 'パワーコード', tones: [0, 7], e: [0, 2, 2, N, N, N], a: [N, 0, 2, 2, N, N] },
};
const OPEN_FORM = {
  C: 'x32010', D: 'xx0232', G: '320003', Dm: 'xx0231', C7: 'x32310', D7: 'xx0212', G7: '320001', B7: 'x21202', Dm7: 'xx0211',
  Cmaj7: 'x32000', Dmaj7: 'xx0222', Gmaj7: '320002', Fmaj7: 'xx3210', Dsus4: 'xx0233', Cadd9: 'x32030', D5: 'xx023x',
};

export const pc = r => { const i = SHARP.indexOf(r); return i >= 0 ? i : FLAT.indexOf(r); };
export function split(name) {
  const m = /^([A-G][#b]?)(.*)$/.exec(name);
  return m && pc(m[1]) >= 0 && Object.hasOwn(TYPES, m[2]) ? { root: m[1], type: m[2] } : null;
}
export function voicing(name) {
  const c = split(name);
  if (!c) throw new Error(`知らないコード: ${name}`);
  if (OPEN_FORM[name]) return [...OPEN_FORM[name]].map(x => x === 'x' ? N : +x);
  const e = (pc(c.root) + 8) % 12, a = (pc(c.root) + 3) % 12, t = TYPES[c.type];
  return (e <= a ? t.e : t.a).map(f => f === N ? N : f + Math.min(e, a));
}

/** キーに合う8個。前半4個が最もよく使うもの */
export function keyChords(key) {
  const minor = key.endsWith('m'), root = pc(minor ? key.slice(0, -1) : key);
  const major = (root + (minor ? 3 : 0)) % 12;
  const names = [5, 10, 3, 8, 1].includes(major) ? FLAT : SHARP;
  const set = minor ? [[0, 'm'], [8, ''], [3, ''], [10, ''], [5, 'm'], [7, 'm'], [7, '7'], [0, 'm7']]
    : [[0, ''], [7, ''], [9, 'm'], [5, ''], [2, 'm'], [4, 'm'], [7, '7'], [0, 'maj7']];
  return set.map(([d, t]) => names[(root + d) % 12] + t);
}
