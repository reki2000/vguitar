import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScore, fromMidi, compile, finger, EV, OPEN } from '../web/js/score.js';
import { SONGS } from '../web/js/songs.js';
import { tab, pitch } from '../web/js/tabmaker.js';
import { PRESETS, normalize, blank } from '../web/js/params.js';

test('同梱曲はすべて読め、どの行も同じ長さの小節でそろう', () => {
  const titles = SONGS.map(s => s.text.match(/title: (.*)/)[1]);
  assert.equal(new Set(titles).size, titles.length);
  for (const s of SONGS) {
    const p = parseScore(s.text);
    assert.ok(p.notes.length > 3, p.title);
    for (const block of s.text.split(/\n\n+/).slice(1)) {
      const w = new Set(block.trim().split('\n').filter(l => /^[eBGDAEPV]\|/.test(l)).map(l => l.replace(/\|/g, '').length));
      assert.equal(w.size, 1, `${p.title}\n${block}`);
    }
    assert.ok(PRESETS.some(q => q.name === s.preset), s.preset);
    const { events, length } = compile(p);
    assert.ok(events.every((e, i) => e.every(Number.isFinite) && e[0] <= length + .3 && (!i || events[i - 1][0] <= e[0])));
  }
});

test('TABの奏法', () => {
  const { notes: n } = parseScore('B|5h7p5/9-|\nG|7b9r7~x.|');
  const b = n.filter(x => x.s === 2), g = n.filter(x => x.s === 3);
  assert.deepEqual(b.map(x => [x.f, x.how]), [[5, 'pick'], [7, 'hammer'], [5, 'pull'], [9, 'slide']]);
  assert.equal(g[0].bend.at(-1)[1], 0);
  assert.equal(Math.max(...g[0].bend.map(x => x[1])), 2);
  assert.ok(g[0].vib > 0);
  assert.equal(g[1].how, 'mute');
  assert.ok(g[1].d <= .25);
});

test('壊れた入力は理由つきで断る', () => {
  assert.throws(() => parseScore(''), /空/);
  assert.throws(() => parseScore('hello'), /1行目/);
  assert.throws(() => parseScore('e|--30--|'.replace('30', '3q')), /使えない/);
  assert.throws(() => parseScore('{"notes":[{"t":0,"s":9,"f":1}]}'), /s\(弦\)/);
  assert.throws(() => parseScore('{"notes":'), /JSON/);
  assert.throws(() => fromMidi(new ArrayBuffer(4)), /MIDI/);
});

test('MIDI: 音の高さ・拍・テンポ・ベンド', () => {
  const ev = [0, 0xff, 0x51, 3, 0x09, 0x27, 0xc0, /*100bpm*/
    0, 0x90, 40, 100, 0, 52, 100, 0, 56, 100, 96, 0x80, 40, 0, 0, 52, 0, 0, 56, 0,
    0, 0x90, 64, 90, 48, 0xe0, 0, 0x7f, 48, 0x80, 64, 0, 0, 0xff, 0x2f, 0];
  const b = Uint8Array.from([...Buffer.from('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...Buffer.from('MTrk'), 0, 0, 0, ev.length, ...ev]);
  const s = fromMidi(b.buffer);
  assert.equal(s.bpm, 100);
  assert.deepEqual(s.notes.map(n => OPEN[n.s - 1] + n.f).sort(), [40, 52, 56, 64]);
  const last = s.notes.at(-1);
  assert.equal(last.t, 1);
  assert.ok(Math.abs(last.bend.at(-1)[1] - 2) < .05);
});

test('和音は別々の弦の、手の届く範囲に割り当てる', () => {
  const g = finger([40, 47, 52, 56, 59, 64], 1);
  assert.deepEqual(g.map(x => x.f).sort(), [0, 0, 0, 1, 2, 2]);
  assert.equal(new Set(g.map(x => x.s)).size, 6);
});

test('ミュートのあとの音は止めた指を外してから弾く', () => {
  const { events } = compile(parseScore('D|x-0-|'));
  const i = events.findIndex(e => e[1] === EV.DAMP), j = events.findIndex((e, k) => k > i && e[1] === EV.LIFT);
  const last = events.findLastIndex(e => e[1] === EV.PICK);
  assert.ok(i >= 0 && j > i && last > j);
});

test('設定の正規化', () => {
  const s = normalize({ guitar: { volume: 9, switch: 'x' }, fx: { delay: { on: 1, time: -3 } }, order: ['reverb', 'nope', 'reverb'] });
  assert.equal(s.guitar.volume, 1);
  assert.equal(s.guitar.switch, 1);
  assert.equal(s.fx.delay.time, 0);
  assert.equal(s.order[0], 'reverb');
  assert.equal(s.order.length, blank().order.length);
  assert.deepEqual(normalize(null), blank());
  // ダブラーとマスターEQ がなかった頃の保存データ: 隣の後ろに入り、マスターEQ は最後
  const old = normalize({ order: ['delay', 'trem', 'reverb', 'wah', 'comp', 'od', 'dist', 'phaser', 'amp', 'chorus', 'flanger'] }).order;
  assert.equal(old[old.indexOf('trem') + 1], 'double');
  assert.equal(old.at(-1), 'eq');
  assert.equal(normalize({ order: ['eq', 'reverb'] }).order.at(-1), 'eq');
});

test('音名で書いたメロディが、同じ高さ・拍のTAB譜になる', () => {
  const src = 'A4/2 C5/1 E5/1 D#5/4 r/2 G4/6';
  for (const o of [{ pos: 0 }, { pos: 5 }, { pos: 9, max: 3 }]) {
    const { notes } = parseScore(tab({ title: 't', bpm: 100, parts: [{ notes: src, ...o }] }));
    assert.deepEqual(notes.map(n => [OPEN[n.s - 1] + n.f, n.t]), [['A4', 0], ['C5', .5], ['E5', .75], ['D#5', 1], ['G4', 2.5]].map(([p, t]) => [pitch(p), t]));
  }
});

test('TABの組み立ては、弦の衝突や小節の過不足を見逃さない', () => {
  const t = notes => tab({ title: 't', bpm: 100, parts: [].concat(notes).map(n => ({ notes: n })) });
  assert.throws(() => t(['1.5/16', '1.7/16']), /ぶつかって/);
  assert.throws(() => t('1.5/15'), /小節/);
  assert.throws(() => t('H4/16'), /./);
  // 隣り合う 1 と 2 を 12 と読み違えない
  assert.deepEqual(parseScore(t('1.1/1 1.2/1 1.12/1 1.1/13')).notes.map(n => n.f), [1, 2, 12, 1]);
});

test('アームの行と arm の指定', () => {
  const p = parseScore('bpm:60\ne|5---------------|\nW|0---9--r--~~----|');
  assert.deepEqual(p.arm.slice(0, 3), [[0, 0], [1, -1.6], [1.75, null]].map(([t, v]) => [t, v === 0 ? p.arm[0][1] : v]));
  assert.ok(p.arm.slice(3).every(a => a[1] >= -.2 && a[1] <= .1));
  const ev = compile(p).events.filter(e => e[1] === EV.ARM);
  assert.deepEqual(ev[0], [0, EV.ARM, 0, -1.6, 1, 0]);
  assert.equal(ev[1][5], 1);
  assert.throws(() => parseScore('{"notes":[],"arm":[[0,"x"]]}'), /arm/);
  assert.equal(parseScore('{"notes":[],"arm":[[1,-9]]}').arm[0][1], -1.6);
});
