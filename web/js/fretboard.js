// 指板。左手の指をそのまま置く。横へ滑らせるとグリッサンド、縦に押し引きするとチョーキングとビブラート。
import { FRETS } from './score.js';
import { bendOf } from './solo.js';

/** 押さえている所の丸。下の弦と指板が透けて見える薄さ */
export const HELD = 'rgba(16,78,98,.42)';
const RULER = 0.13; // 上端のフレット番号の帯。触れると6弦まとめて押さえる
export function createFretboard({ box, engine, wake }) {
  box.innerHTML = '<canvas></canvas>';
  const cv = box.firstChild, g = cv.getContext('2d');
  let first = 1, count = 6, open = true, amp = new Float32Array(6);
  const touches = new Map(); // 指 → { s: 弦0..5 か null(セーハ), i: 窓の中の列, y, bend }
  const held = Array(6).fill(null); // 弦ごとの { id, f, bend }
  const fretOf = t => Math.min(FRETS, first + t.i);

  // 弦ごとに、いちばんブリッジ寄りの指が音を決める
  const settle = () => {
    for (let s = 0; s < 6; s++) {
      let top = null;
      for (const [id, t] of touches) if ((t.s === s || t.s === null) && (!top || fretOf(t) >= top.f)) top = { id, f: fretOf(t), bend: t.bend };
      const old = held[s];
      if (top) {
        if (!old) engine.press(s + 1, top.f);
        else if (top.f !== old.f) {
          if (old.id === top.id) engine.slideTo(s + 1, top.f);
          else if (top.f > old.f) engine.press(s + 1, top.f); // ハンマリング
          else engine.pullTo(s + 1, top.f, top.bend);
        }
        if (top.bend !== (old?.bend ?? 0)) engine.bend(s + 1, top.bend);
      } else if (old) engine.release(s + 1, open);
      held[s] = top;
    }
    draw();
  };
  const at = e => { const b = box.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * count, y: (e.clientY - b.top) / b.height }; };
  const column = (x, i) => i !== undefined && x > i - 0.15 && x < i + 1.15 ? i : Math.min(count - 1, Math.max(0, Math.floor(x)));
  const rowOf = y => (y - RULER) / (1 - RULER) * 6;
  box.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    e.preventDefault(); wake(); box.setPointerCapture(e.pointerId);
    const p = at(e);
    touches.set(e.pointerId, { s: p.y < RULER ? null : Math.min(5, Math.max(0, Math.floor(rowOf(p.y)))), i: column(p.x), y: rowOf(p.y), bend: 0 });
    settle();
  });
  box.addEventListener('pointermove', e => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    const p = at(e), bend = bendOf(rowOf(p.y) - t.y), i = column(p.x, t.i);
    if (i === t.i && Math.abs(bend - t.bend) < 0.02 && (bend || !t.bend)) return;
    t.i = i; t.bend = bend; t.up = rowOf(p.y) < t.y;
    settle();
  });
  const lift = id => { if (touches.delete(id)) settle(); };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(k, e => lift(e.pointerId));

  function draw() {
    const w = box.clientWidth, h = box.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    const top = h * RULER, c = w / count, row = (h - top) / 6;
    g.fillStyle = '#0a2a33'; g.fillRect(0, 0, w, top);
    g.fillStyle = '#dfae69'; g.fillRect(0, top, w, h - top);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.min(18, top * .55)}px Outfit,sans-serif`;
    for (let i = 0; i < count; i++) {
      const f = first + i, x = (i + .5) * c, bar = [...touches.values()].some(t => t.s === null && t.i === i);
      if (bar) { g.fillStyle = '#ffe14d'; g.fillRect(i * c, 0, c, top); g.fillStyle = 'rgba(255,225,77,.5)'; g.fillRect(x - 14, top, 28, h - top); }
      g.fillStyle = bar ? '#1b1706' : '#f7f5ef'; g.fillText(f, x, top / 2);
      g.fillStyle = 'rgba(42,28,18,.8)';
      const dot = y => { g.beginPath(); g.arc(x, y, Math.min(8, row / 5), 0, 7); g.fill(); };
      if (f % 12 === 0) { dot(top + row * 2); dot(top + row * 4); } else if ([3, 5, 7, 9].includes(f % 12)) dot(top + row * 3);
      g.fillStyle = '#eef1f3'; g.fillRect((i + 1) * c - 2, top, 4, h - top);
    }
    if (first === 1) { g.fillStyle = '#fbf7ea'; g.fillRect(0, top, 6, h - top); }
    for (let s = 0; s < 6; s++) {
      const y = top + (s + .5) * row, t = held[s], fx = t ? (t.f - first + 1) * c : 0, by = t?.bend ? (touches.get(t.id)?.up ? -1 : 1) * t.bend * row * .22 : 0;
      const a = Math.min(row / 4, amp[s] * row / 11);
      if (a > .3) { g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(fx, y); g.lineTo(w, y - a); g.lineTo(w, y + a); g.fill(); }
      g.strokeStyle = '#5b5248'; g.lineWidth = 1.6 + s * .6; g.beginPath(); g.moveTo(0, y);
      if (t) g.lineTo(fx - c / 2, y + by);
      g.lineTo(w, y); g.stroke();
      if (t && touches.get(t.id)?.s !== null) { g.beginPath(); g.arc(fx - c / 2, y + by, Math.min(26, row * .48), 0, 7); g.fillStyle = HELD; g.fill(); }
    }
  }
  new ResizeObserver(draw).observe(box);
  return {
    draw(a) { if (a) amp = a; draw(); },
    /** 見せる範囲。指を置いたまま動かすと、押さえた音ごと滑る */
    view(f, n) { count = n; first = Math.min(FRETS - n + 1, Math.max(1, f)); for (const t of touches.values()) t.i = Math.min(n - 1, t.i); settle(); return [first, first + n - 1]; },
    setOpen(o) { open = o; for (let s = 0; s < 6; s++) if (!held[s]) engine.release(s + 1, open); },
    drop() { touches.clear(); settle(); },
    /** キーボード用: 列 i をセーハ */
    bar(id, i) { if (i < count) { touches.set(id, { s: null, i, y: 0, bend: 0 }); settle(); } },
    lift,
  };
}
