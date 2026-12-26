// なぞる動きを、弦を弾く動作に直す。弾く画面の右手と、ギターの絵のピックで使う。

/**
 * 直前の位置 y0 から y1 へなぞったときに横切る弦。
 * 位置は「1弦の線 = 0、6弦の線 = 5」。戻り値は [弦1..6, 途中のどこで横切ったか0..1]
 */
export function crossed(y0, y1) {
  const out = [];
  if (y1 > y0) { for (let i = Math.max(0, Math.floor(y0) + 1); i <= Math.min(5, y1); i++) out.push([i + 1, (i - y0) / (y1 - y0)]); }
  else for (let i = Math.min(5, Math.ceil(y0) - 1); i >= Math.max(0, y1); i--) out.push([i + 1, (y0 - i) / (y0 - y1)]);
  return out;
}
/** なぞる速さ [弦/秒] → 弾く強さ */
export const strength = v => Math.min(1, Math.max(0.3, 0.3 + 0.2 * Math.log2(1 + v / 8)));

/**
 * ポインタの移動通知1回ぶんを [[遅れ秒, 弦, 強さ(符号が方向)], …] にする。x は横切った時点の横位置。
 * from は直前の { x, y, t }、where はイベントを同じ形に直す関数。戻り値の at を次の from に渡す
 */
export function stroke(e, from, where) {
  const es = e.getCoalescedEvents?.() ?? [], list = [];
  let a = from, wait = 0;
  for (const ev of es.length ? es : [e]) {
    const b = where(ev), dt = Math.min(0.025, Math.max(0.001, (b.t - a.t) / 1000));
    const v = Math.abs(b.y - a.y) / dt;
    for (const [s, f] of crossed(a.y, b.y)) {
      // 触れて鳴らした弦を、その直後の動きで二度鳴らさない
      if (s === a.last) { a.last = 0; continue; }
      list.push({ t: wait + f * dt, s, v: strength(v) * (b.y > a.y ? -1 : 1), x: b.x });
    }
    b.last = a.last; wait += dt; a = b;
  }
  // 1回の通知にまとまった動きは、間隔を保ちつつ先頭を待たせない
  const lead = list[0]?.t ?? 0;
  for (const l of list) l.t = Math.min(0.03, l.t - lead);
  return { list, at: a };
}
