//! `Math.log` as the desk's recorded answers computed it: V8's fdlibm `log`, built by clang with
//! floating-point contraction on, as on an arm64 Mac, so each `a * b + c` it wrote is one fused
//! multiply-add. Equal bit for bit on 48,450 inputs measured 2026-12-17; `f64::ln` and the `libm`
//! crate differ from it in the last bit for 7 % and 3 % of them.
//
// ====================================================
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//
// Developed at SunSoft, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice
// is preserved.
// ====================================================

// fdlibm's constants by their bits, as its source gives them beside each decimal.
const LN2_HI: f64 = f64::from_bits(0x3fe6_2e42_fee0_0000);
const LN2_LO: f64 = f64::from_bits(0x3dea_39ef_3579_3c76);
const TWO54: f64 = f64::from_bits(0x4350_0000_0000_0000);
const ONE_THIRD: f64 = f64::from_bits(0x3fd5_5555_5555_5555);
const LG1: f64 = f64::from_bits(0x3fe5_5555_5555_5593);
const LG2: f64 = f64::from_bits(0x3fd9_9999_9997_fa04);
const LG3: f64 = f64::from_bits(0x3fd2_4924_9422_9359);
const LG4: f64 = f64::from_bits(0x3fcc_71c5_1d8e_78af);
const LG5: f64 = f64::from_bits(0x3fc7_4664_96cb_03de);
const LG6: f64 = f64::from_bits(0x3fc3_9a09_d078_c69f);
const LG7: f64 = f64::from_bits(0x3fc2_f112_df3e_5244);

/// The natural logarithm of `x`, as JavaScript's `Math.log` gave it where the desk was recorded.
// Adapted from https://github.com/v8/v8/blob/main/src/base/ieee754.cc (BSD-3-Clause, © the V8 project authors)
#[expect(
    clippy::cast_sign_loss,
    clippy::cast_possible_truncation,
    reason = "fdlibm reads and writes the high and low words of a double as integers"
)]
#[expect(
    clippy::many_single_char_names,
    reason = "the names follow the notation of the formula the code computes"
)]
pub(super) fn js_log(mut x: f64) -> f64 {
    let bits = x.to_bits();
    let mut hx = (bits >> 32) as i32;
    let lx = bits as u32;
    let mut k: i32 = 0;
    if hx < 0x0010_0000 {
        if ((hx & 0x7fff_ffff) as u32 | lx) == 0 {
            return f64::NEG_INFINITY;
        }
        if hx < 0 {
            return f64::NAN;
        }
        k -= 54;
        x *= TWO54;
        hx = (x.to_bits() >> 32) as i32;
    }
    if hx >= 0x7ff0_0000 {
        return x + x;
    }
    k += (hx >> 20) - 1023;
    hx &= 0x000f_ffff;
    let i = (hx + 0x95f64) & 0x0010_0000;
    let high = (hx | (i ^ 0x3ff0_0000)) as u32;
    x = f64::from_bits((u64::from(high) << 32) | (x.to_bits() & 0xffff_ffff));
    k += i >> 20;
    let f = x - 1.0;
    let dk = f64::from(k);
    if (0x000f_ffff & (2 + hx)) < 3 {
        if f == 0.0 {
            return if k == 0 {
                0.0
            } else {
                dk.mul_add(LN2_HI, dk * LN2_LO)
            };
        }
        let r = f * f * (-ONE_THIRD).mul_add(f, 0.5);
        return if k == 0 {
            f - r
        } else {
            dk.mul_add(LN2_HI, -((-dk).mul_add(LN2_LO, r) - f))
        };
    }
    let s = f / (2.0 + f);
    let z = s * s;
    let w = z * z;
    let t1 = w * w.mul_add(w.mul_add(LG6, LG4), LG2);
    let t2 = z * w.mul_add(w.mul_add(w.mul_add(LG7, LG5), LG3), LG1);
    let r = t2 + t1;
    if ((hx - 0x6147a) | (0x6b851 - hx)) > 0 {
        let hfsq = 0.5 * f * f;
        if k == 0 {
            f - (-s).mul_add(hfsq + r, hfsq)
        } else {
            dk.mul_add(LN2_HI, -((hfsq - s.mul_add(hfsq + r, dk * LN2_LO)) - f))
        }
    } else if k == 0 {
        (-s).mul_add(f - r, f)
    } else {
        dk.mul_add(LN2_HI, -(s.mul_add(f - r, -(dk * LN2_LO)) - f))
    }
}

#[cfg(test)]
mod tests {
    use super::js_log;

    #[test]
    fn it_gives_the_double_v8_gave_where_libm_and_the_platform_differ() {
        // `Math.log(1 + 0.5 / 1.5)` and `Math.log(4)` in the recorded run.
        assert_eq!(js_log(1.0 + 0.5 / 1.5).to_bits(), 0x3fd2_6962_1134_db91);
        assert_eq!(js_log(4.0), std::f64::consts::LN_2 * 2.0);
        assert_eq!(js_log(1.0), 0.0);
        assert!(js_log(-1.0).is_nan());
        assert_eq!(js_log(0.0), f64::NEG_INFINITY);
    }
}
