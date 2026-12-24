// 弾く画面。左手は「コード・指板・ソロ」から選び、右手で弦をなぞる。スマホとタブレットで並べ方を変える。
import { SCALES, BACKINGS } from './scales.js';
import { FRETS } from './score.js';
import { createSolo } from './solo.js';
import { createFretboard } from './fretboard.js';
import { createPosition } from './position.js';
import { Backing } from './backing.js';
import { ROOTS, TYPES, TYPE_GROUPS, split, label, voicing, voicings, placeOf, keyChords, pc } from './chords.js';

const KEY = 'vguitar:stage';
const FX = [['od', '歪み'], ['chorus', 'コーラス'], ['delay', 'ディレイ'], ['reverb', 'リバーブ']];
const MODES = [['chord', 'コード'], ['fret', '指板'], ['solo', 'ソロ']];
const MUTE = 0.76; // 弦の領域のうち、ここから右がパームミュート
// 画面の短い辺で決める
const SIZE = { phone: { frets: 6, rows: 4, cols: 7 }, tablet: { frets: 12, rows: 6, cols: 8 } };
const sizeName = () => Math.min(innerWidth, innerHeight) >= 600 ? 'tablet' : 'phone';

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

/** コードのマスで指を動かした量 [px] → 全弦のビブラート [半音] */
export const wobble = dy => Math.min(1, Math.max(0, Math.abs(dy) - 10) / 50);

export function createStage({ engine, presets, usePreset, preset, setSwitch, toggleFx, state, wake, onClose }) {
  const mem = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const int = (v, lo, hi, def) => Number.isInteger(v) && v >= lo && v <= hi ? v : def;
  let key = 'C';
  let pads = keyChords(key);
  if (Array.isArray(mem.pads) && mem.pads.length >= 8 && mem.pads.every(p => typeof p === 'string' && split(p))) {
    key = typeof mem.key === 'string' && split(mem.key) ? mem.key : key;
    // 以前の版の8個には、後半の8個を足す
    pads = [...mem.pads, ...keyChords(key).slice(mem.pads.length)].slice(0, 16);
  }
  // 指が1本しか使えない環境では、離してもコードを保つ
  let latch = typeof mem.latch === 'boolean' ? mem.latch : (navigator.maxTouchPoints ?? 0) < 2;
  let mode = MODES.some(m => m[0] === mem.mode) ? mem.mode : 'chord';
  let openStrings = mem.open !== false;
  let place = int(mem.place, 0, FRETS, 0), neck = int(mem.neck, 1, FRETS, 1);
  const lead = {
    root: ROOTS.includes(mem.lead?.root) ? mem.lead.root : 'A',
    scale: Object.hasOwn(SCALES, mem.lead?.scale ?? '') ? mem.lead.scale : 'minorPenta',
    base: int(mem.lead?.base, 1, FRETS, 5),
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ key, pads, latch, mode, lead, open: openStrings, place, neck })); } catch { /* 保存できなくても弾ける */ } };

  const el = document.createElement('div');
  el.className = 'stage';
  el.hidden = true;
  const roots = (id, cls, name, minor) => `<select id="${id}" class="${cls}" aria-label="${name}">${ROOTS.map(r => `<option value="${r}">キー ${label(r)}</option>`).join('')}${minor ? ROOTS.map(r => `<option value="${r}m">キー ${label(r + 'm')}</option>`).join('') : ''}</select>`;
  el.innerHTML = `
    <div class="s-bar">
      <button type="button" class="s-close" aria-label="閉じる">×</button>
      <div class="s-mode" role="group" aria-label="左手">${MODES.map(([m, n]) => `<button type="button" data-m="${m}">${n}</button>`).join('')}</div>
      ${roots('s-key', 'only-chord', 'キー', true)}
      <button type="button" class="s-latch only-chord">保つ</button>
      <button type="button" class="s-edit only-chord">編集</button>
      <button type="button" class="s-open only-fret">開放弦</button>
      ${roots('s-lead', 'only-solo', 'ソロのキー')}
      <select id="s-scale" class="only-solo" aria-label="スケール">${Object.entries(SCALES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</select>
      <select id="s-back" class="only-solo" aria-label="伴奏">${Object.entries(BACKINGS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
      <button type="button" class="s-more" aria-expanded="false">音色</button>
      <output class="s-info"></output>
    </div>
    <div class="s-tone">
      <select id="s-preset" aria-label="プリセット"></select>
      <div class="s-pu" role="group" aria-label="ピックアップ">${[5, 4, 3, 2, 1].map(i => `<button type="button" data-v="${i}">${i}</button>`).join('')}</div>
      <div class="s-fx" role="group" aria-label="エフェクター">${FX.map(([id, n]) => `<button type="button" data-id="${id}">${n}</button>`).join('')}</div>
    </div>
    <div class="s-form" hidden>
      <span>変えるコードを選ぶ</span><select id="s-root" aria-label="根音">${ROOTS.map(r => `<option value="${r}">${label(r)}</option>`).join('')}</select>
      <select id="s-type" aria-label="種類">${TYPE_GROUPS.map(([g, ts]) => `<optgroup label="${g}">${ts.map(t => `<option value="${t}">${TYPES[t].name}</option>`).join('')}</optgroup>`).join('')}</select>
      <output></output>
    </div>
    <div class="s-pads" role="group" aria-label="コード">${pads.map((_, i) => `<button type="button" data-i="${i}"></button>`).join('')}</div>
    <div class="s-fret" role="group" aria-label="指板"></div>
    <div class="s-solo" role="group" aria-label="スケールの音"></div>
    <div class="s-pos"></div>
    <div class="s-strum"><canvas></canvas><span>ここをなぞる</span><b>ミュート</b></div>
    <div class="s-arm"><i></i><span>アーム</span></div>
    <button type="button" class="s-mute">ミュート</button>`;
  document.body.append(el);
  const q = s => el.querySelector(s);
  const press = (b, on) => b.setAttribute('aria-pressed', String(on));
  const padEls = [...el.querySelectorAll('.s-pads button')], strum = q('.s-strum'), cv = q('canvas'), g = cv.getContext('2d');
  let size = sizeName();

  // ───── 左手: コード ─────
  const holds = new Map(); // 指やキー → { i: コード番号, y }。最後に触れたものが鳴る
  let now = -1, latched = -1, editing = false, sel = 0, vib = 0;
  const shapeOf = i => voicing(pads[i], place);
  const setVib = v => { if (Math.abs(v - vib) > 0.02 || (!v && vib)) { vib = v; engine.bendAll(v); } };
  const fretAll = (i, slide = 0) => {
    if (i === now && !slide) return;
    now = i; setVib(0);
    engine.fretChord(i < 0 ? null : shapeOf(i), slide);
    paintPads();
  };
  const settle = () => fretAll([...holds.values()].at(-1)?.i ?? (latch ? latched : -1));
  const hold = (id, i, y = 0) => { holds.delete(id); holds.set(id, { i, y }); latched = i; settle(); };
  const letGo = id => { if (holds.delete(id)) { setVib(0); settle(); } };
  const padAt = e => { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.s-pads button'); return b ? +b.dataset.i : -1; };
  const padBox = q('.s-pads');
  padBox.addEventListener('pointerdown', e => {
    const i = padAt(e);
    if (i < 0) return;
    e.preventDefault();
    if (editing) { sel = i; paintEdit(); }
    wake(); hold(e.pointerId, i, e.clientY); paintPosition();
  });
  padBox.addEventListener('pointermove', e => {
    const h = holds.get(e.pointerId);
    if (!h || editing) return;
    const i = padAt(e);
    if (i >= 0 && i !== h.i) { hold(e.pointerId, i, e.clientY); paintPosition(); } else setVib(wobble(e.clientY - h.y));
  });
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

  // ───── 左手: 指板とソロ ─────
  const board = createFretboard({ box: q('.s-fret'), engine, wake });
  const solo = createSolo({ box: q('.s-solo'), engine, wake });
  const back = new Backing(engine);
  let note = null; // 伴奏の準備状況。出ている間は負荷の表示に優先する
  const accompany = () => back.play(lead.root, lead.scale, q('#s-back').value, t => { note = t; if (t) q('.s-info').textContent = t; q('.s-bar').classList.toggle('busy', !!t); });
  const mute = q('.s-mute');
  const muteOff = () => { if (mute.classList.contains('on')) { mute.classList.remove('on'); engine.palm(0); } };
  mute.addEventListener('pointerdown', e => { e.preventDefault(); wake(); mute.classList.add('on'); engine.palm(0.55); });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) mute.addEventListener(k, muteOff);

  // ───── ポジション(3つの左手で共通) ─────
  const position = createPosition({ el: q('.s-pos'), onInput: f => { wake(); move(f); } });
  function move(f) {
    if (mode === 'chord') {
      const old = now < 0 ? null : shapeOf(now).join();
      place = f;
      // 押さえたままなら、鳴っている弦ごと滑らせる
      if (now >= 0 && shapeOf(now).join() !== old) fretAll(now, 0.07);
      if (editing) paintEdit();
    } else if (mode === 'fret') neck = Math.max(1, f);
    else lead.base = Math.max(1, f);
    paintPosition(); save();
  }
  const shown = () => editing ? sel : now >= 0 ? now : latched >= 0 ? latched : 0;
  function paintPosition() {
    if (mode === 'chord') {
      paintPads();
      const v = shapeOf(shown()), fr = v.filter(f => f !== null);
      position.set(Math.min(...fr), Math.max(...fr, Math.min(...fr) + 2), v.map((f, i) => [6 - i, f]).filter(d => d[1] !== null));
    } else if (mode === 'fret') { const r = board.view(neck, SIZE[size].frets); neck = r[0]; position.set(...r); }
    else { const r = solo.set(lead.root, lead.scale, lead.base, SIZE[size].rows, SIZE[size].cols); position.set(...r.range, r.roots); }
  }
  position.onStep(d => {
    if (mode === 'chord') {
      const all = voicings(pads[shown()]), i = all.indexOf(shapeOf(shown()));
      move(placeOf(all[Math.min(all.length - 1, Math.max(0, i + Math.sign(d)))]));
    } else move((mode === 'fret' ? neck : lead.base) + d);
  });

  function setMode(m, first) {
    if (!first) { drop(); engine.rest(); }
    if (m !== 'solo') { back.stop(); note = null; q('.s-bar').classList.remove('busy'); q('#s-back').value = 'none'; }
    mode = m; editing = false; q('.s-form').hidden = true; press(q('.s-edit'), false);
    el.dataset.mode = m;
    for (const b of el.querySelectorAll('.s-mode button')) press(b, b.dataset.m === m);
    latched = -1; now = -1;
    paintPosition(); paintPads();
    if (m === 'chord') engine.fretChord(null);
    if (m === 'fret') board.setOpen(openStrings);
    draw(); save();
  }
  q('.s-mode').onclick = e => { const m = e.target.dataset.m; if (m && m !== mode) setMode(m); };

  // ───── 弦の絵 ─────
  const amp = new Float32Array(6);
  let prev = null;
  function draw() {
    if (mode === 'fret') board.draw(amp);
    const w = strum.clientWidth, h = strum.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const shape = mode === 'chord' && now >= 0 ? shapeOf(now) : null;
    for (let s = 0; s < 6; s++) {
      const y = (s + 0.5) / 6 * h, a = Math.min(h / 14, amp[s] * h / 40), off = mode === 'chord' && (!shape || shape[5 - s] == null);
      if (a > 0.3) {
        g.beginPath(); g.moveTo(0, y - a); g.quadraticCurveTo(w * .6, y - a * .8, w, y); g.quadraticCurveTo(w * .6, y + a * .8, 0, y + a);
        g.fillStyle = 'rgba(255,255,255,.35)'; g.fill();
      }
      g.fillStyle = flash[s] > .05 ? '#ffe14d' : off ? 'rgba(255,240,220,.4)' : '#fbf3dd';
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
    if (note) q('.s-info').textContent = note;
    else if (load != null) q('.s-info').textContent = `遅れ 約${Math.round(engine.latency * 1000)} ms・負荷 ${Math.round(load * 100)}%`;
  });

  // ───── 上の帯 ─────
  // 押さえ方は6弦から順に。鳴らさない弦は x
  function write(p, name, shape) {
    if (!p.lastElementChild) p.innerHTML = '<span></span><small></small>';
    const s = shape.map(f => f ?? 'x').join(Math.max(...shape) > 9 ? ' ' : '');
    if (p.firstChild.textContent !== name) p.firstChild.textContent = name;
    if (p.lastChild.textContent !== s) p.lastChild.textContent = s;
  }
  function paintPads() {
    padEls.forEach((p, i) => { write(p, label(pads[i]), shapeOf(i)); press(p, editing ? i === sel : i === now); });
  }
  function paintEdit() {
    const c = split(pads[sel]);
    q('#s-root').value = ROOTS.find(r => pc(r) === pc(c.root));
    q('#s-type').value = c.type;
    q('.s-form output').textContent = `${label(pads[sel])}: ${shapeOf(sel).map(f => f ?? 'x').join(' ')}(6弦から)`;
    paintPads(); paintPosition();
  }
  const reshape = () => { now = -2; settle(); if (editing) paintEdit(); else paintPosition(); save(); };
  q('.s-edit').onclick = e => { editing = !editing; q('.s-form').hidden = !editing; press(e.target, editing); paintEdit(); };
  q('#s-root').onchange = q('#s-type').onchange = () => { pads[sel] = q('#s-root').value + q('#s-type').value; reshape(); };
  q('#s-key').onchange = e => { key = e.target.value; pads = keyChords(key); reshape(); };
  q('.s-latch').onclick = () => { latch = !latch; press(q('.s-latch'), latch); settle(); save(); };
  q('.s-open').onclick = () => { openStrings = !openStrings; press(q('.s-open'), openStrings); board.setOpen(openStrings); save(); };
  q('.s-more').onclick = e => { const on = el.classList.toggle('tone'); e.target.setAttribute('aria-expanded', String(on)); press(e.target, on); };
  q('#s-lead').onchange = e => { lead.root = e.target.value; paintPosition(); save(); accompany(); };
  q('#s-scale').onchange = e => { lead.scale = e.target.value; paintPosition(); save(); accompany(); };
  q('#s-back').onchange = accompany;
  q('#s-preset').onchange = e => usePreset(e.target.value);
  q('.s-pu').onclick = e => { const v = e.target.dataset.v; if (v) setSwitch(+v); };
  q('.s-fx').onclick = e => { const id = e.target.dataset.id; if (id) toggleFx(id); };
  el.addEventListener('contextmenu', e => e.preventDefault());

  const fit = () => {
    size = sizeName();
    el.dataset.size = size;
    if (!el.hidden) { paintPads(); paintPosition(); draw(); }
  };
  addEventListener('resize', fit);

  // ───── キーボード: 1〜8(コード・指板)、上下の矢印でストローク ─────
  addEventListener('keydown', e => {
    if (el.hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('select,input,textarea')) return;
    if (e.code === 'Escape') return close();
    if (mode === 'solo') { if (solo.key(e.code, true)) e.preventDefault(); return; }
    const n = /^Digit([1-9])$/.exec(e.code);
    if (n && mode === 'fret') { wake(); board.bar(e.code, n[1] - 1); }
    else if (n && n[1] < 9) { wake(); hold(e.code, (e.shiftKey ? 8 : 0) + +n[1] - 1); paintPosition(); }
    else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault(); wake();
      const dn = e.code === 'ArrowDown', o = dn ? [6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6];
      pluck(o.map((s, i) => [i * 0.008, s, dn ? 0.7 : -0.6, 0.11]));
    }
  });
  addEventListener('keyup', e => {
    if (el.hidden) return;
    if (mode === 'solo') solo.key(e.code, false); else if (mode === 'fret') board.lift(e.code); else letGo(e.code);
  });

  const drop = () => { solo.drop(); board.drop(); muteOff(); holds.clear(); setVib(0); touches.clear(); setPalm(); if (ay != null) { ay = null; engine.armRelease(); } };
  function close() {
    if (el.hidden) return;
    drop(); back.stop(); note = null; q('#s-back').value = 'none'; q('.s-bar').classList.remove('busy'); now = -1; latched = -1;
    el.hidden = true; document.body.classList.remove('staged');
    engine.rest();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onClose();
  }
  q('.s-close').onclick = close;
  addEventListener('blur', () => { if (!el.hidden) { drop(); if (mode === 'chord') settle(); } });

  return {
    get isOpen() { return !el.hidden; },
    open() {
      el.hidden = false; document.body.classList.add('staged');
      q('#s-key').value = [...q('#s-key').options].some(o => o.value === key) ? key : 'C';
      q('#s-lead').value = lead.root; q('#s-scale').value = lead.scale;
      press(q('.s-latch'), latch); press(q('.s-open'), openStrings); press(q('.s-more'), el.classList.contains('tone'));
      fit(); this.sync(); setMode(mode, true);
      // 端末が許せば全画面・横向きに。断られてもそのまま使える
      if (matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen?.().then(() => size === 'phone' && screen.orientation?.lock?.('landscape')).catch(() => {});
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
