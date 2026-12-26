import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EN, T } from '../web/js/i18n.js';
import { SONGS } from '../web/js/songs.js';
import { PRESETS } from '../web/js/params.js';
import { SCALES, BACKINGS } from '../web/js/scales.js';
import { TYPES, TYPE_GROUPS } from '../web/js/chords.js';

const JA = /[ぁ-んァ-ヶ一-龠]/;
const web = new URL('../web/', import.meta.url), read = f => readFileSync(new URL(f, web), 'utf8');
const need = (s, at) => { if (JA.test(s)) assert.ok(EN[s], `${at}: 英訳がない: ${s}`); };

test('画面に出す日本語には、すべて英訳がある', () => {
  for (const f of readdirSync(new URL('js/', web)).filter(f => f !== 'i18n.js')) {
    const src = read('js/' + f);
    // T(…) の中の文字列(条件で選ぶものも含む)と、つまみの名前
    for (const [, a] of src.matchAll(/\bT\(((?:[^()'`]|'[^']*')*)/g)) for (const [, s] of a.matchAll(/'([^']*)'/g)) need(s, f);
    for (const [, s] of src.matchAll(/\b(?:knob|sw)\('\w+', '([^']+)'/g)) need(s, f);
  }
  for (const s of SONGS) { need(s.cat, 'songs'); need(s.text.match(/title: (.*)/)[1], 'songs'); }
  for (const x of [...PRESETS, ...Object.values(SCALES), ...Object.values(TYPES)]) need(x.name, 'name');
  for (const s of [...Object.values(BACKINGS), ...TYPE_GROUPS.map(g => g[0])]) need(s, 'list');
});
test('HTML の日本語は英訳があるか、lang で書き分けてある', () => {
  const html = read('index.html').replace(/^[\s\S]*<body>/, '').replace(/<div lang="ja">[\s\S]*?<\/div>/g, '');
  for (const [, s] of html.matchAll(/>([^<]+)</g)) need(s.trim(), 'html');
  for (const [, s] of html.matchAll(/aria-label="([^"]+)"/g)) need(s, 'html');
});
test('訳は差し込み口がそろい、日本語が残っていない', () => {
  const holes = s => [...s.matchAll(/\{\d\}/g)].map(m => m[0]).sort().join();
  for (const [ja, en] of Object.entries(EN)) { assert.ok(!JA.test(en), en); assert.equal(holes(en), holes(ja), ja); }
  assert.equal(T('ミドル##音域'), 'ミドル');
  assert.equal(T('{0}弦{1}フレット', 3, 7), '3弦7フレット');
});
