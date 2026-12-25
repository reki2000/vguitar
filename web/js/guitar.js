// ギターの絵と、実際の弦の変位の表示。寸法は 648mm スケールの実寸比。
import { FRETS } from './score.js';
import { stroke } from './strum.js';
import { HELD } from './fretboard.js';
import { T } from './i18n.js';

const W = 1240, H = 270, X0 = 34, K = 1.7, Y0 = 72, GAP = 21;
const mx = mm => X0 + mm * K;
const fretMm = f => 648 * (1 - 2 ** (-f / 12));
const SWING = 4; // 弦の変位 [mm] を絵で何単位に見せるか
const PICK = { near: 25, far: 250, rest: 52 }; // ピックを動かせる範囲(ブリッジからの距離 [mm])と、置き場所の高さ
export const stringY = s => Y0 + (s - 1) * GAP;

/** onPick: ピックをつまんだ・動かした・弦を横切った・離したときの受け口 */
export function drawGuitar(host, onPick) {
  const top = Y0 - 15, bot = Y0 + 5 * GAP + 15, x1 = mx(fretMm(FRETS)) + 8, bx = mx(648);
  const frets = Array.from({ length: FRETS }, (_, i) => `<rect x="${mx(fretMm(i + 1)) - 1.5}" y="${top}" width="3" height="${bot - top}" fill="#d9dde0"/>`).join('');
  const dot = (f, y) => `<circle cx="${(mx(fretMm(f)) + mx(fretMm(f - 1))) / 2}" cy="${y}" r="5" fill="#2a1c12"/>`;
  const mid = Y0 + 2.5 * GAP;
  const dots = [3, 5, 7, 9, 15, 17, 19, 21].map(f => dot(f, mid)).join('') + dot(12, mid - GAP) + dot(12, mid + GAP);
  const single = (d, id) => {
    const x = mx(648 - d);
    return `<g class="pu" data-pu="${id}"><rect x="${x - 15}" y="${top - 8}" width="30" height="${bot - top + 16}" rx="15" fill="#fdfcf7" stroke="#c9c5b8"/>${poles(x)}</g>`;
  };
  const poles = x => [1, 2, 3, 4, 5, 6].map(s => `<circle cx="${x}" cy="${stringY(s)}" r="4.5" fill="#8d9296"/>`).join('');
  const hb = `<g class="pu" data-pu="b"><rect x="${mx(648 - 41) - 34}" y="${top - 8}" width="68" height="${bot - top + 16}" rx="6" fill="#1b1b1d"/>${poles(mx(648 - 50))}${poles(mx(648 - 32))}</g>`;
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <path d="M${W} 0 H905 C850 -6 800 20 742 14 C706 10 690 26 704 44 C720 60 742 60 760 ${top} V${bot} C738 ${bot + 10} 700 ${bot + 12} 694 ${bot + 34} C688 ${H - 14} 664 ${H - 8} 640 ${H} H${W} Z" fill="var(--body)"/>
    <path d="M${x1 - 16} ${top - 26} H1010 C1030 ${top - 26} 1030 ${top - 10} 1048 ${top - 10} H1090 V${bot + 14} C1060 ${bot + 20} 1050 ${H - 30} 1000 ${H} H760 C740 ${H - 10} 770 ${bot + 30} ${x1 - 16} ${bot + 16} Z" fill="var(--guard)"/>
    <rect x="0" y="${top}" width="${x1}" height="${bot - top}" fill="var(--neck)"/>
    <rect x="${mx(0) - 8}" y="${top}" width="8" height="${bot - top}" fill="#fbf7ea"/>${frets}${dots}
    ${single(162, 'n')}${single(98.4, 'm')}${hb}
    <rect x="${bx - 6}" y="${top - 4}" width="54" height="${bot - top + 8}" rx="4" fill="#aeb4b8"/>
    ${[1, 2, 3, 4, 5, 6].map(s => `<rect x="${bx - 2}" y="${stringY(s) - 7}" width="38" height="14" rx="3" fill="#dfe3e5"/>`).join('')}
  </svg><canvas></canvas><div class="pick" title="${T('ピック。ドラッグして弦を弾く')}"></div><div class="arm"><b></b><i id="arm" role="slider" tabindex="0" aria-label="${T('アーム')}" aria-valuemin="-1.6" aria-valuemax="0.4" aria-valuenow="0"></i></div>`;
  const svg = host.querySelector('svg'), cv = host.querySelector('canvas'), pick = host.querySelector('.pick'), arm = host.querySelector('.arm');
  let armAt = null;
  const g = cv.getContext('2d');
  let last = null, holds = [];
  const env = new Float32Array(6 * 96);

  const paint = () => {
    const w = host.clientWidth, dpr = Math.min(2, devicePixelRatio || 1), k = w / W;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(w * H / W * dpr); }
    g.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    holds.forEach((f, s) => {
      if (f < 1) return;
      const a = mx(fretMm(f - 1)), b = mx(fretMm(f));
      g.beginPath(); g.arc((a + b) / 2, stringY(s + 1), Math.min(9.5, (b - a) / 2 - 1), 0, 7);
      g.fillStyle = HELD; g.fill();
    });
    for (let s = 0; s < 6; s++) {
      const y = stringY(s + 1), wd = [1.3, 1.6, 2, 2.4, 2.9, 3.5][s];
      if (last) {
        // 残像: 直近の振れ幅を帯で描く
        g.beginPath();
        for (let i = 0; i < 96; i++) g.lineTo(mx(i / 95 * 648), y - env[s * 96 + i] * SWING);
        for (let i = 95; i >= 0; i--) g.lineTo(mx(i / 95 * 648), y + env[s * 96 + i] * SWING);
        g.fillStyle = 'rgba(255,255,255,.22)'; g.fill();
      }
      const line = (dy, c, lw) => {
        g.beginPath();
        g.moveTo(0, y + dy);
        for (let i = 0; i < 96; i++) g.lineTo(mx(i / 95 * 648), y + dy - (last ? last[s * 96 + i] : 0) * SWING);
        g.strokeStyle = c; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke();
      };
      line(2.5, 'rgba(0,0,0,.28)', wd);
      line(0, s > 2 ? '#8a7f6d' : '#6f777d', wd + .8);
      line(-.4, s > 2 ? '#d9cba9' : '#eef2f4', wd * .5);
    }
  };
  let prev = new Float32Array(6 * 96);
  new ResizeObserver(paint).observe(host);

  // ピックは先端の位置で扱う。y は「1弦の線 = 0、6弦の線 = 5」
  let grip = null;
  const lift = y => { pick.style.top = `${y / H * 100}%`; };
  const where = e => {
    const r = svg.getBoundingClientRect(), k = W / r.width;
    const x = (e.clientX - r.left) * k + grip.dx, y = Math.min(H - 12, Math.max(28, (e.clientY - r.top) * k + grip.dy));
    return { x: Math.min(PICK.far, Math.max(PICK.near, 648 - (x - X0) / K)), y: (y - Y0) / GAP, t: e.timeStamp };
  };
  pick.addEventListener('pointerdown', e => {
    if (grip || (e.pointerType === 'mouse' && e.button)) return;
    e.stopPropagation(); e.preventDefault();
    pick.setPointerCapture(e.pointerId);
    const r = svg.getBoundingClientRect(), k = W / r.width;
    grip = { id: e.pointerId, dx: parseFloat(pick.style.left) / 100 * W - (e.clientX - r.left) * k, dy: parseFloat(pick.style.top) / 100 * H - (e.clientY - r.top) * k };
    grip.at = where(e);
    onPick.grab();
  });
  pick.addEventListener('pointermove', e => {
    if (e.pointerId !== grip?.id) return;
    const { list, at } = stroke(e, grip.at, where);
    grip.at = at;
    lift(Y0 + at.y * GAP);
    onPick.move(at.x);
    if (list.length) onPick.pluck(list.map(l => [l.t, l.s, l.v, l.x / 1000]));
  });
  const letGo = e => { if (e.pointerId === grip?.id) { grip = null; onPick.release(); } };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pick.addEventListener(t, letGo);
  lift(PICK.rest);

  return {
    /** held: 弦ごとに押さえているフレット(0 は押さえていない) */
    update(viz, held = []) {
      holds = held;
      for (let i = 0; i < viz.length; i++) env[i] = Math.max(Math.abs(viz[i] - prev[i]) / 2, env[i] * .8);
      prev = viz; last = viz; paint();
    },
    /** 画面座標 → 弦とフレット(押弦域の外は fret 0) */
    hit(e) {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
      const s = Math.round((y - Y0) / GAP) + 1;
      if (s < 1 || s > 6 || Math.abs(y - stringY(s)) > GAP * .75) return null;
      const mm = (x - X0) / K;
      if (mm <= 0 || mm > fretMm(FRETS)) return { s, f: 0, body: mm > 0 };
      return { s, f: Math.ceil(12 * Math.log2(648 / (648 - mm))), body: false };
    },
    pickups(on) { for (const p of host.querySelectorAll('.pu')) p.classList.toggle('on', on.includes(p.dataset.pu)); },
    /** サドルの移動量 [mm] に合わせてアームの絵を傾ける */
    arm(mm) {
      const v = Math.round(mm * 100) / 100;
      if (v === armAt) return;
      armAt = v;
      arm.style.setProperty('--r', `${-v * 5}deg`);
      arm.lastChild.setAttribute('aria-valuenow', v);
    },
    pickPos(mm) { pick.style.left = `${mx(648 - mm) / W * 100}%`; },
  };
}
