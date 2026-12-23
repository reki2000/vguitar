// スマホで弾く画面(コード)。左手でコードを押さえ、右手で弦をなぞる。
import { ROOTS, TYPES, split, voicing, keyChords } from './chords.js';

const KEY = 'vguitar:stage';
const FX = [['od', '歪み'], ['chorus', 'コーラス'], ['delay', 'ディレイ'], ['reverb', 'リバーブ']];
const MUTE = 0.76; // 弦の領域のうち、ここから右がパームミュート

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

export function createStage({ engine, presets, usePreset, preset, setSwitch, toggleFx, state, wake, onClose }) {
  const mem = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  let key = 'C';
  let pads = keyChords(key);
  if (Array.isArray(mem.pads) && mem.pads.length === 8 && mem.pads.every(p => typeof p === 'string' && split(p))) { pads = mem.pads; key = typeof mem.key === 'string' ? mem.key : key; }
  // 指が1本しか使えない環境では、離してもコードを保つ
  let latch = typeof mem.latch === 'boolean' ? mem.latch : (navigator.maxTouchPoints ?? 0) < 2;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ key, pads, latch })); } catch { /* 保存できなくても弾ける */ } };

  const el = document.createElement('div');
  el.className = 'stage';
  el.hidden = true;
  el.innerHTML = `
    <div class="s-bar">
      <button type="button" class="s-close">閉じる</button>
      <select id="s-key" aria-label="キー">${ROOTS.map(r => `<option value="${r}">キー ${r}</option>`).join('')}${ROOTS.map(r => `<option value="${r}m">キー ${r}m</option>`).join('')}</select>
      <button type="button" class="s-edit">編集</button>
      <button type="button" class="s-latch">離しても保つ</button>
      <select id="s-preset" aria-label="プリセット"></select>
      <div class="s-pu" role="group" aria-label="ピックアップ">${[5, 4, 3, 2, 1].map(i => `<button type="button" data-v="${i}">${i}</button>`).join('')}</div>
      <div class="s-fx" role="group" aria-label="エフェクター">${FX.map(([id, n]) => `<button type="button" data-id="${id}">${n}</button>`).join('')}</div>
      <output class="s-info"></output>
    </div>
    <div class="s-form" hidden>
      <label for="s-root">変えるコードを選んでから</label><select id="s-root">${ROOTS.map(r => `<option>${r}</option>`).join('')}</select>
      <select id="s-type" aria-label="種類">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('')}</select>
      <output></output>
    </div>
    <div class="s-pads" role="group" aria-label="コード">${pads.map((_, i) => `<button type="button" data-i="${i}"></button>`).join('')}</div>
    <div class="s-strum"><canvas></canvas><span>ここをなぞる</span><b>ミュート</b></div>
    <div class="s-arm"><i></i><span>アーム</span></div>`;
  document.body.append(el);
  const q = s => el.querySelector(s);
  const padEls = [...el.querySelectorAll('.s-pads button')], strum = q('.s-strum'), cv = q('canvas'), g = cv.getContext('2d');

  // ───── 左手 ─────
  const holds = new Map(); // 指やキー → コード番号。最後に触れたものが鳴る
  let now = -1, latched = -1, editing = false, sel = 0;
  const fretAll = i => {
    if (i === now) return;
    now = i;
    engine.fretChord(i < 0 ? null : voicing(pads[i]));
    padEls.forEach((p, j) => p.setAttribute('aria-pressed', String(editing ? j === sel : j === now)));
  };
  const settle = () => fretAll([...holds.values()].at(-1) ?? (latch ? latched : -1));
  const hold = (id, i) => { holds.delete(id); holds.set(id, i); latched = i; settle(); };
  const letGo = id => { if (holds.delete(id)) settle(); };
  const padAt = e => { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.s-pads button'); return b ? +b.dataset.i : -1; };
  const padBox = q('.s-pads');
  padBox.addEventListener('pointerdown', e => {
    const i = padAt(e);
    if (i < 0) return;
    e.preventDefault();
    if (editing) { sel = i; paintEdit(); }
    wake(); hold(e.pointerId, i);
  });
  padBox.addEventListener('pointermove', e => { if (!editing && holds.has(e.pointerId)) { const i = padAt(e); if (i >= 0 && i !== holds.get(e.pointerId)) hold(e.pointerId, i); } });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => letGo(e.pointerId));

  // ───── 右手 ─────
  const touches = new Map();
  let palm = false;
  const setPalm = () => { const p = [...touches.values()].some(t => t.x > MUTE); if (p !== palm) { palm = p; engine.palm(p ? 0.55 : 0); } };
  const where = e => {
    const r = strum.getBoundingClientRect();
    // 弦は高さの 1/12, 3/12, … 11/12 に並ぶ
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height * 6 - 0.5, t: e.timeStamp };
  };
  // 左ほどネック寄りで柔らかく、右ほどブリッジ寄りで硬い
  const pickPos = x => 0.17 - 0.13 * Math.min(1, Math.max(0, x / MUTE));
  const flash = new Float32Array(6);
  const pluck = list => { engine.pluck(list); for (const [, s, v] of list) flash[s - 1] = Math.abs(v); draw(); };
  strum.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    e.preventDefault(); wake();
    strum.setPointerCapture(e.pointerId);
    const p = where(e);
    touches.set(e.pointerId, p); setPalm();
    const s = Math.round(p.y);
    if (s >= 0 && s <= 5 && Math.abs(p.y - s) < 0.3) { pluck([[0, s + 1, 0.6, pickPos(p.x)]]); p.last = s + 1; }
    strum.classList.add('used');
    draw();
  });
  strum.addEventListener('pointermove', e => {
    let a = touches.get(e.pointerId);
    if (!a) return;
    const es = e.getCoalescedEvents?.() ?? [];
    const list = [];
    let wait = 0;
    for (const ev of es.length ? es : [e]) {
      const b = where(ev), dt = Math.min(0.025, Math.max(0.001, (b.t - a.t) / 1000));
      const v = Math.abs(b.y - a.y) / dt;
      for (const [s, f] of crossed(a.y, b.y)) {
        // 触れて鳴らした弦を、その直後の動きで二度鳴らさない
        if (s === a.last) { a.last = 0; continue; }
        list.push([wait + f * dt, s, strength(v) * (b.y > a.y ? -1 : 1), pickPos(b.x)]);
      }
      b.last = a.last; wait += dt; a = b;
    }
    // 1回の通知にまとまった動きは、間隔を保ちつつ先頭を待たせない
    const lead = list[0]?.[0] ?? 0;
    touches.set(e.pointerId, a); setPalm();
    if (list.length) pluck(list.map(l => [Math.min(0.03, l[0] - lead), ...l.slice(1)]));
    else draw();
  });
  const up = e => { if (touches.delete(e.pointerId)) { setPalm(); draw(); } };
  strum.addEventListener('pointerup', up); strum.addEventListener('pointercancel', up); strum.addEventListener('lostpointercapture', up);

  // ───── アーム ─────
  const arm = q('.s-arm'), grip = arm.firstChild;
  let ay = null, aid;
  arm.addEventListener('pointerdown', e => { e.preventDefault(); wake(); ay = e.clientY; aid = e.pointerId; arm.setPointerCapture(aid); });
  arm.addEventListener('pointermove', e => { if (ay != null && e.pointerId === aid) engine.arm(Math.min(0.4, Math.max(-1.6, (ay - e.clientY) / 75))); });
  const armUp = e => { if (ay != null && e.pointerId === aid) { ay = null; engine.armRelease(); } };
  arm.addEventListener('pointerup', armUp); arm.addEventListener('pointercancel', armUp);

  // ───── 弦の絵 ─────
  const amp = new Float32Array(6);
  let prev = null;
  function draw() {
    const w = strum.clientWidth, h = strum.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const shape = now < 0 ? null : voicing(pads[now]);
    for (let s = 0; s < 6; s++) {
      const y = (s + 0.5) / 6 * h, a = Math.min(h / 14, amp[s] * h / 40), off = shape && shape[5 - s] == null;
      if (a > 0.3) {
        g.beginPath(); g.moveTo(0, y - a); g.quadraticCurveTo(w * .6, y - a * .8, w, y); g.quadraticCurveTo(w * .6, y + a * .8, 0, y + a);
        g.fillStyle = 'rgba(255,255,255,.35)'; g.fill();
      }
      g.fillStyle = flash[s] > .05 ? '#ffe14d' : off || !shape ? 'rgba(255,240,220,.4)' : '#fbf3dd';
      g.fillRect(0, y - (1 + s * .4), w, 2 + s * .8);
      flash[s] *= .75;
    }
    for (const t of touches.values()) { g.beginPath(); g.arc(t.x * w, (t.y + .5) / 6 * h, 26, 0, 7); g.fillStyle = 'rgba(255,225,77,.45)'; g.fill(); }
  }
  new ResizeObserver(draw).observe(strum);
  engine.addEventListener('viz', e => {
    if (el.hidden) return;
    const { viz, arm: mm, load } = e.detail;
    if (prev) for (let s = 0; s < 6; s++) {
      let m = 0;
      for (let i = s * 96; i < s * 96 + 96; i++) m = Math.max(m, Math.abs(viz[i] - prev[i]));
      amp[s] = Math.max(m, amp[s] * .8);
    }
    prev = viz; draw();
    grip.style.transform = `translateY(${-mm * 45}px)`;
    if (load != null) q('.s-info').textContent = `遅れ 約${Math.round(engine.latency * 1000)} ms・負荷 ${Math.round(load * 100)}%`;
  });

  // ───── 上の帯 ─────
  const paintPads = () => padEls.forEach((p, i) => { p.textContent = pads[i]; });
  function paintEdit() {
    const c = split(pads[sel]);
    q('#s-root').value = ROOTS.find(r => voicing(r + '5').join() === voicing(c.root + '5').join());
    q('#s-type').value = c.type;
    q('.s-form output').textContent = `${pads[sel]}: ${voicing(pads[sel]).map(f => f ?? 'x').join(' ')}(6弦から)`;
    padEls.forEach((p, j) => p.setAttribute('aria-pressed', String(editing ? j === sel : j === now)));
  }
  const reshape = () => { now = -2; settle(); paintEdit(); };
  q('.s-edit').onclick = e => { editing = !editing; q('.s-form').hidden = !editing; e.target.setAttribute('aria-pressed', String(editing)); paintEdit(); };
  q('#s-root').onchange = q('#s-type').onchange = () => { pads[sel] = q('#s-root').value + q('#s-type').value; paintPads(); reshape(); save(); };
  q('#s-key').onchange = e => { key = e.target.value; pads = keyChords(key); paintPads(); reshape(); save(); };
  const paintLatch = () => q('.s-latch').setAttribute('aria-pressed', String(latch));
  q('.s-latch').onclick = () => { latch = !latch; paintLatch(); settle(); save(); };
  q('#s-preset').onchange = e => usePreset(e.target.value);
  q('.s-pu').onclick = e => { const v = e.target.dataset.v; if (v) setSwitch(+v); };
  q('.s-fx').onclick = e => { const id = e.target.dataset.id; if (id) toggleFx(id); };
  el.addEventListener('contextmenu', e => e.preventDefault());

  // ───── キーボード: 1〜8 でコード、上下の矢印でストローク ─────
  addEventListener('keydown', e => {
    if (el.hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('select,input,textarea')) return;
    const n = /^Digit([1-8])$/.exec(e.code);
    if (n) { wake(); hold(e.code, n[1] - 1); }
    else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault(); wake();
      const dn = e.code === 'ArrowDown', o = dn ? [6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6];
      pluck(o.map((s, i) => [i * 0.008, s, dn ? 0.7 : -0.6, 0.11]));
    } else if (e.code === 'Escape') close();
  });
  addEventListener('keyup', e => letGo(e.code));

  const drop = () => { holds.clear(); touches.clear(); setPalm(); if (ay != null) { ay = null; engine.armRelease(); } };
  function close() {
    if (el.hidden) return;
    drop(); now = -1; latched = -1;
    el.hidden = true; document.body.classList.remove('staged');
    engine.rest();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onClose();
  }
  q('.s-close').onclick = close;
  addEventListener('blur', () => { if (!el.hidden) { drop(); settle(); } });

  return {
    get isOpen() { return !el.hidden; },
    open() {
      el.hidden = false; document.body.classList.add('staged');
      paintPads(); paintLatch(); this.sync(); now = -2; settle(); draw();
      q('#s-key').value = key;
      // 端末が許せば全画面・横向きに。断られてもそのまま使える
      if (matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
      q('.s-close').focus({ preventScroll: true });
    },
    close,
    /** 音作りが変わったら上の帯を合わせる */
    sync() {
      const s = state();
      q('#s-preset').replaceChildren(...[...presets().children].map(c => c.cloneNode(true)));
      q('#s-preset').value = preset();
      for (const b of el.querySelectorAll('.s-pu button')) b.setAttribute('aria-pressed', String(+b.dataset.v === s.guitar.switch));
      for (const b of el.querySelectorAll('.s-fx button')) b.setAttribute('aria-pressed', String(!!s.fx[b.dataset.id].on));
    },
  };
}
