use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use started_work::Refusal;

use super::started_work_changes::{AskedMap, LONGEST_PATH, Unread};
use crate::compositions::work_changes::reads::Reads;

pub(crate) struct StartedWorkPlaces;

const MOST_CONCEPTS: usize = 4000;

#[wire(input)]
pub(crate) struct StartedWorkPlacesInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    map: AskedMap,
    /// The slugs of the concepts a task may be meant for.
    concepts: List<Text<LONGEST_PATH>, MOST_CONCEPTS>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum StartedWorkPlacesOutput {
    Read {
        /// Those with code in this repository, in the order asked. None where the map is about another one.
        places: Vec<PlaceToStart>,
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: Unread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlaceToStart {
    pub(crate) slug: String,
    /// From the top of the repository, `.` for that top: around the first file of the concept, where most
    /// of its code lies.
    pub(crate) folder: String,
}

impl Operation for StartedWorkPlaces {
    const NAME: &'static str = "started_work_places";
    const SUMMARY: &'static str =
        "Which concepts of the map have code in a repository, each with the folder it stands in.";
}

impl Fetch for StartedWorkPlaces {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = StartedWorkPlacesInput;
    type Output = StartedWorkPlacesOutput;
    type Failure = Infallible;

    fn subject(input: &StartedWorkPlacesInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<StartedWorkPlaces> for Reads {
    fn fetch(
        &self,
        input: StartedWorkPlacesInput,
        _: &Budget,
    ) -> Result<StartedWorkPlacesOutput, Halt<Infallible>> {
        let asked = Path::new(input.repository_path.as_str());
        let top = match self.work.task_folders(asked) {
            Ok(repository) => repository.top,
            Err(why) => return Ok(unread(why)),
        };
        let concepts = input.concepts.as_slice().iter();
        let concepts: Vec<String> = concepts.map(|slug| slug.as_str().to_string()).collect();
        let Some(mut told) = (self.belongings)(&input.map, &[], &concepts) else {
            return Ok(StartedWorkPlacesOutput::MapMoved);
        };
        let places = concepts.into_iter().filter_map(|slug| {
            let folder = folder_in(&top, &told.code_of.remove(&slug)?)?;
            Some(PlaceToStart { slug, folder })
        });
        Ok(StartedWorkPlacesOutput::Read {
            places: places.collect(),
        })
    }
}

fn unread(why: Refusal) -> StartedWorkPlacesOutput {
    StartedWorkPlacesOutput::Unread { why: why.into() }
}

/// Where the code at `paths` stands below `top`; `None` where none of it is there.
pub(super) fn folder_in(top: &Path, paths: &[PathBuf]) -> Option<String> {
    let top = confined_files::real_path(top).unwrap_or_else(|_| top.to_path_buf());
    let folders = paths.iter().filter_map(|whole| {
        let mut below = confined_files::segments_below(&top, whole)?;
        if !std::fs::symlink_metadata(whole).ok()?.is_dir() {
            below.pop();
        }
        Some(below)
    });
    folder_of(&folders.collect::<Vec<_>>())
}

/// The deepest folder around the first that has more than half of all below it; the first itself where that
/// would be a folder of the top, as `src` is, which says nothing of a place.
fn folder_of(folders: &[Vec<String>]) -> Option<String> {
    let first = folders.first()?;
    let has_most = |around: &&[String]| {
        let below = folders.iter().filter(|folder| folder.starts_with(around));
        below.count() * 2 > folders.len()
    };
    let mut around = (2..=first.len())
        .rev()
        .filter_map(|names| first.get(..names));
    let folder = around.find(has_most).unwrap_or(first);
    Some(if folder.is_empty() {
        ".".to_string()
    } else {
        folder.join("/")
    })
}

#[cfg(test)]
mod tests {
    use super::folder_of;

    fn folder(paths: &[&str]) -> Option<String> {
        let parts = |path: &&str| path.split('/').map(str::to_string).collect();
        folder_of(&paths.iter().map(parts).collect::<Vec<_>>())
    }

    #[test]
    fn a_place_stands_where_most_of_its_code_lies_around_its_first_file() {
        let download = [
            "src/views/download/ui/files",
            "src/views/download/ui/opening",
            "src/views/download/model",
            "scripts/release",
        ];
        assert_eq!(folder(&download).as_deref(), Some("src/views/download"));
        let apart = ["src/till", "docs/till", "scripts"];
        assert_eq!(folder(&apart).as_deref(), Some("src/till"));
        let wide = ["src/till", "src/door", "src/card"];
        assert_eq!(folder(&wide).as_deref(), Some("src/till"));
        assert_eq!(folder_of(&[Vec::new()]).as_deref(), Some("."));
        assert_eq!(folder(&[]), None);
    }
}
