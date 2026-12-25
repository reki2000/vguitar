// AudioContext と worklet の世話。画面からもコンソールからも同じ窓口を使う。
import { EV, compile } from './score.js';
import { toMessages, UNIT } from './params.js';
import { T } from './i18n.js';

export class Engine extends EventTarget {
  #boot = null; #node = null; #queue = [];
  ctx = null; wasm = null; out = null; playing = false; score = null; bpm = 120; loop = true;

  /** 最初のユーザー操作で呼ぶ(ブラウザは操作なしの発音を許さない) */
  start() {
    this.#boot ??= this.#init().catch(e => { this.#boot = null; throw e; });
    if (this.ctx?.state === 'suspended') this.ctx.resume();
    return this.#boot;
  }
  async #init() {
    if (!window.AudioWorkletNode) throw new Error(T('このブラウザは AudioWorklet に対応していません(https か localhost で開く必要があります)'));
    // iPhone の消音スイッチが入っていても鳴らす(対応するSafariのみ)
    if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch { /* 使えなければ既定のまま */ }
    this.ctx ??= new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    this.ctx.resume();
    const res = await fetch(new URL('../engine.wasm', import.meta.url));
    if (!res.ok) throw new Error(T('engine.wasm を取得できません({0})', res.status));
    const wasm = this.wasm = await res.arrayBuffer();
    await this.ctx.audioWorklet.addModule(new URL('../worklet.js', import.meta.url));
    const node = new AudioWorkletNode(this.ctx, 'vguitar', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm } });
    await new Promise((ok, ng) => {
      node.port.onmessage = e => e.data.type === 'ready' && ok();
      node.onprocessorerror = () => ng(new Error(T('DSP を起動できませんでした')));
    });
    node.onprocessorerror = () => this.dispatchEvent(new CustomEvent('error', { detail: T('DSP が停止しました。再読み込みしてください') }));
    node.port.onmessage = e => {
      const m = e.data;
      if (m.type === 'viz') this.dispatchEvent(new CustomEvent('viz', { detail: m }));
      if (m.type === 'end') { this.playing = false; this.dispatchEvent(new Event('end')); }
    };
    this.out = new GainNode(this.ctx);
    node.connect(this.out).connect(this.ctx.destination);
    this.#node = node;
    for (const m of this.#queue) node.port.postMessage(m);
    this.#queue = [];
  }
  #send(m) { this.#node ? this.#node.port.postMessage(m) : this.#queue.push(m); }

  /** 音作りの設定をまとめて反映 */
  apply(state) {
    this.#send({ type: 'params', list: toMessages(state) });
    this.#send({ type: 'order', units: state.order.map(id => UNIT[id].unit) });
  }
  param(unit, p, v) { this.#send({ type: 'params', list: [[unit, p, v]] }); }

  /** 演奏データを差し替える。at は再生位置(秒) */
  load(score, bpm = score.bpm, at = 0) {
    this.score = score; this.bpm = bpm;
    this.#send({ type: 'song', ...compile(score, bpm), loop: this.loop, at });
  }
  setLoop(on) { this.loop = on; this.#send({ type: 'loop', loop: on }); }
  /** 波形の窓を開いている間だけ、viz に波形を付けて送らせる */
  scope(on) { this.#send({ type: 'scope', on }); }
  async play(at) { await this.start(); this.playing = true; this.#send({ type: 'play', at }); }
  stop() { this.playing = false; this.#send({ type: 'stop' }); }

  /** その場で弾く。string は 1..6 */
  noteOn(string, fret, vel = 0.75) {
    const s = string - 1;
    this.#send({ type: 'live', events: [[0, EV.BEND, s, 0, 0.004, 0], fret ? [0, EV.PRESS, s, fret, 0, 0.004] : [0, EV.LIFT, s, 0, 0, 0], [0.006, EV.PICK, s, vel, 0, 0]] });
  }
  /** 弾かずに押さえる。鳴っている弦ならハンマリングになる。sec を長くすると、そっと押さえて音を立てない */
  press(string, fret, sec = 0.003) { this.#send({ type: 'live', events: [[0, EV.PRESS, string - 1, fret, 0, sec]] }); }
  /** 指を離す。open なら一瞬触れて止めてから開放弦に、そうでなければ止めたままにする */
  release(string, open) { this.#send({ type: 'live', events: [[0, EV.DAMP, string - 1, open ? 0.06 : 1e6, 0, 0], [0.01, EV.BEND, string - 1, 0, 0.01, 0]] }); }
  slideTo(string, fret) { this.#send({ type: 'live', events: [[0, EV.PRESS, string - 1, fret, 0.05, 0.004]] }); }
  /** 押さえてある低い方の指へプリングで戻す */
  pullTo(string, fret, bend = 0) { const s = string - 1; this.#send({ type: 'live', events: [[0, EV.BEND, s, bend, 0.01, 0], [0, EV.PRESS, s, fret, 0, 0.002], [0.0005, EV.PICK, s, -0.1, 0.25, 0]] }); }
  noteOff(string) { this.#send({ type: 'live', events: [[0, EV.DAMP, string - 1, 0.25, 0, 0]] }); }
  /** 音を出さずに左手だけ動かす。shape は6弦→1弦のフレット、null は弾かない弦。shape 自体が null なら全弦ミュート。slide [秒] を渡すと、押さえたまま滑らせる */
  fretChord(shape, slide = 0) {
    const events = [];
    for (let s = 0; s < 6; s++) {
      const f = shape?.[5 - s] ?? null;
      events.push(f === null ? [0, EV.DAMP, s, 1e6, 0, 0] : f === 0 ? [0, EV.LIFT, s, 0, 0, 0] : [0, EV.PRESS, s, f, slide, 0.008]);
    }
    this.#send({ type: 'live', events });
  }
  /** 右手だけ動かす。list: [[遅れ秒, 弦1..6, 強さ(符号が方向), ブリッジからの距離m], …] */
  pluck(list) { this.#send({ type: 'live', events: list.map(([t, s, v, x]) => [t, EV.PICK, s - 1, v, x, 0]) }); }
  palm(a) { this.#send({ type: 'live', events: [0, 1, 2, 3, 4, 5].map(s => [0, EV.PALM, s, a, 0, 0]) }); }
  /** 両手を離して音を止める */
  rest() { this.palm(0); this.#send({ type: 'live', events: [0, 1, 2, 3, 4, 5].map(s => [0, EV.DAMP, s, 0.3, 0, 0]) }); }
  /** ブラウザが申告する出力の遅れ [秒]。画面が触れたのを伝えるまでの時間は含まない */
  get latency() { return (this.ctx?.baseLatency || 0) + (this.ctx?.outputLatency || 0); }

  /** アーム。mm はサドルの移動量(-1.6 で最も下げる、+0.4 で最も上げる) */
  arm(mm, sec = 0.015) { this.#send({ type: 'live', events: [[0, EV.ARM, 0, mm, sec, 0]] }); }
  armRelease() { this.#send({ type: 'live', events: [[0, EV.ARM, 0, 0, 0, 1]] }); }
  /** 全弦をまとめて揺らす */
  bendAll(semis) { this.#send({ type: 'live', events: [0, 1, 2, 3, 4, 5].map(s => [0, EV.BEND, s, semis, 0.02, 0]) }); }
  bend(string, semis) { this.#send({ type: 'live', events: [[0, EV.BEND, string - 1, semis, 0.02, 0]] }); }
}
