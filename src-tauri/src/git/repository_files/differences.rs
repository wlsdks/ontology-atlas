//! How far each file on disk is from the last commit, in lines, as `git diff --numstat` counts them.

use std::collections::HashMap;
use std::path::Path;

use super::attributes::Attributes;
use super::kept_counts::Moment;
use super::listing::{ChangedFile, How, Known, Mode};
use super::{AS_SPELLED, LONGEST_COMMAND_LINE, printed, side_by_side};
use crate::git::held_files::readable;

/// What stands between the last commit and the disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Difference {
    Lines {
        added: usize,
        removed: usize,
    },
    /// Git compares no lines of it.
    Binary,
}

/// Files named in a run rather than looked for among all of them.
const FEW: usize = 100;

/// A file only touched is no difference. What stands in another repository is not asked.
const COUNT: [&str; 9] = [
    AS_SPELLED[0],
    AS_SPELLED[1],
    "-c",
    "diff.autoRefreshIndex=true",
    "diff",
    "--numstat",
    "-z",
    "--ignore-submodules=all",
    "--no-color",
];

/// By name, how `files` differ from the commit `head`. A file with no entry does not. The names of
/// `unread` pass through a filter that does not run here, and one of them would fail the whole run.
pub(super) fn differences(
    repo_root: &Path,
    head: &str,
    files: &[ChangedFile],
    unread: &[String],
    attributes: &HashMap<String, Attributes>,
) -> Result<HashMap<String, Difference>, String> {
    let asked: Vec<&ChangedFile> = files
        .iter()
        .filter(|file| is_compared(file) && unread.binary_search(&file.path).is_err())
        .collect();
    if asked.is_empty() {
        return Ok(HashMap::new());
    }
    let moment = Moment::before_counting(repo_root, attributes)?;
    let mut by_name = HashMap::new();
    let mut uncounted = Vec::new();
    for (file, count) in asked.iter().zip(moment.known(&asked)?) {
        match count {
            Some(count) => by_name.extend(count.map(|it| (file.path.clone(), it))),
            None => uncounted.push(*file),
        }
    }
    if !uncounted.is_empty() {
        let counted = count(repo_root, head, &uncounted, unread.is_empty())?;
        moment.keep(&uncounted, &counted)?;
        by_name.extend(counted);
    }
    Ok(by_name)
}

/// Counts `asked` now. With `is_all_read`, no file of the repository has to stay out of the run.
fn count(
    repo_root: &Path,
    head: &str,
    asked: &[&ChangedFile],
    is_all_read: bool,
) -> Result<HashMap<String, Difference>, String> {
    // One run over the whole repository is the shortest way to many files, unless one of them must
    // stay out of it.
    let paths: Vec<Vec<&str>> = if is_all_read && asked.len() > FEW {
        vec![Vec::new()]
    } else {
        command_lines(asked)
    };
    let runs = side_by_side(&paths, |paths| {
        let args = [&COUNT[..], &["-M", head, "--"], paths].concat();
        printed(repo_root, &args, b"")
    })?;
    let mut found = HashMap::new();
    for run in runs {
        found.extend(counted(&run?));
    }
    // `status` pairs renames by the index and this run by the disk, so an edit after `git mv` can
    // pair other files here. Those are asked again, each by the names it is listed under.
    let is_paired_otherwise = |file: &ChangedFile| {
        let named = |name: &str| {
            let mut pairs = found.keys().filter(|(old, _)| old.is_some());
            pairs.any(|(old, new)| old.as_deref() == Some(name) || new == name)
        };
        named(file.committed_path()) || named(&file.path)
    };
    let (listed, others): (Vec<&ChangedFile>, Vec<_>) = asked
        .iter()
        .copied()
        .partition(|file| found.contains_key(&(file.old_path.clone(), file.path.clone())));
    let mut by_name = HashMap::new();
    for file in listed {
        let names = (file.old_path.clone(), file.path.clone());
        by_name.extend(found.get(&names).map(|it| (file.path.clone(), *it)));
    }
    let others: Vec<&ChangedFile> = others
        .into_iter()
        .filter(|file| file.how == How::Renamed || is_paired_otherwise(file))
        .collect();
    let one_by_one = side_by_side(&others, |file| {
        if file.disk_mode == Mode::Nothing {
            return one_difference(repo_root, head, &file.path);
        }
        one_difference(repo_root, &file.committed_text(head), &file.path)
    })?;
    for (file, difference) in others.iter().zip(one_by_one) {
        by_name.extend(difference?.map(|it| (file.path.clone(), it)));
    }
    Ok(by_name)
}

/// How the file on disk differs from `old`, a commit or an object; `None` when it does not.
pub(in super::super) fn one_difference(
    repo_root: &Path,
    old: &str,
    path: &str,
) -> Result<Option<Difference>, String> {
    let args = [&COUNT[..], &[old, "--", path]].concat();
    let answer = counted(&printed(repo_root, &args, b"")?);
    // A name that is a folder now matches what the folder holds, too.
    let of_file = answer.into_iter().find(|((_, name), _)| name == path);
    Ok(of_file.map(|(_, difference)| difference))
}

fn is_compared(file: &ChangedFile) -> bool {
    file.known == Known::Tracked && file.old_mode != Mode::Nothing && !file.is_repository()
}

/// The names of `files` in as few command lines as hold them, a renamed file's two never parted.
fn command_lines<'a>(files: &[&'a ChangedFile]) -> Vec<Vec<&'a str>> {
    let mut lines: Vec<Vec<&str>> = Vec::new();
    let mut length = LONGEST_COMMAND_LINE;
    for file in files {
        let names = || file.old_path.iter().chain([&file.path]);
        let more: usize = names().map(|name| name.len() + 3).sum();
        if length + more > LONGEST_COMMAND_LINE {
            lines.push(Vec::new());
            length = 0;
        }
        length += more;
        if let Some(line) = lines.last_mut() {
            line.extend(names().map(String::as_str));
        }
    }
    lines
}

/// `added removed name`, or an empty name and then the old and the new one, by those two names.
fn counted(numstat: &[u8]) -> HashMap<(Option<String>, String), Difference> {
    let mut fields = numstat.split(|byte| *byte == 0).map(readable);
    let mut found = HashMap::new();
    while let Some(field) = fields.next() {
        let mut parts = field.splitn(3, '\t');
        let (Some(added), Some(removed), Some(name)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let names = if name.is_empty() {
            (fields.next(), fields.next().unwrap_or_default())
        } else {
            (None, name.to_string())
        };
        let difference = match (added.parse(), removed.parse()) {
            (Ok(added), Ok(removed)) => Difference::Lines { added, removed },
            _ => Difference::Binary,
        };
        found.insert(names, difference);
    }
    found
}
