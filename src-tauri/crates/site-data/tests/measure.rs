//! `measure` against the browser: widths of Latin, Hangul and digit strings at the two weights the
//! map's titles are drawn in (400 and 650) agree with Chromium's `measureText`, a character the
//! face lacks counts one em, and a face crafted to make kerning costly is refused.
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

/// The bound a title width must keep for the layout to fit titles as the page draws them.
const OUTER_TOLERANCE: f64 = 0.02;
/// What the measure actually holds (the largest difference was 1.5e-8 of the width): advances with
/// their variation deltas and pair kerning with its deltas, as the browser's shaper adds them. A
/// weight's kerning delta left out moves "AVATAR Type" at 650 far past this.
const TIGHT_TOLERANCE: f64 = 1e-4;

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
fn latin_hangul_and_digit_widths_match_chromium() {
    let font = pretendard();
    let texts: Vec<Text> = CHROMIUM_AT_100_PX
        .iter()
        .map(|(words, weight, _)| text(words, *weight, 100.0))
        .collect();
    let measured = widths(&font, &texts).unwrap();
    for ((words, weight, chromium), width) in CHROMIUM_AT_100_PX.iter().zip(&measured) {
        let off = (width - chromium).abs() / chromium;
        assert!(
            off <= OUTER_TOLERANCE,
            "{words:?} at {weight}: {width} against Chromium's {chromium} ({:.2}% off)",
            off * 100.0
        );
        assert!(
            off <= TIGHT_TOLERANCE,
            "{words:?} at {weight}: {width} against Chromium's {chromium} ({off:e} of the width off)"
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

#[test]
fn decomposed_hangul_is_refused_and_its_composed_form_is_measured() {
    let font = pretendard();
    let composed = "주문";
    let decomposed = "\u{110C}\u{116E}\u{1106}\u{116E}\u{11AB}";
    assert!(widths(&font, &[text(composed, 650.0, 15.0)]).is_ok());
    let refused = widths(&font, &[text(decomposed, 650.0, 15.0)]).unwrap_err();
    assert!(refused.contains("NFC"), "{refused}");
}

#[test]
fn a_size_whose_width_is_not_finite_is_refused() {
    let font = pretendard();
    assert!(widths(&font, &[text("Orders", 650.0, 1e308)]).is_err());
}

/// A face of one glyph whose GPOS names `records` kern features, each naming `indices` lookups,
/// and whose one lookup holds `subtables` subtables. O(records + indices + subtables) bytes.
fn planted_font(records: u16, indices: u16, subtables: u16) -> Vec<u8> {
    let be16 = |value: u16| value.to_be_bytes();
    let feature_at = 2 + 6 * usize::from(records);
    let mut features = be16(records).to_vec();
    for _ in 0..records {
        features.extend_from_slice(b"kern");
        features.extend_from_slice(&be16(u16::try_from(feature_at).unwrap()));
    }
    features.extend_from_slice(&be16(0));
    features.extend_from_slice(&be16(indices));
    for _ in 0..indices {
        features.extend_from_slice(&be16(0));
    }
    let mut lookups = [be16(1), be16(4), be16(2), be16(0), be16(subtables)].concat();
    let subtable_at = 6 + 2 * subtables;
    for _ in 0..subtables {
        lookups.extend_from_slice(&be16(subtable_at));
    }
    lookups.extend_from_slice(&[0; 8]);
    let feature_list_at = 12u32;
    let lookup_list_at = feature_list_at + u32::try_from(features.len()).unwrap();
    let mut gpos = [be16(1), be16(0), be16(10)].concat();
    gpos.extend_from_slice(&u16::try_from(feature_list_at).unwrap_or(0).to_be_bytes());
    gpos.extend_from_slice(&u16::try_from(lookup_list_at).unwrap_or(0).to_be_bytes());
    gpos.extend_from_slice(&be16(0));
    gpos.extend_from_slice(&features);
    gpos.extend_from_slice(&lookups);

    let mut head = Vec::new();
    for word in [0x0001_0000u32, 0x0001_0000, 0, 0x5F0F_3CF5] {
        head.extend_from_slice(&word.to_be_bytes());
    }
    head.extend_from_slice(&[be16(0), be16(1000)].concat());
    head.extend_from_slice(&[0; 16]);
    for half in [0u16, 0, 1000, 1000, 0, 8, 2, 0, 0] {
        head.extend_from_slice(&be16(half));
    }
    let mut hhea = 0x0001_0000u32.to_be_bytes().to_vec();
    for half in [800i16, -200, 0] {
        hhea.extend_from_slice(&half.to_be_bytes());
    }
    hhea.extend_from_slice(&be16(1000));
    for _ in 0..11 {
        hhea.extend_from_slice(&be16(0));
    }
    hhea.extend_from_slice(&be16(1));
    let maxp = [0x0000_5000u32.to_be_bytes().to_vec(), be16(1).to_vec()].concat();

    let tables: [(&[u8; 4], Vec<u8>); 4] = [
        (b"GPOS", gpos),
        (b"head", head),
        (b"hhea", hhea),
        (b"maxp", maxp),
    ];
    let mut offset = 12 + 16 * tables.len();
    let mut directory = [
        0x0001_0000u32.to_be_bytes().to_vec(),
        [be16(4), be16(64), be16(2), be16(0)].concat(),
    ]
    .concat();
    let mut body = Vec::new();
    for (tag, data) in &tables {
        directory.extend_from_slice(*tag);
        directory.extend_from_slice(&0u32.to_be_bytes());
        directory.extend_from_slice(&u32::try_from(offset).unwrap().to_be_bytes());
        directory.extend_from_slice(&u32::try_from(data.len()).unwrap().to_be_bytes());
        let padded = data.len().next_multiple_of(4);
        body.extend_from_slice(data);
        body.resize(body.len() + padded - data.len(), 0);
        offset += padded;
    }
    [directory, body].concat()
}

#[test]
fn a_face_whose_kern_features_name_too_many_lookups_or_subtables_is_refused() {
    let measured = |font: &[u8]| widths(font, &[text("A", 400.0, 12.0)]);
    assert!(measured(&planted_font(1, 4, 10)).is_ok());
    for font in [planted_font(1_000, 5, 1), planted_font(10_000, 1_000, 1)] {
        let refused = measured(&font).unwrap_err();
        assert!(refused.contains("lookups"), "{refused}");
    }
    let refused = measured(&planted_font(1, 1, 600)).unwrap_err();
    assert!(refused.contains("subtables"), "{refused}");
}
