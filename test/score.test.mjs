import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScore, fromMidi, compile, finger, EV, OPEN } from '../web/js/score.js';
import { SONGS } from '../web/js/songs.js';
import { PRESETS, normalize, blank } from '../web/js/params.js';

test('同梱曲はすべて読め、段ごとに小節の長さがそろう', () => {
  for (const s of SONGS) {
    const p = parseScore(s.text);
    assert.ok(p.notes.length > 3, p.title);
    assert.equal(p.beats % 4, 0, p.title);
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
});
