use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use hardened_git::RepoPath;
use standing_reasons::{Change, MOST_SHAPES, Part, Purpose, Standing};

use crate::compositions::wiki::reads::{Asked, Reads};
use crate::compositions::wiki::row::{LONGEST_PATH, WikiChange, WikiUnread, count};
use crate::compositions::work_changes::operations::AskedMap;

pub(crate) struct WikiPart;

/// Changes that open the page.
const REASONS_SHOWN: usize = 5;
const REPAIRS_SHOWN: usize = 3;
/// Changes told beside them, and the lines drawn of each: together they are one gray picture.
const REST_TOLD: usize = 200;
const REST_SHAPES: usize = 60;

#[wire(input)]
pub(crate) struct WikiPartInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    part: PartNamed,
}

#[wire(input)]
pub(crate) enum PartNamed {
    /// With the code of all it contains.
    Concept {
        slug: Text<LONGEST_PATH>,
        map: AskedMap,
    },
    /// The files that lie in the folder itself; `.` is the top.
    Folder { path: Text<LONGEST_PATH> },
}

#[wire(output)]
pub(crate) enum WikiPartOutput {
    Read {
        /// Lines of code that were read; none where the part has no code in this repository.
        lines: Count,
        /// Files of code that were not read: too many, too long, or refused by Git.
        files_unread: Count,
        /// Why it is this way: the change with the most lines first. Without a reason in words anywhere, the
        /// changes with a title alone.
        reasons: Vec<WikiChange>,
        /// What went wrong here, in the same order.
        repairs: Vec<WikiChange>,
        /// Every other change, up to a limit.
        rest: Vec<WikiChange>,
        rest_count: Count,
        /// Lines are older than the history that was cloned, so nothing says who wrote them.
        is_cut: bool,
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: WikiUnread,
    },
}

impl Operation for WikiPart {
    const NAME: &'static str = "wiki_part";
    const SUMMARY: &'static str =
        "Why one part of the code is as it is: the commits whose lines still stand in it.";
}

impl Fetch for WikiPart {
    const DEADLINE: Duration = Duration::from_secs(60);
    type Input = WikiPartInput;
    type Output = WikiPartOutput;
    type Failure = Infallible;

    fn subject(input: &WikiPartInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WikiPart> for Reads {
    fn fetch(
        &self,
        input: WikiPartInput,
        budget: &Budget,
    ) -> Result<WikiPartOutput, Halt<Infallible>> {
        let read = self.with_repository(input.repository_path.as_str(), budget, |asked| {
            let Some(part) = self.part_of(asked, &input.part) else {
                return Ok(WikiPartOutput::MapMoved);
            };
            let standing = self.standing(asked, part)?;
            Ok(told(&standing))
        })?;
        Ok(read.unwrap_or_else(|why| WikiPartOutput::Unread { why }))
    }
}

impl Reads {
    /// `None` when the map is not held as the page knows it.
    fn part_of(&self, asked: &Asked, named: &PartNamed) -> Option<Part> {
        match named {
            PartNamed::Folder { path } => Some(
                RepoPath::new(path.as_str())
                    .map_or_else(|| Part::Below(Vec::new()), Part::Folder),
            ),
            PartNamed::Concept { slug, map } => {
                let slug = slug.as_str().to_string();
                let mut told = (self.needs.belongings)(map, &[], std::slice::from_ref(&slug))?;
                let code = told.code_of.remove(&slug).unwrap_or_default();
                let places = code.iter().filter_map(|whole| asked.place_of(whole));
                Some(Part::Below(places.collect()))
            }
        }
    }
}

fn told(standing: &Standing) -> WikiPartOutput {
    let gives_none = !standing.changes.iter().any(|one| one.said.gives_a_reason());
    let is_reason = |one: &Change| {
        gives_none || (one.said.gives_a_reason() && one.said.purpose == Purpose::Change)
    };
    let is_repair = |one: &Change| {
        !gives_none && one.said.gives_a_reason() && one.said.purpose == Purpose::Repair
    };
    let (mut reasons, mut repairs, mut rest) = (Vec::new(), Vec::new(), Vec::new());
    for change in &standing.changes {
        if reasons.len() < REASONS_SHOWN && is_reason(change) {
            reasons.push(WikiChange::of(change, MOST_SHAPES));
        } else if repairs.len() < REPAIRS_SHOWN && is_repair(change) {
            repairs.push(WikiChange::of(change, MOST_SHAPES));
        } else if rest.len() < REST_TOLD {
            rest.push(WikiChange::of(change, REST_SHAPES));
        }
    }
    let shown = reasons.len() + repairs.len();
    WikiPartOutput::Read {
        lines: Count::of(standing.lines),
        files_unread: count(standing.files_unread),
        reasons,
        repairs,
        rest,
        rest_count: count(standing.changes.len() - shown),
        is_cut: standing.is_cut,
    }
}
