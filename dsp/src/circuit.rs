//! ギター内部の配線を回路として解く(修正節点法、台形積分)。
//!
//!  コイル: 起電力 e — Rdc — L、並列に巻線の浮遊容量と渦電流損
//!  → 5way スイッチ → トーン(可変抵抗+コンデンサ) / ボリューム(分圧)
//!  → シールドの静電容量 ∥ 初段の入力抵抗

const N: usize = 7;
// 節点
const MID: usize = 0; // ハムバッカー2コイルの接続点
const BR: usize = 1;
const MD: usize = 2;
const NK: usize = 3;
const BUS: usize = 4; // スイッチのコモン = ボリュームの入力側
const OUT: usize = 5; // ボリュームのワイパー = 出力ジャック
const TC: usize = 6; // トーンポットとコンデンサの間
const GND: usize = 7;

const RON: f64 = 0.1;
const ROFF: f64 = 1e10;

struct Coil {
    top: usize,
    bot: usize,
    r: f64,
    l: f64,
    c: f64,
    eddy: f64,
    i: f64,
    /// 前回の e − v(RL枝にかかる電圧)
    vrl: f64,
    /// 前回のコイル両端電圧
    vc: f64,
    ic: f64,
}

struct Cap {
    a: usize,
    c: f64,
    v: f64,
    i: f64,
}

pub struct Circuit {
    k: f64,
    coils: [Coil; 4],
    caps: [Cap; 2],
    inv: [[f64; N]; N],
    pub pos: usize,
    pub split: bool,
    pub vol: f64,
    pub tone: f64,
    pub cable: f64,
}

/// Aカーブ(オーディオテーパー)
fn taper(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    (50f64.powf(x) - 1.0) / 49.0
}

impl Circuit {
    pub fn new(sr: f64) -> Self {
        let coil = |top, bot, r, l, c, eddy| Coil { top, bot, r, l, c, eddy, i: 0.0, vrl: 0.0, vc: 0.0, ic: 0.0 };
        let mut s = Circuit {
            k: 1.0 / sr,
            coils: [
                coil(MID, GND, 4200.0, 2.3, 90e-12, 900e3),
                coil(BR, MID, 4200.0, 2.3, 90e-12, 900e3),
                coil(MD, GND, 6100.0, 2.4, 120e-12, 1.5e6),
                coil(NK, GND, 5900.0, 2.3, 120e-12, 1.5e6),
            ],
            caps: [Cap { a: OUT, c: 500e-12, v: 0.0, i: 0.0 }, Cap { a: TC, c: 22e-9, v: 0.0, i: 0.0 }],
            inv: [[0.0; N]; N],
            pos: 1,
            split: false,
            vol: 1.0,
            tone: 1.0,
            cable: 500e-12,
        };
        s.update();
        s
    }

    /// 定数が変わったら呼ぶ。積分の履歴は保つので、切替時の過渡も回路どおりに出る
    pub fn update(&mut self) {
        let k = self.k;
        self.caps[0].c = self.cable;
        let mut g = [[0.0; N]; N];
        fn add(g: &mut [[f64; N]; N], a: usize, b: usize, y: f64) {
            if a < N { g[a][a] += y; }
            if b < N { g[b][b] += y; }
            if a < N && b < N { g[a][b] -= y; g[b][a] -= y; }
        }
        for c in &self.coils {
            add(&mut g, c.top, c.bot, 1.0 / (2.0 * c.l / k + c.r) + 2.0 * c.c / k + 1.0 / c.eddy);
        }
        for c in &self.caps {
            add(&mut g, c.a, GND, 2.0 * c.c / k);
        }
        let sw = |on: bool| 1.0 / if on { RON } else { ROFF };
        let p = self.pos;
        add(&mut g, BR, BUS, sw(p == 1 || p == 2));
        add(&mut g, MD, BUS, sw(p == 2 || p == 3 || p == 4));
        add(&mut g, NK, BUS, sw(p == 4 || p == 5));
        // コイルタップ: ハーフトーン(2)では自動、それ以外はスイッチで
        add(&mut g, MID, GND, sw(self.split || p == 2));
        let rp = 500e3;
        let a = taper(self.vol);
        add(&mut g, BUS, OUT, 1.0 / (rp * (1.0 - a) + 1.0));
        add(&mut g, OUT, GND, 1.0 / (rp * a + 1.0) + 1.0 / 1e6);
        add(&mut g, BUS, TC, 1.0 / (rp * taper(self.tone) + 50.0));
        self.inv = invert(g);
    }

    #[inline]
    pub fn process(&mut self, e: &[f64; 4]) -> f64 {
        let k = self.k;
        let mut rhs = [0.0; N + 1];
        let mut hist = [0.0; 4];
        for (j, c) in self.coils.iter().enumerate() {
            let d = 2.0 * c.l / k + c.r;
            // bot→top に流れる電流 i = (e - (vtop-vbot))/d + h
            hist[j] = (c.vrl + (2.0 * c.l / k - c.r) * c.i + e[j]) / d;
            let s = hist[j] + 2.0 * c.c / k * c.vc + c.ic;
            rhs[c.top] += s;
            rhs[c.bot] -= s;
        }
        for c in &self.caps {
            rhs[c.a] += 2.0 * c.c / k * c.v + c.i;
        }
        let mut v = [0.0; N + 1];
        for r in 0..N {
            let mut s = 0.0;
            for c in 0..N {
                s += self.inv[r][c] * rhs[c];
            }
            v[r] = s;
        }
        for (j, c) in self.coils.iter_mut().enumerate() {
            let d = 2.0 * c.l / k + c.r;
            let vc = v[c.top] - v[c.bot];
            c.i = hist[j] - vc / d;
            c.ic = 2.0 * c.c / k * (vc - c.vc) - c.ic;
            c.vrl = e[j] - vc;
            c.vc = vc;
        }
        for c in &mut self.caps {
            let n = v[c.a];
            c.i = 2.0 * c.c / k * (n - c.v) - c.i;
            c.v = n;
        }
        v[OUT]
    }
}

/// ガウス・ジョルダン法(対角優位なので枢軸選択は不要)
fn invert(mut a: [[f64; N]; N]) -> [[f64; N]; N] {
    let mut b = [[0.0; N]; N];
    for i in 0..N { b[i][i] = 1.0; }
    for i in 0..N {
        let p = 1.0 / a[i][i];
        for j in 0..N { a[i][j] *= p; b[i][j] *= p; }
        for r in 0..N {
            if r != i {
                let f = a[r][i];
                for j in 0..N { a[r][j] -= f * a[i][j]; b[r][j] -= f * b[i][j]; }
            }
        }
    }
    b
}
