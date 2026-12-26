// 波形の窓。上段にエフェクター前の弦の信号、下段に合成し終えた出力を、同じ時刻でそろえて描く。
import { T } from './i18n.js';

const KEY = 'vguitar:scope';
const SPANS = [10, 20, 40]; // 表示する幅 [ミリ秒]
const LIMIT = 0.94; // dsp/src/lib.rs の最終段がそろえる上限
const VOLT = 1.8; // 弦の信号の目盛り。強く弾いたパワーコードが収まる大きさ

/**
 * 波形のどこから描くか。弦の信号がいちばん高い所を左寄りに置くと、くり返しの位相がそろって絵が流れない。
 * n: 描くサンプル数。戻り値は始点
 */
export function trigger(di, n) {
  const back = n >> 3;
  let at = back;
  for (let i = back; i <= di.length - n + back; i++) if (di[i] > di[at]) at = i;
  return at - back;
}

export function createScope({ engine }) {
  const mem = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  let open = mem.open === true, span = SPANS.includes(mem.span) ? mem.span : 20, wave = null, hold = 0;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ open, span })); } catch { /* 保存できなくても使える */ } };

  const el = document.createElement('section');
  el.className = 'scope';
  el.setAttribute('aria-label', T('波形の窓'));
  el.innerHTML = `<header><b>${T('波形')}</b><output></output><select aria-label="${T('時間の幅')}">${SPANS.map(s => `<option value="${s}">${T('{0} ミリ秒', s)}</option>`).join('')}</select><button type="button" aria-label="${T('閉じる')}">×</button></header><canvas></canvas>`;
  document.body.append(el);
  const [head, cv] = el.children, [, out, sel, close] = head.children, g = cv.getContext('2d');
  sel.value = span;

  const draw = () => {
    const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const n = Math.round(span / 1000 * (engine.ctx?.sampleRate ?? 48000)), at = wave ? trigger(wave[1], n) : 0;
    g.font = `700 11px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'top';
    const lane = (top, tall, data, max, color, name) => {
      const mid = top + tall / 2, k = (tall / 2 - 4) / max;
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, top, w, tall);
      g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(0, mid - .5, w, 1);
      g.beginPath();
      if (data) for (let i = 0; i < n; i++) g.lineTo(i / (n - 1) * w, mid - Math.max(-max, Math.min(max, data[at + i])) * k);
      else { g.moveTo(0, mid); g.lineTo(w, mid); }
      g.strokeStyle = color; g.lineWidth = 1.6; g.lineJoin = 'round'; g.stroke();
      g.fillStyle = color; g.textAlign = 'left'; g.fillText(name, 8, top + 4);
      return { mid, k };
    };
    const one = Math.round(h * .4);
    lane(0, one, wave?.[1], VOLT, '#8fd0e0', T('弦の信号'));
    const { mid, k } = lane(one + 4, h - one - 4, wave?.[0], 1, '#ffe14d', T('出力'));
    g.strokeStyle = 'rgba(255,107,94,.8)'; g.lineWidth = 1; g.setLineDash([4, 4]);
    for (const y of [mid - LIMIT * k, mid + LIMIT * k]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = '#ff9a90'; g.textAlign = 'right'; g.fillText(T('音量の上限'), w - 8, one + 12);
  };
  engine.addEventListener('viz', ({ detail: m }) => {
    if (!open || !m.wave) return;
    wave = m.wave;
    hold = Math.max(m.peak, hold * .93);
    const cut = 20 * Math.log10(m.limit);
    out.textContent = hold < 1e-3 ? T('音なし') : cut < -.5 ? T('まとめて縮小中 {0} dB', cut.toFixed(1)) : T('ピーク {0} dB', (20 * Math.log10(hold)).toFixed(1));
    draw();
  });
  new ResizeObserver(draw).observe(cv);

  const buttons = [];
  const paint = () => { el.hidden = !open; for (const b of buttons) b.setAttribute('aria-pressed', String(open)); };
  const toggle = on => { open = on; engine.scope(on); paint(); save(); draw(); };
  close.onclick = () => { toggle(false); buttons.find(b => b.offsetParent)?.focus(); };
  sel.onchange = () => { span = +sel.value; save(); draw(); };

  // 帯をつまんで動かす。画面の外へは出さない
  let grab = null;
  const place = (x, y) => {
    const edge = parseFloat(getComputedStyle(el).getPropertyValue('--edge')) || 0, keep = (v, max) => Math.max(edge, Math.min(max - edge, v));
    el.style.left = `${keep(x, innerWidth - el.offsetWidth)}px`; el.style.top = `${keep(y, innerHeight - el.offsetHeight)}px`;
    el.style.right = el.style.bottom = 'auto';
  };
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('select,button')) return;
    const r = el.getBoundingClientRect();
    grab = { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top }; head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => { if (e.pointerId === grab?.id) place(e.clientX - grab.x, e.clientY - grab.y); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) head.addEventListener(t, () => { grab = null; });
  addEventListener('resize', () => { if (open && el.style.left) place(el.offsetLeft, el.offsetTop); });

  if (open) engine.scope(true);
  paint();
  return { addButton(b) { buttons.push(b); b.onclick = () => toggle(!open); paint(); } };
}
