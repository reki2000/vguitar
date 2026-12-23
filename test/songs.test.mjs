import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../tools/render.mjs';
import { parseScore } from '../web/js/score.js';
import { PRESETS } from '../web/js/params.js';
import { SONGS } from '../web/js/songs.js';

const stat = x => { let p = 0, s = 0; for (const v of x) { assert.ok(Number.isFinite(v)); p = Math.max(p, Math.abs(v)); s += v * v; } return { p, r: 20 * Math.log10(Math.sqrt(s / x.length)) }; };

for (const s of SONGS) test(`曲: ${s.text.match(/title: (.*)/)[1]}`, () => {
  const [l] = render(parseScore(s.text), PRESETS.find(p => p.name === s.preset).state, 0);
  const q = stat(l);
  console.log('peak', q.p.toFixed(2), 'rms', q.r.toFixed(1));
  assert.ok(q.p > .1 && q.p <= 1);
});
