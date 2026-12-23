import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOTS, TYPES, pc, split, voicing, keyChords } from '../web/js/chords.js';
import { crossed, strength } from '../web/js/stage.js';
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
