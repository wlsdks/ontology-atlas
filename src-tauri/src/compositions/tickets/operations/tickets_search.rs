use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsUnread};

pub(crate) struct TicketsSearch;

const LONGEST_SEARCH: usize = 200;

#[wire(input)]
pub(crate) struct TicketsSearchInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// Every word of it stands in a found ticket: in its number, words, branch or places.
    text: Text<LONGEST_SEARCH>,
    /// How many rows the page has already.
    skip: u32,
}

#[wire(output)]
pub(crate) enum TicketsSearchOutput {
    Read {
        /// The highest number first, at most 50. None of them says `outside` or `sharesWith`.
        rows: Vec<RowRead>,
        has_more: bool,
        /// Old tickets are still being read, so there may be more. Asked again it goes on.
        is_still_reading: bool,
    },
    Unread {
        why: TicketsUnread,
    },
}

impl Operation for TicketsSearch {
    const NAME: &'static str = "tickets_search";
    const SUMMARY: &'static str =
        "The tickets of a repository that hold the words asked for, finished ones included.";
}

impl Fetch for TicketsSearch {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TicketsSearchInput;
    type Output = TicketsSearchOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsSearchInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsSearch> for Reads {
    fn fetch(
        &self,
        _: TicketsSearchInput,
        _: &Budget,
    ) -> Result<TicketsSearchOutput, Halt<Infallible>> {
        Ok(TicketsSearchOutput::Unread {
            why: TicketsUnread::NoRepository,
        })
    }
}
