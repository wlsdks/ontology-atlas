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
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) enum WikiFindOutput {
    /// The newest first.
    Read {
        found: Vec<RecentChange>,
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
            return Ok(WikiFindOutput::Read { found: Vec::new() });
        }
        let concepts = input.concepts.as_slice().iter();
        let concepts: Vec<String> = concepts.map(|slug| slug.as_str().to_string()).collect();
        let map = input.map.as_ref().filter(|_| !concepts.is_empty());
        let read = self.with_repository(input.repository_path.as_str(), budget, |asked| {
            let mut reasons = reasons_saying(&asked.at, words, COMMITS)?;
            reasons.truncate(REASONS);
            let told = self.told_at_parts(asked, map, &concepts, &reasons, MovesOf::AllHistory)?;
            Ok(match told {
                Some(told) => WikiFindOutput::Read {
                    found: first_of(told).map(|one| one.change).collect(),
                },
                None => WikiFindOutput::MapMoved,
            })
        })?;
        Ok(read.unwrap_or_else(|why| WikiFindOutput::Unread { why }))
    }
}

/// The newest, [`TOLD`] of them beside those that only a moved file leads to: what is found by it takes the seat of
/// no other.
fn first_of(told: Vec<Told>) -> impl Iterator<Item = Told> {
    let mut seats = TOLD;
    told.into_iter().take_while(move |one| {
        let has_seat = seats > 0;
        seats = seats.saturating_sub(usize::from(!one.is_by_moves_alone));
        has_seat
    })
}
