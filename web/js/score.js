// 演奏データの読み込みと、演奏動作(押弦・ピッキングなど)への変換。DOM には触らない。
import { T } from './i18n.js';
//
// 内部表現: { title, bpm, beats, loop, notes: [note], arm: [[拍, mm | null], …] }
// arm: その拍に着く位置。点の間は直線で動く。null はそこで手を離す
// note: { t: 拍, s: 弦1..6, f: フレット0..22, d: 長さ(拍), v: 強さ0..1,
//         how: pick|hammer|pull|slide|harm|mute, pm: 0..1, dir: 1|-1,
//         bend: [[拍, 半音], …](t からの相対), vib: 半音, vibRate: Hz }

export const EV = { PRESS: 0, DAMP: 1, PICK: 2, BEND: 3, PALM: 4, VIB: 5, TOUCH: 6, LIFT: 7, ARM: 8 };
export const OPEN = [64, 59, 55, 50, 45, 40]; // 1弦→6弦の MIDI 番号
export const FRETS = 22;
export const ARM_DOWN = -1.6, ARM_UP = 0.4; // サドルの移動量 [mm]
const HOWS = ['pick', 'hammer', 'pull', 'slide', 'harm', 'mute'];

export function parseScore(text) {
  const t = text.trim();
  if (!t) throw new Error(T('演奏データが空です'));
  return t[0] === '{' || t[0] === '[' ? fromJSON(t) : fromTab(t);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** JSON 形式。notes の各要素はオブジェクトか [t, s, f, d, v] */
export function fromJSON(src) {
  let o = src;
  if (typeof src === 'string') {
    try { o = JSON.parse(src); } catch (e) { throw new Error(T('JSONとして読めません: {0}', e.message)); }
  }
  if (Array.isArray(o)) o = { notes: o };
  if (!o || !Array.isArray(o.notes)) throw new Error(T('notes の配列がありません'));
  const notes = o.notes.map((n, i) => {
    if (Array.isArray(n)) n = { t: n[0], s: n[1], f: n[2], d: n[3], v: n[4] };
    const bad = m => { throw new Error(`notes[${i}]: ${m}`); };
    if (!n || typeof n !== 'object') bad(T('音符ではありません'));
    if (!(Number.isFinite(n.t) && n.t >= 0)) bad(T('t(拍)は0以上の数値です'));
    if (!(Number.isInteger(n.s) && n.s >= 1 && n.s <= 6)) bad(T('s(弦)は1〜6の整数です'));
    if (!(Number.isFinite(n.f) && n.f >= 0 && n.f <= FRETS)) bad(T('f(フレット)は0〜{0}です', FRETS));
    if (n.how != null && !HOWS.includes(n.how)) bad(T('how は {0} のどれかです', HOWS.join(' / ')));
    if (n.bend != null && !(Array.isArray(n.bend) && n.bend.every(b => Array.isArray(b) && b.length === 2 && b.every(Number.isFinite)))) bad(T('bend は [[拍, 半音], …] です'));
    return {
      ...n, d: Number.isFinite(n.d) && n.d > 0 ? n.d : 1, v: Number.isFinite(n.v) ? clamp(n.v, 0, 1) : 0.7,
      how: n.how ?? 'pick', pm: clamp(+n.pm || 0, 0, 1), vib: clamp(+n.vib || 0, 0, 2),
    };
  });
  const arm = o.arm ?? [];
  if (!(Array.isArray(arm) && arm.every(a => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && a[0] >= 0 && (a[1] === null || Number.isFinite(a[1]))))) throw new Error(T('arm は [[拍, mm], …] です(離すときは null)'));
  const end = Math.max(notes.reduce((m, n) => Math.max(m, n.t + n.d), 0), ...arm.map(a => a[0]));
  return {
    arm: arm.map(([t, v]) => [t, v === null ? null : clamp(v, ARM_DOWN, ARM_UP)]).sort((a, b) => a[0] - b[0]),
    title: String(o.title ?? ''), bpm: Number.isFinite(o.bpm) ? clamp(o.bpm, 20, 400) : 120,
    beats: Number.isFinite(o.beats) && o.beats > 0 ? o.beats : Math.ceil(end), loop: o.loop !== false, notes,
  };
}

/**
 * TAB譜。1文字 = 1拍の 1/4(「unit: 8」なら 1/2)。「|」は時間に数えない。
 *   数字 フレット   x ブラッシング   . 音を止める   <12> ハーモニクス   ~ ビブラート
 *   5h7 ハンマリング   7p5 プリング   5/7 7\5 スライド   7b9 チョーキング   b9r7 戻す
 *   「W|」の行はアーム。0〜9 はその位置までに下げる深さ(0 = 元の位置、9 = 下げきる)、
 *   ^ は上げきる、~ は揺らす、r は手を離す。印の間はなめらかに動く
 *   「P|」の行に x を書いた位置はパームミュート、「V|」の行は強さ 1〜9
 */
export function fromTab(text) {
  const names = ['e', 'B', 'G', 'D', 'A', 'E'];
  const rows = Object.fromEntries([...names, 'P', 'V', 'W'].map(n => [n, '']));
  let bpm = 120, unit = 16, title = '', loop = true, block = {};
  const flush = () => {
    const w = Math.max(0, ...Object.values(block).map(r => r.length));
    if (!w) return;
    if (!names.some(n => n in block)) throw new Error(T('弦の行がない段があります'));
    for (const n in rows) rows[n] += (block[n] ?? '').padEnd(w, '-');
    block = {};
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    let m;
    if (!line) return flush();
    if (line[0] === '#') return;
    if ((m = line.match(/^(title|bpm|unit|loop)\s*[::]\s*(.+)$/i))) {
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'title') title = v;
      if (k === 'bpm') bpm = clamp(parseFloat(v) || 120, 20, 400);
      if (k === 'unit') unit = clamp(parseInt(v) || 16, 1, 64);
      if (k === 'loop') loop = !/^(no|off|false|0)$/i.test(v);
      return;
    }
    if ((m = line.match(/^([eBGDAEbgdaPVW])\s*[|::](.*)$/))) {
      let n = m[1];
      if (/[bgda]/.test(n)) n = n.toUpperCase();
      if (n in block) flush();
      block[n] = m[2].replace(/\|/g, '').replace(/\s+$/, '').replace(/ /g, '-');
      return;
    }
    throw new Error(T('{0}行目を読めません: {1}', i + 1, line.slice(0, 30)));
  });
  flush();
  const q = 4 / unit; // 1文字あたりの拍
  const width = rows.e.length;
  if (!width) throw new Error(T('TAB譜の行が見つかりません(例: e|--0--3--|)'));
  const notes = [];
  names.forEach((name, si) => {
    const r = rows[name];
    let last = null, i = 0, link = null;
    const close = at => { if (last && last.d == null) last.d = Math.max(q * 0.5, (at - last.c) * q); };
    const add = (c, f, how) => {
      if (f > FRETS) throw new Error(T('{0}弦: {1}フレットはありません(最大{2})', si + 1, f, FRETS));
      close(c);
      const g = parseInt(rows.V[c]);
      last = { t: c * q, c, s: si + 1, f, d: null, v: g >= 1 ? 0.15 + g * 0.09 : c * q % 1 === 0 ? 0.76 : 0.66, how, pm: rows.P[c] && rows.P[c] !== '-' ? 0.55 : 0, vib: 0, dir: (c * q * 4) % 2 >= 1 ? -1 : 1 };
      notes.push(last);
    };
    while (i < r.length) {
      const ch = r[i];
      let m;
      if (ch === '-') { i++; continue; }
      if ((m = r.slice(i).match(/^<(\d+(?:\.\d+)?)>/))) { add(i, +m[1], 'harm'); i += m[0].length; link = null; continue; }
      if ((m = r.slice(i).match(/^\d{1,2}/))) {
        // 隣り合う2桁が 22 を超えたら別々の1桁とみなす
        const tok = +m[0] > FRETS ? m[0][0] : m[0];
        if (link === 'b' || link === 'r') {
          const at = (i - 1 - last.c) * q;
          last.bend ??= [[0, 0]];
          last.bend.push([at, last.bend.at(-1)[1]], [at + q * 1.5, +tok - last.f]);
        } else {
          add(i, +tok, link ?? 'pick');
        }
        link = null; i += tok.length; continue;
      }
      if (ch === 'x' || ch === 'X') { add(i, 0, 'mute'); last.v *= 0.8; }
      else if (ch === '.') close(i);
      else if (!last) throw new Error(T('{0}弦: 「{1}」の前に音がありません', si + 1, ch));
      else if (ch === '~') { last.vib = 0.35; last.vibAt ??= (i - last.c) * q; }
      else if ('hp/\\br'.includes(ch)) link = { h: 'hammer', p: 'pull', '/': 'slide', '\\': 'slide', b: 'b', r: 'r' }[ch];
      else throw new Error(T('{0}弦: 「{1}」は使えない記号です', si + 1, ch));
      i++;
    }
    close(r.length);
  });
  const arm = [];
  [...rows.W].forEach((ch, c) => {
    if (ch === '-') return;
    if (/\d/.test(ch)) arm.push([c * q, ARM_DOWN * ch / 9]);
    else if (ch === '^') arm.push([c * q, ARM_UP]);
    else if (ch === 'r') arm.push([c * q, null]);
    else if (ch === '~') {
      // 1拍あたり4往復。直前の位置を中心に揺らす
      const base = arm.findLast(a => a[2] == null)?.[1] ?? 0;
      if (rows.W[c - 1] !== '~') arm.push([c * q, base, 1]);
      const n = Math.max(1, Math.round(q * 4));
      for (let i = 0; i < n; i++) arm.push([(c + (i + .5) / n) * q, base - 0.16, 1], [(c + (i + 1) / n) * q, base + 0.06, 1]);
      if (rows.W[c + 1] !== '~') arm.push([(c + 1) * q + 0.02, base, 1]);
    } else throw new Error(T('アームの行: 「{0}」は使えない記号です', ch));
  });
  for (const n of notes) delete n.c;
  notes.sort((a, b) => a.t - b.t || b.s - a.s);
  return { title, bpm, beats: width * q, loop, notes, arm: arm.map(a => a.slice(0, 2)) };
}

/** スコア → 時刻順の [秒, 種類, 弦0..5, a, b, c] */
export function compile(score, bpm = score.bpm) {
  const spb = 60 / bpm, ev = [];
  const push = (t, ty, s, a = 0, b = 0, c = 0) => ev.push([Math.max(0, t), ty, s, a, b, c]);
  const total = score.beats * spb;

  // 同時に鳴る音はストロークとしてわずかにずらす
  const strum = new Map();
  const groups = new Map();
  for (const n of score.notes) {
    const k = n.t.toFixed(4);
    groups.has(k) ? groups.get(k).push(n) : groups.set(k, [n]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const dir = g[0].dir ?? 1;
    const gap = Math.min(0.009, (spb / 4) * 0.06);
    [...g].sort((a, b) => (b.s - a.s) * dir).forEach((n, i) => strum.set(n, i * gap));
  }

  for (let s = 1; s <= 6; s++) {
    const line = score.notes.filter(n => n.s === s).sort((a, b) => a.t - b.t);
    let palm = 0, bent = false, vib = false;
    line.forEach((n, i) => {
      const t0 = n.t * spb + (strum.get(n) ?? 0);
      const prev = line[i - 1], next = line[i + 1];
      const joined = prev && prev.how !== 'mute' && prev.t + prev.d >= n.t - 1e-6;
      const how = ['hammer', 'pull', 'slide'].includes(n.how) && !joined ? 'pick' : n.how;
      const prep = joined ? 0.012 : Math.min(0.03, t0);
      const x = s - 1;
      if (n.pm !== palm) push(t0 - 0.008, EV.PALM, x, palm = n.pm);
      if (bent) { push(t0 - (how === 'pick' ? prep : 0), EV.BEND, x, 0, 0.004); bent = false; }
      if (vib) { push(t0, EV.VIB, x, 0, 5); vib = false; }

      if (how === 'mute') {
        push(t0 - 0.012, EV.DAMP, x, 1e6);
        push(t0, EV.PICK, x, n.v * (n.dir ?? 1));
      } else if (how === 'harm') {
        push(t0 - prep, EV.LIFT, x);
        push(t0 - 0.004, EV.TOUCH, x, n.f);
        push(t0, EV.PICK, x, n.v * (n.dir ?? 1));
        push(t0 + 0.05, EV.LIFT, x);
      } else if (how === 'slide') {
        const ramp = Math.min(0.12, Math.max(0.03, prev.d * spb * 0.5), 0.02 + 0.02 * Math.abs(n.f - prev.f));
        push(t0 - ramp, EV.PRESS, x, n.f, ramp, 0.004);
      } else if (how === 'hammer') {
        push(t0, EV.PRESS, x, n.f, 0, 0.0025);
      } else if (how === 'pull') {
        push(t0, EV.PRESS, x, n.f, 0, 0.002);
        // 離す指が弦をわずかに引っかける
        push(t0 + 0.0005, EV.PICK, x, -0.3 * n.v, 0.45);
      } else {
        if (n.f === 0) push(t0 - prep, EV.LIFT, x);
        push(t0 - prep, EV.PRESS, x, n.f, 0, 0.005);
        push(t0, EV.PICK, x, n.v * (n.dir ?? 1), n.pickPos ? n.pickPos / 1000 : 0);
      }

      if (n.bend?.length) {
        let pt = 0;
        for (const [bt, bv] of n.bend) {
          if (bt <= 0) push(t0 - 0.002, EV.BEND, x, bv, 0.002);
          else push(t0 + pt * spb, EV.BEND, x, bv, Math.max(0.004, (bt - pt) * spb));
          pt = Math.max(0, bt);
        }
        bent = true;
      }
      if (n.vib) {
        push(t0 + Math.max(n.vibAt != null ? n.vibAt * spb : 0, Math.min(0.12, n.d * spb * 0.3)), EV.VIB, x, n.vib, n.vibRate ?? 5.4);
        vib = true;
      }
      // 次の音が続けて鳴らないなら指を離して止める
      const end = (n.t + n.d) * spb;
      const gap = next ? next.t * spb - end : Infinity;
      if (gap > 0.035) push(Math.max(t0 + 0.03, end - 0.01), EV.DAMP, x, 0.25);
    });
    // ループの頭に状態を持ち越さない
    if (palm) push(total - 0.004, EV.PALM, s - 1, 0);
    if (bent) push(total - 0.002, EV.BEND, s - 1, 0, 0.002);
    if (vib) push(total - 0.002, EV.VIB, s - 1, 0, 5);
  }
  let armT = 0, armV = 0;
  for (const [b, v] of score.arm ?? []) {
    const t = b * spb;
    if (v === null) push(t, EV.ARM, 0, 0, 0, 1);
    else if (v !== armV) push(armT, EV.ARM, 0, v, t - armT);
    [armT, armV] = [t, v ?? 0];
  }
  if (armV) push(total - 0.004, EV.ARM, 0, 0, 0.004);
  ev.forEach((e, i) => e.push(i));
  ev.sort((a, b) => a[0] - b[0] || a[6] - b[6]);
  return { events: ev.map(e => e.slice(0, 6)), length: total };
}

/** 半音番号の和音を弦に割り当てる。hand は直前の手の位置(フレット) */
export function finger(pitches, hand, busy = new Set()) {
  let best = null;
  const ps = [...new Set(pitches)].sort((a, b) => b - a).slice(0, 6);
  const go = (i, used, cur, cost, lo, hi) => {
    if (best && cost >= best.cost) return;
    if (i === ps.length) { best = { cost, cur: [...cur] }; return; }
    for (let s = 0; s < 6; s++) {
      const f = ps[i] - OPEN[s];
      if (used & (1 << s) || f < 0 || f > FRETS) continue;
      const nlo = f ? Math.min(lo, f) : lo, nhi = f ? Math.max(hi, f) : hi;
      const span = nhi - nlo;
      const c = (f ? Math.abs(f - hand) * 1 + (f > 15 ? 2 : 0) : 1.5) + (span > 4 ? 12 * (span - 4) : 0) + (busy.has(s) ? 6 : 0) + (i && cur.length && cur.at(-1).s > s + 1 ? 3 : 0);
      cur.push({ s: s + 1, f });
      go(i + 1, used | (1 << s), cur, cost + c, nlo, nhi);
      cur.pop();
    }
    go(i + 1, used, cur, cost + 60, lo, hi); // 弾けない音は省く
  };
  go(0, 0, [], 0, 99, 0);
  return best?.cur ?? [];
}

/** 標準MIDIファイル(.mid) */
export function fromMidi(buf, name = '') {
  const d = new DataView(buf), u8 = new Uint8Array(buf);
  const tag = p => String.fromCharCode(...u8.subarray(p, p + 4));
  if (u8.length < 14 || tag(0) !== 'MThd') throw new Error(T('MIDIファイルではありません'));
  const div = d.getUint16(12);
  if (div & 0x8000) throw new Error(T('SMPTE形式のMIDIには対応していません'));
  const parts = new Map(); // "トラック:チャンネル"
  const tempos = [];
  let p = 8 + d.getUint32(4), tr = 0;
  while (p + 8 <= u8.length) {
    const len = d.getUint32(p + 4), end = Math.min(u8.length, p + 8 + len);
    if (tag(p) === 'MTrk') {
      let q = p + 8, t = 0, st = 0;
      const vlq = () => { let v = 0, b; do { b = u8[q++]; v = v * 128 + (b & 127); } while (b & 128 && q < end); return v; };
      while (q < end) {
        t += vlq();
        if (u8[q] & 128) st = u8[q++];
        if (st === 0xff) {
          const ty = u8[q++], n = vlq();
          if (ty === 0x51 && n === 3) tempos.push([t, (u8[q] << 16) | (u8[q + 1] << 8) | u8[q + 2]]);
          q += n; continue;
        }
        if (st >= 0xf0) { q += vlq(); continue; }
        const c = st & 15, k = st >> 4, a = u8[q++], b = k === 12 || k === 13 ? 0 : u8[q++];
        const id = `${tr}:${c}`;
        if (!parts.has(id)) parts.set(id, { c, prog: 0, notes: [], on: new Map(), pb: [] });
        const g = parts.get(id);
        if (k === 9 && b) {
          const n = { t, p: a, v: b / 127, e: null };
          g.on.set(a, n); g.notes.push(n);
        } else if (k === 8 || k === 9) {
          const n = g.on.get(a);
          if (n) { n.e = t; g.on.delete(a); }
        } else if (k === 12) g.prog = a;
        else if (k === 14) g.pb.push([t, ((b * 128 + a) - 8192) / 8192 * 2]);
      }
    }
    p = end; tr++;
  }
  const cand = [...parts.values()].filter(g => g.c !== 9 && g.notes.length);
  if (!cand.length) throw new Error(T('音符の入ったトラックがありません'));
  const rank = g => g.notes.length + (g.prog >= 24 && g.prog <= 31 ? 1e6 : 0);
  const g = cand.sort((a, b) => rank(b) - rank(a))[0];
  tempos.sort((a, b) => a[0] - b[0]);
  const bpm0 = 60e6 / (tempos[0]?.[1] ?? 500000);
  // テンポ変化は最初のテンポを基準にした拍へ畳み込む
  const map = tempos.length && tempos[0][0] === 0 ? tempos : [[0, tempos[0]?.[1] ?? 500000], ...tempos];
  const beat = t => {
    let s = 0;
    for (let i = 0; i < map.length && map[i][0] < t; i++) s += (Math.min(t, map[i + 1]?.[0] ?? Infinity) - map[i][0]) / div * map[i][1];
    return s / map[0][1];
  };
  const out = [];
  let hand = 5;
  const ns = g.notes.sort((a, b) => a.t - b.t);
  const tol = div / 32;
  let skipped = 0;
  for (let i = 0; i < ns.length;) {
    let j = i;
    while (j < ns.length && ns[j].t - ns[i].t <= tol) j++;
    const grp = ns.slice(i, j).map(n => {
      let k = n.p;
      while (k < 40) k += 12;
      while (k > 64 + FRETS) k -= 12;
      return { ...n, k };
    });
    const busy = new Set(out.filter(o => o.t + o.d > beat(ns[i].t) + 0.02).map(o => o.s - 1));
    const got = finger(grp.map(n => n.k), hand, busy);
    for (const n of grp) {
      const hit = got.find(q => OPEN[q.s - 1] + q.f === n.k && !q.done);
      if (!hit) { skipped++; continue; }
      hit.done = true;
      const t = beat(n.t), e = beat(n.e ?? n.t + div);
      const note = { t, s: hit.s, f: hit.f, d: Math.max(0.05, e - t), v: n.v, how: 'pick', pm: 0, vib: 0 };
      const before = g.pb.filter(b => b[0] <= n.t).at(-1)?.[1] ?? 0;
      const during = g.pb.filter(b => b[0] > n.t && b[0] < (n.e ?? n.t + div));
      if (before || during.length) note.bend = [[0, before], ...during.map(b => [beat(b[0]) - t, b[1]])];
      out.push(note);
    }
    const fr = got.filter(q => q.f).map(q => q.f);
    if (fr.length) hand += (Math.min(...fr) + 1 - hand) * 0.6;
    i = j;
  }
  const beats = Math.ceil(out.reduce((m, n) => Math.max(m, n.t + n.d), 1) / 4) * 4;
  return { title: name, bpm: Math.round(bpm0 * 100) / 100, beats, loop: true, notes: out, skipped };
}
