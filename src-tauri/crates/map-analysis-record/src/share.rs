//! The share of a repository's abilities that is on the map, the one percent the server's measure,
//! the map's chip and a mapping run all state.

use answer_format::number::percent;
use serde::Serialize;

use crate::MapAnalysisShare;

/// Abilities on the map out of found, with their share in whole percent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MappedShare {
    pub mapped: u64,
    pub total: u64,
    /// Rounded half up, and never 100 while one ability is off the map.
    pub percent: u8,
}

impl MappedShare {
    /// `None` without an ability. O(1).
    pub fn of(counts: MapAnalysisShare) -> Option<Self> {
        let MapAnalysisShare { total, off_map } = counts;
        let mapped = total.saturating_sub(off_map);
        Some(Self {
            mapped,
            total,
            percent: percent(mapped, total)?,
        })
    }
}

/// The line a mapping run reads, by its place in the lines asked about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WidestShare {
    pub line: usize,
    pub share: MappedShare,
}

/// The line with the most abilities off the map, the first on a tie; a project without counts is
/// `None` in `lines`. O(lines).
pub fn widest_share(lines: &[Option<MapAnalysisShare>]) -> Option<WidestShare> {
    lines
        .iter()
        .enumerate()
        .filter_map(|(line, counts)| {
            let counts = (*counts)?;
            let share = MappedShare::of(counts)?;
            Some((counts.off_map, WidestShare { line, share }))
        })
        .reduce(|widest, next| if next.0 > widest.0 { next } else { widest })
        .map(|(_, widest)| widest)
}
