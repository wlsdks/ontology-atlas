//! The exact text chrono printed and accepted, which stored records and sent payloads hold.
//! The expectations were checked against chrono 0.4.44 before it was removed.

use super::*;

#[test]
fn milliseconds_text_keeps_three_digits_and_the_written_offset() {
    let cases = [
        ("2026-11-29T03:04:05Z", "2026-11-29T03:04:05.000Z"),
        ("2026-11-29T03:04:05.1Z", "2026-11-29T03:04:05.100Z"),
        ("2026-11-29T03:04:05.123456789Z", "2026-11-29T03:04:05.123Z"),
        ("2026-11-29T03:04:05.000+00:00", "2026-11-29T03:04:05.000Z"),
        ("2026-11-29T03:04:05-00:00", "2026-11-29T03:04:05.000Z"),
        (
            "2026-11-29T03:04:05.999+05:45",
            "2026-11-29T03:04:05.999+05:45",
        ),
        (
            "2026-11-29T03:04:05.5-12:00",
            "2026-11-29T03:04:05.500-12:00",
        ),
        (
            "2026-11-29T23:59:60.5+01:00",
            "2026-11-29T23:59:60.500+01:00",
        ),
        ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00.000Z"),
    ];
    for (input, printed) in cases {
        assert_eq!(
            Timestamp::parse(input).unwrap().to_millis_text(),
            printed,
            "{input}"
        );
    }
}

#[test]
fn plain_text_uses_the_fewest_of_zero_three_six_or_nine_digits_and_a_numeric_offset() {
    let at = |nanos: &str| Timestamp::parse(&format!("2026-09-21T20:53:20{nanos}Z")).unwrap();
    assert_eq!(at("").to_text(), "2026-09-21T20:53:20+00:00");
    assert_eq!(
        at(".000000001").to_text(),
        "2026-09-21T20:53:20.000000001+00:00"
    );
    assert_eq!(at(".000001").to_text(), "2026-09-21T20:53:20.000001+00:00");
    assert_eq!(at(".001").to_text(), "2026-09-21T20:53:20.001+00:00");
    assert_eq!(at(".1").to_text(), "2026-09-21T20:53:20.100+00:00");
    assert_eq!(at(".123456").to_text(), "2026-09-21T20:53:20.123456+00:00");
    assert_eq!(
        at(".00000001").to_text(),
        "2026-09-21T20:53:20.000000010+00:00"
    );
    assert_eq!(
        Timestamp::from_unix_seconds(1_790_000_060)
            .unwrap()
            .to_text(),
        "2026-09-21T14:14:20+00:00"
    );
    assert_eq!(
        Timestamp::from_unix_seconds(-1).unwrap().to_text(),
        "1969-12-31T23:59:59+00:00"
    );
    let now = now_text();
    assert!(now.ends_with("+00:00") && is_rfc3339(&now), "{now}");
    let now = crate::llm_audit::now_iso();
    assert!(
        now.len() == 24 && now.ends_with('Z') && is_rfc3339(&now),
        "{now}"
    );
}

#[test]
fn parsing_accepts_what_rfc3339_allows_and_nothing_after_it() {
    for accepted in [
        "2026-11-29t03:04:05z",
        "2026-11-29 03:04:05Z",
        "2026-11-29T03:04:05.1234567891234Z",
        "2026-11-29T03:04:05+23:59",
        "2026-11-29T03:04:05\u{2212}05:30",
        "2026-11-29T12:00:60Z",
        "2024-02-29T00:00:00Z",
    ] {
        assert!(is_rfc3339(accepted), "{accepted}");
    }
    for refused in [
        "",
        "garbage",
        "2026-11-29T03:04:05",
        "2026-11-29T03:04:05.Z",
        "2026-11-29T03:04:05Zx",
        "2026-11-29T03:04:05+09:00 ",
        "2026-11-29T03:04:05+24:00",
        "2026-11-29T03:04:05+0900",
        "2026-11-29T03:04:05+9:00",
        "2026-11-29T03:04:05+09:60",
        "2026-02-29T00:00:00Z",
        "2026-11-31T00:00:00Z",
        "2026-11-29T24:00:00Z",
        "2026-11-29T03:04:61Z",
        "+2026-11-29T03:04:05Z",
        "2026-1-29T03:04:05Z",
    ] {
        assert!(!is_rfc3339(refused), "{refused}");
    }
}

#[test]
fn instants_compare_and_count_across_offsets() {
    let tokyo = Timestamp::parse("2026-10-26T00:00:00+09:00").unwrap();
    let utc = Timestamp::parse("2026-10-25T15:00:00Z").unwrap();
    assert_eq!(tokyo, utc);
    assert_eq!(tokyo.unix_seconds(), 1_792_940_400);
    let later = Timestamp::parse("2026-10-25T15:00:00.001Z").unwrap();
    assert!(later > tokyo);
    assert_eq!(later.unix_milliseconds(), 1_792_940_400_001);
    let leap = Timestamp::parse("2026-11-29T23:59:60.5Z").unwrap();
    let before = Timestamp::parse("2026-11-29T23:59:59.9Z").unwrap();
    let after = Timestamp::parse("2026-11-30T00:00:00Z").unwrap();
    assert!(before < leap && leap < after);
    assert_eq!(leap.unix_seconds(), after.unix_seconds() - 1);
    assert_eq!(leap.unix_milliseconds(), after.unix_milliseconds() + 500);
}

#[test]
fn ctime_reads_three_letter_names_and_checks_the_weekday() {
    assert_eq!(
        parse_ctime_utc("Sun Nov  1 09:47:42 2026"),
        Some(1_793_526_462)
    );
    assert_eq!(
        parse_ctime_utc("sun nov 01 9:47:42 2026"),
        Some(1_793_526_462)
    );
    assert_eq!(parse_ctime_utc("Thu Jan 1 00:00:00 1970"), Some(0));
    assert_eq!(
        parse_ctime_utc("Sun Nov 1 09:47:60 2026"),
        Some(1_793_526_479)
    );
    for refused in [
        "Mon Nov 1 09:47:42 2026",
        "Sunday Nov 1 09:47:42 2026",
        "Sun November 1 09:47:42 2026",
        "Sat Feb 29 00:00:00 2025",
        "Sun Nov 1 24:00:00 2026",
        "Sun Nov 1 09:47 2026",
        "Sun Nov 1 09:47:42 2026 x",
        "Sun Nov 1 09:47:42 02026",
    ] {
        assert_eq!(parse_ctime_utc(refused), None, "{refused}");
    }
}

/// The log of what was sent writes its times without this module, in the same bytes.
#[test]
fn the_sent_log_s_times_are_written_as_this_module_writes_them() {
    for text in [
        "1970-01-01T00:00:00Z",
        "2000-02-29T23:59:59.999Z",
        "2026-11-29T03:04:05.007Z",
        "2026-12-31T23:59:59.500Z",
        "9999-12-31T23:59:59.999Z",
    ] {
        let written = Timestamp::parse(text).unwrap().to_millis_text();
        let epoch_ms = answer_format::iso_time::parse_iso(text).unwrap();
        assert_eq!(answer_format::iso_time::to_iso_string(epoch_ms), written);
    }
}
