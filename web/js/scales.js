// スケール → 指板上のマス、合う伴奏
import { OPEN, FRETS, compile, parseScore } from './score.js';
import { ROOTS, pc, voicing } from './chords.js';
import { tab } from './tabmaker.js';

// steps: 根音からの半音。prog: 伴奏の進行 [根音からの半音, コードの種類]
export const SCALES = {
  minorPenta: { name: 'マイナーペンタ', steps: [0, 3, 5, 7, 10], prog: [[0, 'm'], [8, ''], [3, ''], [10, '']] },
  majorPenta: { name: 'メジャーペンタ', steps: [0, 2, 4, 7, 9], prog: [[0, ''], [7, ''], [9, 'm'], [5, '']] },
  blues: { name: 'ブルース', steps: [0, 3, 5, 6, 7, 10], prog: [[0, '7'], [5, '7'], [0, '7'], [7, '7']] },
  minor: { name: 'マイナー', steps: [0, 2, 3, 5, 7, 8, 10], prog: [[0, 'm'], [8, ''], [3, ''], [10, '']] },
  major: { name: 'メジャー', steps: [0, 2, 4, 5, 7, 9, 11], prog: [[0, ''], [7, ''], [9, 'm'], [5, '']] },
  dorian: { name: 'ドリアン', steps: [0, 2, 3, 5, 7, 9, 10], prog: [[0, 'm7'], [5, '7'], [0, 'm7'], [5, '7']] },
  harmonic: { name: 'ハーモニックマイナー', steps: [0, 2, 3, 5, 7, 8, 11], prog: [[0, 'm'], [5, 'm'], [7, ''], [0, 'm']] },
  ryukyu: { name: '琉球', steps: [0, 4, 5, 7, 11], prog: [[0, 'maj7'], [5, '5'], [0, 'maj7'], [5, '5']] },
  miyako: { name: '都節', steps: [0, 1, 5, 7, 8], prog: [[0, '5'], [5, '5'], [0, '5'], [1, '5']] },
};
export const ROWS = 4, COLS = 7;

/** 1弦から rows 本ぶん、スケール音を横に cols 個ずつ。base は手の位置の目安。戻り値は [行][列] = { s, f, name, root } */
export function scaleGrid(root, scale, base, rows = ROWS, cols = COLS) {
  const r = pc(root), { steps } = SCALES[scale];
  return Array.from({ length: rows }, (_, i) => {
    const fr = Array.from({ length: FRETS }, (_, f) => f + 1).filter(f => steps.includes((OPEN[i] + f - r + 120) % 12));
    let a = fr.findIndex(f => f >= base);
    if (a < 0 || a + cols > fr.length) a = fr.length - cols;
    return fr.slice(a, a + cols).map(f => { const p = (OPEN[i] + f) % 12; return { s: i + 1, f, name: ROOTS[p], root: p === r }; });
  });
}

export const BACKINGS = { none: '伴奏なし', ballad: '伴奏: バラード', rock: '伴奏: ロック', shuffle: '伴奏: シャッフル' };

/** キーとスケールに合わせた伴奏を作る。戻り値はスコア */
export function backing(root, scale, style) {
  const at = d => ROOTS[(pc(root) + d) % 12], prog = SCALES[scale].prog;
  const strings = name => voicing(name).map((f, i) => f === null ? null : [6 - i, f]).filter(Boolean);
  const power = d => strings(at(d) + '5');
  let o;
  if (style === 'ballad') {
    const line = prog.flatMap(([d, t]) => { const v = strings(at(d) + t); return [0, 1, 2, 3, 2, 1, 2, 1].map(i => { const [s, f] = v[Math.min(i, v.length - 1) === i ? i : i % v.length]; return `${s}.${f}/2`; }); });
    o = { bpm: 76, parts: [{ ring: true, notes: line.join(' ') }] };
  } else if (style === 'rock') {
    const bar = d => { const [[s, f], [s2, f2]] = power(d), hit = `${s}.${f}+${s2}.${f2}/2`; return [hit, ...Array(3).fill(hit + '*'), hit, ...Array(3).fill(hit + '*')].join(' '); };
    o = { bpm: 118, parts: [{ notes: prog.map(([d]) => bar(d)).join(' ') }] };
  } else {
    // 3連のシャッフル。合わない音を足さないよう、上の音は5度と、スケールにあるときだけ6度
    const bar = d => {
      const [[s, f], [s2, f2]] = power(d), six = SCALES[scale].steps.includes((d + 9) % 12) || scale === 'blues' || scale === 'minorPenta';
      const a = `${s}.${f}+${s2}.${f2}`, b = six ? `${s}.${f}+${s2}.${f2 + 2}` : a;
      return [a + '/2*', a + '/1*', b + '/2*', b + '/1*', a + '/2*', a + '/1*', b + '/2*', b + '/1*'].join(' ');
    };
    const four = scale === 'blues' || scale === 'minorPenta' ? [0, 0, 5, 0, 7, 5, 0, 7] : prog.map(p => p[0]);
    o = { bpm: 112, bar: 12, unit: 12, parts: [{ notes: four.map(bar).join(' ') }] };
  }
  return parseScore(tab({ title: `${BACKINGS[style]} ${root}`, ...o }));
}
export const backingEvents = (...a) => compile(backing(...a));
