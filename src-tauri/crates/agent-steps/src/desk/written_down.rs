//! What of a step has a way back, and what is only named, as an undo could take out what somebody else wrote.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

use confined_files::Durable;

use super::{Folder, LeftFirst, Whose, hash_of, locked, only_takes_out, whose};
use crate::files::changed_at;
use crate::looks::{Changed, Look};
use crate::step::{OfRequest, Step, StepFile};
use crate::step_log::StepLog;
use crate::waits::{MayBeOf, Waits};

/// What is written down of a step now, and what of it waits for the end of a call.
pub(super) type StepSoFar = (Step, Vec<(StepFile, MayBeOf)>);

pub(super) fn writes_down(
    folder: &mut Folder,
    look: Option<&Look>,
    changed: Option<&Changed>,
    mut steps: Vec<StepSoFar>,
) {
    let log = Arc::clone(&folder.log);
    let mut log = locked(&log);
    let found = look.into_iter().flat_map(Look::copied);
    let claimed: BTreeSet<&str> = claims(&steps).map(|(_, file)| &*file.path).collect();
    let of_others = found.filter(|(path, _)| !claimed.contains(path));
    folder.left_first.is_left_by_others(of_others);
    let left_now = LeftNow::of(&folder.left_first, &steps);
    let mut wait = Vec::new();
    for (step, waiting) in &mut steps {
        let by = whose(step.of());
        let files = std::mem::take(&mut step.files);
        let mut moved = Moved::default();
        moved.0.extend(files.iter().filter_map(StepFile::text_gone));
        for file in files.iter().cloned() {
            let is_copied = || left_now.has_from_others(by.as_ref(), &file);
            if is_of_others(folder, &log, step.of(), &file, is_copied, &mut moved) {
                step.untold.is_unsure_of(&file);
                step.untold.keeps_what_stood_before(&file);
            } else {
                step.files.push(file);
            }
        }
        let waiting = std::mem::take(waiting);
        // Both ends of a move wait for the same calls.
        let mut moved: BTreeMap<&MayBeOf, Moved<'_>> = BTreeMap::new();
        for (file, may_be_of) in &waiting {
            let moved = moved.entry(may_be_of).or_default();
            moved.0.extend(file.text_gone());
        }
        for (file, may_be_of) in &waiting {
            let moved = moved.entry(may_be_of).or_default();
            let is_copied = || left_now.has_from_others(by.as_ref(), file);
            if is_of_others(folder, &log, step.of(), file, is_copied, moved) {
                continue;
            }
            let news = folder.left_first.news_of(file);
            let changed_at = changed_at(&folder.top, &file.path);
            let (file, may_be_of) = (file.clone(), may_be_of.clone());
            wait.push(Waits::new(step.id, file, may_be_of, changed_at, news));
        }
    }
    let steps: Vec<Step> = steps.into_iter().map(|(step, _)| step).collect();
    folder.left_first.remembers(look, changed, &steps);
    folder.waiting.extend(wait);
    for step in steps {
        if log.add(step.clone(), Durable::No).is_err() {
            // The agent goes on, and until Atlas is closed the page names what it wrote.
            log.steps.push(step.without_a_way_back());
        }
    }
}

fn claims(steps: &[StepSoFar]) -> impl Iterator<Item = (&Step, &StepFile)> {
    steps.iter().flat_map(|(step, waiting)| {
        let waiting = waiting.iter().map(|(file, _)| file);
        let files = step.files.iter().chain(waiting);
        files.map(move |file| (step, file))
    })
}

/// The texts that files were left with since the last look, each with the files that have it.
struct LeftNow(HashMap<String, Vec<LeftIn>>);

struct LeftIn {
    path: String,
    /// The agent that wrote all of it. `None` where words of somebody else may be in it.
    wrote_all: Option<Whose>,
}

impl LeftNow {
    fn of(left_first: &LeftFirst, steps: &[StepSoFar]) -> Self {
        let mut texts: HashMap<String, Vec<LeftIn>> = HashMap::new();
        for (step, file) in claims(steps) {
            let Some(hash) = hash_of(file.after.as_ref()) else {
                continue;
            };
            let by = whose(step.of());
            let wrote_all = by.filter(|by| left_first.is_all_of(by, file.before.as_ref()));
            let path = file.path.clone();
            let left_in = LeftIn { path, wrote_all };
            texts.entry(hash.clone()).or_default().push(left_in);
        }
        Self(texts)
    }

    /// Whether another file got the same text, with words in it that are not of `by`.
    fn has_from_others(&self, by: Option<&Whose>, file: &StepFile) -> bool {
        let left_in = hash_of(file.after.as_ref()).and_then(|hash| self.0.get(hash));
        left_in.into_iter().flatten().any(|other| {
            other.path != file.path && (other.wrote_all.is_none() || other.wrote_all.as_ref() != by)
        })
    }
}

/// The texts of files that went. Each may have gone to one other place, and an undo brings it back from there.
#[derive(Default)]
struct Moved<'a>(Vec<&'a String>);

impl Moved<'_> {
    fn is_from_here(&mut self, file: &StepFile) -> bool {
        let text = hash_of(file.after.as_ref());
        let from = self.0.iter().position(|gone| Some(*gone) == text);
        from.map(|from| self.0.swap_remove(from)).is_some()
    }
}

/// Whether an undo of the change could take out what somebody else wrote.
fn is_of_others(
    folder: &Folder,
    log: &StepLog,
    of: Option<&OfRequest>,
    file: &StepFile,
    is_copied_just_now: impl FnOnce() -> bool,
    moved: &mut Moved<'_>,
) -> bool {
    let left_first = &folder.left_first;
    let is_copy = || is_copied_just_now() || left_first.is_a_copy_of_others(&log.steps, of, file);
    let is_theirs = left_first.is_brought_back(&log.steps, of, file)
        || (!file.is_empty_now() && is_copy() && !moved.is_from_here(file));
    is_theirs && !only_takes_out(log, file)
}
