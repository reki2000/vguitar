// 伴奏の再生。計算は別スレッドで先に済ませるので、弾いている間の負荷にはならない。
import { backingEvents } from './scales.js';
import { PRESETS, UNIT, toMessages } from './params.js';
import { T } from './i18n.js';

const TONE = { ballad: 'きらめくクリーン', rock: 'クランチ・リズム', shuffle: 'クランチ・リズム' };
const LEVEL = { ballad: 0.6, rock: 0.4, shuffle: 0.45 };

export class Backing {
  #job = 0; #worker = null; #src = null; #cache = new Map();
  constructor(engine) { this.engine = engine; }

  /** 用意できしだい鳴らす。tell(文字列 | null) に進み具合を伝える */
  async play(root, scale, style, tell) {
    this.stop();
    if (style === 'none') return tell(null);
    const job = this.#job, key = [root, scale, style].join();
    try {
      await this.engine.start();
      const buf = this.#cache.get(key) ?? await this.#render(root, scale, style, p => job === this.#job && tell(T('伴奏を準備中 {0}%', Math.round(p * 100))));
      if (job !== this.#job) return;
      this.#cache.set(key, buf);
      if (this.#cache.size > 4) this.#cache.delete(this.#cache.keys().next().value);
      const { ctx } = this.engine, gain = new GainNode(ctx, { gain: LEVEL[style] });
      this.#src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
      this.#src.connect(gain).connect(this.engine.out);
      // ギターと重なっても割れないよう、全体を下げる
      this.engine.out.gain.setTargetAtTime(0.65, ctx.currentTime, 0.03);
      this.#src.start();
      tell(null);
    } catch (e) { if (job === this.#job) tell(T('伴奏を用意できません: {0}', e.message)); }
  }
  stop() {
    this.#job++;
    this.#worker?.terminate(); this.#worker = null;
    if (this.#src) { this.#src.stop(); this.#src = null; this.engine.out.gain.setTargetAtTime(1, this.engine.ctx.currentTime, 0.03); }
  }
  get playing() { return !!this.#src; }

  #render(root, scale, style, progress) {
    const { ctx, wasm } = this.engine, st = PRESETS.find(p => p.name === TONE[style]).state;
    const { events, length } = backingEvents(root, scale, style);
    const w = this.#worker = new Worker(new URL('../render-worker.js', import.meta.url));
    return new Promise((ok, ng) => {
      w.onerror = e => ng(new Error(e.message || T('計算用のスレッドを起動できません')));
      w.onmessage = ({ data: m }) => {
        if (m.progress) return progress(m.progress);
        w.terminate();
        if (m.error) return ng(new Error(m.error));
        const b = ctx.createBuffer(2, m.out[0].length, ctx.sampleRate);
        m.out.forEach((o, c) => b.copyToChannel(o, c));
        ok(b);
      };
      w.postMessage({ wasm, events, length, sr: ctx.sampleRate, tail: 1.5, params: toMessages(st), order: st.order.map(id => UNIT[id].unit) });
    });
  }
}
