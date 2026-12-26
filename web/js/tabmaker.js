// 短い書き方から TAB譜の文字列を組み立てる。同梱曲を書くための道具。
import { OPEN, FRETS } from './score.js';

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const pitch = n => { const [, l, a, o] = n.match(/^([A-G])([#b]?)(\d)$/); return PC[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0) + (+o + 1) * 12; };
const ROW = ['e', 'B', 'G', 'D', 'A', 'E', 'P', 'W'];

// 6弦→1弦のフレット。x は弾かない
export const CHORDS = {
  C: 'x32010', D: 'xx0232', Dm: 'xx0231', E: '022100', Em: '022000', F: '133211', G: '320003', A: 'x02220', Am: 'x02210', Bm: 'x24432',
  E7: '020100', A7: 'x02020', D7: 'xx0212', G7: '320001', B7: 'x21202', Cadd9: 'x32033', Dsus4: 'xx0233', Asus2: 'x02200', 'G/B': 'x20003',
  Am7: '5x555x', Dm7: 'x57565', Cmaj7: 'x35453', Fmaj7: 'xx3210', 'D/F#': '200232',
};
const shape = c => {
  const s = Array.isArray(c) ? c : [...(CHORDS[c] ?? c)].map(x => x === 'x' ? null : +x);
  if (s.length !== 6) throw new Error(`コードの形が不正: ${c}`);
  return s.map((f, i) => [6 - i, f]).filter(x => x[1] != null);
};

class Clash extends Error {}

/**
 * o: { title, bpm, bar: 1小節の刻み数, unit: 刻みの細かさ(16 = 16分音符), parts: [part, …] }
 * fine: 1刻みを最低何文字に分けるか。速い2桁フレットが続く曲で、隣の音を同じ弦に置けるようにする
 * arm: アームの行(W|)を刻み単位で書いた文字列。空白と | は無視
 * part は次のどちらか
 *  - { notes: 'A4/4 3.7b9/2~ r/4', pos, max, ring, power }  音名か「弦.フレット」/長さ。
 *      前に h p s(ハンマリング・プリング・スライド)、後ろに ~(ビブラート) *(パームミュート)
 *      pos: 手の位置  max: 使う弦の上限(1〜max弦)  ring: 前の音を止めない  power: パワーコードにする
 *  - { chords: ['Am', …](1小節に1つ), pat: 'D-xU…' または配列 }
 *      D 全弦  U 1〜4弦  x ブラッシング  . 止める  b 最低音  P 最低音をミュート  1〜6 その弦
 */
export function tab(o) {
  for (const k of [1, 2, 4].filter(k => k >= (o.fine ?? 1))) {
    try { return build(o, k); } catch (e) { if (!(e instanceof Clash)) throw new Error(`${o.title}: ${e.message}`); }
  }
  throw new Error(`${o.title}: 同じ弦の音がぶつかって譜面にできない`);
}

function build({ title, bpm, bar = 16, unit = 16, parts, arm }, k) {
  const cells = ROW.map(() => []);
  const digit = c => c >= '0' && c <= '9';
  const free = (s, at, t) => {
    const r = cells[s - 1];
    for (let i = 0; i < t.length; i++) if (r[at + i]) return false;
    return !(digit(t[0]) && digit(r[at - 1] ?? '')) && !(digit(t.at(-1)) && digit(r[at + t.length] ?? ''));
  };
  const put = (s, at, t) => {
    if (!free(s, at, t)) throw new Clash(`${s}弦 ${at / k}`);
    [...t].forEach((c, i) => { cells[s - 1][at + i] = c; });
  };
  const stops = [];
  let len = 0;

  for (const p of parts) {
    let at = 0, prev = [];
    if (p.notes) {
      for (const tok of p.notes.split(/[\s|]+/).filter(Boolean)) {
        const m = tok.match(/^([hps])?(.+)\/(\d+)([~*]*)$/);
        if (!m) throw new Error(`読めない音: ${tok}`);
        const [, link, body, l, mod] = m, dur = +l;
        const c = at * k;
        if (body !== 'r') {
          const hits = body.split('+').flatMap(b => {
            const q = b.match(/^([1-6])\.(.+)$/);
            if (q) return [[+q[1], q[2]]];
            const n = pitch(b);
            if (p.power) {
              const s = n - OPEN[5] <= 4 ? 6 : 5, f = n - OPEN[s - 1];
              if (f < 0 || f > FRETS - 2) throw new Error(`パワーコードにできない: ${b}`);
              return [[s, `${f}`], [s - 1, `${f + 2}`]];
            }
            const pos = p.pos ?? 0;
            const cand = OPEN.map((v, i) => [i + 1, n - v]).filter(([s, f]) => f >= 0 && f <= FRETS && s <= (p.max ?? 6) && (!link || s === prev[0]));
            if (!cand.length) throw new Error(`弾けない音: ${b}`);
            const cost = ([, f]) => Math.abs(f - pos - 1.5) + (f > pos + 4 ? 4 : 0) + (f < pos && f ? 3 : 0);
            cand.sort((a, b) => cost(a) - cost(b));
            return [cand.find(([s, f]) => free(s, c, `${f}`)) ?? cand[0]].map(([s, f]) => [s, `${f}`]);
          });
          for (const [s, t] of hits) {
            if (link) put(s, c - 1, { h: 'h', p: 'p', s: '/' }[link]);
            put(s, c, t);
            if (mod.includes('~')) put(s, c + t.length, '~');
            if (!p.ring) stops.push([s, (at + dur) * k]);
          }
          if (mod.includes('*')) cells[6][c] = 'x';
          prev = hits.map(h => h[0]);
        }
        at += dur;
      }
    } else {
      p.chords.forEach((name, i) => {
        const pat = Array.isArray(p.pat) ? p.pat[i % p.pat.length] : p.pat;
        if (pat.length !== bar) throw new Error(`パターンの長さが ${bar} でない: ${pat}`);
        if (name !== '-') {
          const sh = shape(name);
          [...pat].forEach((ch, j) => {
            const c = (i * bar + j) * k, all = f => sh.forEach(([s, v]) => f(s, v));
            if (ch === '-') return;
            if (ch === 'D') all((s, f) => put(s, c, `${f}`));
            else if (ch === 'U') all((s, f) => s <= 4 && put(s, c, `${f}`));
            else if (ch === 'x') all(s => put(s, c, 'x'));
            else if (ch === '.') all(s => put(s, c, '.'));
            else if (ch === 'b' || ch === 'P') { put(sh[0][0], c, `${sh[0][1]}`); if (ch === 'P') cells[6][c] = 'x'; }
            else { const h = sh.find(x => x[0] === +ch); if (!h) throw new Error(`${name} に${ch}弦がない`); put(h[0], c, `${h[1]}`); }
          });
        }
        at += bar;
      });
    }
    if (at % bar) throw new Error(`小節に収まらない(${at} / ${bar})`);
    len = Math.max(len, at);
  }
  if (arm) [...arm.replace(/[\s|]/g, '')].forEach((ch, i) => {
    if (ch === '-') return;
    for (let j = 0; j < (ch === '~' ? k : 1); j++) cells[7][i * k + j] = ch;
  });
  for (const [s, c] of stops) if (c < len * k && !cells[s - 1][c]) cells[s - 1][c] = '.';

  const w = bar * k, per = w > 34 ? 1 : 2, lines = [];
  const used = ROW.map((_, i) => cells[i].some(Boolean));
  for (let b = 0; b < len / bar; b += per) {
    lines.push(ROW.filter((_, i) => used[i]).map(n => {
      const r = cells[ROW.indexOf(n)];
      const cut = Array.from({ length: Math.min(per, len / bar - b) }, (_, j) => Array.from({ length: w }, (_, x) => r[(b + j) * w + x] ?? '-').join(''));
      return `${n}|${cut.join('|')}|`;
    }).join('\n'));
  }
  return `title: ${title}\nbpm: ${bpm}\nunit: ${unit * k}\n\n${lines.join('\n\n')}\n`;
}
