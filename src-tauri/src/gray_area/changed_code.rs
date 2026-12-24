//! The code that changed after its document: which concepts it holds for, the commit behind it, and
//! the lines themselves. Dates and lines are Git's; whether the document is wrong is not said.

use atlas_contract::wire;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::Path;

use super::documents::ReadDocument;
use super::scope::excerpt_source_path;
use super::string;
use crate::git::evidence::{PathLastChange, code_paths_last_change, git_paths_last_change};
use crate::git::recheck::{RecheckDiffRequest, causes::git_recheck_causes, git_recheck_diffs};
use crate::git::{find_repo_root, lone_local_git_read, says_no_repository};
use crate::rfc3339::Timestamp;

#[cfg(test)]
mod tests;

/// Lines of one file's diff kept for the screen and for a request to an agent.
const DIFF_LINES: usize = 240;

/// Changed lines of one place in a file, under the line that opens what they stand in.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GrayAreaChangedPart {
    within: Option<String>,
    lines: Vec<GrayAreaChangedLine>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GrayAreaChangedLine {
    is_added: bool,
    text: String,
}

/// What a person may see of one change.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ChangeRead {
    Lines {
        parts: Vec<GrayAreaChangedPart>,
        /// More lines changed than are shown.
        is_cut: bool,
    },
    /// Git has read the change and it has no line to show.
    NoLines,
    /// The lines, or the file they came from, may hold a secret, or that could not be told: no other
    /// text of the file is then shown or sent either.
    Withheld,
}

/// The code of one row of [`read_drift`], and when its document was written.
#[derive(Clone, Copy)]
pub(super) struct ChangedSince<'a> {
    pub path: &'a str,
    pub document_commit: Option<&'a str>,
    pub document_changed_at: &'a str,
}

struct Dated {
    at: String,
    commit: Option<String>,
}

/// Whether the dates of the documents and of the code could be compared. Without this an empty list
/// of changes would read as "nothing changed".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum DatesRead {
    Compared,
    /// The code folder is no Git repository, so nothing says when its code changed.
    CodeWithoutHistory,
    /// The documents are in no Git repository.
    DocumentsWithoutHistory,
    /// Git, or Atlas for it, could not read one of the two histories.
    Unread,
}

pub(super) struct Drift {
    pub rows: Vec<Value>,
    pub dates: DatesRead,
    /// Concepts that name code where Git has no date for the document or for the code.
    pub undated: usize,
}

/// One row for each concept whose code moved after its document and that no person has said still
/// holds since. O(documents) after one walk of each history.
pub(super) fn read_drift(vault: &str, source: &Path, documents: &[ReadDocument]) -> Drift {
    let without = |dates| Drift {
        rows: Vec::new(),
        dates,
        undated: 0,
    };
    let files = paths_of(documents, |row| Some(document_file(row)));
    let written = match git_paths_last_change(vault, &[], &files) {
        Ok(read) => dates(read),
        Err(error) if says_no_repository(&error) => {
            return without(DatesRead::DocumentsWithoutHistory);
        }
        Err(_) => return without(DatesRead::Unread),
    };
    let code = paths_of(documents, |row| {
        let path = string(row, "path");
        (!path.is_empty()).then(|| path.to_string())
    });
    let moved = match code_paths_last_change(&source.to_string_lossy(), &code) {
        Ok(read) => dates(read),
        Err(error) if says_no_repository(&error) => return without(DatesRead::CodeWithoutHistory),
        Err(_) => return without(DatesRead::Unread),
    };
    let undated = documents
        .iter()
        .map(|document| (&document.row, string(&document.row, "path")))
        .filter(|(row, path)| {
            !path.is_empty()
                && (!written.contains_key(&document_file(row)) || !moved.contains_key(*path))
        })
        .count();
    let mut rows: Vec<Value> = documents
        .iter()
        .filter_map(|document| {
            let path = string(&document.row, "path");
            let before = written.get(&document_file(&document.row))?;
            let after = moved.get(path)?;
            let changed_at = Timestamp::parse(&after.at)?;
            (changed_at > Timestamp::parse(&before.at)? && !document.holds_since(&after.at)).then(
                || {
                    json!({
                        "slug":string(&document.row,"slug"),"path":path,
                        "documentChangedAt":before.at,"documentCommit":before.commit,
                        "sourceChangedAt":after.at,"sourceCommit":after.commit,
                    })
                },
            )
        })
        .collect();
    name_commits(vault, &mut rows);
    Drift {
        rows,
        dates: DatesRead::Compared,
        undated,
    }
}

fn document_file(row: &Value) -> String {
    format!("{}.md", string(row, "slug"))
}

fn paths_of(documents: &[ReadDocument], path: impl Fn(&Value) -> Option<String>) -> Vec<String> {
    documents
        .iter()
        .filter_map(|read| path(&read.row))
        .collect()
}

fn dates(read: Vec<PathLastChange>) -> HashMap<String, Dated> {
    read.into_iter()
        .filter_map(|row| {
            let commit = row.last_commit;
            row.last_changed_at
                .map(|at| (row.path, Dated { at, commit }))
        })
        .collect()
}

/// Adds the subject of each change's commit, in one read. The lines are [`read_change`]'s, since
/// Git's reader looks for secrets in everything between the two commits, for each one.
fn name_commits(vault: &str, rows: &mut [Value]) {
    let commits = rows
        .iter()
        .map(|row| string(row, "sourceCommit").to_string())
        .collect();
    let causes = git_recheck_causes(vault.to_string(), commits)
        .ok()
        .and_then(|causes| serde_json::to_value(causes).ok())
        .unwrap_or_default();
    let subjects: HashMap<&str, &str> = causes
        .as_array()
        .into_iter()
        .flatten()
        .map(|cause| (string(cause, "commit"), string(cause, "subject")))
        .collect();
    for row in rows {
        let subject = subjects.get(string(row, "sourceCommit")).copied();
        if let Value::Object(row) = row {
            row.insert("subject".into(), json!(subject));
        }
    }
}

/// The lines of one row of [`read_drift`] that changed since its document.
pub(super) fn read_change(vault: &str, source: &Path, since: ChangedSince<'_>) -> ChangeRead {
    let Some((diff, is_cut)) = shown_diff(vault, source, since) else {
        return ChangeRead::Withheld;
    };
    let show = format!("HEAD:{}", since.path);
    let now = lone_local_git_read(source, &["show", &show]).unwrap_or_default();
    let parts = changed_parts(&diff, &now);
    if parts.is_empty() {
        return ChangeRead::NoLines;
    }
    ChangeRead::Lines { parts, is_cut }
}

/// The diff Git's reader lets a person see, and whether it is cut.
fn shown_diff(vault: &str, source: &Path, since: ChangedSince<'_>) -> Option<(String, bool)> {
    let path = since.path;
    excerpt_source_path(Path::new(path)).then_some(())?;
    let around = find_repo_root(Path::new(vault)).ok().flatten();
    let connected = (around.as_deref() != Some(source)).then_some(source);
    let commit = match connected {
        None => since.document_commit.unwrap_or_default().to_string(),
        Some(_) => code_at(source, since.document_changed_at)?,
    };
    let request: RecheckDiffRequest =
        serde_json::from_value(json!({"commit":commit,"path":path,"source":connected})).ok()?;
    let read = git_recheck_diffs(vault.to_string(), vec![request], DIFF_LINES).ok()?;
    let read = serde_json::to_value(read).ok()?;
    let read = read.get(0)?;
    let cut = read.get("cut").and_then(Value::as_bool);
    Some((
        read.get("diff")?.as_str()?.to_string(),
        cut.unwrap_or_default(),
    ))
}

/// The last commit of the branch the code is on no later than `at`: what a document kept in another
/// repository was written beside. A commit of another branch, merged later, was not there yet.
fn code_at(source: &Path, at: &str) -> Option<String> {
    let before = format!("--before={at}");
    let found = lone_local_git_read(
        source,
        &["rev-list", "-1", "--first-parent", &before, "HEAD"],
    )
    .ok()?;
    let commit = found.trim();
    (!commit.is_empty()).then(|| commit.to_string())
}

/// The changed lines of a diff in order, a new part wherever they stop standing in the same thing.
fn changed_parts(diff: &str, now: &str) -> Vec<GrayAreaChangedPart> {
    let file: Vec<&str> = now.lines().collect();
    let mut parts: Vec<GrayAreaChangedPart> = Vec::new();
    let mut hunk: Option<Hunk<'_>> = None;
    for line in diff.lines() {
        if let Some(opened) = Hunk::of(line) {
            hunk = Some(opened);
            continue;
        }
        let Some(hunk) = hunk.as_mut() else { continue };
        let Some(sign) = line.chars().next() else {
            continue;
        };
        let text = line.get(1..).unwrap_or_default();
        if sign == ' ' {
            hunk.shown.push(text);
            hunk.next += 1;
            continue;
        }
        if !matches!(sign, '+' | '-') {
            continue;
        }
        let changed = GrayAreaChangedLine {
            is_added: sign == '+',
            text: text.to_string(),
        };
        // A line that is new itself already stands there, above what it opens.
        let is_new = |opener: &String| {
            let lines = parts.last().filter(|_| hunk.begun).map(|part| &part.lines);
            lines.is_some_and(|lines| {
                lines
                    .iter()
                    .any(|line| line.is_added && line.text == *opener)
            })
        };
        let within = hunk.within(&file, text).filter(|opener| !is_new(opener));
        if changed.is_added {
            hunk.shown.push(text);
            hunk.next += 1;
        }
        match parts.last_mut() {
            Some(part) if hunk.begun && part.within == within => part.lines.push(changed),
            _ => parts.push(GrayAreaChangedPart {
                within,
                lines: vec![changed],
            }),
        }
        hunk.begun = true;
    }
    parts
}

struct Hunk<'a> {
    /// The line Git names after the place, cut to its own length.
    heading: &'a str,
    /// The next line of the new file, counted from 0.
    next: usize,
    shown: Vec<&'a str>,
    begun: bool,
}

impl<'a> Hunk<'a> {
    fn of(line: &'a str) -> Option<Self> {
        let (place, heading) = line.strip_prefix("@@ ")?.split_once(" @@")?;
        let start = place.split_once('+')?.1.split(',').next()?;
        Some(Self {
            heading: heading.trim(),
            next: start.parse::<usize>().ok()?.saturating_sub(1),
            shown: Vec::new(),
            begun: false,
        })
    }

    /// The unindented line that opens what the next line stands in. Only a line the diff itself
    /// printed is given, since Git's reader has looked at those for secrets.
    fn within(&self, file: &[&str], changed: &str) -> Option<String> {
        if !changed.starts_with([' ', '\t']) {
            return None;
        }
        let opens = file
            .get(..self.next.min(file.len()))?
            .iter()
            .rev()
            .find(|line| {
                !line.trim().is_empty() && !line.starts_with([' ', '\t', ')', '#', '/', '*'])
            })?;
        if opens.starts_with(['}', ']']) {
            return None;
        }
        if self.shown.contains(opens) {
            return Some(opens.trim_end().to_string());
        }
        (!self.heading.is_empty() && opens.starts_with(self.heading))
            .then(|| self.heading.to_string())
    }
}
