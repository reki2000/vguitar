//! デジタルエフェクター。ノブはすべて 0..1 で受け取り、ここで実単位に直す。
//! 信号は 1.0 = 1V。歪み系は4倍オーバーサンプリングで折り返しを抑える。

use std::f32::consts::PI;

// ───────── 部品 ─────────

#[derive(Clone, Copy, Default)]
pub struct Biquad { b0: f32, b1: f32, b2: f32, a1: f32, a2: f32, z1: f32, z2: f32 }

pub enum Kind { Lp, Hp, Peak, LoShelf, HiShelf }

impl Biquad {
    pub fn set(&mut self, kind: Kind, sr: f32, f: f32, q: f32, db: f32) {
        let w = 2.0 * PI * f.min(sr * 0.46) / sr;
        let (s, c) = w.sin_cos();
        let a = 10f32.powf(db / 40.0);
        let al = s / (2.0 * q);
        let sq = 2.0 * a.sqrt() * al;
        let (b0, b1, b2, a0, a1, a2) = match kind {
            Kind::Lp => ((1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al),
            Kind::Hp => ((1.0 + c) / 2.0, -1.0 - c, (1.0 + c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al),
            Kind::Peak => (1.0 + al * a, -2.0 * c, 1.0 - al * a, 1.0 + al / a, -2.0 * c, 1.0 - al / a),
            Kind::LoShelf => (
                a * ((a + 1.0) - (a - 1.0) * c + sq), 2.0 * a * ((a - 1.0) - (a + 1.0) * c), a * ((a + 1.0) - (a - 1.0) * c - sq),
                (a + 1.0) + (a - 1.0) * c + sq, -2.0 * ((a - 1.0) + (a + 1.0) * c), (a + 1.0) + (a - 1.0) * c - sq,
            ),
            Kind::HiShelf => (
                a * ((a + 1.0) + (a - 1.0) * c + sq), -2.0 * a * ((a - 1.0) + (a + 1.0) * c), a * ((a + 1.0) + (a - 1.0) * c - sq),
                (a + 1.0) - (a - 1.0) * c + sq, 2.0 * ((a - 1.0) - (a + 1.0) * c), (a + 1.0) - (a - 1.0) * c - sq,
            ),
        };
        self.b0 = b0 / a0; self.b1 = b1 / a0; self.b2 = b2 / a0; self.a1 = a1 / a0; self.a2 = a2 / a0;
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// 1次フィルタ
#[derive(Clone, Copy, Default)]
struct Pole { a: f32, z: f32 }
impl Pole {
    fn set(&mut self, sr: f32, f: f32) { self.a = 1.0 - (-2.0 * PI * f / sr).exp(); }
    #[inline] fn lp(&mut self, x: f32) -> f32 { self.z += self.a * (x - self.z); self.z }
    #[inline] fn hp(&mut self, x: f32) -> f32 { x - self.lp(x) }
}

const OS: usize = 4;
const TAPS: usize = 64;

/// 4倍オーバーサンプリング(窓関数付き sinc)
struct Over { h: [f32; TAPS], up: [f32; TAPS / OS], dn: [f32; TAPS], p: usize }
impl Over {
    fn new() -> Self {
        let mut h = [0.0; TAPS];
        let fc = 0.42 / OS as f32;
        let m = (TAPS - 1) as f32;
        for (i, v) in h.iter_mut().enumerate() {
            let t = i as f32 - m / 2.0;
            let w = 0.42 - 0.5 * (2.0 * PI * i as f32 / m).cos() + 0.08 * (4.0 * PI * i as f32 / m).cos();
            *v = (2.0 * PI * fc * t).sin() / (PI * t) * w;
        }
        let s: f32 = h.iter().sum();
        h.iter_mut().for_each(|v| *v /= s);
        Over { h, up: [0.0; TAPS / OS], dn: [0.0; TAPS], p: 0 }
    }
    #[inline]
    fn run(&mut self, x: f32, mut f: impl FnMut(f32) -> f32) -> f32 {
        self.up.copy_within(0..TAPS / OS - 1, 1);
        self.up[0] = x;
        for ph in 0..OS {
            let mut s = 0.0;
            for j in 0..TAPS / OS { s += self.up[j] * self.h[j * OS + ph]; }
            self.dn[self.p] = f(s * OS as f32);
            self.p = (self.p + 1) % TAPS;
        }
        let mut y = 0.0;
        let (a, b) = self.dn.split_at(self.p);
        for (d, h) in b.iter().chain(a).zip(&self.h) { y += d * h; }
        y
    }
}

struct Line { b: Vec<f32>, p: usize }
impl Line {
    fn new(n: usize) -> Self { Line { b: vec![0.0; n.max(4)], p: 0 } }
    #[inline] fn push(&mut self, x: f32) { self.p = if self.p + 1 == self.b.len() { 0 } else { self.p + 1 }; self.b[self.p] = x; }
    #[inline] fn at(&self, i: usize) -> f32 { let n = self.b.len(); self.b[(self.p + n - i.min(n - 1)) % n] }
    /// 直前の push を 0 として d サンプル前(3次補間)
    #[inline]
    fn tap(&self, d: f32) -> f32 {
        let d = d.clamp(1.0, self.b.len() as f32 - 3.0);
        let i = d as usize;
        let t = d - i as f32;
        let (a, b, c, e) = (self.at(i - 1), self.at(i), self.at(i + 1), self.at(i + 2));
        let c1 = 0.5 * (c - a);
        let c2 = a - 2.5 * b + 2.0 * c - 0.5 * e;
        let c3 = 0.5 * (e - a) + 1.5 * (b - c);
        ((c3 * t + c2) * t + c1) * t + b
    }
}

#[derive(Default)]
struct Lfo { p: f32 }
impl Lfo {
    #[inline] fn tick(&mut self, inc: f32) { self.p += inc; if self.p >= 1.0 { self.p -= 1.0; } }
    #[inline] fn sin(&self, off: f32) -> f32 { (2.0 * PI * (self.p + off)).sin() }
    #[inline] fn tri(&self, off: f32) -> f32 { let q = (self.p + off).fract(); 1.0 - 4.0 * (q - 0.5).abs() }
}

fn db(x: f32) -> f32 { 10f32.powf(x / 20.0) }
/// 対数カーブで lo..hi
fn expo(x: f32, lo: f32, hi: f32) -> f32 { lo * (hi / lo).powf(x) }

/// 三極管風の非対称な飽和。バイアス分の直流は後段のHPで抜く
#[inline] fn tube(x: f32) -> f32 { if x > 0.0 { x / (1.0 + x.powi(2)).sqrt() } else { 1.25 * (x / 1.25).tanh() } }

pub trait Fx {
    fn set(&mut self, sr: f32, p: &[f32; 8]);
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2];
    /// モノ入力でもステレオで出すか
    fn widens(&self) -> bool { false }
}

#[inline]
fn each(s: [f32; 2], stereo: bool, mut f: impl FnMut(usize, f32) -> f32) -> [f32; 2] {
    let l = f(0, s[0]);
    [l, if stereo { f(1, s[1]) } else { l }]
}

// ───────── オートワウ ─────────
/// Sens, Freq, Q, Mix
pub struct Wah { sr: f32, sens: f32, f: f32, q: f32, mix: f32, env: f32, z: [[f32; 2]; 2] }
impl Wah { pub fn new() -> Self { Wah { sr: 48000.0, sens: 0.0, f: 400.0, q: 4.0, mix: 1.0, env: 0.0, z: [[0.0; 2]; 2] } } }
impl Fx for Wah {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.sr = sr; self.sens = expo(p[1], 1.5, 40.0); self.f = expo(p[2], 250.0, 900.0); self.q = 1.5 + 7.0 * p[3]; self.mix = p[4];
    }
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2] {
        let a = s[0].abs();
        self.env += (a - self.env) * if a > self.env { 0.01 } else { 0.0004 } * 48000.0 / self.sr;
        let f = self.f * 6f32.powf((self.env * self.sens).min(1.0));
        let g = (PI * f / self.sr).tan();
        let r = 1.0 / self.q;
        let (z, mix) = (&mut self.z, self.mix);
        each(s, stereo, |c, x| {
            let h = (x - (r + g) * z[c][0] - z[c][1]) / (1.0 + g * (g + r));
            let b = g * h + z[c][0];
            z[c][0] = g * h + b;
            let l = g * b + z[c][1];
            z[c][1] = g * b + l;
            x * (1.0 - mix) + mix * (b * 1.6 + l * 0.35)
        })
    }
}

// ───────── コンプレッサー ─────────
/// Sustain, Attack, Level
pub struct Comp { th: f32, at: f32, re: f32, lv: f32, env: f32 }
impl Comp { pub fn new() -> Self { Comp { th: 0.1, at: 0.01, re: 0.001, lv: 1.0, env: 0.0 } } }
impl Fx for Comp {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.th = db(-14.0 - 28.0 * p[1]);
        self.at = 1.0 - (-1.0 / (sr * expo(p[2], 0.0008, 0.04))).exp();
        self.re = 1.0 - (-1.0 / (sr * 0.18)).exp();
        self.lv = db(-14.0 + 28.0 * p[3]) * (0.18 / self.th).powf(0.55).max(1.0);
    }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        let a = s[0].abs().max(s[1].abs());
        self.env += (a - self.env) * if a > self.env { self.at } else { self.re };
        let g = if self.env > self.th { (self.th / self.env).powf(0.78) } else { 1.0 } * self.lv;
        [s[0] * g, s[1] * g]
    }
}

// ───────── オーバードライブ ─────────
/// 帰還ループ内のダイオードで柔らかく潰す TS 系。Drive, Tone, Level
pub struct Overdrive { g: f32, lv: f32, ch: [(Pole, Pole, Pole, Over); 2] }
impl Overdrive { pub fn new() -> Self { Overdrive { g: 1.0, lv: 1.0, ch: std::array::from_fn(|_| (Pole::default(), Pole::default(), Pole::default(), Over::new())) } } }
impl Fx for Overdrive {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.g = expo(p[1], 6.0, 130.0);
        self.lv = 0.9 * p[3] * p[3] * 2.0;
        for c in &mut self.ch {
            c.0.set(sr, 720.0); c.1.set(sr, expo(p[2], 750.0, 6500.0)); c.2.set(sr, 25.0);
        }
    }
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2] {
        let (g, lv, ch) = (self.g, self.lv, &mut self.ch);
        each(s, stereo, |c, x| {
            let (hp, tone, dc, os) = &mut ch[c];
            let h = hp.hp(x);
            // 低域は歪ませず原音のまま足す(TS の回路と同じ)
            let y = os.run(h * g, |v| 0.13 * (v / 0.26).asinh() * if v > 0.0 { 1.0 } else { 1.08 }) + x;
            dc.hp(tone.lp(y)) * lv
        })
    }
}

// ───────── ディストーション ─────────
/// 大ゲイン+対地ダイオードのハードクリップ。Dist, Tone, Level
pub struct Distortion { g: f32, lv: f32, t: f32, ch: [(Pole, Pole, Pole, Pole, Pole, Over); 2] }
impl Distortion { pub fn new() -> Self { Distortion { g: 1.0, lv: 1.0, t: 0.5, ch: std::array::from_fn(|_| (Pole::default(), Pole::default(), Pole::default(), Pole::default(), Pole::default(), Over::new())) } } }
impl Fx for Distortion {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.g = expo(p[1], 6.0, 400.0);
        self.t = p[2];
        self.lv = p[3] * p[3] * 1.6;
        for c in &mut self.ch {
            c.0.set(sr, 160.0); c.1.set(sr, 6500.0); c.2.set(sr, 480.0); c.3.set(sr, 900.0); c.4.set(sr, 25.0);
        }
    }
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2] {
        let (g, lv, t, ch) = (self.g, self.lv, self.t, &mut self.ch);
        each(s, stereo, |c, x| {
            let (hp, pre, lo, hi, dc, os) = &mut ch[c];
            let v = pre.lp(hp.hp(x)) * g;
            let y = os.run(v, |v| {
                let v = v + 0.12;
                let a = v * v;
                0.5 * v / (1.0 + a * a.sqrt()).powf(1.0 / 3.0)
            });
            let y = dc.hp(y);
            (lo.lp(y) * (1.0 - t) * 1.5 + hi.hp(y) * t * 1.7) * lv
        })
    }
}

// ───────── アンプ+キャビネット ─────────
/// Type(0,1,2), Gain, Bass, Mid, Treble, Master, Cab(0/1)
#[derive(Default, Clone, Copy)]
struct AmpCh { hp: [Pole; 3], lp: [Pole; 2], tone: [Biquad; 3], cab: [Biquad; 7], dc: Pole }
pub struct Amp { ty: usize, g: [f32; 3], out: f32, drive: f32, cab: bool, ch: [AmpCh; 2], os: [[Over; 2]; 2] }
impl Amp { pub fn new() -> Self { Amp { ty: 0, g: [1.0; 3], out: 1.0, drive: 1.0, cab: true, ch: Default::default(), os: std::array::from_fn(|_| [Over::new(), Over::new()]) } } }
impl Fx for Amp {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.ty = p[1].round() as usize;
        let (g0, g1, cut) = match self.ty {
            0 => (expo(p[2], 0.5, 6.0), 0.9, 60.0),
            1 => (expo(p[2], 1.5, 40.0), 2.2, 110.0),
            // 低域を先に削り、増幅を控える。上げすぎると弾き方によらず矩形波に張りつき、和音が濁って割れて聞こえる
            _ => (expo(p[2], 0.6, 24.0), 3.0, 300.0),
        };
        self.g = [g0, g1, [1.0, 0.75, 0.6][self.ty.min(2)]];
        self.drive = expo(p[6], 0.25, 2.5);
        self.out = [2.4, 0.75, 0.95][self.ty.min(2)] * p[6].sqrt() / self.drive.sqrt().max(0.6);
        self.cab = p[7] > 0.5;
        for c in &mut self.ch {
            c.hp[0].set(sr, cut); c.hp[1].set(sr, 40.0); c.hp[2].set(sr, 30.0);
            c.lp[0].set(sr, 9000.0); c.lp[1].set(sr, 7500.0);
            c.dc.set(sr, 20.0);
            c.tone[0].set(Kind::LoShelf, sr, 130.0, 0.7, 24.0 * (p[3] - 0.5));
            c.tone[1].set(Kind::Peak, sr, 550.0, 0.6, 18.0 * (p[4] - 0.65));
            c.tone[2].set(Kind::HiShelf, sr, 2200.0, 0.7, 24.0 * (p[5] - 0.5));
            // 12インチ密閉箱をダイナミックマイクで近接収音した特性の近似
            c.cab[0].set(Kind::Hp, sr, 78.0, 0.9, 0.0);
            c.cab[1].set(Kind::Peak, sr, 118.0, 1.4, 4.0);
            c.cab[2].set(Kind::Peak, sr, 420.0, 1.0, -4.5);
            c.cab[3].set(Kind::Peak, sr, 2700.0, 1.1, 5.0);
            c.cab[4].set(Kind::Peak, sr, 4300.0, 3.0, -3.0);
            // 歪みの少ない音ほど上まで通して抜けを出す。リードは歪みのざらつきが目立つので控えめにする
            let top = [1.4, 1.3, 1.18][self.ty.min(2)];
            c.cab[5].set(Kind::Lp, sr, 4900.0 * top, 0.95, 0.0);
            c.cab[6].set(Kind::Lp, sr, 5600.0 * top, 0.65, 0.0);
        }
    }
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2] {
        let (g, drive, out, cab, ch, os) = (self.g, self.drive, self.out, self.cab, &mut self.ch, &mut self.os);
        each(s, stereo, |i, x| {
            let c = &mut ch[i];
            let [o1, o2] = &mut os[i];
            let v = c.hp[0].hp(x) * g[0];
            let (hp, lp) = (&mut c.hp[1], &mut c.lp[0]);
            // オーバーサンプル側で動くので係数を 1/4 に
            let (a1, a2) = (hp.a * 0.25, lp.a * 0.35);
            let v = o1.run(v, |v| {
                let y = tube(v * 1.6 + 0.08);
                lp.z += a2 * (y - lp.z);
                hp.z += a1 * (lp.z - hp.z);
                tube((lp.z - hp.z) * g[1])
            });
            let mut v = c.lp[1].lp(c.hp[2].hp(v)) * g[2];
            for t in &mut c.tone { v = t.run(v); }
            // パワー段
            let mut v = o2.run(v * drive, |v| v.tanh()) * out;
            v = c.dc.hp(v);
            if cab { for t in &mut c.cab { v = t.run(v); } }
            v
        })
    }
}

// ───────── フェイザー ─────────
/// Rate, Depth, Feedback, Mix
pub struct Phaser { sr: f32, inc: f32, d: f32, fb: f32, mix: f32, lfo: Lfo, z: [[f32; 6]; 2], y: [f32; 2] }
impl Phaser { pub fn new() -> Self { Phaser { sr: 48000.0, inc: 0.0, d: 0.0, fb: 0.0, mix: 0.5, lfo: Lfo::default(), z: [[0.0; 6]; 2], y: [0.0; 2] } } }
impl Fx for Phaser {
    fn set(&mut self, sr: f32, p: &[f32; 8]) { self.sr = sr; self.inc = expo(p[1], 0.06, 8.0) / sr; self.d = p[2]; self.fb = p[3] * 0.8; self.mix = p[4] * 0.5; }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        self.lfo.tick(self.inc);
        std::array::from_fn(|c| {
            let f = 700.0 * 4f32.powf(self.d * self.lfo.sin(c as f32 * 0.12));
            let t = (PI * f / self.sr).tan();
            let a = (t - 1.0) / (t + 1.0);
            let mut v = s[c] + self.y[c] * self.fb;
            for z in &mut self.z[c] { let y = a * v + *z; *z = v - a * y; v = y; }
            self.y[c] = v;
            s[c] * (1.0 - self.mix) + v * self.mix
        })
    }
}

// ───────── コーラス ─────────
/// Rate, Depth, Mix
pub struct Chorus { sr: f32, inc: f32, d: f32, mix: f32, lfo: Lfo, l: Line, r: Line, lp: [Pole; 2] }
impl Chorus { pub fn new(sr: f32) -> Self { let n = (sr * 0.04) as usize; Chorus { sr, inc: 0.0, d: 0.0, mix: 0.0, lfo: Lfo::default(), l: Line::new(n), r: Line::new(n), lp: [Pole::default(); 2] } } }
impl Fx for Chorus {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        // 速いほど浅くして音程の揺れ幅を保つ
        let hz = expo(p[1], 0.1, 6.0);
        self.inc = hz / sr; self.d = p[2] * (0.0045 / hz.max(0.8)); self.mix = p[3];
        for c in &mut self.lp { c.set(sr, 7000.0); }
    }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        self.lfo.tick(self.inc);
        self.l.push(s[0]); self.r.push(s[1]);
        let t = |o: f32| (0.009 + self.d * self.lfo.sin(o)) * self.sr;
        let a = self.lp[0].lp(self.l.tap(t(0.0)));
        let b = self.lp[1].lp(self.r.tap(t(0.5)));
        let g = 1.0 / (1.0 + 0.45 * self.mix);
        [(s[0] + a * self.mix) * g, (s[1] + b * self.mix) * g]
    }
}

// ───────── フランジャー ─────────
/// Rate, Depth, Manual, Feedback
pub struct Flanger { sr: f32, inc: f32, d: f32, man: f32, fb: f32, lfo: Lfo, ln: [Line; 2], y: [f32; 2] }
impl Flanger { pub fn new(sr: f32) -> Self { let n = (sr * 0.02) as usize; Flanger { sr, inc: 0.0, d: 0.0, man: 0.0, fb: 0.0, lfo: Lfo::default(), ln: [Line::new(n), Line::new(n)], y: [0.0; 2] } } }
impl Fx for Flanger {
    fn set(&mut self, sr: f32, p: &[f32; 8]) { self.inc = expo(p[1], 0.04, 5.0) / sr; self.d = p[2]; self.man = expo(p[3], 0.0006, 0.007); self.fb = p[4] * 0.9; }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        self.lfo.tick(self.inc);
        std::array::from_fn(|c| {
            let m = self.man * 5f32.powf(self.d * 0.9 * self.lfo.tri(c as f32 * 0.2));
            self.ln[c].push(s[c] - self.y[c] * self.fb);
            self.y[c] = self.ln[c].tap(m * self.sr);
            (s[c] + self.y[c]) * (0.72 - 0.2 * self.fb)
        })
    }
}

// ───────── トレモロ ─────────
/// Rate, Depth, Shape
pub struct Tremolo { inc: f32, d: f32, sh: f32, lfo: Lfo }
impl Tremolo { pub fn new() -> Self { Tremolo { inc: 0.0, d: 0.0, sh: 0.0, lfo: Lfo::default() } } }
impl Fx for Tremolo {
    fn set(&mut self, sr: f32, p: &[f32; 8]) { self.inc = expo(p[1], 1.0, 14.0) / sr; self.d = p[2]; self.sh = p[3]; }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        self.lfo.tick(self.inc);
        let v = self.lfo.sin(0.0);
        let k = 1.0 + 9.0 * self.sh;
        let g = 1.0 - self.d * (0.5 - 0.5 * (v * k).tanh() / k.tanh());
        [s[0] * g, s[1] * g]
    }
}

// ───────── ディレイ ─────────
/// Time, Feedback, Tone, Mix, PingPong(0/1)
pub const DELAY_MIN: f32 = 0.04;
pub const DELAY_MAX: f32 = 1.2;
pub struct Delay { sr: f32, t: f32, to: f32, fb: f32, mix: f32, pp: bool, ln: [Line; 2], lp: [Pole; 2], hp: [Pole; 2] }
impl Delay { pub fn new(sr: f32) -> Self { let n = (sr * (DELAY_MAX + 0.05)) as usize; Delay { sr, t: 0.0, to: 0.3, fb: 0.0, mix: 0.0, pp: false, ln: [Line::new(n), Line::new(n)], lp: [Pole::default(); 2], hp: [Pole::default(); 2] } } }
impl Fx for Delay {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.to = expo(p[1], DELAY_MIN, DELAY_MAX); if self.t == 0.0 { self.t = self.to; }
        self.fb = p[2] * 0.95; self.mix = p[4]; self.pp = p[5] > 0.5;
        for i in 0..2 { self.lp[i].set(sr, expo(p[3], 900.0, 11000.0)); self.hp[i].set(sr, 90.0); }
    }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        self.t += (self.to - self.t) * (6.0 / self.sr);
        let d = self.t * self.sr;
        let l = self.hp[0].hp(self.lp[0].lp(self.ln[0].tap(d)));
        let r = self.hp[1].hp(self.lp[1].lp(self.ln[1].tap(d)));
        if self.pp {
            self.ln[0].push((s[0] + s[1]) * 0.5 + soft(r * self.fb));
            self.ln[1].push(soft(l * self.fb.max(0.3)));
        } else {
            self.ln[0].push(s[0] + soft(l * self.fb));
            self.ln[1].push(s[1] + soft(r * self.fb));
        }
        [s[0] + l * self.mix, s[1] + r * self.mix]
    }
}
#[inline] fn soft(x: f32) -> f32 { 1.5 * (x / 1.5).tanh() }

// ───────── ダブラー ─────────
/// 同じフレーズを弾き重ねたように聞かせる。遅れも音程の揺れ方も違う写しを左右に置く。Time, Drift, Width, Mix
pub struct Doubler { sr: f32, t: f32, to: f32, d: [f32; 2], w: f32, mix: f32, lfo: [Lfo; 2], ln: Line, lp: [Pole; 2] }
impl Doubler { pub fn new(sr: f32) -> Self { Doubler { sr, t: 0.0, to: 0.018, d: [0.0; 2], w: 1.0, mix: 0.0, lfo: Default::default(), ln: Line::new((sr * 0.07) as usize), lp: [Pole::default(); 2] } } }
const DRIFT_HZ: [f32; 2] = [0.47, 0.83];
impl Fx for Doubler {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        self.to = expo(p[1], 0.010, 0.040); if self.t == 0.0 { self.t = self.to; }
        // 音程のずれ [セント] を、遅れ時間の揺れ幅に直す
        let slope = p[2] * 16.0 * 5.78e-4;
        for i in 0..2 { self.d[i] = slope * 0.5 / (2.0 * PI * DRIFT_HZ[i]); self.lp[i].set(sr, 9000.0); }
        self.w = p[3]; self.mix = p[4];
    }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        for i in 0..2 { self.lfo[i].tick(DRIFT_HZ[i] / self.sr); }
        self.t += (self.to - self.t) * (6.0 / self.sr);
        self.ln.push((s[0] + s[1]) * 0.5);
        let c: [f32; 2] = std::array::from_fn(|i| {
            let o = i as f32 * 0.37;
            let t = self.t * [1.0, 1.43][i] + self.d[0] * self.lfo[0].sin(o) + self.d[1] * self.lfo[1].sin(0.2 - o);
            self.lp[i].lp(self.ln.tap(t * self.sr))
        });
        let (near, far) = (0.5 + 0.5 * self.w, 0.5 - 0.5 * self.w);
        let (dry, wet) = (1.0 - 0.45 * self.mix, 0.85 * self.mix);
        [s[0] * dry + (c[0] * near + c[1] * far) * wet, s[1] * dry + (c[1] * near + c[0] * far) * wet]
    }
}

// ───────── マスターEQ ─────────
/// 全部のペダルを通ったあとの音色と音量。どのノブも 0.5 で素通し。Low, Mid, High, Air, Level
pub struct Master { eq: [[Biquad; 4]; 2], lv: f32, to: f32 }
impl Master { pub fn new() -> Self { Master { eq: Default::default(), lv: 1.0, to: 1.0 } } }
impl Fx for Master {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        for c in &mut self.eq {
            for (b, (kind, f, q, v)) in c.iter_mut().zip([(Kind::LoShelf, 120.0, 0.7, p[1]), (Kind::Peak, 650.0, 0.7, p[2]), (Kind::Peak, 3200.0, 0.8, p[3]), (Kind::HiShelf, 6500.0, 0.7, p[4])]) {
                b.set(kind, sr, f, q, 24.0 * (v - 0.5));
            }
        }
        self.to = db(24.0 * (p[5] - 0.5));
    }
    fn run(&mut self, s: [f32; 2], stereo: bool) -> [f32; 2] {
        self.lv += (self.to - self.lv) * 0.002;
        let (eq, lv) = (&mut self.eq, self.lv);
        each(s, stereo, |c, x| eq[c].iter_mut().fold(x, |v, b| b.run(v)) * lv)
    }
}

// ───────── リバーブ ─────────
/// ホールとプレートは8本の遅延線を直交行列で結ぶ FDN、スプリングは別の計算。Decay, Tone, Mix, Type(0 ホール, 1 プレート, 2 スプリング)
pub struct Reverb { g: [f32; 8], mix: f32, ln: [Line; 8], lp: [Pole; 8], len: [f32; 8], ap: [(Line, usize); 4], pre: Line, pn: usize, lfo: Lfo, inc: f32, ty: usize, full: [f32; 8], spring: [Spring; 2] }
impl Reverb {
    pub fn new(sr: f32) -> Self {
        let ms = [31.7f32, 37.1, 41.1, 47.3, 53.9, 61.3, 68.9, 77.3];
        let am = [4.7f32, 3.6, 12.7, 9.3];
        Reverb {
            g: [0.0; 8], mix: 0.0,
            ln: std::array::from_fn(|i| Line::new((ms[i] * 0.001 * sr) as usize + 40)),
            lp: [Pole::default(); 8],
            len: std::array::from_fn(|i| (ms[i] * 0.001 * sr).floor()),
            ap: std::array::from_fn(|i| { let n = (am[i] * 0.001 * sr) as usize; (Line::new(n + 2), n) }),
            pre: Line::new((sr * 0.02) as usize + 2), pn: (sr * 0.02) as usize, lfo: Lfo::default(), inc: 0.7 / sr,
            ty: 0, full: std::array::from_fn(|i| (ms[i] * 0.001 * sr).floor()),
            spring: [Spring::new(sr, 0.0331), Spring::new(sr, 0.0397)],
        }
    }
}
impl Fx for Reverb {
    fn set(&mut self, sr: f32, p: &[f32; 8]) {
        let t60 = expo(p[1], 0.4, 9.0);
        self.mix = p[3];
        let ty = (p[4].round() as usize).min(2);
        if ty != self.ty {
            // 前の種類の残響が新しい長さで鳴り直さないよう、空にしてから切り替える
            self.ty = ty;
            for l in self.ln.iter_mut().chain(self.ap.iter_mut().map(|a| &mut a.0)).chain([&mut self.pre]) { l.b.fill(0.0); }
            for s in &mut self.spring { s.clear(); }
        }
        // プレートは板が狭いぶん密に返る
        for i in 0..8 { self.len[i] = (self.full[i] * if ty == 1 { 0.42 } else { 1.0 }).floor(); }
        for s in &mut self.spring { s.set(sr, t60, expo(p[2], 1800.0, 6000.0)); }
        for i in 0..8 { self.g[i] = 10f32.powf(-3.0 * self.len[i] / sr / t60); self.lp[i].set(sr, if ty == 1 { expo(p[2], 3000.0, 16000.0) } else { expo(p[2], 1200.0, 11000.0) }); }
    }
    fn widens(&self) -> bool { true }
    fn run(&mut self, s: [f32; 2], _: bool) -> [f32; 2] {
        let m = (s[0] + s[1]) * 0.5;
        if self.ty == 2 {
            let [a, b] = &mut self.spring;
            let (l, r) = (a.run(m), b.run(m));
            return [s[0] + (l + 0.35 * r) * self.mix * 0.5, s[1] + (r + 0.35 * l) * self.mix * 0.5];
        }
        self.lfo.tick(self.inc);
        self.pre.push(m);
        // プレートは打てばすぐ響く。ホールは壁までの距離のぶん遅れる
        let mut x = if self.ty == 1 { m } else { self.pre.at(self.pn) };
        for (l, n) in &mut self.ap {
            let d = l.at(*n - 1);
            let v = x + 0.6 * d;
            l.push(v);
            x = d - 0.6 * v;
        }
        let mut v: [f32; 8] = std::array::from_fn(|i| {
            let sway = if i % 2 == 0 { 6.0 * self.lfo.sin(i as f32 / 8.0) + 8.0 } else { 0.0 };
            let y = if sway > 0.0 { self.ln[i].tap(self.len[i] + sway) } else { self.ln[i].at(self.len[i] as usize) };
            self.lp[i].lp(y) * self.g[i]
        });
        let l = v[0] - v[2] + v[4] - v[6];
        let r = v[1] - v[3] + v[5] - v[7];
        let m = v.iter().sum::<f32>() * 0.25;
        for i in 0..8 { v[i] -= m; self.ln[i].push(v[i] + x * 0.35); }
        let wet = self.mix * if self.ty == 1 { 0.68 } else { 0.9 };
        [s[0] + l * wet, s[1] + r * wet]
    }
}

/// ばねを伝わる波は高い音ほど遅れて届き、往復のたびに「ピチュン」と尾を引く。その分散を全域通過フィルタの列で作る
const COILS: usize = 44;
struct Spring { ap: [[f32; 16]; COILS], n: usize, p: usize, ln: Line, d: usize, fb: f32, trip: f32, lp: [Pole; 2], hp: Pole, back: f32 }
impl Spring {
    fn new(sr: f32, trip: f32) -> Self {
        let d = (sr * trip) as usize;
        // 4.2kHz あたりで遅れが最大になる
        Spring { ap: [[0.0; 16]; COILS], n: ((sr / 8400.0).round() as usize).clamp(1, 16), p: 0, ln: Line::new(d + 4), d, fb: 0.0, trip, lp: [Pole::default(); 2], hp: Pole::default(), back: 0.0 }
    }
    fn set(&mut self, sr: f32, t60: f32, top: f32) {
        self.fb = 10f32.powf(-3.0 * (self.trip + 0.004) / t60).min(0.9);
        for l in &mut self.lp { l.set(sr, top); }
        self.hp.set(sr, 110.0);
    }
    fn clear(&mut self) { self.ap = [[0.0; 16]; COILS]; self.ln.b.fill(0.0); self.back = 0.0; }
    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        const A: f32 = 0.6;
        let low = self.lp[0].lp(self.hp.hp(x));
        let mut v = self.lp[1].lp(low) - self.back * self.fb;
        for z in &mut self.ap {
            let w = v - A * z[self.p];
            v = A * w + z[self.p];
            z[self.p] = w;
        }
        self.p = if self.p + 1 >= self.n { 0 } else { self.p + 1 };
        self.ln.push(v);
        self.back = self.ln.at(self.d);
        self.back
    }
}
