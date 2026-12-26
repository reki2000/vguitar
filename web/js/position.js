// ポジション選び。細いネックの絵を左右になぞって、弾く場所を決める。
import { FRETS } from './score.js';
import { T } from './i18n.js';

/** onInput(fret): 窓の左端のフレット(0 = 開放の位置) */
export function createPosition({ el, onInput }) {
  el.innerHTML = '<canvas></canvas>';
  el.setAttribute('role', 'slider'); el.tabIndex = 0;
  el.setAttribute('aria-label', T('ポジション')); el.setAttribute('aria-valuemin', 0); el.setAttribute('aria-valuemax', FRETS);
  const cv = el.firstChild, g = cv.getContext('2d');
  let win = [0, 4], dots = [], grab = null, sent = null;
  // 左端の1マスは開放弦
  const cell = () => el.clientWidth / (FRETS + 1);
  const draw = () => {
    const w = el.clientWidth, h = el.clientHeight, d = Math.min(2, devicePixelRatio || 1), c = cell();
    if (!w || !h) return;
    cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#dfae69'; g.fillRect(c, 0, w - c, h);
    g.fillStyle = '#fbf7ea'; g.fillRect(c - 4, 0, 4, h);
    g.fillStyle = 'rgba(60,35,10,.45)';
    for (let f = 1; f <= FRETS; f++) g.fillRect((f + 1) * c - 1, 0, 1.5, h);
    g.fillStyle = 'rgba(42,28,18,.55)'; g.font = '700 11px Outfit,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (!dots.length) for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21]) g.fillText(f, (f + .5) * c, h / 2);
    const [a, b] = win;
    g.fillStyle = 'rgba(8,30,38,.62)'; g.fillRect(0, 0, a * c, h); g.fillRect((b + 1) * c, 0, w, h);
    g.strokeStyle = '#ffe14d'; g.lineWidth = 3; g.strokeRect(a * c + 1.5, 1.5, (b - a + 1) * c - 3, h - 3);
    const r = Math.min(4.5, h / 13);
    for (const [s, f] of dots) { g.beginPath(); g.arc((f + .5) * c, (s - .5) / 6 * h, r, 0, 7); g.fillStyle = f ? '#1b1206' : '#fff'; g.fill(); }
  };
  const send = f => { f = Math.min(FRETS, Math.max(0, f)); if (f !== sent) { sent = f; onInput(f); } };
  const at = e => (e.clientX - el.getBoundingClientRect().left) / cell();
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    const x = at(e), inside = x >= win[0] && x <= win[1] + 1;
    grab = { id: e.pointerId, off: inside ? x - win[0] : (win[1] - win[0] + 1) / 2 };
    sent = win[0];
    if (!inside) send(Math.round(x - grab.off));
  });
  el.addEventListener('pointermove', e => { if (grab?.id === e.pointerId) send(Math.round(at(e) - grab.off)); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (grab?.id === e.pointerId) grab = null; });
  el.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, PageDown: -5, PageUp: 5 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); step(d); }
  });
  let step = d => { sent = null; send(win[0] + d); };
  new ResizeObserver(draw).observe(el);
  return {
    /** 窓 [最初, 最後] と、中に出す点 [[弦, フレット], …] */
    set(first, last, marks = []) {
      win = [first, last]; dots = marks;
      el.setAttribute('aria-valuenow', first); el.setAttribute('aria-valuetext', T('{0}〜{1}フレット', first, last));
      draw();
    },
    /** 矢印キーの動き方を変える(コードは次の押さえ方へ飛ぶ) */
    onStep(f) { step = f; },
  };
}
