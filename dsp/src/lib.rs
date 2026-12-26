//! 弦 → ピックアップ → 配線 → エフェクター。AudioWorklet から C ABI で呼ぶ。

pub mod circuit;
pub mod fx;
pub mod string;

use circuit::Circuit;
use fx::Fx;
use string::*;

pub const BLOCK: usize = 128;
pub const UNITS: usize = 13;
pub const VIZ: usize = 96;

// ギター本体(unit 0)のパラメータ番号。web/js/params.js と対応
pub mod g {
    pub const SWITCH: usize = 0;
    pub const VOLUME: usize = 1;
    pub const TONE: usize = 2;
    pub const SPLIT: usize = 3;
    pub const CABLE: usize = 4; // pF
    pub const PICK_POS: usize = 5; // mm
    pub const PICK_HARD: usize = 6;
    pub const ACTION: usize = 7; // mm
    pub const AGE: usize = 8;
    pub const HUM: usize = 9;
    pub const PU_GAP: usize = 10; // mm
    pub const MASTER: usize = 11;
}

/// 弦の引く力で動くブリッジ(ボディの共振を1自由度で代表)。6本の弦を結合する
#[derive(Default)]
struct Bridge { y: f64, v: f64 }

/// アーム。握っている間は手の動きに従い、離すとトレモロユニットのバネで揺れながら戻る
#[derive(Default)]
struct Arm { x: f64, v: f64, goal: f64, to: f64, step: f64, free: bool }

pub const ARM_DOWN: f64 = -1.6e-3;
pub const ARM_UP: f64 = 0.4e-3;

impl Arm {
    fn set(&mut self, to: f64, ramp: f64, free: bool) {
        self.free = free;
        self.to = if free { 0.0 } else { to.clamp(ARM_DOWN, ARM_UP) };
        if free { self.goal = 0.0; }
        self.step = (self.to - self.goal).abs() / ramp.max(0.004);
    }
    #[inline]
    fn tick(&mut self, dt: f64) -> f64 {
        let d = self.to - self.goal;
        self.goal += d.clamp(-self.step * dt, self.step * dt);
        let (f, z) = if self.free { (24.0, 0.1) } else { (45.0, 1.0) };
        let w = 2.0 * std::f64::consts::PI * f;
        self.v += dt * (w * w * (self.goal - self.x) - 2.0 * z * w * self.v);
        self.x += dt * self.v;
        self.x
    }
}

struct Unit { fx: Box<dyn Fx>, p: [f32; 8], mix: f32 }

pub struct Engine {
    sr: f64,
    pub strings: Vec<GString>,
    bridge: Bridge,
    arm: Arm,
    pub circuit: Circuit,
    flux: [[f64; COILS]; 6],
    units: Vec<Unit>,
    order: [usize; UNITS],
    gp: [f64; 16],
    vol: (f64, f64),
    tone: (f64, f64),
    pub out: [[f32; BLOCK]; 2],
    /// エフェクター前(ジャック出力)の波形。表示とテスト用
    pub di: [f32; BLOCK],
    viz: [f32; 6 * VIZ],
    hum_ph: f64,
    lim: f32,
    master: f32,
}

impl Engine {
    pub fn new(sr: f64) -> Self {
        let f = sr as f32;
        let fx: [Box<dyn Fx>; UNITS] = [
            Box::new(fx::Wah::new()), Box::new(fx::Comp::new()), Box::new(fx::Overdrive::new()), Box::new(fx::Distortion::new()),
            Box::new(fx::Amp::new()), Box::new(fx::Phaser::new()), Box::new(fx::Chorus::new(f)), Box::new(fx::Flanger::new(f)),
            Box::new(fx::Tremolo::new()), Box::new(fx::Delay::new(f)), Box::new(fx::Reverb::new(f)),
            Box::new(fx::Doubler::new(f)), Box::new(fx::Master::new()),
        ];
        let mut e = Engine {
            sr,
            strings: (0..6).map(|i| GString::new(i, sr)).collect(),
            bridge: Bridge::default(),
            arm: Arm::default(),
            circuit: Circuit::new(sr),
            flux: [[0.0; COILS]; 6],
            units: fx.into_iter().map(|mut fx| { let p = [0.0; 8]; fx.set(f, &p); Unit { fx, p, mix: 0.0 } }).collect(),
            order: std::array::from_fn(|i| i),
            gp: [1.0, 1.0, 1.0, 0.0, 500.0, 110.0, 0.6, 1.8, 0.2, 0.0, 3.0, 0.7, 0.0, 0.0, 0.0, 0.0],
            vol: (1.0, 1.0), tone: (1.0, 1.0),
            out: [[0.0; BLOCK]; 2], di: [0.0; BLOCK], viz: [0.0; 6 * VIZ],
            hum_ph: 0.0, lim: 1.0, master: 0.7,
        };
        e.reset();
        e
    }

    pub fn reset(&mut self) {
        for s in &mut self.strings { s.reset(); }
        self.bridge = Bridge::default();
        self.arm = Arm::default();
        for i in 0..6 { self.flux[i] = std::array::from_fn(|c| self.flux_of(i, c)); }
    }

    /// 弦がコイルに作る磁束。近いほど急に増えるので、大振幅では波形が非対称に歪む
    #[inline]
    fn flux_of(&self, s: usize, c: usize) -> f64 {
        let gap = self.gp[g::PU_GAP] * 1e-3 * if c < 2 { 0.9 } else { 1.0 };
        let r = (1.0 + self.strings[s].coil_y[c] / gap).max(0.15);
        GAUGES[s].mag / (r * r)
    }

    pub fn set_param(&mut self, unit: usize, p: usize, v: f64) {
        if !v.is_finite() { return; }
        if unit == 0 {
            if p >= 16 { return; }
            self.gp[p] = v;
            match p {
                g::SWITCH => { self.circuit.pos = (v as usize).clamp(1, 5); self.circuit.update() }
                g::VOLUME => self.vol.1 = v,
                g::TONE => self.tone.1 = v,
                g::SPLIT => { self.circuit.split = v > 0.5; self.circuit.update() }
                g::CABLE => { self.circuit.cable = v.clamp(50.0, 5000.0) * 1e-12; self.circuit.update() }
                g::ACTION => for s in &mut self.strings { s.set_action(v.clamp(0.8, 4.0) * 1e-3) },
                g::AGE => for s in &mut self.strings { s.set_age(v.clamp(0.0, 1.0)) },
                g::PU_GAP => {
                    self.gp[p] = v.clamp(1.5, 8.0);
                    for i in 0..6 { self.flux[i] = std::array::from_fn(|c| self.flux_of(i, c)); }
                }
                _ => {}
            }
        } else if unit <= UNITS && p < 8 {
            let u = &mut self.units[unit - 1];
            u.p[p] = v as f32;
            u.fx.set(self.sr as f32, &u.p);
        }
    }

    pub fn set_order(&mut self, slot: usize, unit: usize) {
        if slot < UNITS && (1..=UNITS).contains(&unit) { self.order[slot] = unit - 1; }
    }

    pub fn event(&mut self, ty: usize, s: usize, a: f64, b: f64, c: f64) {
        if s >= 6 || !(a.is_finite() && b.is_finite() && c.is_finite()) { return; }
        let (pos, hard) = (self.gp[g::PICK_POS] * 1e-3, self.gp[g::PICK_HARD]);
        let st = &mut self.strings[s];
        match ty {
            0 => st.press(a, b, c),
            1 => st.damp(a),
            2 => st.pluck(a, if b > 0.0 { b } else { pos }, hard),
            3 => st.set_bend(a, b),
            4 => st.set_palm(a),
            5 => st.set_vibrato(a, b),
            6 => st.touch(a),
            7 => st.lift(),
            // アーム: a = サドルの移動 [mm], b = かける時間 [秒], c > 0 なら手を離す(弦番号は使わない)
            8 => self.arm.set(a * 1e-3, b, c > 0.0),
            _ => {}
        }
    }

    pub fn render(&mut self, n: usize) {
        let n = n.min(BLOCK);
        let dt = 1.0 / self.sr;
        // ポットの動きはブロックごとになめらかに追従させ、回路を組み直す
        let near = |a: (f64, f64)| (a.0 - a.1).abs() > 1e-4;
        if near(self.vol) || near(self.tone) {
            let a = 1.0 - (-(n as f64) * dt / 0.012).exp();
            self.vol.0 += (self.vol.1 - self.vol.0) * a;
            self.tone.0 += (self.tone.1 - self.tone.0) * a;
            self.circuit.vol = self.vol.0;
            self.circuit.tone = self.tone.0;
            self.circuit.update();
        }
        // ブリッジ: 0.35kg, 190Hz, Q≈6
        let (m, w) = (0.35, 2.0 * std::f64::consts::PI * 190.0);
        let (bk, br) = (m * w * w, m * w / 6.0);
        const TURNS: f64 = 2.6e-4;
        let hum = self.gp[g::HUM] * 0.02;

        for i in 0..n {
            let mut e = [0.0; COILS];
            let y0 = self.bridge.y;
            let y1 = y0 + self.bridge.v * dt;
            let arm = self.arm.tick(dt);
            let mut f = 0.0;
            for s in 0..6 {
                if self.strings[s].asleep { continue; }
                f += self.strings[s].advance(arm, y0, y1);
                for c in 0..COILS {
                    let p = self.flux_of(s, c);
                    e[c] -= (p - self.flux[s][c]) * self.sr * TURNS;
                    self.flux[s][c] = p;
                }
            }
            self.bridge.v += dt * (f - bk * y1 - br * self.bridge.v) / m;
            self.bridge.y = y1;

            if hum > 0.0 {
                // 電源由来の磁界。逆巻きのコイル同士(HB、ハーフトーン)では打ち消し合う
                self.hum_ph = (self.hum_ph + 50.0 * dt).fract();
                let q = self.hum_ph * 2.0 * std::f64::consts::PI;
                let h = hum * (q.sin() + 0.5 * (3.0 * q).sin() + 0.35 * (5.0 * q).sin() + 0.2 * (9.0 * q).sin());
                e[0] += h; e[1] -= h; e[2] += h; e[3] -= h;
            }
            let v = self.circuit.process(&e) as f32;
            self.di[i] = v;
            let v = if v.is_finite() { v } else { 0.0 };

            let mut x = [v, v];
            let mut stereo = false;
            let mut amp = 0.0;
            for &o in &self.order {
                let u = &mut self.units[o];
                // オン/オフは 5ms でクロスフェード
                let to = if u.p[0] > 0.5 { 1.0 } else { 0.0 };
                if u.mix != to {
                    let s = 200.0 * dt as f32;
                    u.mix = if to > u.mix { (u.mix + s).min(1.0) } else { (u.mix - s).max(0.0) };
                }
                if u.mix > 0.0 {
                    let y = u.fx.run(x, stereo);
                    let wide = stereo || u.fx.widens();
                    x = [x[0] + (y[0] - x[0]) * u.mix, x[1] + (y[1] - x[1]) * u.mix];
                    stereo = wide;
                }
                if o == 4 { amp = u.mix; }
            }
            // アンプを切ったときはラインレベルまで持ち上げる
            self.master += (self.gp[g::MASTER] as f32 - self.master) * 0.002;
            let gain = self.master * (1.2 - 0.1 * amp);
            let pk = (x[0].abs().max(x[1].abs()) * gain).max(1e-9);
            let want = (0.94 / pk).min(1.0);
            self.lim = if want < self.lim { want } else { self.lim + (want - self.lim) * 0.0002 };
            for c in 0..2 {
                self.out[c][i] = (x[c] * gain * self.lim).clamp(-1.0, 1.0);
            }
        }
    }

    pub fn update_viz(&mut self) {
        for s in 0..6 { self.strings[s].snapshot(&mut self.viz[s * VIZ..(s + 1) * VIZ]); }
    }
}

// ───────── WASM の口 ─────────
static mut ENGINE: *mut Engine = std::ptr::null_mut();
#[allow(static_mut_refs)]
fn eng() -> &'static mut Engine { unsafe { &mut *ENGINE } }

#[no_mangle] pub extern "C" fn vg_init(sr: f64) { unsafe { ENGINE = Box::into_raw(Box::new(Engine::new(sr))) } }
#[no_mangle] pub extern "C" fn vg_render(n: usize) { eng().render(n) }
#[no_mangle] pub extern "C" fn vg_param(unit: usize, p: usize, v: f64) { eng().set_param(unit, p, v) }
#[no_mangle] pub extern "C" fn vg_order(slot: usize, unit: usize) { eng().set_order(slot, unit) }
#[no_mangle] pub extern "C" fn vg_event(ty: usize, s: usize, a: f64, b: f64, c: f64) { eng().event(ty, s, a, b, c) }
#[no_mangle] pub extern "C" fn vg_reset() { eng().reset() }
#[no_mangle] pub extern "C" fn vg_out(ch: usize) -> *const f32 { eng().out[ch & 1].as_ptr() }
#[no_mangle] pub extern "C" fn vg_di() -> *const f32 { eng().di.as_ptr() }
/// 弦 s を押さえているフレット。0 は押さえていない
#[no_mangle] pub extern "C" fn vg_fret(s: usize) -> f64 { eng().strings.get(s).map_or(0.0, |s| s.pressed()) }
/// 最終段の自動音量調整がかけている倍率(1 = 下げていない)
#[no_mangle] pub extern "C" fn vg_limit() -> f32 { eng().lim }
/// アームの現在位置 [mm]
#[no_mangle] pub extern "C" fn vg_arm() -> f64 { eng().arm.x * 1e3 }
#[no_mangle] pub extern "C" fn vg_viz() -> *const f32 { eng().update_viz(); eng().viz.as_ptr() }
