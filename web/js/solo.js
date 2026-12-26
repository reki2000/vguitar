// ソロ画面の中身。スケールの音だけを並べ、触れた瞬間に鳴らす。
import { scaleGrid } from './scales.js';
import { T } from './i18n.js';

const MAX = 3; // チョーキングの上限 [半音]
/** 縦のずれ [マスの高さ=1] → 半音。上下どちらでも上がる */
export const bendOf = dy => Math.min(MAX, Math.max(0, Math.abs(dy) - 0.12) * 2.6);
/** 横位置 x [マスの幅=1] → 列。いまの列 c からは少しはみ出すまで移らない */
export const columnOf = (x, c, cols = 7) => x > c - 0.18 && x < c + 1.18 ? c : Math.min(cols - 1, Math.max(0, Math.floor(x)));

export function createSolo({ box, engine, wake }) {
  let grid = [], dir = 1, ROWS = 0, COLS = 0, cells = [];
  const touches = new Map(); // 指 → { r, c, y, bend }
  const line = r => [...touches.values()].filter(t => t.r === r);
  const paint = () => {
    const on = new Map();
    for (let r = 0; r < ROWS; r++) { const t = line(r).at(-1); if (t) on.set(r * COLS + t.c, t); }
    cells.forEach((el, i) => {
      const t = on.get(i);
      el.classList.toggle('on', !!t);
      el.firstChild.style.transform = t?.bend ? `translateY(${(t.up ? -1 : 1) * t.bend * 8}px)` : '';
    });
  };
  const start = (id, r, c, y) => {
    wake();
    touches.set(id, { r, c, y, bend: 0, up: true });
    const n = grid[r][c];
    engine.noteOn(n.s, n.f, 0.72 * dir); dir = -dir;
    paint();
  };
  const end = id => {
    const t = touches.get(id);
    if (!t) return;
    const top = line(t.r).at(-1) === t;
    touches.delete(id);
    if (top) {
      const under = line(t.r).at(-1);
      // 同じ弦に残した指があればプリングでその音へ
      under ? engine.pullTo(grid[t.r][under.c].s, grid[t.r][under.c].f, under.bend) : engine.noteOff(grid[t.r][t.c].s);
    }
    paint();
  };
  const at = e => { const b = box.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * COLS, y: (e.clientY - b.top) / b.height * ROWS }; };
  box.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    e.preventDefault(); box.setPointerCapture(e.pointerId);
    const p = at(e), lim = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v)));
    start(e.pointerId, lim(p.y, ROWS), lim(p.x, COLS), p.y);
  });
  box.addEventListener('pointermove', e => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    const p = at(e), c = columnOf(p.x, t.c, COLS), top = line(t.r).at(-1) === t;
    const bend = bendOf(p.y - t.y);
    t.up = p.y < t.y;
    if (c !== t.c) { t.c = c; if (top) engine.slideTo(grid[t.r][c].s, grid[t.r][c].f); }
    if (Math.abs(bend - t.bend) > 0.02 || (!bend && t.bend)) { t.bend = bend; if (top) engine.bend(grid[t.r][t.c].s, bend); }
    paint();
  });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(k, e => end(e.pointerId));

  const drop = () => { for (const id of [...touches.keys()]) end(id); };
  return {
    drop,
    /** 並べ直す。戻り値は使うフレットの範囲 [最初, 最後] と根音の位置 */
    set(root, scale, base, rows, cols) {
      drop();
      if (rows !== ROWS || cols !== COLS) {
        ROWS = rows; COLS = cols;
        box.style.gridTemplate = `repeat(${rows},minmax(0,1fr))/repeat(${cols},minmax(0,1fr))`;
        box.innerHTML = '<div class="s-note"><span></span></div>'.repeat(rows * cols);
        cells = [...box.children];
      }
      grid = scaleGrid(root, scale, base, rows, cols);
      grid.flat().forEach((n, i) => {
        cells[i].firstChild.textContent = n.name; cells[i].classList.toggle('root', n.root);
        cells[i].title = T('{0}弦{1}フレット', n.s, n.f);
      });
      const all = grid.flat(), fs = all.map(n => n.f);
      return { range: [Math.min(...fs), Math.max(...fs)], roots: all.filter(n => n.root).map(n => [n.s, n.f]) };
    },
    key(code, down) {
      const r = ['1234567', 'QWERTYU', 'ASDFGHJ', 'ZXCVBNM'].findIndex(k => k.includes(code.replace(/^(Key|Digit)/, '')) && /^(Key|Digit).$/.test(code));
      if (r < 0) return false;
      if (r >= ROWS) return false;
      const c = ['1234567', 'QWERTYU', 'ASDFGHJ', 'ZXCVBNM'][r].indexOf(code.at(-1));
      down ? start(code, r, c, 0) : end(code);
      return true;
    },
  };
}
