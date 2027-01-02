//! Harness › Experiments' own pass over `docs/experiments`: one bounded listing, separate from the
//! scan's, so a folder of any size fails nothing but this tab. Each kept name is opened through
//! the same checks as every harness read, never following a link; nothing is written.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use agent_file_scan::experiments::{
    Candidate, CandidateText, EXPERIMENTS_FOLDER, ExperimentRecords, ExperimentText,
    RECORD_MAX_BYTES, RECORDS_READ_MAX, TOO_LARGE_HEAD_BYTES, is_candidate_name, project_records,
    record_text,
};

use super::read::{read_up_to, text_of};
use super::{CodeFolder, NameOf, NotListed, Want, is_missing, relative_text, resolve_inside};

/// Past this many entries the folder is not listed at all; it only ends this tab's reading.
const LISTING_ENTRIES_MAX: usize = 1_000_000;

/// What the folder's listing tells of its candidates.
struct Listed {
    /// The newest [`RECORDS_READ_MAX`] names, greatest first.
    newest: Vec<String>,
    /// How many more there are.
    more: usize,
    in_the_cloud: usize,
}

/// The candidates of `docs/experiments` by name.
/// `None` when there is no `docs/experiments` folder of the repository's own (a link to one
/// elsewhere is not one). O(entries · log RECORDS_READ_MAX) time, O(RECORDS_READ_MAX) memory.
fn newest_names(folder: &CodeFolder) -> Result<Option<Listed>, String> {
    let place = match resolve_inside(folder, EXPERIMENTS_FOLDER, &Want::List) {
        Ok((place, _)) => place,
        Err(code) if code == "harness-path-missing" || code == "harness-path-link" => {
            return Ok(None);
        }
        Err(code) => return Err(code),
    };
    if relative_text(place.relative()).as_deref() != Some(EXPERIMENTS_FOLDER) || !place.is_folder()
    {
        return Ok(None);
    }
    let mut newest: BinaryHeap<Reverse<String>> = BinaryHeap::with_capacity(RECORDS_READ_MAX + 1);
    let mut candidates = 0usize;
    let mut in_the_cloud = 0usize;
    let mut seen = 0usize;
    let listed = place.each_name(|name, what| {
        if seen >= LISTING_ENTRIES_MAX {
            return Err("harness-listing-too-large".into());
        }
        seen += 1;
        // A link is never a file here: the listing tells it as itself.
        let Some(name) = name.filter(|name| is_candidate_name(name)) else {
            return Ok(());
        };
        match what {
            NameOf::File => {}
            NameOf::InTheCloud => {
                in_the_cloud += 1;
                return Ok(());
            }
            _ => return Ok(()),
        }
        candidates += 1;
        newest.push(Reverse(name.to_string()));
        if newest.len() > RECORDS_READ_MAX {
            newest.pop();
        }
        Ok(())
    });
    match listed {
        Ok(()) => {}
        Err(NotListed::Failed(error)) if is_missing(&error) => return Ok(None),
        Err(ended) => return Err(ended.code(EXPERIMENTS_FOLDER)),
    }
    let mut names: Vec<String> = newest.into_iter().map(|Reverse(name)| name).collect();
    names.sort_by(|a, b| b.cmp(a));
    let more = candidates - names.len();
    Ok(Some(Listed {
        newest: names,
        more,
        in_the_cloud,
    }))
}

/// What a reading gets of one candidate; `None` for a file it may not or cannot read, which sends
/// nothing, not even its name. A file that changes under the read is read once more; changed
/// again, it is silent too, because no text says it is a record and its name must not leave.
fn read_candidate(folder: &CodeFolder, name: &str) -> Option<CandidateText> {
    match read_candidate_once(folder, name) {
        Err(Changed) => read_candidate_once(folder, name).ok().flatten(),
        Ok(read) => read,
    }
}

/// The file turned into a link, or went, between resolving it and reading it.
struct Changed;

fn read_candidate_once(folder: &CodeFolder, name: &str) -> Result<Option<CandidateText>, Changed> {
    let path = format!("{EXPERIMENTS_FOLDER}/{name}");
    let place = match resolve_inside(folder, &path, &Want::Read) {
        Ok((place, _)) => place,
        Err(code) if code == "harness-path-changed" => return Err(Changed),
        Err(_) => return Ok(None),
    };
    if relative_text(place.relative()).as_deref() != Some(path.as_str()) {
        return Ok(None);
    }
    let head = u64::try_from(TOO_LARGE_HEAD_BYTES).unwrap_or(u64::MAX);
    match read_up_to(&place, RECORD_MAX_BYTES, head) {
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
pub fn read_experiment_records(folder: &CodeFolder) -> Result<ExperimentRecords, String> {
    let Some(listed) = newest_names(folder)? else {
        return Ok(ExperimentRecords::default());
    };
    // Lazy: each file is read as the projection reaches it and dropped once parsed.
    let candidates = listed.newest.into_iter().filter_map(|name| {
        let text = read_candidate(folder, &name)?;
        Some(Candidate { name, text })
    });
    Ok(ExperimentRecords {
        in_the_cloud: listed.in_the_cloud,
        ..project_records(candidates, listed.more)
    })
}

/// The text of the one record the person selected. A name that is no candidate, a file that does
/// not declare itself or does not read as a record is refused, so no other file's text leaves.
pub fn read_experiment_text(folder: &CodeFolder, file: &str) -> Result<ExperimentText, String> {
    if !is_candidate_name(file) {
        return Err("harness-path-invalid".into());
    }
    let path = format!("{EXPERIMENTS_FOLDER}/{file}");
    let (place, _) = resolve_inside(folder, &path, &Want::Read)?;
    if relative_text(place.relative()).as_deref() != Some(path.as_str()) {
        return Err("harness-path-not-allowed".into());
    }
    let read = read_up_to(&place, RECORD_MAX_BYTES, 0)?;
    if read.over {
        return Err("harness-file-too-large".into());
    }
    let text = text_of(read.bytes)?;
    record_text(file, text, read.len).ok_or_else(|| "harness-experiment-not-a-record".to_string())
}
