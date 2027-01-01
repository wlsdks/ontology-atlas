//! What calls may have written that are open still. A program tells of a call that a rule or a hook stopped as
//! of one that runs, and never says that it is over. So a change is of a call only once that was heard to end.
//! Until then the step names the file and has no way back for it, also where Atlas ends in between.

use std::collections::BTreeMap;

use confined_files::Durable;

use crate::desk::{CallKey, Folder, Whose, hash_of};
use crate::step::{OfRequest, Step, StepFile, StepId};
use crate::step_log::StepLog;

/// The calls that may have written a file, and whether each named it.
pub(crate) type MayBeOf = BTreeMap<CallKey, bool>;

/// A change of a step that is written down as unsure.
pub(crate) struct Waits {
    step: StepId,
    file: StepFile,
    by: MayBeOf,
    /// When it was written last, in milliseconds since 1970, where the disk says so.
    changed_at: Option<i64>,
    /// Whether nobody was seen to leave the file so before.
    is_first: bool,
    /// One that may have written it was never heard to end.
    is_anybodys: bool,
}

/// What became of a call that a change waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Heard {
    /// It ran until then, in milliseconds since 1970.
    ItEndedAt(i64),
    Nothing,
    ItNeverRan,
}

impl Waits {
    pub(crate) fn new(
        step: StepId,
        file: StepFile,
        by: MayBeOf,
        changed_at: Option<i64>,
        is_first: bool,
    ) -> Self {
        Self {
            step,
            file,
            by,
            changed_at,
            is_first,
            is_anybodys: false,
        }
    }

    pub(crate) fn path(&self) -> &str {
        &self.file.path
    }

    pub(crate) fn hashes(&self) -> impl Iterator<Item = &String> {
        let sides = [&self.file.before, &self.file.after];
        sides.into_iter().filter_map(|copy| hash_of(copy.as_ref()))
    }

    fn is_written_by(&self, names_it: bool, until: i64) -> bool {
        names_it || self.changed_at.is_none_or(|at| at <= until)
    }
}

/// What a step says of a file from now on.
enum Now {
    Written(Waits),
    /// None of the calls ran, so the person or another program wrote it.
    NotOurs(Waits),
}

impl Folder {
    /// Settles what waited for `call`.
    pub(crate) fn hears_of(&mut self, call: &CallKey, heard: Heard, log: &mut StepLog) {
        let mut settled: BTreeMap<StepId, Vec<Now>> = BTreeMap::new();
        let mut waiting = Vec::new();
        for mut one in std::mem::take(&mut self.waiting) {
            let Some(names_it) = one.by.remove(call) else {
                waiting.push(one);
                continue;
            };
            let is_ours =
                matches!(heard, Heard::ItEndedAt(until) if one.is_written_by(names_it, until));
            one.is_anybodys |= !is_ours && heard != Heard::ItNeverRan;
            if is_ours {
                settled.entry(one.step).or_default().push(Now::Written(one));
            } else if !one.by.is_empty() {
                waiting.push(one);
            } else if !one.is_anybodys {
                settled.entry(one.step).or_default().push(Now::NotOurs(one));
            }
        }
        self.waiting = waiting;
        for (id, files) in settled {
            // It may be past its days.
            let Some(step) = log.steps.iter().find(|step| step.id == id) else {
                continue;
            };
            let step = self.settles(step.clone(), files);
            // Where it cannot be written down the files stay unsure.
            let _ = log.add(step, Durable::No);
        }
    }

    fn settles(&mut self, mut step: Step, files: Vec<Now>) -> Step {
        let by: Option<Whose> = step.of().map(OfRequest::whose);
        for now in files {
            let (one, is_ours) = match now {
                Now::Written(one) => (one, true),
                Now::NotOurs(one) => (one, false),
            };
            step.untold.is_sure_of(&one.file.path);
            if !is_ours {
                continue;
            }
            if let (true, Some(hash)) = (one.is_first, hash_of(one.file.after.as_ref())) {
                let state = (one.file.path.clone(), hash.clone());
                self.first_left_by.insert(state, by.clone());
            }
            step.files.push(one.file);
        }
        step
    }
}
