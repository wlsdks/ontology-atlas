//! How the tracked files on disk differ from the commit a task is counted from.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use atlas_contract::Count;

use crate::answer::{How, Lines, NotCounted};
use crate::filters::Filters;
use crate::git::{Git, NoAnswer, fields};

/// By the name each file has now, or had when it is gone.
pub(crate) type Differences = BTreeMap<String, Difference>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Difference {
    pub(crate) how: How,
    pub(crate) lines: Lines,
    /// What the base has; `None` for a file it does not have.
    pub(crate) base_blob: Option<String>,
    /// What the index has, as long as the file on disk looks untouched since it was staged.
    pub(crate) staged_blob: Option<String>,
}

impl Difference {
    /// Whether a file under a filter is another than the base has. What stands on the disk is the
    /// filter's work, so what the index holds tells, and a file edited and not staged is left open.
    pub(crate) fn is_known(&self, staged_in_listing: Option<&&str>) -> bool {
        let staged = self.staged_blob.as_deref();
        let staged = staged.or_else(|| staged_in_listing.copied());
        self.how != How::Edited || (staged.is_some() && staged != self.base_blob.as_deref())
    }
}

/// Each `git diff` here keeps this off: with it on, Git writes the index anew for a file that was only
/// touched, optional locks or not, and an agent's own `git add` then finds the index locked.
const WRITES_NO_INDEX: [&str; 3] = ["-c", "diff.autoRefreshIndex=false", "diff"];

const COMPARED: [&str; 8] = [
    "--raw",
    "--numstat",
    "-z",
    "--no-color",
    "--ignore-submodules=dirty",
    "-M",
    // Past this many files Git still pairs the ones moved unedited.
    "-l1000",
    "--no-abbrev",
];

/// Reads no file, so it is quick where a comparison is not, and lists a file that was only touched.
const NAMED: [&str; 6] = [
    "--raw",
    "-z",
    "--no-color",
    "--ignore-submodules=dirty",
    "--no-renames",
    "--no-abbrev",
];

/// The names alone where counting the lines takes too long.
pub(crate) fn differences(
    git: &Git,
    folder: &Path,
    base: &str,
    filters: &Filters,
) -> Result<Differences, NoAnswer> {
    let ask = |args: &[&str]| {
        let args = [&WRITES_NO_INDEX, args, &[base, "--"]].concat();
        git.printed(folder, &filters.kept_off(&args), None)
    };
    match ask(&COMPARED) {
        Err(NoAnswer::TooMuch) => Ok(parsed(&ask(&NAMED)?, Untold::IsLate)),
        printed => Ok(parsed(&printed?, Untold::IsUntouched)),
    }
}

/// How the untracked file at `path` differs from what `base` has under that name.
pub(crate) fn difference_of_untracked(
    git: &Git,
    folder: &Path,
    base: &str,
    path: &str,
    filters: &Filters,
) -> Lines {
    let before = format!("{base}:{path}");
    let compared = ["--numstat", "-z", "--no-color", &before, "--", path];
    let args = [&WRITES_NO_INDEX[..], &compared].concat();
    let printed = match git.printed(folder, &filters.kept_off(&args), None) {
        Ok(printed) => printed,
        Err(NoAnswer::TooMuch) => return not_counted(NotCounted::Late),
        Err(NoAnswer::Refused) => return not_counted(NotCounted::Unreadable),
    };
    let row = fields(&printed).next();
    row.and_then(|row| counted(&row)).unwrap_or_else(unchanged)
}

pub(crate) fn unchanged() -> Lines {
    Lines::Counted {
        added: Count::of(0),
        removed: Count::of(0),
    }
}

pub(crate) fn not_counted(why: NotCounted) -> Lines {
    Lines::NotCounted { why }
}

/// What it says that a file is among the names and not among the counts.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Untold {
    IsLate,
    /// It was written again with the text it had.
    IsUntouched,
}

/// First `:<mode> <mode> <blob> <blob> <status>` and one or two names for each file, then
/// `<added> <removed> <name>`, or no name there and two after it for a moved one.
fn parsed(printed: &[u8], untold: Untold) -> Differences {
    let mut found = Differences::new();
    let mut only_touched = BTreeSet::new();
    let mut fields = fields(printed).peekable();
    while let Some(raw) = fields.next_if(|field| field.starts_with(':')) {
        let parts: Vec<&str> = raw.trim_start_matches(':').split(' ').collect();
        let (&[mode_before, mode, base_blob, staged_blob, status], Some(name)) =
            (parts.as_slice(), fields.next())
        else {
            break;
        };
        let (how, name) = match status.chars().next() {
            Some('A') => (How::New, name),
            Some('D') => (How::Deleted, name),
            Some('R') => {
                let Some(now) = fields.next() else {
                    break;
                };
                (How::Renamed { before: name }, now)
            }
            _ => (How::Edited, name),
        };
        if how == How::Edited && mode_before == mode && untold == Untold::IsUntouched {
            only_touched.insert(name.clone());
        }
        found.entry(name).or_insert_with(|| Difference {
            how,
            lines: not_counted(NotCounted::Late),
            base_blob: named_blob(base_blob),
            staged_blob: named_blob(staged_blob),
        });
    }
    while let Some(row) = fields.next() {
        let Some(lines) = counted(&row) else {
            continue;
        };
        let name = row.splitn(3, '\t').nth(2).unwrap_or_default();
        let name = if name.is_empty() {
            fields.next();
            fields.next().unwrap_or_default()
        } else {
            name.to_string()
        };
        only_touched.remove(&name);
        if let Some(difference) = found.get_mut(&name) {
            difference.lines = lines;
        }
    }
    found.retain(|name, _| !only_touched.contains(name));
    found
}

/// Git writes zeros for a blob it does not have or has not looked at.
fn named_blob(id: &str) -> Option<String> {
    let is_named = id.bytes().any(|digit| digit != b'0');
    is_named.then(|| id.to_string())
}

fn counted(row: &str) -> Option<Lines> {
    let mut parts = row.splitn(3, '\t');
    let (added, removed, _) = (parts.next()?, parts.next()?, parts.next()?);
    Some(match (added.parse(), removed.parse()) {
        (Ok(added), Ok(removed)) => Lines::Counted {
            added: Count::of(added),
            removed: Count::of(removed),
        },
        _ => Lines::Binary,
    })
}
