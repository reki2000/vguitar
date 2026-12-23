// 演奏イベントを裏で先に計算して波形にする。余韻は頭に重ね、くり返しの継ぎ目をなくす。
onmessage = ({ data: { id, wasm, params, order, events, length, sr, tail } }) => {
  try {
    const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), {}).exports;
    x.vg_init(sr);
    for (const [u, p, v] of params) x.vg_param(u, p, v);
    order.forEach((u, i) => x.vg_order(i, u));
    const len = Math.round(length * sr), n = len + Math.round(tail * sr), out = [new Float32Array(len), new Float32Array(len)];
    const at = events.map(e => Math.round(e[0] * sr));
    let i = 0, k = 0, told = 0;
    while (i < n) {
      while (k < events.length && at[k] <= i) x.vg_event(...events[k++].slice(1));
      let m = Math.min(128, n - i);
      if (k < events.length) m = Math.min(m, at[k] - i);
      if (i < len) m = Math.min(m, len - i);
      x.vg_render(m);
      for (const c of [0, 1]) {
        const src = new Float32Array(x.memory.buffer, x.vg_out(c), m), o = i % len;
        for (let j = 0; j < m; j++) out[c][(o + j) % len] += src[j];
      }
      i += m;
      if (i - told > n / 20) { told = i; postMessage({ id, progress: i / n }); }
    }
    postMessage({ id, out }, out.map(o => o.buffer));
  } catch (e) { postMessage({ id, error: String(e.message || e) }); }
};
