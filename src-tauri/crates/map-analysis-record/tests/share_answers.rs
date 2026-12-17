//! Shares the app showed before it asked Rust (`fixtures/mapping-share.json`): every count up to 40
//! abilities and the sizes around them, and the line a mapping run picks of several projects.
#![allow(
    clippy::unwrap_used,
    reason = "a test file: a bad fixture should fail the test loudly"
)]

use map_analysis_record::{MapAnalysisShare, MappedShare, widest_share};
use serde::Deserialize;
use serde_json::Value;

const RECORDED: &str = include_str!("fixtures/mapping-share.json");

#[derive(Deserialize)]
struct Recorded {
    /// Total, off the map, percent.
    shares: Vec<(u64, u64, u8)>,
    lines: Vec<RecordedLine>,
}

#[derive(Deserialize)]
struct RecordedLine {
    name: String,
    figures: Option<Value>,
    share: Option<Value>,
}

fn counts(figures: &Value) -> MapAnalysisShare {
    MapAnalysisShare {
        total: figures["abilitiesTotal"].as_u64().unwrap(),
        off_map: figures["abilitiesUncovered"].as_u64().unwrap(),
    }
}

#[test]
fn every_recorded_share_reads_the_same_percent() {
    let recorded: Recorded = serde_json::from_str(RECORDED).unwrap();
    assert!(recorded.shares.len() > 800);
    for (total, off_map, percent) in recorded.shares {
        let share = MappedShare::of(MapAnalysisShare { total, off_map }).unwrap();
        assert_eq!(share.percent, percent, "{off_map} of {total} off the map");
        assert_eq!((share.mapped, share.total), (total - off_map, total));
    }
    for line in recorded.lines {
        let share = line.figures.as_ref().map(counts).and_then(MappedShare::of);
        let share = share.map(|share| serde_json::to_value(share).unwrap());
        assert_eq!(share, line.share, "{}", line.name);
    }
}

#[test]
fn a_run_reads_the_line_with_the_most_off_the_map_and_the_first_of_two_alike() {
    let line = |off_map, total| Some(MapAnalysisShare { total, off_map });
    let of = |lines: &[_]| widest_share(lines).map(|widest| (widest.line, widest.share.percent));
    assert_eq!(of(&[line(30, 200), None, line(90, 150)]), Some((2, 40)));
    assert_eq!(of(&[line(5, 10), line(5, 50)]), Some((0, 50)));
    assert_eq!(of(&[None]), None);
    assert_eq!(of(&[]), None);
}

#[test]
fn no_ability_is_no_share() {
    let share = MappedShare::of(MapAnalysisShare {
        total: 0,
        off_map: 0,
    });
    assert_eq!(share, None);
}
