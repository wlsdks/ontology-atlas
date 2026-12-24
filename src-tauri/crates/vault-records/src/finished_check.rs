//! `map-check-result.json`: the last finished map check, the one the next check's "new" is measured
//! from. Until S19 of `docs/architecture/migration.md` the page writes it
//! (`src/entities/library-round/model/map-check-result.ts`). It arrives with a folder as any other
//! file does, so anything unexpected in it makes the whole file damaged.

use std::io::{self, Read};

use atlas_contract::{Count, Moment, wire};
use confined_files::{FormatStanding, number_standing, reads_as_newer};
use serde_json::Value;

use crate::fields::{Fields, Word};
use crate::ledger::RunId;

pub const FINISHED_CHECK: &str = "map-check-result.json";
/// Twice what Atlas writes; a longer file is not one of its own.
const FILE_MAX_BYTES: usize = 4_000_000;
const FINDINGS_MAX: usize = 5_000;
/// As many as the check names.
const LEFT_OUT_MAX: usize = 5_000;
/// The `v` this build writes.
const FORMAT: u32 = 1;

/// The last finished map check of one vault.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FinishedCheckRead {
    /// No check has finished here; a file whose first write was cut short holds nothing either.
    Absent,
    Finished {
        check: FinishedCheck,
    },
    /// A newer Atlas wrote it, and no check of this one replaces it.
    Newer,
    Damaged,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "the yes or no facts of the file, each told under its own name"
)]
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinishedCheck {
    /// The run's id, the one its ledger line carries.
    pub id: RunId,
    pub ended_at: Moment,
    pub branch: Option<String>,
    /// The branch the check before this one ran on, when it was another one.
    pub other_branch: Option<String>,
    /// `compared + notDated`.
    pub concepts: Count,
    pub compared: Count,
    pub not_dated: Count,
    /// Slugs of concepts that were not compared; fewer than `notDated` when they are not all named.
    pub left_out: Vec<String>,
    /// Some folders were not read, so their concepts are in none of the counts.
    pub partly_listed: bool,
    pub has_code: bool,
    pub total_findings: Count,
    /// More was found than is kept, so nothing is marked new.
    pub too_many: bool,
    /// No check had finished before this one, so nothing is marked new. A file from before the field
    /// says no.
    pub is_first: bool,
    /// False when which findings are new cannot be told, so nothing is marked new.
    pub new_known: bool,
    pub findings: Vec<KeptFinding>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptFinding {
    /// The concept's slug.
    pub concept_id: ConceptId,
    pub rule: FindingRule,
    /// The file the finding is about; empty for `description-behind`.
    pub path: String,
    /// When the file changed; none when Git did not say.
    pub changed_at: Option<Moment>,
    /// Only for `description-behind`.
    pub days_behind: Option<u32>,
    pub is_new: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConceptId(String);

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FindingRule {
    CodeChanged,
    CitedFileGone,
    NamesGoneFile,
    DescriptionBehind,
}

impl Word for FindingRule {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("codeChanged", Self::CodeChanged),
        ("citedFileGone", Self::CitedFileGone),
        ("namesGoneFile", Self::NamesGoneFile),
        ("descriptionBehind", Self::DescriptionBehind),
    ];
}

impl FinishedCheckRead {
    /// Reads a whole file, holding at most [`FILE_MAX_BYTES`] of it.
    pub fn read(mut from: impl Read) -> io::Result<Self> {
        let mut text = Vec::new();
        from.by_ref()
            .take(FILE_MAX_BYTES as u64 + 1)
            .read_to_end(&mut text)?;
        if text.len() <= FILE_MAX_BYTES {
            if text.trim_ascii().is_empty() {
                return Ok(Self::Absent);
            }
            if let Some(check) = parse(&text) {
                return Ok(Self::Finished { check });
            }
        }
        Ok(
            if reads_as_newer(text.as_slice().chain(from), "v", FORMAT)? {
                Self::Newer
            } else {
                Self::Damaged
            },
        )
    }
}

fn parse(text: &[u8]) -> Option<FinishedCheck> {
    let mut file = Fields::read(text)?;
    if number_standing(file.get("v"), FORMAT) != FormatStanding::Own {
        return None;
    }
    let (too_many, new_known) = (yes_or_no(&file, "tooMany")?, yes_or_no(&file, "newKnown")?);
    let not_dated = file.whole_number("notDated")?;
    let total_findings = file.whole_number("totalFindings")?;
    let left_out = match file.get("leftOut") {
        Some(_) => whole_list(&mut file, "leftOut", LEFT_OUT_MAX, named)?,
        None => Vec::new(),
    };
    let findings = whole_list(&mut file, "findings", FINDINGS_MAX, finding)?;
    let listed = findings.len() as u64;
    let marks_new = findings.iter().any(|finding| finding.is_new);
    let is_whole = left_out.len() as u64 <= not_dated
        && listed <= total_findings
        && (too_many || listed == total_findings)
        && (!marks_new || (new_known && !too_many));
    if !is_whole {
        return None;
    }
    (is_text_or_null(&file, "branch") && is_text_or_null(&file, "otherBranch")).then_some(())?;
    Some(FinishedCheck {
        id: RunId::of(file.text("id")?),
        ended_at: file.moment("endedAt")?,
        branch: file.text("branch"),
        other_branch: file.text("otherBranch"),
        concepts: Count::of(file.whole_number("concepts")?),
        compared: Count::of(file.whole_number("compared")?),
        not_dated: Count::of(not_dated),
        left_out,
        partly_listed: yes_or_no(&file, "partlyListed")?,
        has_code: yes_or_no(&file, "hasCode")?,
        total_findings: Count::of(total_findings),
        too_many,
        is_first: file.is_true("isFirst"),
        new_known,
        findings,
    })
}

fn finding(value: Value) -> Option<KeptFinding> {
    let mut item = Fields::of(value)?;
    Some(KeptFinding {
        rule: item.word("rule")?,
        concept_id: ConceptId(item.text("conceptId").filter(|id| !id.is_empty())?),
        path: item.text("path")?,
        changed_at: match item.get("date")? {
            Value::Null => None,
            _ => Some(item.moment("date")?),
        },
        days_behind: match item.get("daysBehind")? {
            Value::Null => None,
            _ => Some(u32::try_from(item.whole_number("daysBehind")?).ok()?),
        },
        is_new: yes_or_no(&item, "isNew")?,
    })
}

fn named(value: Value) -> Option<String> {
    match value {
        Value::String(id) if !id.is_empty() => Some(id),
        _ => None,
    }
}

/// A list of at most `most` items of which `read` reads every one.
fn whole_list<Item>(
    file: &mut Fields,
    name: &str,
    most: usize,
    read: impl FnMut(Value) -> Option<Item>,
) -> Option<Vec<Item>> {
    let listed = file.get(name)?.as_array()?.len();
    (listed <= most).then_some(())?;
    let items = file.list(name, read);
    (items.len() == listed).then_some(items)
}

fn yes_or_no(file: &Fields, name: &str) -> Option<bool> {
    file.get(name)?.as_bool()
}

fn is_text_or_null(file: &Fields, name: &str) -> bool {
    matches!(file.get(name), Some(Value::Null | Value::String(_)))
}

#[cfg(test)]
#[path = "finished_check_tests.rs"]
mod tests;
