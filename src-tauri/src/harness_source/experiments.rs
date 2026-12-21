//! Harness › Experiments' own pass over `docs/experiments`: one bounded listing, separate from the
//! scan's, so a folder of any size fails nothing but this tab. Each kept name is opened through
//! the same checks as every harness read, never following a link; nothing is written.

use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::fs;
use std::path::Path;

use agent_file_scan::experiments::{
    Candidate, CandidateText, EXPERIMENTS_FOLDER, ExperimentRecords, ExperimentText,
    RECORD_MAX_BYTES, RECORDS_READ_MAX, TOO_LARGE_HEAD_BYTES, is_candidate_name, project_records,
    record_text,
};

use super::read::{read_up_to, text_of};
use super::{Want, is_missing, relative_text, resolve_inside};

/// Past this many entries the folder is not listed at all; it only ends this tab's reading.
const LISTING_ENTRIES_MAX: usize = 1_000_000;

/// The newest [`RECORDS_READ_MAX`] candidate names, greatest first, and how many more there are.
/// `None` when there is no `docs/experiments` folder of the repository's own (a link to one
/// elsewhere is not one). O(entries · log RECORDS_READ_MAX) time, O(RECORDS_READ_MAX) memory.
fn newest_names(root: &Path) -> Result<Option<(Vec<String>, usize)>, String> {
    let folder = match resolve_inside(root, EXPERIMENTS_FOLDER, &Want::List) {
        Ok(folder) => folder,
        Err(code) if code == "harness-path-missing" => return Ok(None),
        Err(code) => return Err(code),
    };
    if relative_text(&folder.relative).as_deref() != Some(EXPERIMENTS_FOLDER)
        || !folder.canonical.is_dir()
    {
        return Ok(None);
    }
    let failed =
        |error: std::io::Error| format!("harness-read-failed: {EXPERIMENTS_FOLDER}: {error}");
    let reader = match fs::read_dir(&folder.canonical) {
        Ok(reader) => reader,
        Err(error) if is_missing(&error) => return Ok(None),
        Err(error) => return Err(failed(error)),
    };
    let mut newest: BinaryHeap<Reverse<String>> = BinaryHeap::with_capacity(RECORDS_READ_MAX + 1);
    let mut candidates = 0usize;
    for (seen, entry) in reader.enumerate() {
        if seen >= LISTING_ENTRIES_MAX {
            return Err("harness-listing-too-large".into());
        }
        let entry = entry.map_err(failed)?;
        // A link is never a file here: `file_type` does not follow it.
        if !entry.file_type().is_ok_and(|kind| kind.is_file()) {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if !is_candidate_name(&name) {
            continue;
        }
        candidates += 1;
        newest.push(Reverse(name));
        if newest.len() > RECORDS_READ_MAX {
            newest.pop();
        }
    }
    let mut names: Vec<String> = newest.into_iter().map(|Reverse(name)| name).collect();
    names.sort_by(|a, b| b.cmp(a));
    let more = candidates - names.len();
    Ok(Some((names, more)))
}

/// What a reading gets of one candidate; `None` for a file it may not or cannot read, which sends
/// nothing, not even its name. A file that changes under the read is read once more; changed
/// again, it is silent too, because no text says it is a record and its name must not leave.
fn read_candidate(root: &Path, name: &str) -> Option<CandidateText> {
    match read_candidate_once(root, name) {
        Err(Changed) => read_candidate_once(root, name).ok().flatten(),
        Ok(read) => read,
    }
}

/// The file turned into a link, or went, between resolving it and reading it.
struct Changed;

fn read_candidate_once(root: &Path, name: &str) -> Result<Option<CandidateText>, Changed> {
    let path = format!("{EXPERIMENTS_FOLDER}/{name}");
    let Ok(target) = resolve_inside(root, &path, &Want::Read) else {
        return Ok(None);
    };
    if relative_text(&target.relative).as_deref() != Some(path.as_str()) {
        return Ok(None);
    }
    let head = u64::try_from(TOO_LARGE_HEAD_BYTES).unwrap_or(u64::MAX);
    match read_up_to(root, &target.relative, RECORD_MAX_BYTES, head) {
        Ok(read) if read.over => Ok(Some(CandidateText::TooLarge {
            head: String::from_utf8_lossy(&read.bytes).into_owned(),
        })),
        Ok(read) => Ok(text_of(read.bytes).ok().map(CandidateText::Text)),
        Err(code) if code == "harness-path-changed" => Err(Changed),
        Err(_) => Ok(None),
    }
}

/// Every declared record in the repository's `docs/experiments`, newest first; an empty answer
/// when there is no such folder. An error is this tab's alone: the scan never waits on it.
pub(crate) fn read_experiment_records(root: &Path) -> Result<ExperimentRecords, String> {
    let Some((names, more_not_read)) = newest_names(root)? else {
        return Ok(ExperimentRecords::default());
    };
    // Lazy: each file is read as the projection reaches it and dropped once parsed.
    let candidates = names.into_iter().filter_map(|name| {
        let text = read_candidate(root, &name)?;
        Some(Candidate { name, text })
    });
    Ok(project_records(candidates, more_not_read))
}

/// The text of the one record the person selected. A name that is no candidate, a file that does
/// not declare itself or does not read as a record is refused, so no other file's text leaves.
pub(crate) fn read_experiment_text(root: &Path, file: &str) -> Result<ExperimentText, String> {
    if !is_candidate_name(file) {
        return Err("harness-path-invalid".into());
    }
    let path = format!("{EXPERIMENTS_FOLDER}/{file}");
    let target = resolve_inside(root, &path, &Want::Read)?;
    if relative_text(&target.relative).as_deref() != Some(path.as_str()) {
        return Err("harness-path-not-allowed".into());
    }
    let read = read_up_to(root, &target.relative, RECORD_MAX_BYTES, 0)?;
    if read.over {
        return Err("harness-file-too-large".into());
    }
    let text = text_of(read.bytes)?;
    record_text(file, text, read.len).ok_or_else(|| "harness-experiment-not-a-record".to_string())
}
