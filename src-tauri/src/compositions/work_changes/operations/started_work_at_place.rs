use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use folder_answers::evidence::Belonging;
use task_changes::{AtPlace, at_place};

use super::started_work_changes::{AskedMap, LONGEST_PATH, Unread};
use super::started_work_places::folder_in;
use crate::compositions::work_changes::reads::Reads;

pub(crate) struct StartedWorkAtPlace;

#[wire(input)]
pub(crate) struct StartedWorkAtPlaceInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    map: AskedMap,
    /// The slug of the concept the next task is meant for.
    concept: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum StartedWorkAtPlaceOutput {
    Read {
        /// As `started_work_places` tells it.
        folder: String,
        now: AtPlace,
    },
    /// The map has no such concept, or it has no code in this repository.
    NoSuchPlace,
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: Unread,
    },
}

impl Operation for StartedWorkAtPlace {
    const NAME: &'static str = "started_work_at_place";
    const SUMMARY: &'static str = "Which started tasks change one place of the map now, and how many could not be read, asked before another task begins there.";
}

impl Fetch for StartedWorkAtPlace {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = StartedWorkAtPlaceInput;
    type Output = StartedWorkAtPlaceOutput;
    type Failure = Infallible;

    fn subject(input: &StartedWorkAtPlaceInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<StartedWorkAtPlace> for Reads {
    fn fetch(
        &self,
        input: StartedWorkAtPlaceInput,
        budget: &Budget,
    ) -> Result<StartedWorkAtPlaceOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        let (top, outcome) = match self.changes_of(asked, budget)? {
            Ok(read) => read,
            Err(why) => return Ok(StartedWorkAtPlaceOutput::Unread { why }),
        };
        let slug = input.concept.as_str().to_string();
        let on_the_map = |files: &[Vec<String>]| {
            (self.belongings)(&input.map, files, std::slice::from_ref(&slug))
        };
        let Some(told) = on_the_map(&[]) else {
            return Ok(StartedWorkAtPlaceOutput::MapMoved);
        };
        let code = told.code_of.get(&slug);
        let Some(folder) = code.and_then(|paths| folder_in(&top, paths)) else {
            return Ok(StartedWorkAtPlaceOutput::NoSuchPlace);
        };
        let now = at_place(&outcome.tasks, |files| {
            let whole = |name: &String| format!("{}/{name}", top.display());
            let whole: Vec<Vec<String>> = files
                .iter()
                .map(|names| names.iter().map(whole).collect())
                .collect();
            let told = on_the_map(&whole)?;
            let is_there = |(names, belongs): (&Vec<String>, &Belonging)| {
                belongs.lies_in.contains(&slug)
                    || (belongs.lies_near.contains(&slug)
                        && names
                            .iter()
                            .any(|name| Path::new(name).starts_with(&folder)))
            };
            Some(files.iter().zip(&told.files).map(is_there).collect())
        });
        let Some(now) = now else {
            return Ok(StartedWorkAtPlaceOutput::MapMoved);
        };
        Ok(StartedWorkAtPlaceOutput::Read { folder, now })
    }
}

#[cfg(all(test, unix))]
#[path = "started_work_at_place_tests.rs"]
mod tests;
