// 値の調整。広い画面では回転ノブ(上下ドラッグ)、スマホとタブレットでは横バー(左右になぞるか、押した所へ)。
// ホイール・矢印キー・ダブルクリック(既定値)はどちらでも使える。見た目は style.css の「横バー」
export const BAR = '(max-width:1180px),(max-height:500px)';
const wide = globalThis.matchMedia?.(BAR);
const A = 135;
export function knob({ name, value, def, min = 0, max = 1, step = 0, toggle, choices, fmt, onInput }) {
  const el = document.createElement('div');
  el.className = 'k';
  if (toggle) {
    el.innerHTML = '<button type="button" class="sw" role="switch"></button><span class="kn"><span class="squeeze"></span></span>';
    const b = el.firstChild;
    el.lastChild.firstChild.textContent = name;
    b.setAttribute('aria-label', name);
    const set = v => { value = +!!v; b.setAttribute('aria-checked', String(!!value)); };
    b.onclick = () => { set(!value); onInput(value); };
    set(value);
    return { el, set };
  }
  if (choices) {
    el.classList.add('wide');
    el.innerHTML = '<div class="seg" role="group"></div>';
    const g = el.firstChild;
    g.setAttribute('aria-label', name);
    const bs = choices.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = c; b.onclick = () => { set(i); onInput(i); };
      g.append(b); return b;
    });
    const set = v => bs.forEach((b, i) => b.setAttribute('aria-pressed', String(i === v)));
    set(value);
    return { el, set };
  }
  el.innerHTML = '<div class="dial" role="slider" tabindex="0"><i></i></div><span class="kn"></span><output></output>';
  const [dial, label, out] = el.children;
  label.textContent = name;
  dial.setAttribute('aria-label', name);
  dial.setAttribute('aria-valuemin', min);
  dial.setAttribute('aria-valuemax', max);
  let raw = value;
  const set = v => {
    v = Math.min(max, Math.max(min, v));
    raw = v;
    value = step ? Math.round(v / step) * step : v;
    dial.style.setProperty('--a', `${((value - min) / (max - min)) * 2 * A - A}deg`);
    el.style.setProperty('--p', `${(value - min) / (max - min) * 100}%`);
    dial.setAttribute('aria-valuenow', +value.toFixed(3));
    dial.setAttribute('aria-valuetext', fmt(value));
    out.textContent = fmt(value);
  };
  const move = v => { const old = value; set(v); if (value !== old) onInput(value); };
  let y = null, x = 0, x0 = 0, slid = false;
  dial.onpointerdown = e => { y = e.clientY; x = x0 = e.clientX; slid = false; raw = value; dial.setPointerCapture(e.pointerId); };
  dial.onpointermove = e => {
    if (y == null) return;
    if (wide?.matches) {
      // 縦に動かしたときは画面のスクロールにゆずる。触れただけでは値を変えない
      if (!slid && Math.abs(e.clientX - x0) < 5) return;
      slid = true;
      move(raw + (e.clientX - x) / dial.clientWidth * (max - min));
      x = e.clientX;
      return;
    }
    const d = (y - e.clientY) + (e.clientX - x);
    y = e.clientY; x = e.clientX;
    move(raw + d * (max - min) / (e.shiftKey ? 900 : 180));
  };
  dial.onpointerup = e => {
    if (y != null && wide?.matches && !slid) { const r = dial.getBoundingClientRect(); move(min + (e.clientX - r.left) / r.width * (max - min)); }
    y = null;
  };
  dial.onpointercancel = () => { y = null; };
  dial.ondblclick = () => move(def);
  dial.addEventListener('wheel', e => { if (document.activeElement !== dial) return; e.preventDefault(); // 選んでいないときは画面のスクロールにゆずる
    move(raw - Math.sign(e.deltaY) * Math.max(step, (max - min) / 50)); }, { passive: false });
  dial.onkeydown = e => {
    const s = Math.max(step, (max - min) / 50);
    const v = { ArrowUp: value + s, ArrowRight: value + s, ArrowDown: value - s, ArrowLeft: value - s, Home: min, End: max, PageUp: value + 5 * s, PageDown: value - 5 * s }[e.key];
    if (v == null) return;
    e.preventDefault(); e.stopPropagation(); move(v);
  };
  set(value);
  return { el, set };
}
