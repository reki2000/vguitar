// 同梱曲を実際に鳴らす検査。重いので songs-*.test.mjs から4分割して並列に走らせる
import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../tools/render.mjs';
import { parseScore } from '../web/js/score.js';
import { PRESETS } from '../web/js/params.js';
import { SONGS } from '../web/js/songs.js';

export function check(part, of) {
  SONGS.forEach((s, i) => i % of === part && test(`曲${i}: ${s.text.match(/title: (.*)/)[1]}`, () => {
    const [l] = render(parseScore(s.text), PRESETS.find(p => p.name === s.preset).state, 0);
    let pk = 0, sq = 0;
    for (const v of l) { if (!Number.isFinite(v)) assert.fail('数値でない'); pk = Math.max(pk, Math.abs(v)); sq += v * v; }
    const r = 10 * Math.log10(sq / l.length);
    console.log(`曲${i} peak ${pk.toFixed(2)} rms ${r.toFixed(1)}`);
    assert.ok(pk > .1 && pk <= 1 && r > -34 && r < -9, `peak ${pk} rms ${r}`);
  }));
}
