//! Where the agent had a text before it moved it, however often. The file it moved it to may be the last that
//! holds somebody else's words, so an undo takes them out of it only once they stand again where they were.

use std::collections::{HashMap, HashSet};
use std::mem::take;
use std::path::Path;
use std::rc::Rc;

use confined_files::sha256_hex;
use hardened_git::each_at_once;

use super::{AT_ONCE, Becomes, PlannedFile, WhyLeft};
use crate::desk::hash_of;
use crate::files::{Stands, put, stands};
use crate::step::{Step, StepFile, StepId};

/// What a step did to one file.
struct Written {
    /// A later step has a higher number.
    step: usize,
    is_new: bool,
    moved_here: Option<MovedHere>,
}

struct MovedHere {
    text: String,
    /// The files that had it and went with the same step.
    from: Rc<Vec<String>>,
}

/// A place that a text had before, which is known by the sum of its bytes.
struct OldPlace<'a> {
    path: &'a str,
    text: &'a str,
}

/// What the picked steps wrote in each file, the newest first.
#[derive(Default)]
pub(super) struct Moves(HashMap<String, Vec<Written>>);

impl Moves {
    /// `picked` comes the oldest first, and what of it still stands in each file the newest first.
    pub(super) fn of(picked: &[&Step], of_files: &[(&str, Vec<(&Step, &StepFile)>)]) -> Self {
        let mut gone: HashMap<(StepId, &String), Vec<String>> = HashMap::new();
        for step in picked {
            for file in &step.files {
                if let Some(text) = file.text_gone() {
                    let from = gone.entry((step.id, text)).or_default();
                    from.push(file.path.clone());
                }
            }
        }
        if gone.is_empty() {
            return Self::default();
        }
        let gone: HashMap<(StepId, &String), Rc<Vec<String>>> = gone
            .into_iter()
            .map(|(text, from)| (text, Rc::new(from)))
            .collect();
        let numbers = picked.iter().enumerate();
        let numbers: HashMap<StepId, usize> = numbers.map(|(at, step)| (step.id, at)).collect();
        let moved_here = |step: &Step, file: &StepFile| {
            let text = hash_of(file.after.as_ref()).filter(|_| !file.is_empty_now())?;
            let from = gone.get(&(step.id, text))?;
            Some(MovedHere {
                text: text.clone(),
                from: Rc::clone(from),
            })
        };
        let written = |(step, file): &(&Step, &StepFile)| {
            Some(Written {
                step: *numbers.get(&step.id)?,
                is_new: file.before.is_none(),
                moved_here: moved_here(step, file),
            })
        };
        let of_files = of_files.iter().map(|(path, steps)| {
            (
                (*path).to_owned(),
                steps.iter().filter_map(written).collect(),
            )
        });
        Self(of_files.collect())
    }

    /// The last that was written in `path` before the step `until`.
    fn last_before(&self, path: &str, until: usize) -> Option<&Written> {
        let written = self.0.get(path)?;
        written
            .get(written.partition_point(|one| one.step >= until)..)?
            .first()
    }

    /// The places that what an undo takes out of `file` had before, the last one first.
    fn old_places<'a>(
        &'a self,
        file: &'a PlannedFile,
        planned: &HashMap<&str, &PlannedFile>,
    ) -> Vec<OldPlace<'a>> {
        let mut places = Vec::new();
        if file.becomes != Becomes::TakenBack || file.now == Stands::NoFile {
            return places;
        }
        let is_left = |path: &str| {
            let place = planned.get(path);
            place.is_some_and(|place| matches!(place.becomes, Becomes::Left(_)))
        };
        let (mut path, mut until) = (&*file.path, usize::MAX);
        while let Some(written) = self.last_before(path, until) {
            until = written.step;
            let moved_here = written.moved_here.as_ref().and_then(|moved| {
                // Of files with the same text one that has it back is enough.
                let back = moved.from.iter().find(|from| !is_left(from));
                let from = back.or_else(|| moved.from.first())?;
                Some(OldPlace {
                    path: from,
                    text: &moved.text,
                })
            });
            match moved_here {
                Some(place) => {
                    path = place.path;
                    places.push(place);
                }
                None if written.is_new => break,
                None => {}
            }
        }
        places
    }

    fn why_it_stays(
        &self,
        top: &Path,
        file: &PlannedFile,
        planned: &HashMap<&str, &PlannedFile>,
    ) -> Option<WhyLeft> {
        let places = self.old_places(file, planned).into_iter();
        let mut whys = places.filter_map(|OldPlace { path, text }| {
            let Some(place) = planned.get(path) else {
                // It was taken back before.
                let has_it = stands(top, path).bytes().map(sha256_hex).as_deref() == Some(text);
                return (!has_it).then(|| WhyLeft::ChangedSince { by: Vec::new() });
            };
            match &place.becomes {
                Becomes::Left(why) => Some(why.clone()),
                Becomes::TakenBack | Becomes::AsItIs => None,
            }
        });
        whys.next()
    }

    fn waits_for(
        &self,
        file: &PlannedFile,
        planned: &HashMap<&str, &PlannedFile>,
    ) -> HashSet<String> {
        let places = self.old_places(file, planned).into_iter();
        let others = places.filter(|place| place.path != file.path);
        let changes = |path: &str| {
            let place = planned.get(path);
            place.is_some_and(|place| place.becomes == Becomes::TakenBack)
        };
        let others = others.filter(|place| changes(place.path));
        others.map(|place| place.path.to_owned()).collect()
    }

    /// Leaves each file whose text cannot go back, and has every other wait for the places that it goes back to.
    pub(super) fn leave_what_cannot_go_back(&self, top: &Path, files: &mut [PlannedFile]) {
        if self.0.is_empty() {
            return;
        }
        let waits: Vec<HashSet<String>> = loop {
            let planned = files.iter().map(|file| (&*file.path, file));
            let planned: HashMap<&str, &PlannedFile> = planned.collect();
            let why = |(at, file)| Some((at, self.why_it_stays(top, file, &planned)?));
            let stay: Vec<(usize, WhyLeft)> = files.iter().enumerate().filter_map(why).collect();
            if stay.is_empty() {
                let waits = files.iter().map(|file| self.waits_for(file, &planned));
                break waits.collect();
            }
            // Another file may have its text by way of one of these, so all are asked again.
            for (at, why) in stay {
                if let Some(file) = files.get_mut(at) {
                    file.stays(why);
                }
            }
        };
        for (file, waits_for) in files.iter_mut().zip(waits) {
            file.waits_for = waits_for;
        }
    }
}

/// Puts the files, each after those that it waits for, and says which were put. Where one of those was not, it
/// stays as it is.
pub(super) fn put_in_turn(top: &Path, planned: &[&PlannedFile]) -> HashSet<String> {
    let puts = |file: &&PlannedFile| {
        let is_put = put(top, &file.path, &file.now, &file.next, &file.around).is_ok();
        is_put.then(|| file.path.clone())
    };
    // A file that goes may take its folder along, so those go once every other is there.
    let (mut left, first): (Vec<&PlannedFile>, Vec<&PlannedFile>) = planned
        .iter()
        .partition(|file| file.is_removed() || !file.waits_for.is_empty());
    let first = each_at_once(AT_ONCE, &first, puts);
    let mut is_put: HashSet<String> = first.into_iter().flatten().collect();
    while !left.is_empty() {
        let pending: HashSet<&str> = left.iter().map(|file| &*file.path).collect();
        let (mut waiting, mut ready): (Vec<&PlannedFile>, Vec<&PlannedFile>) = left
            .iter()
            .partition(|file| file.waits_for.iter().any(|one| pending.contains(&**one)));
        // They changed places, and each waits for another. So all go, or none where one was changed since.
        let is_circle = ready.is_empty();
        if is_circle {
            if waiting
                .iter()
                .any(|file| stands(top, &file.path) != file.now)
            {
                break;
            }
            ready = take(&mut waiting);
        }
        for file in &ready {
            let is_back =
                |one: &String| is_put.contains(one) || (is_circle && pending.contains(&**one));
            if file.waits_for.iter().all(is_back) {
                is_put.extend(puts(file));
            }
        }
        left = waiting;
    }
    is_put
}
