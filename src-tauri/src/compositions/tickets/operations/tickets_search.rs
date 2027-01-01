use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use work_tickets::{Scope, Ticket, TicketNumber};

use crate::compositions::tickets::about_a_part::Places;
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::reads::{Reads, now_ms};
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsUnread};
use crate::compositions::tickets::rows::{is_listed, row_of, told};
use crate::compositions::wiki::operations::PartNamed;
use crate::compositions::work_changes::operations::AskedMap;

pub(crate) struct TicketsSearch;

const LONGEST_SEARCH: usize = 200;
const MOST_ROWS: usize = 50;
/// How long the tickets may take that are not in memory.
const READS_OLDER: Duration = Duration::from_secs(6);

#[wire(input)]
pub(crate) struct TicketsSearchInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// Every word of it stands in a found ticket: in its number, words, branch or places.
    text: Text<LONGEST_SEARCH>,
    /// How many rows the page has already.
    skip: u32,
    /// The open folder that says what a concept is called now; without one it is as the ticket wrote it.
    map: Option<AskedMap>,
    /// Only the tickets about this part of the code: whose scope names the concept, or a path that is, lies in or
    /// holds a path of its code. A folder at the top of the repository counts only where it is or lies in that code.
    part: Option<PartNamed>,
    /// Only these; without it every ticket.
    among: Option<SearchedAmong>,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SearchedAmong {
    /// Those that `tickets_list` has in no row and counts as `older`.
    Older,
}

#[wire(output)]
pub(crate) enum TicketsSearchOutput {
    Read {
        /// The highest number first, at most 50. None of them says `outside` or `sharesWith`.
        rows: Vec<RowRead>,
        has_more: bool,
        /// Not every old ticket was read in time, so there may be more.
        is_still_reading: bool,
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: TicketsUnread,
    },
}

impl Operation for TicketsSearch {
    const NAME: &'static str = "tickets_search";
    const SUMMARY: &'static str = "The tickets of a repository that hold the words asked for or are about a part of the code, finished ones included.";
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
        input: TicketsSearchInput,
        budget: &Budget,
    ) -> Result<TicketsSearchOutput, Halt<Infallible>> {
        let words = input.text.as_str().split_whitespace();
        let words: Vec<String> = words.map(str::to_lowercase).collect();
        let now_ms = now_ms();
        let is_older_only = input.among == Some(SearchedAmong::Older);
        let mut found = Found {
            rows: Vec::new(),
            skip: usize::try_from(input.skip).unwrap_or(usize::MAX),
            has_more: false,
        };
        let until = budget.share(READS_OLDER);
        let folder = input.repository_path.as_str();
        let told = self.with_present(folder, budget, |asked, present, talks| {
            let held: HashMap<_, _> = present.read.iter().map(|(at, read)| (*at, read)).collect();
            let mut names = None;
            let part = match &input.part {
                Some(of) => match self.part_of(of, &present.tops(&asked.store)) {
                    Some(part) => Some(part),
                    None => return TicketsSearchOutput::MapMoved,
                },
                None => None,
            };
            let mut is_still_reading = false;
            for number in &present.numbers {
                if found.has_more {
                    break;
                }
                if until.left().is_err() {
                    is_still_reading = true;
                    break;
                }
                if let Some(part) = &part {
                    let is_about = if let Some(read) = held.get(number) {
                        read.ticket().is_some_and(|it| part.has(&Places::of(it)))
                    } else {
                        let kept = asked.repository.places_of(&asked.store, *number);
                        kept.is_some_and(|one| part.has(&one.places))
                    };
                    if !is_about {
                        continue;
                    }
                }
                let held = held.get(number).copied();
                // All past the newest that is not held has ended long ago, once each of those was looked at.
                let is_read_first = held.is_none() && present.is_still_reading;
                let is_older = |read: &Read| {
                    let listed = |ticket: &Arc<Ticket>| {
                        is_listed(ticket, &present.stands(ticket, talks), now_ms)
                    };
                    !read.ticket().is_none_or(listed)
                };
                if is_older_only && held.is_some_and(|read| !is_older(read)) {
                    continue;
                }
                // One the page has already is not read.
                if words.is_empty() && !(is_older_only && is_read_first) && found.passes() {
                    continue;
                }
                let read = held.cloned().or_else(|| Read::of(&asked.store, *number));
                let Some(mut read) = read else {
                    continue;
                };
                if is_older_only && is_read_first && !is_older(&read) {
                    continue;
                }
                let mut text = text_of(*number, &read);
                if let Some(ticket) = read.ticket_mut()
                    && !ticket.concept_uids.is_empty()
                {
                    let map = input.map.as_ref();
                    let names =
                        names.get_or_insert_with(|| self.names_for(map, std::iter::once(&*ticket)));
                    names.follow(ticket);
                    // Beside the name it was written with.
                    for place in ticket.scope().iter().chain(&ticket.must_not_change) {
                        text.push('\n');
                        text.push_str(&place.text().to_lowercase());
                    }
                }
                if !words.iter().all(|word| text.contains(word.as_str())) {
                    continue;
                }
                found.add(|| {
                    told(*number, &read, |ticket| {
                        row_of(ticket, present.stands(ticket, talks), None, Vec::new())
                    })
                });
            }
            asked.repository.keeps_places_of(&present.numbers);
            TicketsSearchOutput::Read {
                rows: found.rows,
                has_more: found.has_more,
                is_still_reading,
            }
        })?;
        Ok(told.unwrap_or_else(|why| TicketsSearchOutput::Unread { why }))
    }
}

struct Found {
    rows: Vec<RowRead>,
    skip: usize,
    has_more: bool,
}

impl Found {
    /// Whether the page has the next one already.
    fn passes(&mut self) -> bool {
        let is_had = self.skip > 0;
        self.skip = self.skip.saturating_sub(1);
        is_had
    }

    fn add(&mut self, row: impl FnOnce() -> RowRead) {
        if self.passes() {
            return;
        }
        if self.rows.len() == MOST_ROWS {
            self.has_more = true;
        } else {
            self.rows.push(row());
        }
    }
}

/// All a ticket says, in small letters; of one that is not read, its number.
fn text_of(number: TicketNumber, read: &Read) -> String {
    let mut text = number.to_string();
    for part in read.ticket().map_or_default(|ticket| words_of(ticket)) {
        text.push('\n');
        text.push_str(part);
    }
    text.to_lowercase()
}

fn words_of(ticket: &Ticket) -> Vec<&str> {
    let mut parts = vec![ticket.title.as_str(), &ticket.asked];
    parts.extend(ticket.branch.as_deref());
    parts.extend(ticket.agent.as_deref());
    parts.extend(ticket.must_not.iter().map(String::as_str));
    parts.extend(ticket.done_when.iter().map(|point| point.text.as_str()));
    parts.extend(ticket.found.iter().map(|line| line.text.as_str()));
    parts.extend(ticket.did.iter().map(|line| line.text.as_str()));
    parts.extend(ticket.decided.iter().map(|line| line.text.as_str()));
    let left = ticket.left();
    parts.extend(left.flat_map(|line| [line.text.as_str(), line.about.as_str()]));
    let added = ticket.widened.iter();
    parts.extend(added.clone().map(|more| more.why.as_str()));
    let places = ticket.may_change.iter().chain(&ticket.must_not_change);
    let places = places.chain(added.flat_map(|more| &more.may_change));
    parts.extend(places.map(Scope::text));
    parts
}

#[cfg(test)]
#[path = "tickets_search_tests.rs"]
mod tests;
