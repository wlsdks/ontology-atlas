//! The passage a citation's anchor names, with the units beside it for orientation.

use serde::Serialize;

use crate::citable_unit::{Unit, UnitKind};
use crate::heading_slug::heading_slug;
use crate::source_format::SourceFormat;
use crate::units_error::UnitsError;
use crate::whole_source::read_whole_source;

/// Up to this many units either side of the cited ones.
const CONTEXT_UNITS: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PassageState {
    /// The anchor names units, and `cited` holds them.
    Resolved,
    /// The file gave text and no unit at that address.
    Unresolved,
    /// The file gave no text: a format with no reader here, or an empty document.
    NoText,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourcePassage {
    pub format: SourceFormat,
    pub state: PassageState,
    /// More than one for a heading's anchor, which its paragraphs carry too: the section is cited.
    pub cited: Vec<Unit>,
    pub before: Vec<Unit>,
    pub after: Vec<Unit>,
    pub unit_count: usize,
    /// The numbered anchors of the headings that share the name an unresolved anchor spells.
    pub candidates: Vec<String>,
    /// Reading stopped partway, so an unresolved anchor may name a place in the rest of the file.
    pub stopped: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// The headings `anchor` may have meant. A heading whose name is its own keeps `h:<slug>` as its
/// anchor, so one found by slug for an anchor no unit has is always one of several that repeat.
/// Matched by slug and not by prefix: `h:scope-2` may be a heading named "Scope 2".
fn repeated_headings(units: &[Unit], anchor: &str) -> Vec<String> {
    let Some(wanted) = anchor.strip_prefix("h:").filter(|slug| !slug.is_empty()) else {
        return Vec::new();
    };
    units
        .iter()
        .filter(|unit| unit.kind == UnitKind::Heading && heading_slug(&unit.text) == wanted)
        .map(|unit| unit.anchor.clone())
        .collect()
}

/// What `anchor` names in `bytes`, the file named `<something>.<extension>`. An anchor the file does
/// not have gives no text: the nearest paragraph to a renamed heading is not the cited one.
pub fn read_source_passage(
    bytes: &[u8],
    extension: &str,
    anchor: &str,
) -> Result<SourcePassage, UnitsError> {
    let source = read_whole_source(bytes, extension)?;
    let mut units = source.units;
    let unit_count = units.len();
    let found = units.iter().position(|unit| unit.anchor == anchor);
    let (state, candidates) = match found {
        Some(_) => (PassageState::Resolved, Vec::new()),
        None if unit_count == 0 => (PassageState::NoText, Vec::new()),
        None => (PassageState::Unresolved, repeated_headings(&units, anchor)),
    };
    let (mut before, mut cited, mut after) = (Vec::new(), Vec::new(), Vec::new());
    if let Some(first) = found {
        cited = units.split_off(first);
        before = units.split_off(first.saturating_sub(CONTEXT_UNITS));
        let section = cited
            .iter()
            .take_while(|unit| unit.anchor == anchor)
            .count();
        after = cited.split_off(section);
        after.truncate(CONTEXT_UNITS);
    }
    Ok(SourcePassage {
        format: source.format,
        state,
        cited,
        before,
        after,
        unit_count,
        candidates,
        stopped: source.stopped,
        note: source.note,
    })
}
