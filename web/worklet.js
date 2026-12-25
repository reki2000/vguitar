// オーディオスレッド。WASM の DSP を回し、演奏イベントをサンプル精度で渡す。
class VGuitar extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) {
    super();
    this.x = new WebAssembly.Instance(new WebAssembly.Module(o.wasm), {}).exports;
    this.x.vg_init(sampleRate);
    this.song = null; this.idx = 0; this.pos = 0; this.playing = false;
    this.live = [];
    this.now = 0; this.tick = 0; this.busy = 0; this.span = 0; this.load = null; this.peak = 0;
    this.scope = false; this.wave = [new Float32Array(4096), new Float32Array(4096)]; this.wp = 0; // 出力と、エフェクター前の信号
    this.port.onmessage = e => this.recv(e.data);
    this.port.postMessage({ type: 'ready' });
  }
  fire(e) { this.x.vg_event(e[1], e[2], e[3], e[4], e[5]); }
  hush() {
    for (let s = 0; s < 6; s++) {
      this.x.vg_event(4, s, 0, 0, 0); this.x.vg_event(3, s, 0, .02, 0); this.x.vg_event(5, s, 0, 5, 0);
      this.x.vg_event(1, s, .3, 0, 0);
    }
    this.x.vg_event(8, 0, 0, .05, 0);
  }
  seek(sec) {
    this.pos = Math.max(0, Math.round(sec * sampleRate));
    this.idx = 0;
    while (this.idx < this.song.ev.length && this.song.ev[this.idx][0] < this.pos) this.idx++;
  }
  recv(m) {
    if (m.type === 'params') for (const [u, p, v] of m.list) this.x.vg_param(u, p, v);
    else if (m.type === 'scope') { this.scope = m.on; for (const w of this.wave) w.fill(0); }
    else if (m.type === 'order') m.units.forEach((u, i) => this.x.vg_order(i, u));
    else if (m.type === 'live') {
      // [遅れ(秒), 種類, 弦, a, b, c]
      for (const e of m.events) this.live.push([this.now + Math.round(e[0] * sampleRate), ...e.slice(1)]);
      this.live.sort((a, b) => a[0] - b[0]);
    } else if (m.type === 'song') {
      this.song = { ev: m.events.map(e => [Math.round(e[0] * sampleRate), ...e.slice(1)]), len: Math.max(1, Math.round(m.length * sampleRate)), loop: m.loop };
      if (m.at != null) this.seek(Math.min(m.at, m.length));
    } else if (m.type === 'loop') { if (this.song) this.song.loop = m.loop; }
    else if (m.type === 'play') { if (this.song) { this.hush(); if (m.at != null) this.seek(m.at); this.playing = true; } }
    else if (m.type === 'stop') { this.playing = false; this.live = []; this.hush(); }
  }
  process(_, [out]) {
    const n = out[0].length, t0 = Date.now();
    let i = 0;
    while (i < n) {
      while (this.live.length && this.live[0][0] <= this.now) this.fire(this.live.shift());
      let step = n - i;
      if (this.live.length) step = Math.min(step, this.live[0][0] - this.now);
      if (this.playing) {
        const s = this.song;
        if (this.pos >= s.len) {
          if (s.loop) { this.pos = 0; this.idx = 0; }
          else { this.playing = false; this.hush(); this.port.postMessage({ type: 'end' }); continue; }
        }
        while (this.idx < s.ev.length && s.ev[this.idx][0] <= this.pos) this.fire(s.ev[this.idx++]);
        step = Math.min(step, s.len - this.pos);
        if (this.idx < s.ev.length) step = Math.min(step, s.ev[this.idx][0] - this.pos);
      }
      step = Math.max(1, Math.min(step, 128));
      this.x.vg_render(step);
      const mem = this.x.memory.buffer;
      for (let c = 0; c < 2; c++) {
        const src = new Float32Array(mem, this.x.vg_out(c), step);
        if (out[c]) out[c].set(src, i);
        if (c === 0) for (let k = 0; k < step; k++) { const a = Math.abs(src[k]); if (a > this.peak) this.peak = a; }
      }
      if (this.scope) {
        const l = new Float32Array(mem, this.x.vg_out(0), step), d = new Float32Array(mem, this.x.vg_di(), step);
        for (let k = 0; k < step; k++) { this.wave[0][this.wp] = l[k]; this.wave[1][this.wp] = d[k]; this.wp = (this.wp + 1) & 4095; }
      }
      i += step; this.now += step;
      if (this.playing) this.pos += step;
    }
    // 1ms 刻みの時計でも、1秒ぶん足せば平均はわかる
    this.busy += Date.now() - t0; this.span += n;
    if (this.span >= sampleRate) { this.load = this.busy / 1000 / (this.span / sampleRate); this.busy = this.span = 0; }
    this.tick += n;
    if (this.tick >= sampleRate / 40) {
      this.tick = 0;
      const viz = new Float32Array(this.x.memory.buffer, this.x.vg_viz(), 6 * 96).slice();
      const frets = [0, 1, 2, 3, 4, 5].map(s => this.x.vg_fret(s));
      // 古い順に並べ直して渡す
      const wave = this.scope && this.wave.map(w => { const o = new Float32Array(4096); o.set(w.subarray(this.wp)); o.set(w.subarray(0, this.wp), 4096 - this.wp); return o; });
      this.port.postMessage({ type: 'viz', viz, frets, wave, limit: this.x.vg_limit(), arm: this.x.vg_arm(), load: this.load, pos: this.pos / sampleRate, playing: this.playing, peak: this.peak }, [viz.buffer, ...(wave || []).map(w => w.buffer)]);
      this.peak = 0;
    }
    return true;
  }
}
registerProcessor('vguitar', VGuitar);
