import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOTS, TYPES, pc, split, voicing, keyChords } from '../web/js/chords.js';
import { crossed, strength } from '../web/js/stage.js';
import { SCALES, scaleGrid, backing, backingEvents } from '../web/js/scales.js';
import { bendOf, columnOf } from '../web/js/solo.js';
import { OPEN } from '../web/js/score.js';

test('全コードの押さえ方: 構成音がそろい、最低音は根音', () => {
  for (const r of ROOTS) for (const [t, d] of Object.entries(TYPES)) {
    const v = voicing(r + t);
    const notes = v.map((f, i) => f === null ? null : OPEN[5 - i] + f).filter(n => n !== null);
    const got = new Set(notes.map(n => (n - pc(r) + 120) % 12));
    assert.ok([...got].every(x => d.tones.includes(x)), `${r}${t} ${v} に余計な音`);
    // 4和音では5度(7半音)を省く押さえ方がふつうにある
    assert.ok(d.tones.every(x => got.has(x) || (x === 7 && d.tones.length > 3)), `${r}${t} ${v} に足りない音`);
    assert.equal((notes[0] - pc(r)) % 12, 0, `${r}${t} の最低音`);
    const fr = v.filter(f => f);
    assert.ok(Math.max(...fr) - Math.min(...fr) <= 4 && Math.max(...fr) <= 15);
  }
});
test('キーごとの8個は重複なく、すべて押さえられる', () => {
  assert.deepEqual(keyChords('C').slice(0, 4), ['C', 'G', 'Am', 'F']);
  assert.deepEqual(keyChords('Am').slice(0, 4), ['Am', 'F', 'C', 'G']);
  assert.ok(keyChords('F').includes('Bb'));
  for (const r of ROOTS) for (const m of ['', 'm']) {
    const k = keyChords(r + m);
    assert.equal(new Set(k).size, 8);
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
