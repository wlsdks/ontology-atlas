use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};

use super::tickets_outside_scope::{PartPlace, TicketsReadSoFar};
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::outside_scope::compared::{Compared, Lately, MapGone};
use crate::compositions::tickets::outside_scope::ties_read::NotYet;
use crate::compositions::tickets::reads::{Reads, now_ms};
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsUnread};
use crate::compositions::tickets::rows::{count, row_of, told};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct TicketsOfLine;

#[wire(input)]
pub(crate) struct TicketsOfLineInput {
    /// Any folder of the repository the person opened.
    pub(super) repository_path: Text<LONGEST_PATH>,
    /// As for the lines.
    pub(super) map: Option<AskedMap>,
    pub(super) from: AskedPlace,
    /// `null` for all the compared tickets that were meant for `from`, wherever they went.
    pub(super) to: Option<AskedPlace>,
    /// How many rows the page has already.
    pub(super) skip: u32,
}

/// A place of a line, as it was told.
#[wire(input)]
pub(crate) enum AskedPlace {
    Concept { concept: Text<LONGEST_PATH> },
    Folder { folder: Text<LONGEST_PATH> },
}

#[wire(output)]
pub(crate) enum TicketsOfLineOutput {
    /// As for the lines.
    Reading {
        progress: TicketsReadSoFar,
    },
    /// Told of any two places, also where the line is under the limits by now.
    Read {
        /// The tickets for `from` that changed `to`, which lies outside their first scope; `of` without a `to`.
        changed: Count,
        /// The tickets for `from`.
        of: Count,
        /// Of `changed`, those whose scope was widened into `to` later; 0 without a `to`.
        widened: Count,
        /// Why, the ticket merged last first, at most 50.
        reasons: Vec<WidenedFor>,
        /// The tickets of `changed`, the one merged last first, at most 50. None of them says `outside` or
        /// `sharesWith`.
        rows: Vec<RowRead>,
        has_more: bool,
        map: MapRead,
    },
    /// As for the lines.
    MapMoved,
    Unread {
        why: TicketsUnread,
    },
}

/// What an agent wrote as it widened the scope of its ticket.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WidenedFor {
    /// `T-214`.
    pub(crate) ticket: String,
    pub(crate) widened_at: Moment,
    pub(crate) why: String,
}

impl Operation for TicketsOfLine {
    const NAME: &'static str = "tickets_of_line";
    const SUMMARY: &'static str = "The merged tickets that were meant for one part of the code, all or those that changed another one too, and why their agents widened their scope.";
}

impl Fetch for TicketsOfLine {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketsOfLineInput;
    type Output = TicketsOfLineOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsOfLineInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

const MOST_ROWS: usize = 50;
const MOST_REASONS: usize = 50;

impl From<&AskedPlace> for PartPlace {
    fn from(asked: &AskedPlace) -> Self {
        match asked {
            AskedPlace::Concept { concept } => Self::Concept {
                concept: concept.as_str().to_string(),
            },
            AskedPlace::Folder { folder } => Self::Folder {
                folder: folder.as_str().to_string(),
            },
        }
    }
}

impl Fetches<TicketsOfLine> for Reads {
    fn fetch(
        &self,
        input: TicketsOfLineInput,
        budget: &Budget,
    ) -> Result<TicketsOfLineOutput, Halt<Infallible>> {
        let folder = input.repository_path.as_str();
        let ground = match self.ground(folder, budget)? {
            Ok(ground) => ground,
            Err(NotYet::Reading(progress)) => {
                return Ok(TicketsOfLineOutput::Reading {
                    progress: TicketsReadSoFar::of(progress),
                });
            }
            Err(NotYet::Unread(why)) => return Ok(TicketsOfLineOutput::Unread { why }),
        };
        let map = input.map.as_ref();
        let compared = Compared::of(
            &ground.ties,
            self,
            map,
            &ground.tops,
            &ground.files_now,
            ground.git_ends,
            now_ms(),
        );
        let Ok(compared) = compared else {
            return Ok(TicketsOfLineOutput::MapMoved);
        };
        let from = compared.id_of(&(&input.from).into());
        let of: Vec<&Lately<'_>> = compared
            .compared()
            .filter(|ticket| from.is_some_and(|from| ticket.parts.meant_for.contains(&from)))
            .collect();
        let to = input.to.as_ref().map(|to| compared.id_of(&to.into()));
        let left: Vec<&Lately<'_>> = match to {
            None => of.clone(),
            Some(to) => {
                let of = of.iter().copied();
                of.filter(|ticket| to.is_some_and(|to| ticket.parts.outside.contains(&to)))
                    .collect()
            }
        };
        let widened = match to.flatten() {
            None => Vec::new(),
            Some(to) => match compared.widened_into(to, &left, self, map, &ground.tops) {
                Ok(widened) => widened,
                Err(MapGone) => return Ok(TicketsOfLineOutput::MapMoved),
            },
        };
        let widened = left
            .iter()
            .zip(widened)
            .filter(|(_, times)| !times.is_empty());
        let read = |ticket: &Lately<'_>| Read::of(&ground.store, ticket.number());
        let mut reasons = Vec::new();
        for (ticket, times) in widened.clone() {
            if reasons.len() >= MOST_REASONS {
                break;
            }
            let read = read(ticket);
            let said = read.as_ref().and_then(Read::ticket);
            reasons.extend(times.iter().filter_map(|at| {
                let more = said?.widened.get(*at)?;
                Some(WidenedFor {
                    ticket: ticket.number().to_string(),
                    widened_at: more.at,
                    why: more.why.clone(),
                })
            }));
        }
        reasons.truncate(MOST_REASONS);
        budget.left()?;
        let skip = usize::try_from(input.skip).unwrap_or(usize::MAX);
        let shown = left.iter().skip(skip).take(MOST_ROWS);
        let shown: Vec<_> = shown
            .filter_map(|ticket| Some((ticket.number(), read(ticket)?)))
            .collect();
        let rows = self.with_present(folder, budget, |_, present, talks| {
            let rows = shown.into_iter().map(|(number, mut read)| {
                if let Some(ticket) = read.ticket_mut() {
                    compared.names().follow(ticket);
                }
                told(number, &read, |ticket| {
                    row_of(ticket, present.stands(ticket, talks), None, Vec::new())
                })
            });
            rows.collect()
        })?;
        Ok(match rows {
            Err(why) => TicketsOfLineOutput::Unread { why },
            Ok(rows) => TicketsOfLineOutput::Read {
                changed: count(left.len()),
                of: count(of.len()),
                widened: count(widened.count()),
                reasons,
                rows,
                has_more: left.len().saturating_sub(skip) > MOST_ROWS,
                map: compared.map,
            },
        })
    }
}

#[cfg(test)]
#[path = "tickets_of_line_tests.rs"]
mod tests;
