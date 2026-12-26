import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOTS, TYPES, TYPE_GROUPS, pc, split, voicing, voicings, placeOf, fingers, keyChords } from '../web/js/chords.js';
import { wobble } from '../web/js/stage.js';
import { crossed, strength, stroke } from '../web/js/strum.js';
import { SCALES, scaleGrid, backing, backingEvents } from '../web/js/scales.js';
import { trigger } from '../web/js/scope.js';
import { bendOf, columnOf } from '../web/js/solo.js';
import { OPEN } from '../web/js/score.js';

test('全コードの全ポジション: 構成音がそろい、最低音は根音で、左手1本に収まる', () => {
  for (const r of ROOTS) for (const [t, d] of Object.entries(TYPES)) {
    const all = voicings(r + t);
    assert.ok(all.length >= 2, `${r}${t} の押さえ方が少ない`);
    for (const v of all) {
      const notes = v.map((f, i) => f === null ? null : OPEN[5 - i] + f).filter(n => n !== null);
      const got = new Set(notes.map(n => (n - pc(r) + 120) % 12)), at = `${r}${t} ${v}`;
      assert.ok([...got].every(x => d.tones.includes(x)), `${at} に余計な音`);
      assert.ok(d.tones.every(x => got.has(x) || d.opt.includes(x)), `${at} に足りない音`);
      assert.equal((notes[0] - pc(r)) % 12, 0, `${at} の最低音`);
      const fr = v.filter(f => f);
      assert.ok(Math.max(...fr) - Math.min(...fr) <= 4 && Math.max(...fr) <= 17 && fingers(v) <= 4, at);
    }
    // 低い順に並び、ポジションを上げると上の押さえ方が選ばれる
    const p = all.map(placeOf);
    assert.ok(p.every((x, i) => !i || x > p[i - 1]), `${r}${t} ${p}`);
    all.forEach(v => assert.equal(voicing(r + t, placeOf(v)), v));
  }
});
test('選択肢に全種類が1回ずつ出る', () => {
  assert.deepEqual(TYPE_GROUPS.flatMap(g => g[1]).sort(), Object.keys(TYPES).sort());
});
test('よく使う形は定番どおり', () => {
  const f = n => voicing(n).map(x => x ?? 'x').join('');
  assert.deepEqual(['C', 'G', 'Am', 'F', 'D7'].map(f), ['x32010', '320003', 'x02210', '133211', 'xx0212']);
});
test('キーごとの16個は重複なく、すべて押さえられる', () => {
  assert.deepEqual(keyChords('C').slice(0, 4), ['C', 'G', 'Am', 'F']);
  assert.deepEqual(keyChords('Am').slice(0, 4), ['Am', 'F', 'C', 'G']);
  assert.ok(keyChords('F').includes('Bb'));
  for (const r of ROOTS) for (const m of ['', 'm']) {
    const k = keyChords(r + m);
    assert.equal(new Set(k).size, 16);
    k.forEach(voicing);
  }
  assert.equal(split('H7'), null);
  assert.equal(split('Cfoo'), null);
});
test('なぞって横切る弦を、順番どおり1回ずつ拾う', () => {
  const s = (a, b) => crossed(a, b).map(x => x[0]);
  assert.deepEqual(s(-.5, 5.5), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(s(5.5, -.5), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(s(1.2, 1.8), []);
  assert.deepEqual(s(2, 2), []);
  for (const path of [[-.5, 1, 1, 2.4, 3, 5.5], [5.5, 4, 4, 2.2, 1, -.5]]) {
    const all = path.slice(1).flatMap((y, i) => s(path[i], y));
    assert.deepEqual([...all].sort(), [1, 2, 3, 4, 5, 6], String(all));
  }
  assert.ok(crossed(-.5, 5.5).every(([, f], i, a) => f >= 0 && f <= 1 && (!i || f > a[i - 1][1])));
  assert.ok(strength(5) < strength(40) && strength(1e4) === 1);
});

test('全キー×全スケール×全位置: 並ぶのはスケールの音だけで、左から右へ高くなる', () => {
  for (const r of ROOTS) for (const k in SCALES) for (const b of [2, 5, 9]) {
    const g = scaleGrid(r, k, b);
    assert.equal(g.length, 4);
    for (const row of g) {
      assert.equal(row.length, 7, `${r} ${k} ${b}`);
      row.forEach((n, i) => {
        const d = (OPEN[n.s - 1] + n.f - pc(r) + 120) % 12;
        assert.ok(SCALES[k].steps.includes(d) && n.f >= 1 && n.f <= 22 && n.root === (d === 0) && (!i || n.f > row[i - 1].f));
      });
    }
  }
});
test('全キー×全スケールの伴奏が作れ、コードの根音はスケールの中にある', () => {
  for (const r of ROOTS) for (const k in SCALES) {
    assert.ok(SCALES[k].prog.every(([d]) => SCALES[k].steps.includes(d) || ['minorPenta', 'majorPenta'].includes(k)), k);
    for (const st of ['ballad', 'rock', 'shuffle']) {
      const s = backing(r, k, st), { events, length } = backingEvents(r, k, st);
      assert.ok(s.notes.length >= 32 && length > 5 && length < 30 && events.length > 32, `${r} ${k} ${st}`);
    }
  }
});
test('チョーキング量と列の移り変わり', () => {
  assert.equal(bendOf(0.1), 0);
  assert.ok(Math.abs(bendOf(-0.9) - bendOf(0.9)) < 1e-9 && bendOf(0.9) > 1.9 && bendOf(5) === 3);
  assert.equal(columnOf(3.1, 2), 2);
  assert.equal(columnOf(3.3, 2), 3);
  assert.equal(columnOf(-4, 2), 0);
  assert.equal(columnOf(99, 2), 6);
});
test('タブレット用の6段×8マスも、全キー×全スケールで埋まる', () => {
  for (const r of ROOTS) for (const k in SCALES) for (const b of [1, 7, 22]) {
    const g = scaleGrid(r, k, b, 6, 8);
    assert.ok(g.length === 6 && g.every(row => row.length === 8 && row.every((n, i) => n.f <= 22 && (!i || n.f > row[i - 1].f))), `${r} ${k} ${b}`);
  }
});
test('コードのビブラートは小さな動きを無視し、半音で頭打ち', () => {
  assert.equal(wobble(8), 0);
  assert.ok(wobble(-35) === 0.5 && wobble(500) === 1);
});
test('ポインタの動きを弦を弾く動作に直す: 触れて鳴らした弦は繰り返さず、先頭は待たせない', () => {
  const where = e => e, run = (from, ...es) => stroke({ getCoalescedEvents: () => es }, from, where);
  const { list, at } = run({ x: 100, y: -.5, t: 0 }, { x: 100, y: 1.5, t: 10 }, { x: 90, y: 2.5, t: 20 });
  assert.deepEqual(list.map(l => l.s), [1, 2, 3]);
  assert.ok(list[0].t === 0 && list[2].t > list[1].t && list[2].x === 90 && list.every(l => l.v < 0));
  assert.equal(at.y, 2.5);
  assert.deepEqual(run({ x: 0, y: .1, t: 0, last: 1 }, { x: 0, y: -.5, t: 10 }).list, []);
  assert.ok(run({ x: 0, y: .5, t: 0 }, { x: 0, y: -.5, t: 10 }).list[0].v > 0);
});
test('波形の窓は、弦の信号の山にそろえて切り出し、範囲をはみ出さない', () => {
  const n = 960, di = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i / 60) * (i === 2000 ? 2 : 1));
  const at = trigger(di, n);
  assert.ok(at >= 0 && at + n <= 4096);
  assert.ok(trigger(new Float32Array(4096), n) === 0);
  di[4000] = 9;
  assert.ok(trigger(di, n) + n <= 4096);
});
