//! 物理が狙いどおりかを、波形を測って確かめる。
use vguitar_dsp::{string::*, Engine, BLOCK};

const SR: f64 = 48000.0;

fn run(e: &mut Engine, secs: f64) -> Vec<f64> {
    let mut o = vec![];
    while (o.len() as f64) < secs * SR {
        e.render(BLOCK);
        o.extend(e.di.iter().map(|v| *v as f64));
    }
    o
}
/// 窓付き DFT の値
fn mag(x: &[f64], f: f64) -> f64 {
    let n = x.len() as f64;
    let (mut a, mut b) = (0.0, 0.0);
    for (i, v) in x.iter().enumerate() {
        let w = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n).cos();
        let p = 2.0 * std::f64::consts::PI * f * i as f64 / SR;
        a += v * w * p.cos();
        b += v * w * p.sin();
    }
    (a * a + b * b).sqrt() / n * 4.0
}
/// 期待値の周辺で基音のピークを探す(粗く→細かく)
fn pitch(x: &[f64], f: f64) -> f64 {
    let scan = |mid: i32, half: i32, step: i32| {
        (mid - half..=mid + half)
            .step_by(step as usize)
            .map(|c| (mag(x, f * 2f64.powf(c as f64 / 1200.0)), c))
            .fold((0.0, 0), |a, b| if b.0 > a.0 { b } else { a })
            .1
    };
    scan(scan(0, 80, 10), 10, 1) as f64
}
fn rms(x: &[f64]) -> f64 { (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt() }
fn hz(s: usize, f: f64) -> f64 { GAUGES[s].f0 * 2f64.powf(f / 12.0) }

fn note(s: usize, f: f64, vel: f64) -> Engine {
    let mut e = Engine::new(SR);
    e.event(0, s, f, 0.0, 0.004);
    run(&mut e, 0.03);
    e.event(2, s, vel, 0.0, 0.0);
    e
}

fn check_tuning(s: usize) {
    let mut row = vec![];
    let mut worst: f64 = 0.0;
    for f in [0, 1, 2, 3, 5, 7, 9, 12, 15, 17, 19, 22] {
        let mut e = note(s, f as f64, 0.35);
        run(&mut e, 0.15);
        let x = run(&mut e, 0.5);
        let c = pitch(&x, hz(s, f as f64));
        row.push(format!("{f}:{c:+}"));
        worst = worst.max(c.abs());
    }
    println!("string {} grid {:?}  {}", s + 1, GString::new(s, SR).grid(), row.join(" "));
    assert!(worst <= 8.0, "worst {worst} cents");
}
#[test] fn tuning_1() { check_tuning(0) }
#[test] fn tuning_2() { check_tuning(1) }
#[test] fn tuning_3() { check_tuning(2) }
#[test] fn tuning_4() { check_tuning(3) }
#[test] fn tuning_5() { check_tuning(4) }
#[test] fn tuning_6() { check_tuning(5) }

#[test]
fn levels_and_decay() {
    for s in 0..6 {
        for f in [0.0, 5.0, 12.0] {
            let mut e = note(s, f, 0.7);
            let a = run(&mut e, 0.2);
            run(&mut e, 0.8);
            let b = run(&mut e, 0.2);
            let pk = a.iter().fold(0.0f64, |m, v| m.max(v.abs()));
            println!("string {} fret {f}: peak {:.3}V rms {:.3} 1s later {:.1} dB", s + 1, pk, rms(&a), 20.0 * (rms(&b) / rms(&a)).log10());
            assert!(pk > 0.03 && pk < 2.0);
            assert!(rms(&b) > rms(&a) * 0.02, "dies too fast");
        }
    }
}

#[test]
fn twelfth_fret_harmonic_doubles_pitch() {
    let mut e = Engine::new(SR);
    e.event(6, 4, 12.0, 0.0, 0.0);
    e.event(2, 4, 0.7, 0.0, 0.0);
    run(&mut e, 0.08);
    e.event(7, 4, 0.0, 0.0, 0.0);
    run(&mut e, 0.1);
    let x = run(&mut e, 0.5);
    let (f1, f2) = (mag(&x, 110.0), mag(&x, 220.0));
    println!("f1 {f1:.5} f2 {f2:.5}");
    assert!(f2 > 10.0 * f1);
}

#[test]
fn hammer_on_sounds_without_picking() {
    let mut e = note(2, 5.0, 0.7);
    run(&mut e, 0.3);
    e.event(0, 2, 7.0, 0.0, 0.003);
    run(&mut e, 0.1);
    let x = run(&mut e, 0.4);
    let c = pitch(&x, hz(2, 7.0));
    println!("hammer {c} cents rms {:.4}", rms(&x));
    assert!(c.abs() <= 8.0 && rms(&x) > 0.005);
}

#[test]
fn bend_raises_whole_tone() {
    let mut e = note(1, 8.0, 0.6);
    e.event(3, 1, 2.0, 0.1, 0.0);
    run(&mut e, 0.3);
    let c = pitch(&run(&mut e, 0.5), hz(1, 10.0));
    println!("bend {c}");
    assert!(c.abs() <= 10.0);
}

#[test]
fn slide_arrives_and_keeps_ringing() {
    let mut e = note(3, 5.0, 0.8);
    run(&mut e, 0.2);
    e.event(0, 3, 9.0, 0.15, 0.004);
    run(&mut e, 0.3);
    let x = run(&mut e, 0.4);
    let c = pitch(&x, hz(3, 9.0));
    println!("slide {c} rms {:.4}", rms(&x));
    assert!(c.abs() <= 8.0 && rms(&x) > 0.004);
}

#[test]
fn palm_mute_shortens_and_release_silences() {
    let mut open = note(5, 0.0, 0.8);
    let mut pm = Engine::new(SR);
    pm.event(4, 5, 0.6, 0.0, 0.0);
    run(&mut pm, 0.03);
    pm.event(2, 5, 0.8, 0.0, 0.0);
    run(&mut open, 0.3); run(&mut pm, 0.3);
    let (a, b) = (rms(&run(&mut open, 0.1)), rms(&run(&mut pm, 0.1)));
    println!("open {a:.4} pm {b:.4}");
    assert!(b < 0.4 * a);
    open.event(1, 5, 0.25, 0.0, 0.0);
    run(&mut open, 0.25);
    let c = rms(&run(&mut open, 0.1));
    println!("released {c:.5}");
    assert!(c < 0.05 * a);
}

#[test]
fn low_action_buzzes() {
    let hits = |act: f64, vel: f64| {
        let mut e = Engine::new(SR);
        e.set_param(0, 7, act);
        e.event(0, 5, 3.0, 0.0, 0.004);
        run(&mut e, 0.05);
        let n = e.strings[5].buzz;
        e.event(2, 5, vel, 0.0, 0.0);
        run(&mut e, 0.4);
        e.strings[5].buzz - n
    };
    let (low, normal, soft) = (hits(1.0, 1.0), hits(2.4, 1.0), hits(1.8, 0.4));
    println!("fret hits: low action {low}, high action {normal}, normal action played softly {soft}");
    assert!(low > 100 && low > 2 * normal.max(1) && soft < low / 10);
}

#[test]
fn switch_positions_and_tone_change_the_signal() {
    let spec = |pos: f64, tone: f64| {
        let mut e = Engine::new(SR);
        e.set_param(0, 0, pos);
        e.set_param(0, 2, tone);
        e.event(2, 4, 0.7, 0.0, 0.0);
        let early = run(&mut e, 0.05);
        run(&mut e, 0.25);
        let x = run(&mut e, 0.4);
        let d: Vec<f64> = early.windows(3).map(|w| w[2] - 2.0 * w[1] + w[0]).collect();
        println!("pos {pos} tone {tone}: rms {:.4} h1 {:.4} h5 {:.4} h20 {:.5}", rms(&x), mag(&x, 110.0), mag(&x, 550.0), mag(&x, 2212.0));
        (mag(&x, 110.0), rms(&d), rms(&x))
    };
    let r: Vec<_> = (1..=5).map(|p| spec(p as f64, 1.0)).collect();
    assert!(r[4].0 / r[4].2 > r[0].0 / r[0].2, "neck is fuller than bridge");
    let dark = spec(1.0, 0.0);
    assert!(dark.1 / dark.2 < 0.7 * r[0].1 / r[0].2);
}

#[test]
fn hum_cancels_in_humbucker() {
    let h = |pos: f64| { let mut e = Engine::new(SR); e.set_param(0, 9, 1.0); e.set_param(0, 0, pos); run(&mut e, 0.2); rms(&run(&mut e, 0.2)) };
    let v: Vec<f64> = (1..=5).map(|p| h(p as f64)).collect();
    println!("{v:?}");
    assert!(v[0] < 0.05 * v[2] && v[1] < 0.2 * v[2] && v[3] < 0.2 * v[2]);
}

#[test]
fn arm_dives_each_string_by_its_own_stiffness_and_returns() {
    let mut drops = vec![];
    for s in 0..6 {
        let g = &GAUGES[s];
        let mut e = note(s, 0.0, 0.4);
        e.event(8, 0, -0.4, 0.1, 0.0);
        run(&mut e, 0.3);
        // 張力の減り ΔT = EA·d/L から期待される音程
        let (t, ea) = (4.0 * SCALE * SCALE * g.f0 * g.f0 * g.rho, 2.0e11 * std::f64::consts::PI * g.core * g.core / 4.0);
        let want = 600.0 * (1.0 - ea * 0.4e-3 / SCALE / t).log2();
        let off = pitch(&run(&mut e, 0.5), g.f0 * 2f64.powf(want / 1200.0));
        println!("arm string {}: {want:.0} cents, off by {off}", s + 1);
        assert!(off.abs() <= 10.0);
        drops.push(want);
        e.event(8, 0, 0.0, 0.0, 1.0);
        run(&mut e, 0.6);
        let back = pitch(&run(&mut e, 0.4), g.f0);
        assert!(back.abs() <= 4.0, "string {} returned {back} cents off", s + 1);
    }
    assert!(drops[2] < 2.0 * drops[0], "plain G dives furthest");
}

/// リードアンプが常に潰れきっていると、強弱もゲインのノブも効かず、和音が割れて聞こえる
#[test]
fn lead_amp_keeps_dynamics_and_its_gain_knob_works() {
    let level = |gain: f64, vel: f64| {
        let mut e = Engine::new(SR);
        for (p, v) in [1.0, 2.0, gain, 0.5, 0.5, 0.5, 0.5, 1.0].into_iter().enumerate() { e.set_param(5, p, v); }
        e.event(0, 4, 2.0, 0.0, 0.004);
        run(&mut e, 0.03);
        for s in [4, 5] { e.event(2, s, vel, 0.0, 0.0); }
        let mut x = vec![];
        for _ in 0..190 { e.render(BLOCK); x.extend(e.out[0].iter().map(|v| *v as f64)); }
        20.0 * rms(&x).log10()
    };
    let (soft, hard, clean, hot) = (level(0.5, 0.25), level(0.5, 1.0), level(0.1, 0.5), level(0.9, 0.5));
    println!("soft {soft:.1} hard {hard:.1} / gain .1 {clean:.1} gain .9 {hot:.1} dB");
    assert!(hard - soft > 2.0 && hot - clean > 3.0);
}

/// 単発の音を通し、鳴り終わるまでの [左, 右] を返す
fn through(unit: usize, p: &[f64], secs: f64) -> [Vec<f64>; 2] {
    let mut e = Engine::new(SR);
    e.set_param(unit, 0, 1.0);
    for (i, v) in p.iter().enumerate() { e.set_param(unit, i + 1, *v); }
    e.event(2, 2, 0.6, 0.0, 0.0);
    let mut o = [vec![], vec![]];
    while (o[0].len() as f64) < secs * SR {
        if (o[0].len() as f64) >= 0.2 * SR { e.event(1, 2, 1e6, 0.0, 0.0); }
        e.render(BLOCK);
        for c in 0..2 { o[c].extend(e.out[c].iter().map(|v| *v as f64)); }
    }
    o
}

#[test]
fn reverb_types_ring_and_fade_at_similar_loudness() {
    let mut tails = vec![];
    for ty in 0..3 {
        let [l, r] = through(11, &[0.4, 0.5, 0.6, ty as f64], 5.0);
        let at = |a: f64, b: f64| rms(&l[(a * SR) as usize..(b * SR) as usize]);
        let (tail, late) = (at(0.5, 0.8), at(4.5, 5.0));
        println!("reverb {ty}: tail {:.1} dB late {:.1} dB, L-R {:.4}", 20.0 * tail.log10(), 20.0 * late.log10(), rms(&l.iter().zip(&r).map(|(a, b)| a - b).collect::<Vec<_>>()));
        assert!(late < 0.05 * tail, "never fades");
        tails.push(tail);
    }
    let (lo, hi) = tails.iter().fold((f64::MAX, 0.0f64), |a, v| (a.0.min(*v), a.1.max(*v)));
    assert!(lo > 1e-4 && hi / lo < 2.5, "{tails:?}");
}

#[test]
fn doubler_widens_without_getting_louder() {
    let corr = |p: &[f64]| {
        let [l, r] = through(12, p, 0.2);
        let (l, r) = (&l[2400..], &r[2400..]);
        (l.iter().zip(r).map(|(a, b)| a * b).sum::<f64>() / l.len() as f64 / rms(l) / rms(r), rms(l))
    };
    let ((c0, dry), (c1, wide), (c2, _)) = (corr(&[0.4, 0.4, 1.0, 0.0]), corr(&[0.4, 0.4, 1.0, 0.8]), corr(&[0.4, 0.4, 0.0, 0.8]));
    println!("correlation dry {c0:.2} wide {c1:.2} narrow {c2:.2}, level {:.1} dB", 20.0 * (wide / dry).log10());
    assert!(c0 > 0.999 && c1 < 0.8 && c2 > 0.99 && (0.6..1.5).contains(&(wide / dry)));
}

#[test]
fn master_eq_is_transparent_at_center_and_moves_each_band() {
    let run = |p: [f64; 5]| through(13, &p, 0.5)[0][2400..].to_vec();
    let mut off = Engine::new(SR);
    off.event(2, 2, 0.6, 0.0, 0.0);
    let flat = run([0.5; 5]);
    let bright = |x: &[f64]| rms(&x.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>()) / rms(x);
    let (hi, air, lv) = (run([0.5, 0.5, 0.9, 0.5, 0.5]), run([0.5, 0.5, 0.5, 1.0, 0.5]), run([0.5, 0.5, 0.5, 0.5, 0.25]));
    let mut plain = vec![];
    while plain.len() < flat.len() + 2400 {
        if plain.len() as f64 >= 0.2 * SR { off.event(1, 2, 1e6, 0.0, 0.0); }
        off.render(BLOCK);
        plain.extend(off.out[0].iter().map(|v| *v as f64));
    }
    let diff = rms(&flat.iter().zip(&plain[2400..]).map(|(a, b)| a - b).collect::<Vec<_>>()) / rms(&flat);
    println!("flat diff {diff:.5}, brightness {:.3} {:.3} {:.3}, level {:.1} dB", bright(&flat), bright(&hi), bright(&air), 20.0 * (rms(&lv) / rms(&flat)).log10());
    assert!(diff < 0.01 && bright(&hi) > 1.2 * bright(&flat) && bright(&air) > bright(&flat));
    assert!((20.0 * (rms(&lv) / rms(&flat)).log10() + 6.0).abs() < 0.3);
}

/// 乱打しても発散しない
#[test]
fn survives_abuse() {
    let mut e = Engine::new(SR);
    for u in 1..=vguitar_dsp::UNITS { e.set_param(u, 0, 1.0); for p in 1..8 { e.set_param(u, p, 1.0); } }
    let mut r = 12345u32;
    let mut rnd = || { r = r.wrapping_mul(1664525).wrapping_add(1013904223); (r >> 8) as f64 / (1u32 << 24) as f64 };
    for _ in 0..4000 {
        let s = (rnd() * 6.0) as usize;
        let ty = (rnd() * 9.0) as usize;
        let (a, b, c) = match ty {
            0 => ((rnd() * 23.0).floor(), if rnd() < 0.5 { 0.05 } else { 0.0 }, 0.002 + rnd() * 0.01),
            1 => (0.2, 0.0, 0.0),
            2 => (rnd() * 2.0 - 1.0, 0.0, 0.0),
            3 => (rnd() * 8.0 - 4.0, 0.05, 0.0),
            4 => (rnd(), 0.0, 0.0),
            5 => (rnd() * 2.0, 6.0, 0.0),
            8 => (rnd() * 4.0 - 2.5, rnd() * 0.1, if rnd() < 0.3 { 1.0 } else { 0.0 }),
            _ => (rnd() * 22.0, 0.0, 0.0),
        };
        e.event(ty, s, a, b, c);
        e.render(BLOCK);
        e.render(BLOCK);
        for i in 0..BLOCK {
            assert!(e.di[i].is_finite() && e.di[i].abs() < 20.0, "blew up {}", e.di[i]);
            assert!(e.out[0][i].is_finite());
        }
    }
}

#[test]
fn speed() {
    let mut e = Engine::new(SR);
    for u in 1..=vguitar_dsp::UNITS { e.set_param(u, 0, 1.0); for p in 1..8 { e.set_param(u, p, 0.5); } }
    for s in 0..6 { e.event(2, s, 0.8, 0.0, 0.0); }
    let t = std::time::Instant::now();
    run(&mut e, 2.0);
    println!("native load {:.1}% of realtime", t.elapsed().as_secs_f64() / 2.0 * 100.0);
}
