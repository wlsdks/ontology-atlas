use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use standing_reasons::reasons_saying;

use crate::compositions::wiki::reads::{MovesOf, Reads};
use crate::compositions::wiki::row::{LONGEST_PATH, MOST_CONCEPTS, RecentChange, WikiUnread};
use crate::compositions::wiki::told::Told;
use crate::compositions::work_changes::operations::AskedMap;

pub(crate) struct WikiFind;

/// Commits with the words that are looked through, those of them whose code is read, and those told.
const COMMITS: usize = 200;
const REASONS: usize = 60;
const TOLD: usize = 20;
const LONGEST_WORDS: usize = 200;

#[wire(input)]
pub(crate) struct WikiFindInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// Without one, or without a concept, a part is a folder of code.
    map: Option<AskedMap>,
    /// The concepts that are parts, by their slugs.
    concepts: List<Text<LONGEST_PATH>, MOST_CONCEPTS>,
    words: Text<LONGEST_WORDS>,
    moved_files: MovedFiles,
}

/// How a file that moved is looked for. The first look at the moves of a whole history takes seconds.
#[wire(input)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum MovedFiles {
    /// By the moves that are known, so the answer comes at once and says whether there may be more.
    AsKnown,
    /// By all of them, which the answer waits for.
    All,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) enum WikiFindOutput {
    /// The newest first, and after them those that only a moved file leads to.
    Read {
        found: Vec<RecentChange>,
        /// Not all files that moved are known yet: with `MovedFiles::All` there may be more.
        may_miss_moved: bool,
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: WikiUnread,
    },
}

impl Operation for WikiFind {
    const NAME: &'static str = "wiki_find";
    const SUMMARY: &'static str = "The newest commits whose title or reason has the words and whose lines still stand, each at its part.";
}

impl Fetch for WikiFind {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = WikiFindInput;
    type Output = WikiFindOutput;
    type Failure = Infallible;

    fn subject(input: &WikiFindInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WikiFind> for Reads {
    fn fetch(
        &self,
        input: WikiFindInput,
        budget: &Budget,
    ) -> Result<WikiFindOutput, Halt<Infallible>> {
        let words = input.words.as_str().trim();
        if words.is_empty() {
            return Ok(WikiFindOutput::Read {
                found: Vec::new(),
                may_miss_moved: false,
            });
        }
        let concepts = input.concepts.as_slice().iter();
        let concepts: Vec<String> = concepts.map(|slug| slug.as_str().to_string()).collect();
        let map = input.map.as_ref().filter(|_| !concepts.is_empty());
        let moves = match input.moved_files {
            MovedFiles::AsKnown => MovesOf::HistoryAsRead,
            MovedFiles::All => MovesOf::AllHistory,
        };
        let read = self.with_repository(input.repository_path.as_str(), budget, |asked| {
            let mut reasons = reasons_saying(&asked.at, words, COMMITS)?;
            reasons.truncate(REASONS);
            let at_parts = self.told_at_parts(asked, map, &concepts, &reasons, moves)?;
            Ok(match at_parts {
                Some(at_parts) => WikiFindOutput::Read {
                    found: first_of(at_parts.told),
                    may_miss_moved: at_parts.may_miss_moved,
                },
                None => WikiFindOutput::MapMoved,
            })
        })?;
        Ok(read.unwrap_or_else(|why| WikiFindOutput::Unread { why }))
    }
}

/// The newest, [`TOLD`] of them beside those that only a moved file leads to: what is found by it takes the seat of
/// no other, and stands after them, so that a list on the screen grows at its end.
fn first_of(told: Vec<Told>) -> Vec<RecentChange> {
    let mut seats = TOLD;
    let (by_moves, by_name): (Vec<_>, Vec<_>) = told
        .into_iter()
        .take_while(|one| {
            let has_seat = seats > 0;
            seats = seats.saturating_sub(usize::from(!one.is_by_moves_alone));
            has_seat
        })
        .partition(|one| one.is_by_moves_alone);
    let in_order = by_name.into_iter().chain(by_moves);
    in_order.map(|one| one.change).collect()
}
