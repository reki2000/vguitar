import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../tools/render.mjs';
import { parseScore } from '../web/js/score.js';
import { PRESETS } from '../web/js/params.js';

const stat = x => { let p = 0, s = 0; for (const v of x) { assert.ok(Number.isFinite(v)); p = Math.max(p, Math.abs(v)); s += v * v; } return { p, r: 20 * Math.log10(Math.sqrt(s / x.length)) }; };

test('全プリセットが無音にも過大にもならず、音量がそろう', () => {
  const score = parseScore('bpm:120\ne|--------|\nB|--1---3-|\nG|--0---0-|\nD|2-------|\nA|3---3---|');
  const r = PRESETS.map(p => ({ n: p.name, ...stat(render(score, p.state, .5)[0]) }));
  for (const q of r) console.log(q.n, 'peak', q.p.toFixed(2), 'rms', q.r.toFixed(1), 'dB');
  for (const q of r) assert.ok(q.p > .08 && q.p < .99 && q.r > -34 && q.r < -10, JSON.stringify(q));
});
