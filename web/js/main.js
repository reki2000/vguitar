import { GUITAR, UNITS, UNIT, PRESETS, normalize, show } from './params.js';
import { parseScore, fromMidi, fromJSON, finger, FRETS } from './score.js';
import { SONGS } from './songs.js';
import { Engine } from './engine.js';
import { knob } from './knob.js';
import { drawGuitar } from './guitar.js';
import { createStage } from './stage.js';

const $ = id => document.getElementById(id);
const engine = new Engine();
const KEY = 'vguitar:v1';
const mem = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const own = new Map((Array.isArray(mem.own) ? mem.own : []).filter(p => typeof p?.name === 'string').map(p => [p.name, normalize(p.state)]));
let state = normalize(mem.state ?? PRESETS[0].state);
let current = typeof mem.current === 'string' ? mem.current : 'b:0';
let saveT;
const persist = () => {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ state, current, own: [...own].map(([name, s]) => ({ name, state: s })), text: $('text').value, song: $('song').value, bpm: +$('bpm').value, loop: $('loop').checked }));
    } catch { /* 保存できない環境でも演奏はできる */ }
  }, 300);
};
const touched = persist;
let msgT;
const say = (t, ms = 6000) => { $('msg').textContent = t; $('msg').hidden = false; clearTimeout(msgT); if (ms) msgT = setTimeout(() => { $('msg').hidden = true; }, ms); };
const wake = () => engine.start().catch(e => say(`音を出せません: ${e.message}`, 0));
engine.addEventListener('error', e => say(e.detail, 0));

// ───────── ギター ─────────
const guitar = drawGuitar($('neck'));
const PU = [['b'], ['b', 'm'], ['m'], ['m', 'n'], ['n']];
const PUN = ['ブリッジ(ハムバッカー)', 'ブリッジ片側+ミドル', 'ミドル', 'ミドル+ネック', 'ネック'];
$('five').innerHTML = [5, 4, 3, 2, 1].map(i => `<label><input type="radio" name="five" id="pu${i}" value="${i}" aria-label="${PUN[i - 1]}">${i}</label>`).join('');
$('five').onchange = e => { setG('switch', +e.target.value); };
const gctl = {};
let stage = null;
function setG(key, v) {
  const d = GUITAR.find(g => g.key === key);
  state.guitar[key] = v;
  engine.param(0, d.p, v);
  paintGuitar(); touched(); stage?.sync();
}
function paintGuitar() {
  const n = state.guitar.switch;
  $('pu' + n).checked = true;
  guitar.pickups(PU[n - 1]);
  $('puName').textContent = PUN[n - 1] + (n === 1 && state.guitar.split ? '・片コイル' : '');
  guitar.pickPos(state.guitar.pickPos);
}
for (const d of GUITAR) {
  if (d.key === 'switch') continue;
  const k = knob({ ...d, value: state.guitar[d.key], fmt: v => show(d, v), onInput: v => setG(d.key, v) });
  gctl[d.key] = k;
  (d.key === 'master' ? $('master') : ['volume', 'tone', 'split'].includes(d.key) ? $('pots') : $('setup')).append(k.el);
}

// ───────── ペダル ─────────
const pedals = {};
for (const u of UNITS) {
  const el = document.createElement('article');
  el.className = `pedal ${u.id}`;
  el.style.cssText = `--c:${u.bg};--i:${u.ink}`;
  el.innerHTML = `<header><h3><button type="button" class="name" aria-expanded="false">${u.name}</button></h3><button type="button" class="mv" aria-label="${u.name}を前へ">←</button><button type="button" class="mv" aria-label="${u.name}を後ろへ">→</button></header><div class="ks"></div><button type="button" class="foot"><i></i><span></span></button>`;
  const [back, fwd] = el.querySelectorAll('.mv'), foot = el.querySelector('.foot');
  const ks = u.knobs.map((k, i) => {
    const c = knob({ ...k, value: state.fx[u.id][k.key], fmt: v => show(k, v), onInput: v => { state.fx[u.id][k.key] = v; engine.param(u.unit, i + 1, v); touched(); } });
    el.querySelector('.ks').append(c.el);
    return [k.key, c];
  });
  const move = (d, b) => {
    const o = state.order, i = o.indexOf(u.id), j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    engine.apply(state); paintPedals(); touched(); b.focus();
  };
  // スマホではつまみをたたんでおき、名前を押した1台だけ開く(広い画面では見た目に影響しない)
  const name = el.querySelector('.name');
  name.onclick = () => {
    const open = !el.classList.contains('open');
    for (const p of Object.values(pedals)) { const o = p.el === el && open; p.el.classList.toggle('open', o); p.el.querySelector('.name').setAttribute('aria-expanded', String(o)); }
  };
  back.onclick = () => move(-1, back);
  fwd.onclick = () => move(1, fwd);
  foot.onclick = () => { const f = state.fx[u.id]; f.on = !f.on; engine.param(u.unit, 0, +f.on); paintPedals(); touched(); stage?.sync(); };
  pedals[u.id] = { el, back, fwd, foot, ks };
}
function paintPedals() {
  const now = [...$('pedals').children], want = state.order.map(id => pedals[id].el);
  if (want.some((e, i) => now[i] !== e)) $('pedals').replaceChildren(...want);
  state.order.forEach((id, i) => {
    const p = pedals[id], on = state.fx[id].on;
    p.el.classList.toggle('live', on);
    p.foot.setAttribute('aria-pressed', String(on));
    p.foot.setAttribute('aria-label', `${UNIT[id].name}のスイッチ`);
    p.foot.lastChild.textContent = on ? 'オン' : 'オフ';
    p.back.disabled = i === 0; p.fwd.disabled = i === UNITS.length - 1;
  });
}

// ───────── 画面の切り替え(スマホのみ) ─────────
function showTab(t) {
  document.body.dataset.tab = t;
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.dataset.t === t));
}
$('tabs').onclick = e => { if (e.target.dataset.t) showTab(e.target.dataset.t); };
showTab('song');
$('data').open = innerWidth > 1180;

// ───────── プリセット ─────────

function paintAll() {
  for (const k in gctl) gctl[k].set(state.guitar[k]);
  for (const id in pedals) for (const [k, c] of pedals[id].ks) c.set(state.fx[id][k]);
  paintGuitar(); paintPedals();
  engine.apply(state);
}
function listPresets() {
  const grp = (label, xs) => { const g = document.createElement('optgroup'); g.label = label; for (const [v, t] of xs) g.append(new Option(t, v)); return g; };
  const a = [grp('付属', PRESETS.map((p, i) => ['b:' + i, p.name]))];
  if (own.size) a.push(grp('自分のプリセット', [...own.keys()].map(n => ['u:' + n, n])));
  $('preset').replaceChildren(...a);
  if (![...$('preset').options].some(o => o.value === current)) current = 'b:0';
  $('preset').value = current;
  $('del').disabled = !current.startsWith('u:');
}
function usePreset(id) {
  const src = id.startsWith('u:') ? own.get(id.slice(2)) : PRESETS[+id.slice(2)]?.state;
  if (!src) return;
  const vol = state.guitar.master;
  state = structuredClone(src);
  state.guitar.master = vol; // 部屋の音量はプリセットで変えない
  current = id;
  listPresets(); paintAll(); persist(); stage?.sync();
}
$('preset').onchange = e => usePreset(e.target.value);
$('save').onclick = () => { $('saveBox').hidden = false; $('pname').value = current.startsWith('u:') ? current.slice(2) : ''; $('pname').focus(); };
$('saveBox').onsubmit = e => {
  e.preventDefault();
  const n = $('pname').value.trim();
  if (!n) return;
  own.set(n, structuredClone(state));
  current = 'u:' + n;
  $('saveBox').hidden = true;
  listPresets(); persist(); say(`「${n}」を保存した`);
};
$('del').onclick = () => { const n = current.slice(2); own.delete(n); current = 'b:0'; listPresets(); persist(); say(`「${n}」を削除した。いまの音はそのまま残っている`); };
$('share').onclick = () => { $('json').value = JSON.stringify(state, null, 1); $('shareBox').hidden = !$('shareBox').hidden; };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('json').value); say('コピーした'); } catch { $('json').select(); say('自動でコピーできないので、選択した文字を手でコピーしてください'); } };
$('apply').onclick = () => {
  try {
    const o = JSON.parse($('json').value);
    if (!o || typeof o !== 'object' || !(o.guitar || o.fx)) throw new Error('guitar か fx の項目がありません');
    state = normalize(o); paintAll(); touched(); say('設定を読み込んだ');
  } catch (e) { say(`設定を読めません: ${e.message}`); }
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => { b.closest('.box').hidden = true; };

// ───────── 演奏データ ─────────
let length = 1;
function loadScore(score, { bpm, at = 0 } = {}) {
  bpm ??= score.bpm;
  $('bpm').value = Math.round(bpm * 10) / 10;
  engine.load(score, bpm, at);
  length = score.beats * 60 / bpm;
  $('pos').max = length; $('pos').value = at;
  $('info').textContent = `${score.title || '無題'}:${score.notes.length}音、${length.toFixed(1)}秒${score.skipped ? `(弾けない${score.skipped}音を省略)` : ''}`;
}
function loadText(text, opt) {
  try {
    const s = parseScore(text);
    if (!s.notes.length) throw new Error('音符がありません');
    loadScore(s, opt); persist(); return s;
  } catch (e) { say(`演奏データを読めません: ${e.message}`); return null; }
}
{
  const cats = new Map();
  SONGS.forEach((s, i) => cats.set(s.cat, [...(cats.get(s.cat) ?? []), new Option(s.text.match(/title: (.*)/)[1], i)]));
  $('song').replaceChildren(...[...cats].map(([c, os]) => { const g = document.createElement('optgroup'); g.label = c; g.append(...os); return g; }), new Option('自分のデータ', 'own'));
}
$('song').onchange = e => {
  const s = SONGS[e.target.value];
  if (!s) return;
  $('text').value = s.text;
  loadText(s.text);
  usePreset('b:' + PRESETS.findIndex(p => p.name === s.preset));
};
$('text').oninput = () => { $('song').value = 'own'; persist(); };
$('load').onclick = () => loadText($('text').value) && say('演奏データを差し替えた', 2500);
const paintPlay = () => { $('play').textContent = engine.playing ? '停止' : '再生'; };
async function toggle() {
  if (engine.playing) engine.stop();
  else { try { await engine.play(+$('pos').value >= length - .02 ? 0 : +$('pos').value); } catch (e) { engine.playing = false; say(`音を出せません: ${e.message}`, 0); } }
  paintPlay();
}
$('play').onclick = toggle;
engine.addEventListener('end', () => { $('pos').value = 0; paintPlay(); });
$('loop').onchange = e => { engine.setLoop(e.target.checked); persist(); };
$('bpm').onchange = e => {
  const v = Math.min(400, Math.max(20, +e.target.value || engine.score.bpm));
  loadScore(engine.score, { bpm: v, at: +$('pos').value * engine.bpm / v }); persist();
};
let seeking = false;
$('pos').oninput = () => { seeking = true; };
$('pos').onchange = e => { seeking = false; engine.load(engine.score, engine.bpm, +e.target.value); };
async function open(file) {
  try {
    if (/\.midi?$/i.test(file.name)) {
      const s = fromMidi(await file.arrayBuffer(), file.name.replace(/\.midi?$/i, ''));
      const r = x => Math.round(x * 1e4) / 1e4;
      $('text').value = JSON.stringify({ title: s.title, bpm: s.bpm, beats: s.beats }).slice(0, -1) + ',"notes":[\n' +
        s.notes.map(n => JSON.stringify({ t: r(n.t), s: n.s, f: n.f, d: r(n.d), v: r(n.v), ...(n.bend && { bend: n.bend.map(b => b.map(r)) }) })).join(',\n') + '\n]}';
      loadScore(s); persist();
    } else {
      $('text').value = await file.text();
      if (!loadText($('text').value)) return;
    }
    $('song').value = 'own'; say(`${file.name} を開いた`, 3000);
  } catch (e) { say(`${file.name} を開けません: ${e.message}`); }
}
$('file').onchange = e => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); });

// ───────── その場で弾く ─────────
{
  const tip = $('arm'), DOWN = -1.6, UP = .4;
  let y = null;
  const set = mm => engine.arm(Math.min(UP, Math.max(DOWN, mm)));
  const free = () => { if (y != null) { y = null; engine.armRelease(); } };
  tip.addEventListener('pointerdown', e => { e.stopPropagation(); wake(); y = e.clientY; tip.setPointerCapture(e.pointerId); });
  tip.addEventListener('pointermove', e => { if (y != null) set(-(e.clientY - y) / 60); });
  tip.addEventListener('pointerup', free); tip.addEventListener('pointercancel', free);
  // 押している間だけ効く。つまみにいるときは矢印、どこでも - と ^(=)キー
  let key = null;
  addEventListener('keydown', e => {
    const at = e.target === tip, typing = e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select');
    const to = { Minus: -1.1, Equal: UP, ...(at && { ArrowDown: -1.1, ArrowUp: UP }) }[e.code];
    if (to == null || typing || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat) return;
    wake(); key = e.code; engine.arm(to, .12);
  });
  addEventListener('keyup', e => { if (e.code === key) { key = null; engine.armRelease(); } });
  addEventListener('blur', () => { free(); if (key) { key = null; engine.armRelease(); } });
}
let held = null;
$('neck').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button) return;
  const h = guitar.hit(e);
  if (!h) return;
  wake(); held = { ...h, y: e.clientY, b: 0, id: e.pointerId };
  if (e.pointerType === 'mouse') $('neck').setPointerCapture(e.pointerId);
  engine.noteOn(h.s, h.f, .75);
});
$('neck').addEventListener('pointermove', e => {
  if (!held || !held.f || e.pointerId !== held.id) return;
  const r = $('neck').getBoundingClientRect(), mm = ((e.clientX - r.left) / r.width * 1240 - 34) / 1.7;
  const f = Math.min(FRETS, Math.max(1, Math.ceil(12 * Math.log2(648 / Math.max(1, 648 - Math.max(1, mm))))));
  if (f !== held.f) { held.f = f; engine.slideTo(held.s, f); }
  const b = Math.min(3, Math.max(0, Math.abs(e.clientY - held.y) - 10) / 30);
  if (Math.abs(b - held.b) > .03) { held.b = b; engine.bend(held.s, b); }
});
const drop = () => { if (held) { engine.noteOff(held.s); held = null; } };
addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

const ROWS = [['KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash', 6], ['KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon', 5], ['KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP', 4], ['Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0', 3]];
const KEYS = new Map(ROWS.flatMap(([r, s]) => r.split(' ').map((c, f) => [c, { s, f }])));
const down = new Map(); // 弦 → いま鳴らしているキー
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select')) return;
  if (e.code === 'Space' && !stage?.isOpen && !e.target.closest?.('button,summary,input')) { e.preventDefault(); toggle(); return; }
  const k = KEYS.get(e.code);
  if (!k || stage?.isOpen) return;
  wake(); down.set(k.s, e.code); engine.noteOn(k.s, k.f, .75);
});
addEventListener('keyup', e => { const k = KEYS.get(e.code); if (k && down.get(k.s) === e.code) { down.delete(k.s); engine.noteOff(k.s); } });

if (navigator.requestMIDIAccess) {
  $('midi').hidden = false;
  const on = new Map(); let hand = 5;
  $('midi').onclick = async () => {
    try {
      const m = await navigator.requestMIDIAccess(); wake();
      const recv = ({ data: [st, a, b] }) => {
        const c = st >> 4;
        if (c === 9 && b) {
          const g = finger([a], hand, new Set([...on.values()].map(s => s - 1)))[0];
          if (!g) return;
          for (const [n, s] of on) if (s === g.s) on.delete(n);
          on.set(a, g.s); if (g.f) hand += (g.f - hand) * .3;
          engine.noteOn(g.s, g.f, b / 127);
        } else if (c === 8 || c === 9) { const s = on.get(a); if (s) { on.delete(a); engine.noteOff(s); } }
        else if (c === 11 && a === 1) b ? engine.arm(-1.6 * b / 127) : engine.armRelease(); // モジュレーションホイール
        else if (c === 14) for (const s of on.values()) engine.bend(s, ((b * 128 + a) - 8192) / 4096);
      };
      const bind = () => { let n = 0; for (const i of m.inputs.values()) { i.onmidimessage = recv; n++; } return n; };
      m.onstatechange = bind;
      say(bind() ? 'MIDI入力をつないだ' : 'MIDI機器が見つかりません。つなぐと自動で認識する');
    } catch (e) { say(`MIDIを使えません: ${e.message}`); }
  };
}

engine.addEventListener('viz', e => {
  const m = e.detail;
  if (stage?.isOpen) return;
  guitar.update(m.viz);
  guitar.arm(m.arm);
  if (m.playing && !seeking) $('pos').value = m.pos;
});

// ───────── 起動 ─────────
listPresets(); paintAll();
$('loop').checked = mem.loop !== false; engine.loop = $('loop').checked;
$('text').value = typeof mem.text === 'string' && mem.text ? mem.text : SONGS[0].text;
$('song').value = SONGS[mem.song] && SONGS[mem.song].text === $('text').value ? mem.song : $('text').value === SONGS[0].text ? 0 : 'own';
if (!loadText($('text').value, mem.bpm > 0 ? { bpm: Math.min(400, Math.max(20, mem.bpm)) } : {})) { $('text').value = SONGS[0].text; $('song').value = 0; loadText(SONGS[0].text); }

stage = createStage({
  engine, wake, usePreset,
  state: () => state, presets: () => $('preset'), preset: () => $('preset').value,
  setSwitch: v => setG('switch', v), toggleFx: id => pedals[id].foot.click(),
  onClose: () => $('perform').focus(),
});
$('perform').onclick = () => { if (engine.playing) { engine.stop(); paintPlay(); } stage.open(); wake(); };

/** 他のスクリプトから演奏データを渡す窓口 */
window.vguitar = {
  engine,
  load(data) { loadScore(typeof data === 'string' ? parseScore(data) : fromJSON(data)); $('song').value = 'own'; if (typeof data === 'string') $('text').value = data; else $('text').value = JSON.stringify(data, null, 1); },
  play: at => engine.play(at).then(paintPlay),
  stop: () => { engine.stop(); paintPlay(); },
  setPreset: s => { state = normalize(s); paintAll(); touched(); },
  getPreset: () => structuredClone(state),
};
