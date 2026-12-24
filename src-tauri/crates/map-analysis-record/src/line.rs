//! One line of the record as every reader takes it. A line is believed only in the shape
//! [`parse_line`] requires; every field past the required ones falls back to nothing, so the
//! fields the map draws never decide whether the server counts a line.

use answer_format::iso_time::parse_iso;
use answer_format::number::safe_integer;
use confined_files::written_by_newer_atlas;
use serde_json::{Map, Value};

use crate::shapes::{is_commit, is_id, runtime_agent};
use crate::{MapAnalysisAreas, MapAnalysisConcepts, MapAnalysisOrigin, MapAnalysisShare};

/// The earliest time a line may carry; Atlas wrote none before it (2020-01-01).
const EARLIEST_LINE_MS: i64 = 1_577_836_800_000;
/// How far past the reader's clock a line may be dated, for clocks that disagree a little.
const FUTURE_SKEW_MS: i64 = 24 * 60 * 60_000;
/// The largest count or number a line may hold; past it a line, or that count, is not believed.
pub const COUNT_MAX: u64 = 1_000_000_000;

/// A whole number from 0 to [`COUNT_MAX`], as JavaScript's `Number.isSafeInteger` and a bound read it.
fn count_of(value: Option<&Value>) -> Option<u64> {
    let whole = safe_integer(value?.as_f64()?)?;
    u64::try_from(whole)
        .ok()
        .filter(|count| *count <= COUNT_MAX)
}

fn time_of(value: Option<&Value>, now_ms: i64) -> Option<i64> {
    let ms = parse_iso(value?.as_str()?)?;
    (EARLIEST_LINE_MS..=now_ms + FUTURE_SKEW_MS)
        .contains(&ms)
        .then_some(ms)
}

/// A pair of counts where the part never exceeds the total.
fn pair_of(value: Option<&Value>, total_key: &str, part_key: &str) -> Option<(u64, u64)> {
    let object = value?.as_object()?;
    let total = count_of(object.get(total_key))?;
    let part = count_of(object.get(part_key))?;
    (part <= total).then_some((total, part))
}

/// Each concept count that is not a count reads as 0.
fn concepts_of(value: Option<&Value>) -> MapAnalysisConcepts {
    let empty = Map::new();
    let object = value.and_then(Value::as_object).unwrap_or(&empty);
    let count = |key: &str| count_of(object.get(key)).unwrap_or(0);
    MapAnalysisConcepts {
        added: count("added"),
        changed: count("changed"),
        removed: count("removed"),
    }
}

/// One line as every reader takes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadLine {
    pub analysis: String,
    pub session: String,
    pub number: u64,
    pub origin: MapAnalysisOrigin,
    /// Never later than [`ReadLine::at_ms`]: a start after its own time reads as that time.
    pub started_at_ms: i64,
    pub at_ms: i64,
    pub agent: Option<String>,
    pub source_commit: Option<String>,
    pub source_dirty: Option<bool>,
    pub abilities: Option<MapAnalysisShare>,
    pub areas: Option<MapAnalysisAreas>,
    pub concepts: MapAnalysisConcepts,
}

/// The `v` this build's server writes.
const LINE_FORMAT: u32 = 1;

/// Whether a line [`parse_line`] gave nothing for is a newer Atlas's, and so no damage: it is
/// counted, and every rewrite of the file keeps it.
pub fn is_newer_line(text: &str) -> bool {
    written_by_newer_atlas(text, "v", LINE_FORMAT)
}

/// One line, or `None` when it is not a version 1 line: an id, a session, a number from 1 to
/// [`COUNT_MAX`] and a time between 2020 and a day past `now_ms` are required; every other field
/// falls back to nothing.
pub fn parse_line(text: &str, now_ms: i64) -> Option<ReadLine> {
    let raw: Value = serde_json::from_str(text).ok()?;
    let object = raw.as_object()?;
    if object.get("v")?.as_f64() != Some(1.0) {
        return None;
    }
    let analysis = object.get("analysis")?.as_str().filter(|id| is_id(id))?;
    let session = object.get("session")?.as_str().filter(|id| is_id(id))?;
    let number = count_of(object.get("number")).filter(|number| *number >= 1)?;
    let at_ms = time_of(object.get("at"), now_ms)?;
    let started_at_ms = time_of(object.get("startedAt"), now_ms)
        .unwrap_or(at_ms)
        .min(at_ms);
    Some(ReadLine {
        analysis: analysis.to_string(),
        session: session.to_string(),
        number,
        origin: if object.get("origin").and_then(Value::as_str) == Some("press") {
            MapAnalysisOrigin::Press
        } else {
            MapAnalysisOrigin::Session
        },
        started_at_ms,
        at_ms,
        agent: object
            .get("agent")
            .and_then(Value::as_str)
            .and_then(runtime_agent),
        source_commit: object
            .get("sourceCommit")
            .and_then(Value::as_str)
            .filter(|commit| is_commit(commit))
            .map(str::to_lowercase),
        source_dirty: object.get("sourceDirty").and_then(Value::as_bool),
        abilities: pair_of(object.get("abilities"), "total", "offMap")
            .map(|(total, off_map)| MapAnalysisShare { total, off_map }),
        areas: pair_of(object.get("areas"), "total", "notMapped")
            .map(|(total, not_mapped)| MapAnalysisAreas { total, not_mapped }),
        concepts: concepts_of(object.get("concepts")),
    })
}
