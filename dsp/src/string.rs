//! 弦の物理モデル。
//!
//! 張力 T・線密度 ρ・曲げ剛性 EI・損失をもつ弦の運動方程式
//!   u_tt = c² u_xx − κ² u_xxxx − 2σ0 u_t + 2σ1 u_txx + (接触力)
//! を有限差分で直接解く。u は弦の静止線からの高さ [m](上が正)、x はナットからの距離 [m]。
//!
//! 音程は「フレット番号→周波数」の変換では決まらない。指が弦を指板へ押し下げ、
//! 弦がフレットの頂点に当たることで振動長が決まる。ハンマリング、ビビり、
//! ハーモニクス、スライド、パームミュートも同じ接触計算の結果として出る。

use std::f64::consts::PI;

pub const SCALE: f64 = 0.648;
pub const FRETS: usize = 22;
pub const COILS: usize = 4;
/// コイル位置(ブリッジからの距離 [m])。0,1: ブリッジ側ハムバッカーの2コイル, 2: ミドル, 3: ネック
pub const COIL_POS: [f64; COILS] = [0.032, 0.050, 0.098, 0.162];
/// 弦が伸びられる(チョーキングできる)上限 [半音]。格子の安定条件をこの張力で決める
pub const MAX_BEND: f64 = 4.0;

pub struct Gauge {
    pub f0: f64,
    /// 線密度 [kg/m]
    pub rho: f64,
    /// 芯線の直径 [m]
    pub core: f64,
    /// 48kHz を基準とした時間分割数
    pub os: usize,
    /// ポールピースから見た磁性体としての実効量(相対)
    pub mag: f64,
    /// オクターブ補正: サドルを後ろへ、ナットを前へ動かす量 [m]
    pub saddle: f64,
    pub nut: f64,
}

/// .010–.046 レギュラーチューニング。添字 0 = 1弦(e)
pub const GAUGES: [Gauge; 6] = [
    Gauge { f0: 329.628, rho: 3.98e-4, core: 0.254e-3, os: 3, mag: 0.42, saddle: 1.5e-3, nut: 1.5e-3 },
    Gauge { f0: 246.942, rho: 6.72e-4, core: 0.330e-3, os: 3, mag: 0.50, saddle: 1.9e-3, nut: 2.2e-3 },
    Gauge { f0: 195.998, rho: 1.149e-3, core: 0.432e-3, os: 2, mag: 0.62, saddle: 3.2e-3, nut: 3.0e-3 },
    Gauge { f0: 146.832, rho: 2.26e-3, core: 0.356e-3, os: 2, mag: 0.72, saddle: 2.4e-3, nut: 1.3e-3 },
    Gauge { f0: 110.000, rho: 4.28e-3, core: 0.406e-3, os: 1, mag: 0.86, saddle: 2.6e-3, nut: 2.1e-3 },
    Gauge { f0: 82.407, rho: 6.82e-3, core: 0.457e-3, os: 1, mag: 1.0, saddle: 3.7e-3, nut: 3.0e-3 },
];

/// ナットからフレット f(小数可)までの距離
pub fn fret_x(f: f64) -> f64 {
    SCALE * (1.0 - 2f64.powf(-f / 12.0))
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Finger {
    Off,
    /// 指板まで押し込む
    Press,
    /// 軽く触れるだけ(ハーモニクス)
    Touch,
    /// 指の腹を広く寝かせて止める
    Damp,
}

struct Pick {
    on: bool,
    t: f64,
    dur: f64,
    rel: f64,
    from: f64,
    depth: f64,
    i0: usize,
    w: Vec<f64>,
    norm: f64,
}

#[derive(Clone, Copy, Default)]
struct Barrier {
    i: usize,
    a: f64,
    y: f64,
}

pub struct GString {
    /// ナットからサドルまでの弦長
    len: f64,
    nut: f64,
    n: usize,
    os: usize,
    k: f64,
    h: f64,
    rho: f64,
    c2_rest: f64,
    c2_max: f64,
    ea: f64,
    kap2: f64,
    s0: f64,
    s1: f64,
    loss: f64,
    // 添字 = 節点番号 + 1(両端に仮想節点)
    u: Vec<f64>,
    w: Vec<f64>,
    wn: Vec<f64>,
    frets: [Barrier; FRETS],
    action: f64,

    pub finger: Finger,
    fpos: f64,
    fto: f64,
    fstep: f64,
    level: f64,
    level_step: f64,
    fw: Vec<(usize, f64)>,
    fnorm: f64,
    fgap: f64,

    pick: Pick,
    palm: f64,
    palm_to: f64,
    damp_t: f64,
    pw: Vec<(usize, f64)>,
    pnorm: f64,

    bend: f64,
    bend_to: f64,
    bend_step: f64,
    vib_d: f64,
    vib_to: f64,
    vib_r: f64,
    vib_ph: f64,
    stretch: f64,

    coil_w: [(usize, Vec<f64>); COILS],
    pub coil_y: [f64; COILS],
    count: usize,
    /// 押さえたフレットより先のフレットに弦が当たった回数(ビビり)
    pub buzz: u32,
    pub asleep: bool,
}

impl GString {
    pub fn new(idx: usize, sr: f64) -> Self {
        let g = &GAUGES[idx];
        let len = SCALE + g.saddle - g.nut;
        let os = ((g.os as f64 * 48000.0 / sr).ceil() as usize).max(1);
        let k = 1.0 / (sr * os as f64);
        let e = 2.0e11;
        let ei = e * PI * g.core.powi(4) / 64.0;
        let kap2 = ei / g.rho;
        // 剛性ぶんの上ずりを含めて開放弦の基音が f0 になる張力を選ぶ
        let b1 = PI / len;
        let w0 = 2.0 * PI * g.f0;
        let c2_rest = (w0 * w0 - kap2 * b1.powi(4)) / (b1 * b1);
        let c2_max = c2_rest * 2f64.powf(MAX_BEND / 6.0);
        // 安定条件 λ²+4μ² < 1 を満たす最も細かい格子
        let mut n = (len / (c2_max.sqrt() * k)) as usize;
        while n > 8 {
            let h = len / n as f64;
            let l2 = c2_max * k * k / (h * h);
            let m2 = kap2 * k * k / h.powi(4) + l2 * (1.0 - l2) / 12.0;
            if l2 + 4.0 * m2 < 0.965 {
                break;
            }
            n -= 1;
        }
        let h = len / n as f64;
        let mut coil_w: [(usize, Vec<f64>); COILS] = Default::default();
        for (c, cw) in coil_w.iter_mut().enumerate() {
            // 磁界の広がり(アパーチャ)を通して弦を見る
            let x = len - COIL_POS[c];
            let sig = 0.0045f64;
            let a = ((x - 3.0 * sig) / h).floor() as usize;
            let b = (((x + 3.0 * sig) / h).ceil() as usize).min(n);
            let mut ws: Vec<f64> =
                (a..=b).map(|i| (-0.5 * ((i as f64 * h - x) / sig).powi(2)).exp()).collect();
            let s: f64 = ws.iter().sum();
            ws.iter_mut().for_each(|v| *v /= s);
            *cw = (a + 1, ws);
        }
        // 手のひら: ブリッジから 4〜30mm
        let pw: Vec<(usize, f64)> = (1..n)
            .filter_map(|i| {
                let d = len - i as f64 * h;
                let q = (d - 0.017) / 0.013;
                (q.abs() < 1.0).then(|| (i + 1, 1.0 - q * q))
            })
            .collect();
        let pnorm = 1.0 / pw.iter().map(|p| p.1).sum::<f64>();
        let mut s = GString {
            len, nut: g.nut, n, os, k, h,
            rho: g.rho,
            c2_rest, c2_max,
            ea: e * PI * g.core * g.core / 4.0,
            kap2,
            s0: 0.0, s1: 0.0, loss: 1.0,
            u: vec![0.0; n + 3],
            w: vec![0.0; n + 3],
            wn: vec![0.0; n + 3],
            frets: [Barrier::default(); FRETS],
            action: 0.0,
            finger: Finger::Off,
            fpos: 0.0, fto: 0.0, fstep: 0.0, level: 0.0, level_step: 0.0,
            fw: Vec::with_capacity(64),
            fnorm: 1.0,
            fgap: 0.0,
            pick: Pick { on: false, t: 0.0, dur: 0.0, rel: 0.0, from: 0.0, depth: 0.0, i0: 0, w: Vec::with_capacity(16), norm: 1.0 },
            palm: 0.0, palm_to: 0.0, damp_t: 0.0, pnorm, pw,
            bend: 0.0, bend_to: 0.0, bend_step: 0.0,
            vib_d: 0.0, vib_to: 0.0, vib_r: 5.0, vib_ph: 0.0,
            stretch: 0.0,
            coil_w,
            coil_y: [0.0; COILS],
            count: 0,
            buzz: 0,
            asleep: true,
        };
        s.set_age(0.2);
        s.set_action(1.8e-3);
        s
    }

    /// 弦の古さ 0..1。古いほど高域の損失が増える
    pub fn set_age(&mut self, age: f64) {
        self.s0 = 0.45 + 0.5 * age;
        self.loss = 0.8e-8 * 12f64.powf(age);
        self.s1 = self.loss * self.c2_rest;
    }

    /// 12フレット上の弦高 [m]
    pub fn set_action(&mut self, a: f64) {
        self.action = a;
        for f in 0..FRETS {
            let x = self.fx((f + 1) as f64);
            let p = x / self.h;
            self.frets[f] = Barrier { i: p as usize + 1, a: p.fract(), y: -self.gap(x) };
        }
        if self.finger == Finger::Press {
            self.place_finger();
        }
    }

    fn fx(&self, f: f64) -> f64 {
        fret_x(f) - self.nut
    }

    /// 弦の静止線からフレット頂点までの隙間
    fn gap(&self, x: f64) -> f64 {
        let g0 = 0.3e-3;
        let end = fret_x(FRETS as f64);
        let q = x / end;
        g0 + (self.action - g0) * x / (SCALE / 2.0) + 0.15e-3 * 4.0 * q * (1.0 - q)
    }

    fn place_finger(&mut self) {
        let (x, hw) = match self.finger {
            Finger::Press => {
                let x1 = self.fx(self.fpos);
                let sp = x1 - self.fx(self.fpos - 1.0);
                // フレットの少し後ろ
                let d = (0.5 * sp).min(0.012);
                (x1 - d, (0.45 * sp).min(0.007))
            }
            Finger::Touch => (self.fx(self.fpos), 0.005),
            _ => (self.fx(self.fpos.max(2.5)), 0.022),
        };
        self.fgap = self.gap(x);
        let hw = hw.max(self.h);
        let a = ((x - hw) / self.h).ceil().max(1.0) as usize;
        let b = (((x + hw) / self.h).floor() as usize).min(self.n - 1);
        self.fw.clear();
        for i in a..=b {
            let q = 1.0 - (i as f64 * self.h - x).abs() / hw;
            if q > 0.0 && self.fw.len() < self.fw.capacity() {
                self.fw.push((i + 1, q));
            }
        }
        self.fnorm = 1.0 / self.fw.iter().map(|p| p.1).sum::<f64>();
    }

    fn wake(&mut self) {
        self.asleep = false;
    }

    /// 押弦。すでに押さえていて ramp>0 ならスライド。fret=0 は指を離して開放弦にする
    pub fn press(&mut self, fret: f64, ramp: f64, speed: f64) {
        self.wake();
        self.damp_t = 0.0;
        if fret < 0.5 {
            self.finger = Finger::Off;
            self.level = 0.0;
            return;
        }
        let fret = fret.min(FRETS as f64);
        if self.finger == Finger::Press && ramp > 0.0 {
            self.fto = fret;
            self.fstep = (fret - self.fpos) / ramp;
            return;
        }
        if self.finger == Finger::Press && (self.fpos - fret).abs() < 0.01 {
            self.fto = fret;
            return;
        }
        self.finger = Finger::Press;
        self.fpos = fret;
        self.fto = fret;
        self.level = 0.0;
        self.level_step = 1.0 / speed.max(0.001);
        self.place_finger();
    }

    pub fn touch(&mut self, fret: f64) {
        self.wake();
        self.damp_t = 0.0;
        self.finger = Finger::Touch;
        self.fpos = fret;
        self.fto = fret;
        self.level = 1.0;
        self.place_finger();
    }

    /// 左手と手のひらで弦を止める
    pub fn damp(&mut self, hold: f64) {
        self.wake();
        self.finger = Finger::Damp;
        self.fto = self.fpos;
        self.level = 1.0;
        self.damp_t = hold;
        self.place_finger();
    }

    pub fn lift(&mut self) {
        self.finger = Finger::Off;
        self.level = 0.0;
        self.damp_t = 0.0;
    }

    /// pos: ブリッジからの距離 [m]。vel の符号が方向。hard 0..1
    pub fn pluck(&mut self, vel: f64, pos: f64, hard: f64) {
        self.wake();
        if self.finger == Finger::Damp && self.damp_t < 10.0 {
            self.lift();
        }
        let x = (self.len - pos).clamp(0.05, self.len - 0.008);
        let hw = (0.0045 - 0.003 * hard).max(1.01 * self.h);
        let a = ((x - hw) / self.h).ceil() as usize;
        let b = (((x + hw) / self.h).floor() as usize).min(self.n - 1);
        self.pick.w.clear();
        for i in a..=b {
            let q = (i as f64 * self.h - x) / hw;
            self.pick.w.push(0.5 + 0.5 * (PI * q).cos());
        }
        let s: f64 = self.pick.w.iter().sum();
        self.pick.w.iter_mut().for_each(|v| *v /= s);
        self.pick.norm = 1.0 / self.pick.w.iter().map(|v| v * v).sum::<f64>();
        self.pick.i0 = a + 1;
        self.pick.from = self.pick_y();
        let v = vel.abs().min(1.0);
        self.pick.depth = vel.signum() * (0.12e-3 + 1.6e-3 * v.powf(1.4));
        self.pick.dur = 0.0045 - 0.002 * hard;
        self.pick.rel = 0.0007 - 0.00062 * hard;
        self.pick.t = 0.0;
        self.pick.on = true;
    }

    fn pick_y(&self) -> f64 {
        let i = self.pick.i0;
        self.pick.w.iter().zip(&self.u[i..]).map(|(a, b)| a * b).sum()
    }

    pub fn set_bend(&mut self, semis: f64, ramp: f64) {
        self.bend_to = semis.clamp(-12.0, MAX_BEND);
        self.bend_step = (self.bend_to - self.bend) / ramp.max(0.001);
    }
    pub fn set_vibrato(&mut self, depth: f64, rate: f64) {
        self.vib_to = depth.clamp(0.0, 2.0);
        self.vib_r = rate;
    }
    pub fn set_palm(&mut self, a: f64) {
        self.palm_to = a.clamp(0.0, 1.0);
    }

    /// 1出力サンプル進める。arm はアームによるサドルの前後移動 [m](正で弦が伸びる)。yb0→yb1 はブリッジの変位。戻り値は弦がブリッジを引く力 [N]
    pub fn advance(&mut self, arm: f64, yb0: f64, yb1: f64) -> f64 {
        let dt = self.k * self.os as f64;
        // --- 演奏者の動き
        if self.bend != self.bend_to {
            let s = self.bend_step * dt;
            if (self.bend_to - self.bend).abs() <= s.abs() || s == 0.0 {
                self.bend = self.bend_to;
            } else {
                self.bend += s;
            }
        }
        self.vib_d += (self.vib_to - self.vib_d) * (dt * 12.0);
        self.vib_ph = (self.vib_ph + self.vib_r * dt).fract();
        if self.finger == Finger::Press {
            if self.fpos != self.fto {
                let s = self.fstep * dt;
                if (self.fto - self.fpos).abs() <= s.abs() {
                    self.fpos = self.fto;
                } else {
                    self.fpos += s;
                }
                if self.count % 16 == 0 || self.fpos == self.fto {
                    self.place_finger();
                }
            }
            self.level = (self.level + self.level_step * dt).min(1.0);
        }
        if self.damp_t > 0.0 {
            self.damp_t -= dt;
            if self.damp_t <= 0.0 {
                self.lift();
            }
        }
        let palm_goal = if self.finger == Finger::Damp { 1.5 } else { self.palm_to };
        self.palm += (palm_goal - self.palm) * (dt * 250.0).min(1.0);

        // --- 伸びによる張力変化(大振幅で音程がわずかに上ずる)
        if self.count % 16 == 0 {
            let s: f64 = self.u[1..self.n + 2].windows(2).map(|p| (p[1] - p[0]).powi(2)).sum();
            let strain = s / (2.0 * self.h * self.len);
            self.stretch += (self.ea * strain / self.rho - self.stretch) * 0.15;
        }
        // 正弦ビブラートは張力を上げる方向だけに効く
        let vib = self.vib_d * 0.5 * (1.0 - (2.0 * PI * self.vib_ph).cos());
        // 同じ移動量でも、芯線が太く張力の低い弦ほど音程が大きく動く。下げきると弦はたるむ
        let slack = self.ea * arm / (self.len * self.rho);
        let c2 = (self.c2_rest * 2f64.powf((self.bend + vib) / 6.0) + slack + self.stretch).clamp(0.03 * self.c2_rest, self.c2_max);

        let mut y = [0.0; COILS];
        for s in 0..self.os {
            let q0 = s as f64 / self.os as f64;
            let q1 = (s + 1) as f64 / self.os as f64;
            self.step(c2, yb0 + (yb1 - yb0) * q0, yb0 + (yb1 - yb0) * q1);
            for (c, (i, ws)) in self.coil_w.iter().enumerate() {
                y[c] += ws.iter().zip(&self.u[*i..]).map(|(a, b)| a * b).sum::<f64>();
            }
        }
        for c in 0..COILS {
            self.coil_y[c] = y[c] / self.os as f64;
        }

        self.count += 1;
        if self.count % 256 == 0 && !self.pick.on && self.fpos == self.fto {
            let e = self.w.iter().fold(0.0f64, |a, b| a.max(b.abs()));
            if e < 1e-12 && self.level >= if self.finger == Finger::Press { 1.0 } else { 0.0 } {
                self.w.iter_mut().for_each(|v| *v = 0.0);
                // 止めたまま待つ弦は、次に弾かれるまで計算を休む
                self.asleep = self.damp_t <= 0.0 || self.damp_t > 10.0;
            }
        }
        let n = self.n + 1;
        self.rho * c2 * (self.u[n - 1] - self.u[n]) / self.h
    }

    #[inline]
    fn step(&mut self, c2: f64, yb0: f64, yb1: f64) {
        let (n, k, h) = (self.n, self.k, self.h);
        let l2 = c2 * k * k / (h * h);
        // 第2項は格子の数値分散を4次精度まで打ち消す補正
        let m2 = self.kap2 * k * k / h.powi(4) + l2 * (1.0 - l2) / 12.0;
        let q = 2.0 * self.s1 * k / (h * h);
        let a0 = 1.0 - 2.0 * self.s0 * k - 2.0 * q;
        let a1 = q;
        let b0 = -2.0 * l2 - 6.0 * m2;
        let b1 = l2 + 4.0 * m2;
        let b2 = -m2;

        // 両端は単純支持
        self.u[0] = -self.u[2];
        self.u[1] = 0.0;
        self.u[n + 1] = yb0;
        self.u[n + 2] = 2.0 * yb0 - self.u[n];
        {
            let m = n - 1;
            let u = &self.u[..m + 4];
            let (um2, um1, u0, up1, up2) = (&u[0..m], &u[1..m + 1], &u[2..m + 2], &u[3..m + 3], &u[4..m + 4]);
            let w = &self.w[..m + 3];
            let (wm, w0, wp) = (&w[1..m + 1], &w[2..m + 2], &w[3..m + 3]);
            let out = &mut self.wn[2..m + 2];
            for i in 0..m {
                out[i] = a0 * w0[i] + a1 * (wm[i] + wp[i]) + b0 * u0[i] + b1 * (um1[i] + up1[i]) + b2 * (um2[i] + up2[i]);
            }
        }
        std::mem::swap(&mut self.w, &mut self.wn);
        self.w[1] = 0.0;
        self.w[n + 1] = yb1 - yb0;
        for (u, w) in self.u[1..n + 2].iter_mut().zip(&self.w[1..n + 2]) {
            *u += *w;
        }

        // 力積を節点の速度(1ステップあたりの変位)に直す係数
        let im = k / (self.rho * h);

        // --- 指(ばね+ダンパ、陰的)
        if self.finger != Finger::Off {
            // 指全体のばね [N/m] と粘性 [N·s/m]。節点へは重みで配る
            let (kk, r, goal) = match self.finger {
                // フレット頂点より 0.2mm 深く押し込む
                Finger::Press => (4.0e4 * self.level, 3.0 * self.level, -(self.fgap + 0.2e-3) * self.level),
                Finger::Touch => (0.0, 0.8, 0.0),
                _ => (0.0, 2.0, 0.0),
            };
            let (kk, r) = (kk * k * im * self.fnorm, r * im * self.fnorm);
            for &(i, q) in &self.fw {
                let (kk, r) = (kk * q, r * q);
                let old = self.u[i] - self.w[i];
                let new = (self.u[i] + kk * goal + r * old) / (1.0 + kk + r);
                self.w[i] += new - self.u[i];
                self.u[i] = new;
            }
        }
        // --- 手のひら
        if self.palm > 1e-3 {
            let r = 1.2 * self.palm * self.palm * im * self.pnorm;
            for &(i, q) in &self.pw {
                let d = self.w[i] * (1.0 / (1.0 + r * q) - 1.0);
                self.w[i] += d;
                self.u[i] += d;
            }
        }
        // --- ピック: 弦を引っ掛けて変位させ、離す
        if self.pick.on {
            let p = &self.pick;
            let t = p.t;
            let grip = if t < p.dur { 1.0 } else { 1.0 - (t - p.dur) / p.rel };
            if grip <= 0.0 {
                self.pick.on = false;
            } else {
                let r = (t / p.dur).min(1.0);
                let goal = p.from + p.depth * r * r * (3.0 - 2.0 * r);
                let y = self.pick_y();
                let kk = 2.5e4 * k * im / p.norm * grip * grip;
                let rr = 1.5 * im / p.norm * grip * grip;
                let v: f64 = p.w.iter().zip(&self.w[p.i0..]).map(|(a, b)| a * b).sum();
                let new = (y + kk * goal + rr * (y - v)) / (1.0 + kk + rr);
                let d = (new - y) * p.norm;
                for (j, q) in p.w.iter().enumerate() {
                    self.u[p.i0 + j] += q * d;
                    self.w[p.i0 + j] += q * d;
                }
                self.pick.t += k;
            }
        }
        // --- フレットとの衝突(貫入しない拘束)
        let held = if self.finger == Finger::Press { self.fpos.ceil() as usize } else { 0 };
        for (f, b) in self.frets.iter().enumerate() {
            let y = self.u[b.i] * (1.0 - b.a) + self.u[b.i + 1] * b.a;
            if y < b.y {
                self.buzz += (f + 1 > held) as u32;
                let (p, q) = (1.0 - b.a, b.a);
                let d = (b.y - y) / (p * p + q * q);
                self.u[b.i] += p * d;
                self.w[b.i] += p * d;
                self.u[b.i + 1] += q * d;
                self.w[b.i + 1] += q * d;
            }
        }
    }

    pub fn reset(&mut self) {
        self.u.iter_mut().for_each(|v| *v = 0.0);
        self.w.iter_mut().for_each(|v| *v = 0.0);
        self.lift();
        self.pick.on = false;
        self.palm = 0.0;
        self.palm_to = 0.0;
        self.bend = 0.0;
        self.bend_to = 0.0;
        self.vib_d = 0.0;
        self.vib_to = 0.0;
        self.stretch = 0.0;
        self.fpos = 0.0;
        self.fto = 0.0;
        self.asleep = true;
    }

    /// 表示用: 全長を等分した点での高さ [mm]
    pub fn snapshot(&self, out: &mut [f32]) {
        let m = out.len() - 1;
        for (j, o) in out.iter_mut().enumerate() {
            let p = j as f64 / m as f64 * self.n as f64;
            let i = (p as usize).min(self.n - 1);
            let a = p - i as f64;
            *o = ((self.u[i + 1] * (1.0 - a) + self.u[i + 2] * a) * 1000.0) as f32;
        }
    }

    /// 表示用: 指で押さえている位置(フレット番号。スライド中は小数)。押さえていなければ 0
    pub fn pressed(&self) -> f64 {
        if self.finger == Finger::Press { self.fpos } else { 0.0 }
    }

    pub fn grid(&self) -> (usize, usize) {
        (self.n, self.os)
    }
}
