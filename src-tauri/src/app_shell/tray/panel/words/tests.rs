use super::*;

const EVERY: [Language; 4] = [
    Language::English,
    Language::Korean,
    Language::Japanese,
    Language::Chinese,
];

#[test]
fn a_length_is_told_in_its_largest_part_and_never_as_one_day() {
    let of = |minutes: i64| Length::of_ms(minutes * 60_000);
    assert_eq!(Length::of_ms(59_999), None);
    assert_eq!(Length::of_ms(-1), None, "a clock that was set back");
    assert_eq!(of(1), Some(Length::Minutes(1)));
    assert_eq!(of(59), Some(Length::Minutes(59)));
    assert_eq!(of(60), Some(Length::Hours(1)));
    assert_eq!(of(47 * 60 + 59), Some(Length::Hours(47)));
    assert_eq!(of(48 * 60), Some(Length::Days(2)));
}

#[test]
fn a_length_a_time_and_a_count_stand_in_every_language() {
    let length = Length::Minutes(12);
    for language in EVERY {
        for said in [
            Said::Waits(Wish::Leave, Waited::For(length)),
            Said::Waits(Wish::Answer, Waited::For(length)),
            Said::WaitsOutsideGit(Wish::Leave, Waited::For(length)),
            Said::WasWaiting(Wish::Leave, "15:12"),
            Said::WasWaiting(Wish::Answer, "15:12"),
            Said::Failed(Some(length)),
            Said::LastRead("15:12"),
            Said::Works(12),
            Said::Idle(12),
            Said::AndProjects("shop", 12),
            Said::AndSessions("shop", 12),
            Said::Age(Waited::For(length)),
            Said::Freed(12),
            Said::Ago(Some(length)),
        ] {
            assert!(said.in_(language).contains("12"), "{said:?} {language:?}");
        }
        let and = Said::AndProjects("shop, atlas", 1).in_(language);
        assert!(and.starts_with("shop, atlas"), "{and}");
    }
}

#[test]
fn every_figure_of_this_mac_stands_in_every_language() {
    use super::this_mac::OfMac;
    for language in EVERY {
        for said in [
            OfMac::Ports(Some(12)),
            OfMac::Cores("12"),
            OfMac::OfCores(12),
            OfMac::Gigabytes("12"),
            OfMac::OfGigabytes(12),
            OfMac::Left(12),
            OfMac::WholeDisk(12),
            OfMac::Celsius(12),
            OfMac::OfTurns("12"),
            OfMac::MorePorts(12),
            OfMac::Folder("12"),
        ] {
            assert!(said.in_(language).contains("12"), "{said:?} {language:?}");
        }
    }
}

#[test]
fn leave_and_an_answer_are_told_apart() {
    for language in EVERY {
        for said in [
            |wish| Said::Waits(wish, Waited::Unseen),
            |wish| Said::Waits(wish, Waited::JustNow),
            |wish| Said::Waits(wish, Waited::For(Length::Hours(3))),
            |wish| Said::WaitsOutsideGit(wish, Waited::Unseen),
            |wish| Said::WaitsInBackground(wish),
            |wish| Said::WasWaiting(wish, "15:12"),
        ] {
            assert_ne!(
                said(Wish::Leave).in_(language),
                said(Wish::Answer).in_(language)
            );
        }
    }
}
