// 音作りのパラメータ一覧。unit と p の番号は dsp/src/lib.rs / fx.rs と対応する。
import { T } from './i18n.js';
const pct = v => String(Math.round(v * 100) / 10);
const expo = (lo, hi) => v => lo * (hi / lo) ** v;
const hz = (lo, hi) => v => `${expo(lo, hi)(v).toFixed(2)} Hz`;

const gain = v => { const d = Math.round(240 * (v - .5)) / 10; return `${d > 0 ? '+' : ''}${d.toFixed(1)} dB`; };

export const GUITAR = [
  { key: 'switch', p: 0, def: 1, min: 1, max: 5, step: 1 },
  { key: 'volume', p: 1, def: 1, name: T('ボリューム') },
  { key: 'tone', p: 2, def: 1, name: T('トーン') },
  { key: 'split', p: 3, def: 0, toggle: true, name: T('コイルタップ') },
  { key: 'pickPos', p: 5, def: 110, min: 25, max: 250, step: 1, name: T('ピック位置'), fmt: v => `${Math.round(v)} mm` },
  { key: 'pickHard', p: 6, def: 0.6, name: T('ピックの硬さ') },
  { key: 'action', p: 7, def: 1.8, min: 0.8, max: 3, step: 0.1, name: T('弦高'), fmt: v => `${v.toFixed(1)} mm` },
  { key: 'age', p: 8, def: 0.2, name: T('弦の古さ') },
  { key: 'puGap', p: 10, def: 3, min: 1.8, max: 6, step: 0.1, name: T('PUとの距離'), fmt: v => `${v.toFixed(1)} mm` },
  { key: 'cable', p: 4, def: 500, min: 100, max: 2500, step: 50, name: T('シールド容量'), fmt: v => `${Math.round(v)} pF` },
  { key: 'hum', p: 9, def: 0, name: T('ハムノイズ') },
  { key: 'master', p: 11, def: 0.7, name: T('音量') },
];

const knob = (key, name, def, fmt) => ({ key, name: T(name), def, fmt });
const sw = (key, name, def) => ({ key, name: T(name), def, toggle: true });

// ノブの並び順がそのまま p = 1, 2, … になる
export const UNITS = [
  { id: 'wah', unit: 1, name: T('オートワウ'), bg: '#46505a', ink: '#fff', knobs: [knob('sens', '感度', .5), knob('freq', '周波数', .4), knob('q', 'Q', .5), knob('mix', 'ミックス', 1)] },
  { id: 'comp', unit: 2, name: T('コンプレッサー'), bg: '#2f6fb5', ink: '#fff', knobs: [knob('sustain', 'サステイン', .45), knob('attack', 'アタック', .4), knob('level', 'レベル', .5)] },
  { id: 'od', unit: 3, name: T('オーバードライブ'), bg: '#3f9b57', ink: '#fff', knobs: [knob('drive', 'ドライブ', .5), knob('tone', 'トーン', .5), knob('level', 'レベル', .6)] },
  { id: 'dist', unit: 4, name: T('ディストーション'), bg: '#ee7a1f', ink: '#1b1206', knobs: [knob('dist', '歪み', .5), knob('tone', 'トーン', .45), knob('level', 'レベル', .5)] },
  { id: 'phaser', unit: 6, name: T('フェイザー'), bg: '#f3c934', ink: '#1b1706', knobs: [knob('rate', '速さ', .35, hz(.06, 8)), knob('depth', '深さ', .6), knob('fb', 'フィードバック', .3), knob('mix', 'ミックス', 1)] },
  { id: 'amp', unit: 5, name: T('アンプ'), bg: '#1a1a1c', ink: '#f4f1ea', knobs: [
    { key: 'type', name: T('種類'), def: 0, choices: [T('クリーン'), T('クランチ'), T('リード')] },
    knob('gain', 'ゲイン', .5), knob('bass', 'ベース', .5), knob('mid', 'ミドル##音域', .5), knob('treble', 'トレブル', .5), knob('master', 'マスター', .5), sw('cab', 'キャビ', 1)] },
  { id: 'chorus', unit: 7, name: T('コーラス'), bg: '#57b7d4', ink: '#07202a', knobs: [knob('rate', '速さ', .5, hz(.1, 6)), knob('depth', '深さ', .5), knob('mix', 'ミックス', .7)] },
  { id: 'flanger', unit: 8, name: T('フランジャー'), bg: '#7a57b8', ink: '#fff', knobs: [knob('rate', '速さ', .3, hz(.04, 5)), knob('depth', '深さ', .7), knob('manual', 'マニュアル', .4, v => `${(expo(.6, 7)(v)).toFixed(1)} ms`), knob('fb', 'フィードバック', .6)] },
  { id: 'trem', unit: 9, name: T('トレモロ'), bg: '#c9b28a', ink: '#241a08', knobs: [knob('rate', '速さ', .6, hz(1, 14)), knob('depth', '深さ', .6), knob('shape', '波形##揺れ', .2, v => T(v < .33 ? '丸い' : v < .67 ? '中間' : '四角い'))] },
  { id: 'double', unit: 12, name: T('ダブラー'), bg: '#2f9e8f', ink: '#fff', knobs: [knob('time', 'ずれ', .4, v => `${expo(10, 40)(v).toFixed(0)} ms`), knob('drift', '音程の揺れ', .4), knob('width', '広がり', 1), knob('mix', 'ミックス', .7)] },
  { id: 'delay', unit: 10, name: T('ディレイ'), bg: '#f1f1ee', ink: '#1a1a1c', knobs: [knob('time', 'タイム', .65, v => `${Math.round(expo(40, 1200)(v))} ms`), knob('fb', 'フィードバック', .35), knob('tone', 'トーン', .5), knob('mix', 'ミックス', .3), sw('pp', 'ピンポン', 0)] },
  { id: 'reverb', unit: 11, name: T('リバーブ'), bg: '#c4495f', ink: '#fff', knobs: [knob('decay', '長さ', .4, v => T('{0} 秒', expo(.4, 9)(v).toFixed(1))), knob('tone', 'トーン', .5), knob('mix', 'ミックス', .25),
    { key: 'type', name: T('種類'), def: 0, choices: [T('ホール'), T('プレート'), T('スプリング')] }] },
  // 並べ替えの対象にせず、いつも最後に置く。すべて中央なら素通し
  { id: 'eq', unit: 13, name: T('マスターEQ'), bg: '#d8dde0', ink: '#14181b', fixed: true, knobs: [knob('low', '低音', .5, gain), knob('mid', '中音', .5, gain), knob('high', '高音', .5, gain), knob('air', '超高音', .5, gain), knob('level', '音量', .5, gain)] },
];
export const UNIT = Object.fromEntries(UNITS.map(u => [u.id, u]));

export const show = (k, v) => k.fmt ? k.fmt(v) : k.choices ? k.choices[v] : pct(v);

/** 既定値だけの設定 */
export function blank() {
  return {
    guitar: Object.fromEntries(GUITAR.map(g => [g.key, g.def])),
    fx: Object.fromEntries(UNITS.map(u => [u.id, { on: u.id === 'amp' || !!u.fixed, ...Object.fromEntries(u.knobs.map(k => [k.key, k.def])) }])),
    order: UNITS.map(u => u.id),
  };
}

const num = (v, d, lo, hi) => typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : typeof v === 'boolean' ? +v : d;

/** 欠けた項目を既定値で埋め、範囲外の値を直す(古い保存データや外部JSONもここを通す) */
export function normalize(raw) {
  const s = blank(), r = raw && typeof raw === 'object' ? raw : {};
  for (const g of GUITAR) s.guitar[g.key] = num(r.guitar?.[g.key], g.def, g.min ?? 0, g.max ?? 1);
  s.guitar.switch = Math.round(s.guitar.switch);
  for (const u of UNITS) {
    const f = r.fx?.[u.id];
    if (!f) continue;
    s.fx[u.id].on = !!f.on;
    for (const k of u.knobs) {
      s.fx[u.id][k.key] = num(f[k.key], k.def, 0, k.choices ? k.choices.length - 1 : 1);
      if (k.choices || k.toggle) s.fx[u.id][k.key] = Math.round(s.fx[u.id][k.key]);
    }
  }
  if (Array.isArray(r.order)) {
    const seen = [...new Set(r.order)].filter(id => UNIT[id]);
    // 後から増えたペダルは、既定の並びでの隣が書いてあればそのすぐ後ろ、なければ末尾に入れる
    const given = new Set(seen);
    s.order.forEach((id, i) => { if (!given.has(id)) seen.splice(given.has(s.order[i - 1]) ? seen.indexOf(s.order[i - 1]) + 1 : seen.length, 0, id); });
    s.order = [...seen.filter(id => !UNIT[id].fixed), ...seen.filter(id => UNIT[id].fixed)];
  }
  return s;
}

/** 設定をエンジンへ送る [unit, p, 値] の列に直す */
export function toMessages(s) {
  const m = GUITAR.map(g => [0, g.p, s.guitar[g.key]]);
  for (const u of UNITS) {
    m.push([u.unit, 0, +s.fx[u.id].on]);
    u.knobs.forEach((k, i) => m.push([u.unit, i + 1, s.fx[u.id][k.key]]));
  }
  return m;
}

const P = (name, guitar, fx) => ({ name, state: normalize({ guitar, fx: Object.fromEntries(Object.entries(fx).map(([k, v]) => [k, { on: true, ...v }])) }) });
// name は曲や伴奏から引く鍵でもあるので日本語のまま持ち、画面に出すときに T() を通す
export const PRESETS = [
  P('きらめくクリーン', { switch: 4 }, { comp: { sustain: .4, level: .5 }, amp: { type: 0, gain: .35, bass: .5, mid: .45, treble: .6 }, chorus: { rate: .4, depth: .45, mix: .6 }, reverb: { decay: .45, mix: .28 } }),
  P('ハーフトーン・カッティング', { switch: 2, pickPos: 90, pickHard: .75 }, { comp: { sustain: .5, attack: .5, level: .55 }, amp: { type: 0, gain: .45, bass: .4, mid: .5, treble: .62 }, reverb: { decay: .2, mix: .12 } }),
  P('クランチ・リズム', { switch: 1, pickPos: 95 }, { amp: { type: 1, gain: .5, bass: .5, mid: .6, treble: .52, master: .5 }, reverb: { decay: .25, mix: .12 } }),
  P('ブルース・リード', { switch: 5, tone: .8, pickHard: .5 }, { od: { drive: .5, tone: .5, level: .62 }, amp: { type: 1, gain: .42, bass: .48, mid: .65, treble: .5 }, delay: { time: .62, fb: .25, mix: .18 }, reverb: { decay: .4, mix: .2 } }),
  P('ハードロック', { switch: 1, pickHard: .8, pickPos: 80 }, { od: { drive: .15, tone: .6, level: .7 }, amp: { type: 2, gain: .5, bass: .58, mid: .5, treble: .55, master: .45 }, double: { time: .4, drift: .35, width: 1, mix: .6 }, reverb: { decay: .2, mix: .08 } }),
  P('歌うリード', { switch: 1, tone: .75 }, { od: { drive: .35, tone: .5, level: .65 }, amp: { type: 2, gain: .55, bass: .5, mid: .7, treble: .48 }, delay: { time: .68, fb: .38, mix: .28, pp: 1 }, reverb: { decay: .5, mix: .22 } }),
  P('ジェットフランジャー', { switch: 1 }, { dist: { dist: .5, tone: .45, level: .4 }, amp: { type: 1, gain: .25 }, flanger: { rate: .2, depth: .85, manual: .45, fb: .75 }, reverb: { decay: .3, mix: .12 } }),
  P('轟音シューゲイズ', { switch: 4 }, { dist: { dist: .75, tone: .4, level: .45 }, amp: { type: 0, gain: .5, treble: .45 }, chorus: { rate: .25, depth: .8, mix: .8 }, delay: { time: .72, fb: .5, mix: .4, pp: 1 }, reverb: { decay: .8, mix: .6 } }),
  P('70年代フェイズ', { switch: 5 }, { od: { drive: .25, tone: .5, level: .6 }, phaser: { rate: .3, depth: .7, fb: .35 }, amp: { type: 1, gain: .3 }, delay: { time: .7, fb: .35, mix: .25 }, reverb: { mix: .2 } }),
  P('サーフ・トレモロ', { switch: 1, split: 1, pickPos: 60 }, { amp: { type: 0, gain: .45, treble: .62 }, trem: { rate: .65, depth: .6, shape: .1 }, reverb: { decay: .45, tone: .7, mix: .5, type: 2 } }),
  P('オートワウ・ファンク', { switch: 4 }, { wah: { sens: .5, freq: .4, q: .45 }, comp: { sustain: .4 }, amp: { type: 0, gain: .5 }, reverb: { decay: .2, mix: .1 } }),
  P('直結(アンプなし)', { switch: 5 }, { amp: { on: false } }),
];
