// 曲をファイルへ書き出す: node tools/render.mjs <曲番号 | ファイル> <プリセット番号> out.wav
import { readFileSync, writeFileSync } from 'node:fs';
import { compile, parseScore, fromMidi } from '../web/js/score.js';
import { PRESETS, UNIT, toMessages } from '../web/js/params.js';
import { SONGS } from '../web/js/songs.js';

export function render(score, state, tail = 1.5, sr = 48000) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../web/engine.wasm', import.meta.url))), {}).exports;
  x.vg_init(sr);
  for (const [u, p, v] of toMessages(state)) x.vg_param(u, p, v);
  state.order.forEach((id, i) => x.vg_order(i, UNIT[id].unit));
  const { events, length } = compile(score);
  const n = Math.ceil((length + tail) * sr), out = [new Float32Array(n), new Float32Array(n)];
  let i = 0, k = 0;
  while (i < n) {
    while (k < events.length && Math.round(events[k][0] * sr) <= i) x.vg_event(...events[k++].slice(1));
    let m = Math.min(128, n - i);
    if (k < events.length) m = Math.min(m, Math.round(events[k][0] * sr) - i);
    x.vg_render(m);
    for (const c of [0, 1]) out[c].set(new Float32Array(x.memory.buffer, x.vg_out(c), m), i);
    i += m;
  }
  return out;
}
export function wav([l, r], sr = 48000) {
  const b = Buffer.alloc(44 + l.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(l.length * 4, 40);
  for (let i = 0; i < l.length; i++) { b.writeInt16LE(Math.round(l[i] * 32767), 44 + i * 4); b.writeInt16LE(Math.round(r[i] * 32767), 46 + i * 4); }
  return b;
}
if (process.argv[1]?.endsWith('render.mjs')) {
  const [song = '0', preset, file = 'out.wav'] = process.argv.slice(2);
  const s = SONGS[song];
  const score = s ? parseScore(s.text) : /\.midi?$/i.test(song) ? fromMidi(new Uint8Array(readFileSync(song)).buffer) : parseScore(readFileSync(song, 'utf8'));
  const p = PRESETS[preset || (s ? PRESETS.findIndex(q => q.name === s.preset) : 0)];
  writeFileSync(file, wav(render(score, p.state)));
  console.log(`${score.title} / ${p.name} → ${file}`);
}
