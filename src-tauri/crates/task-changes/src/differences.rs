//! How the tracked files on disk differ from the commit a task is counted from.

use std::collections::BTreeMap;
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
}

/// A file only touched is no difference, which `diff.autoRefreshIndex` decides.
const COMPARED: [&str; 11] = [
    "-c",
    "diff.autoRefreshIndex=true",
    "diff",
    "--raw",
    "--numstat",
    "-z",
    "--no-color",
    "--ignore-submodules=dirty",
    "-M",
    // Past this many files Git still pairs the ones moved unedited.
    "-l1000",
    "--abbrev=4",
];

/// Reads no file, so it is quick where a comparison is not, and lists a file that was only touched.
const NAMED: [&str; 8] = [
    "-c",
    "diff.autoRefreshIndex=false",
    "diff",
    "--raw",
    "-z",
    "--no-color",
    "--ignore-submodules=dirty",
    "--no-renames",
];

/// The names alone where counting the lines takes too long.
pub(crate) fn differences(
    git: &Git,
    folder: &Path,
    base: &str,
    filters: &Filters,
) -> Result<Differences, NoAnswer> {
    let ask = |args: &[&str]| {
        let args = [args, &[base, "--"]].concat();
        git.printed(folder, &filters.kept_off(&args), None)
    };
    let printed = match ask(&COMPARED) {
        Err(NoAnswer::TooMuch) => ask(&NAMED)?,
        answer => answer?,
    };
    Ok(parsed(&printed))
}

/// How the untracked file at `path` differs from what `base` has under that name.
pub(crate) fn difference_of_untracked(
    git: &Git,
    folder: &Path,
    base: &str,
    path: &str,
    filters: &Filters,
) -> Lines {
    let args = [
        "diff",
        "--numstat",
        "-z",
        "--no-color",
        &format!("{base}:{path}"),
        "--",
        path,
    ];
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

/// First `:<modes> <objects> <status>` and one or two names for each file, then
/// `<added> <removed> <name>`, or no name there and two after it for a moved one.
fn parsed(printed: &[u8]) -> Differences {
    let mut found = Differences::new();
    let mut fields = fields(printed).peekable();
    while let Some(raw) = fields.next_if(|field| field.starts_with(':')) {
        let status = raw.rsplit(' ').next().unwrap_or_default();
        let Some(name) = fields.next() else {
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
        let lines = not_counted(NotCounted::Late);
        found.entry(name).or_insert(Difference { how, lines });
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
        if let Some(difference) = found.get_mut(&name) {
            difference.lines = lines;
        }
    }
    found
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
