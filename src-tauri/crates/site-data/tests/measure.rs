//! `measure` against the browser: widths of Latin, Hangul and digit strings at the two weights the
//! map's titles are drawn in (400 and 650) agree with Chromium's `measureText` within 2%, and a
//! character the face lacks counts one em.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::path::PathBuf;

use site_data::measure::{widths, Text};

/// Captured 2026-12-10 from Chromium 151.0.7922.34 (Playwright, headless): a canvas
/// `measureText(text).width` at `${weight} 100px` with `PretendardVariable.ttf` loaded through
/// `FontFace` with `weight: "45 920"`, as `src/app/fonts.css` declares the face.
const CHROMIUM_AT_100_PX: [(&str, f64, f64); 22] = [
    ("Orders", 650.0, 320.898_437_5),
    ("Orders", 400.0, 304.833_984_375),
    ("주문 관리", 650.0, 369.140_625),
    ("주문 관리", 400.0, 370.800_781_25),
    ("0123456789", 650.0, 610.107_421_875),
    ("0123456789", 400.0, 583.007_812_5),
    ("AVATAR Type", 650.0, 628.926_696_777_343_8),
    ("AVATAR Type", 400.0, 596.923_828_125),
    ("Checkout and payments", 650.0, 1_134.998_779_296_875),
    ("Checkout and payments", 400.0, 1_087.060_546_875),
    ("결제와 환불 처리", 650.0, 651.855_468_75),
    ("결제와 환불 처리", 400.0, 655.175_781_25),
    ("2026-12-10", 400.0, 530.761_718_75),
    ("2026-12-10", 650.0, 557.714_843_75),
    ("WAVE", 650.0, 282.937_896_728_515_6),
    ("WAVE", 400.0, 264.990_234_375),
    ("Ünïcödé façade", 650.0, 729.023_254_394_531_2),
    ("Ünïcödé façade", 400.0, 703.759_765_625),
    ("가나다 ABC 123", 650.0, 682.617_187_5),
    ("가나다 ABC 123", 400.0, 669.531_25),
    ("Search & read", 650.0, 647.753_906_25),
    ("Search & read", 400.0, 624.218_75),
];

const TOLERANCE: f64 = 0.02;

fn pretendard() -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../node_modules/pretendard/dist/public/variable/PretendardVariable.ttf");
    std::fs::read(&path).unwrap_or_else(|error| {
        panic!(
            "{} is the font the site ships; run `pnpm install` first ({error})",
            path.display()
        )
    })
}

fn text(text: &str, weight: f64, px: f64) -> Text {
    Text {
        text: text.to_string(),
        weight,
        px,
    }
}

#[test]
fn latin_hangul_and_digit_widths_match_chromium_within_two_percent() {
    let font = pretendard();
    let texts: Vec<Text> = CHROMIUM_AT_100_PX
        .iter()
        .map(|(words, weight, _)| text(words, *weight, 100.0))
        .collect();
    let measured = widths(&font, &texts).unwrap();
    for ((words, weight, chromium), width) in CHROMIUM_AT_100_PX.iter().zip(&measured) {
        let off = (width - chromium).abs() / chromium;
        assert!(
            off <= TOLERANCE,
            "{words:?} at {weight}: {width} against Chromium's {chromium} ({:.2}% off)",
            off * 100.0
        );
    }
}

#[test]
fn the_two_weights_give_different_widths_and_px_scales_linearly() {
    let font = pretendard();
    let measured = widths(
        &font,
        &[
            text("Orders", 400.0, 100.0),
            text("Orders", 650.0, 100.0),
            text("Orders", 650.0, 15.0),
        ],
    )
    .unwrap();
    assert!(measured[1] > measured[0], "{measured:?}");
    assert!(
        (measured[2] - measured[1] * 0.15).abs() < 1e-9,
        "{measured:?}"
    );
}

#[test]
fn a_character_the_face_lacks_counts_one_em() {
    let font = pretendard();
    // U+13000, an Egyptian hieroglyph: not in Pretendard.
    let measured = widths(
        &font,
        &[
            text("\u{13000}", 650.0, 20.0),
            text("A", 650.0, 20.0),
            text("A\u{13000}", 650.0, 20.0),
        ],
    )
    .unwrap();
    assert_eq!(measured[0], 20.0);
    assert!(
        (measured[2] - (measured[1] + 20.0)).abs() < 1e-9,
        "{measured:?}"
    );
}

#[test]
fn a_weight_beyond_the_axis_is_held_at_its_end_and_a_bad_size_is_refused() {
    let font = pretendard();
    let measured = widths(
        &font,
        &[
            text("Orders", 5_000.0, 100.0),
            text("Orders", 50_000.0, 100.0),
        ],
    )
    .unwrap();
    assert_eq!(measured[0], measured[1]);
    for px in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert!(widths(&font, &[text("Orders", 400.0, px)]).is_err(), "{px}");
    }
    assert!(widths(&font, &[text("Orders", f64::NAN, 12.0)]).is_err());
    assert!(widths(b"not a font", &[text("Orders", 400.0, 12.0)]).is_err());
}
