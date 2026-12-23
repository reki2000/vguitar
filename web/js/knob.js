// 回転ノブ。上下ドラッグ・ホイール・矢印キー・ダブルクリック(既定値)で操作する。
const A = 135;
export function knob({ name, value, def, min = 0, max = 1, step = 0, toggle, choices, fmt, onInput }) {
  const el = document.createElement('div');
  el.className = 'k';
  if (toggle) {
    el.innerHTML = '<button type="button" class="sw" role="switch"></button><span class="kn"></span>';
    const b = el.firstChild;
    el.lastChild.textContent = name;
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
    dial.setAttribute('aria-valuenow', +value.toFixed(3));
    dial.setAttribute('aria-valuetext', fmt(value));
    out.textContent = fmt(value);
  };
  const move = v => { const old = value; set(v); if (value !== old) onInput(value); };
  let y = null, x = 0;
  dial.onpointerdown = e => { y = e.clientY; x = e.clientX; raw = value; dial.setPointerCapture(e.pointerId); };
  dial.onpointermove = e => {
    if (y == null) return;
    const d = (y - e.clientY) + (e.clientX - x);
    y = e.clientY; x = e.clientX;
    move(raw + d * (max - min) / (e.shiftKey ? 900 : 180));
  };
  dial.onpointerup = dial.onpointercancel = () => { y = null; };
  dial.ondblclick = () => move(def);
  dial.addEventListener('wheel', e => { e.preventDefault(); move(raw - Math.sign(e.deltaY) * Math.max(step, (max - min) / 50)); }, { passive: false });
  dial.onkeydown = e => {
    const s = Math.max(step, (max - min) / 50);
    const v = { ArrowUp: value + s, ArrowRight: value + s, ArrowDown: value - s, ArrowLeft: value - s, Home: min, End: max, PageUp: value + 5 * s, PageDown: value - 5 * s }[e.key];
    if (v == null) return;
    e.preventDefault(); e.stopPropagation(); move(v);
  };
  set(value);
  return { el, set };
}
