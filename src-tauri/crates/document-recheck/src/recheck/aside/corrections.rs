//! What the side branch says of a document in other words than the default branch, brought to the text
//! the default branch has of it now.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use act_door::Turn;
use hardened_git::CommitId;

use super::{Answer, AsideBranch, Stored, as_one_name, succeeded};
use crate::recheck::{EVIDENCE_CHECKED_KEY, with_line_endings_of, without_marks};
use crate::runner::{hardened_repository, run_git_write_with_input};

/// A document whose words wait on the side branch.
pub(super) struct Correction {
    /// From the top, as Git has it at `HEAD`.
    pub(super) path: String,
    pub(super) at_head: Stored,
    pub(super) text: Corrected,
    pub(super) answer: Answer,
    /// Whether the commit that answered it names it as it is at `HEAD`.
    pub(super) is_named: bool,
}

pub(super) enum Corrected {
    /// As the side branch holds it, under this id.
    AsItIs(String),
    /// With what the default branch changed since.
    Merged(String),
}

/// The names of a document and its texts, as blobs.
struct Sides<'a> {
    path: &'a str,
    is_moved: bool,
    at_head: Stored,
    answered_on: &'a str,
    aside: &'a str,
    answer: &'a Answer,
}

impl AsideBranch {
    /// Where the default branch changed the same words, its own stand and there is no correction.
    pub(super) fn corrections(
        &self,
        turn: &Turn,
        top: &Path,
        head: &str,
    ) -> Result<Vec<Correction>, String> {
        let mut seen = HashSet::new();
        let newest: Vec<_> = self
            .named()
            .filter(|named| seen.insert(as_one_name(&named.path)))
            .filter_map(|named| Some((named, self.differing.get(&*as_one_name(&named.path))?)))
            .filter(|(_, differs)| differs.at_tip.is_there())
            .collect();
        let is_gone = newest
            .iter()
            .any(|(_, differs)| !differs.at_head.is_there());
        let moved = if is_gone {
            moved_between(top, &self.made_over, head)?
        } else {
            HashMap::new()
        };
        let sides: Vec<Sides<'_>> = newest
            .iter()
            .filter_map(|(named, differs)| {
                let (path, at_head) = if differs.at_head.is_there() {
                    (&differs.path, &differs.at_head)
                } else {
                    let (path, stored) = moved.get(&differs.path)?;
                    (path, stored)
                };
                Some(Sides {
                    path,
                    is_moved: *path != differs.path,
                    at_head: at_head.clone(),
                    answered_on: &named.answered_on,
                    aside: &differs.at_tip.id,
                    answer: &named.answer,
                })
            })
            .collect();
        let texts = texts_of(top, &sides)?;
        let mut corrections = Vec::new();
        for side in sides {
            let text = |id: &str| texts.get(id).map(String::as_str);
            let (Some(before), Some(aside)) = (text(side.answered_on), text(side.aside)) else {
                continue;
            };
            if without_marks(before) == without_marks(aside) {
                continue;
            }
            let corrected = if side.at_head.id == side.answered_on {
                Some(Corrected::AsItIs(side.aside.to_string()))
            } else if let Some(now) = text(&side.at_head.id) {
                carried_over(turn, top, now, before, aside)?.map(Corrected::Merged)
            } else {
                None
            };
            if let Some(corrected) = corrected {
                corrections.push(Correction {
                    is_named: !side.is_moved && matches!(corrected, Corrected::AsItIs(_)),
                    path: side.path.to_string(),
                    at_head: side.at_head,
                    text: corrected,
                    answer: side.answer.clone(),
                });
            }
        }
        Ok(corrections)
    }
}

/// By their name at `from`, the files that have another one at `to`.
fn moved_between(
    top: &Path,
    from: &str,
    to: &str,
) -> Result<HashMap<String, (String, Stored)>, String> {
    let args = [
        "diff-tree",
        "-r",
        "-z",
        "--raw",
        "--no-abbrev",
        "-M",
        "--diff-filter=R",
        from,
        to,
    ];
    let raw = succeeded(top, &args)?;
    let mut fields = raw.split('\0');
    let mut moved = HashMap::new();
    // `:<mode> <mode> <id> <id> R<score>`, the old name, the new name.
    while let (Some(facts), Some(from), Some(to)) = (fields.next(), fields.next(), fields.next()) {
        let facts: Vec<&str> = facts.trim_start_matches(':').split(' ').collect();
        if let [_, mode, _, id, _] = facts.as_slice() {
            let stored = Stored {
                mode: (*mode).to_string(),
                id: (*id).to_string(),
            };
            moved.insert(from.to_string(), (to.to_string(), stored));
        }
    }
    Ok(moved)
}

/// By blob, the texts of all of them in one run of Git; one that is no text is left out.
fn texts_of(top: &Path, sides: &[Sides<'_>]) -> Result<HashMap<String, String>, String> {
    let named = sides
        .iter()
        .flat_map(|side| [side.at_head.id.as_str(), side.answered_on, side.aside]);
    let asked: HashSet<&str> = named.collect();
    let asked: Vec<CommitId> = asked.into_iter().filter_map(CommitId::new).collect();
    let read = hardened_repository(top)
        .blobs_by_id(&asked)
        .map_err(|error| error.to_string())?;
    let texts = asked.iter().zip(read).filter_map(|(id, text)| {
        let text = String::from_utf8(text?).ok()?;
        Some((id.as_str().to_string(), text))
    });
    Ok(texts.collect())
}

/// `now` with the words `aside` has in place of those of `before`, and with its mark. `None` where
/// `now` has them already, or other ones of its own in their place.
fn carried_over(
    turn: &Turn,
    top: &Path,
    now: &str,
    before: &str,
    aside: &str,
) -> Result<Option<String>, String> {
    let [ours, base, theirs] = [now, before, aside].map(without_marks);
    let text = match with_lines_replaced(&ours, &base, &theirs) {
        Some(text) => Some(text),
        None => merged(turn, top, [&ours, &base, &theirs])?,
    };
    let text = text.filter(|text| *text != ours);
    Ok(text.map(|text| with_line_endings_of(&with_mark_of(aside, &text), now)))
}

/// Git takes a change beside a changed line for a conflict. A line that stands in `ours` once, as it
/// did in `base`, can be told apart from its neighbours.
fn with_lines_replaced(ours: &str, base: &str, theirs: &str) -> Option<String> {
    let mut lines: Vec<&str> = ours.split('\n').collect();
    if base.split('\n').count() != theirs.split('\n').count() {
        return None;
    }
    let replaced = base.split('\n').zip(theirs.split('\n'));
    for (old, new) in replaced.filter(|(old, new)| old != new) {
        let mut places = lines.iter_mut().filter(|line| **line == old);
        let (place, None) = (places.next()?, places.next()) else {
            return None;
        };
        *place = new;
    }
    Some(lines.join("\n"))
}

/// `text`, which has no mark, with the lines `marked` says its check in.
fn with_mark_of(marked: &str, text: &str) -> String {
    let marked = marked.replace("\r\n", "\n");
    let frontmatter = marked.split("\n---\n").next().unwrap_or_default();
    let marks = frontmatter
        .lines()
        .filter(|line| line.starts_with(EVIDENCE_CHECKED_KEY));
    let marks: String = marks.map(|line| format!("\n{line}")).collect();
    text.replacen("\n---\n", &format!("{marks}\n---\n"), 1)
}

/// The text on the default branch, the one both come from and the one aside, in this order, as one;
/// `None` where both changed the same lines.
fn merged(turn: &Turn, top: &Path, texts: [&str; 3]) -> Result<Option<String>, String> {
    let folder = tempfile::Builder::new()
        .prefix("atlas-recheck-")
        .tempdir()
        .map_err(|error| error.to_string())?;
    let mut args = vec!["merge-file".to_string(), "-p".to_string()];
    for (name, text) in ["here", "before", "aside"].into_iter().zip(texts) {
        let file = folder.path().join(name);
        fs::write(&file, text).map_err(|error| error.to_string())?;
        args.push(file.to_string_lossy().into_owned());
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let out = run_git_write_with_input(turn, top, &args, b"")?;
    Ok(out.success().then(|| out.stdout_text()))
}
