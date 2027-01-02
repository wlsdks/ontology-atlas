use std::cmp::Reverse;
use std::collections::HashSet;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Moment, Operation, Subject, Text, wire};
use hardened_git::GitReadError;
use standing_reasons::{folders_of_code, recent_reasons};

use crate::compositions::wiki::reads::{Asked, MovesOf, Reads, RecentAsked};
use crate::compositions::wiki::row::{
    LONGEST_PATH, MOST_CONCEPTS, RecentChange, WikiPlace, WikiUnread,
};
use crate::compositions::wiki::told::Told;
use crate::compositions::work_changes::operations::AskedMap;

pub(crate) struct WikiRecent;

/// Commits looked through, and those of them that said why whose code is read.
const COMMITS: usize = 300;
const REASONS: usize = 60;

#[wire(input)]
pub(crate) struct WikiRecentInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// Without one, or without a concept, a part is a folder of code.
    map: Option<AskedMap>,
    /// The concepts that are parts, by their slugs.
    concepts: List<Text<LONGEST_PATH>, MOST_CONCEPTS>,
    /// The person's clock from UTC, for the days.
    minutes_east: i32,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) enum WikiRecentOutput {
    Read {
        /// The newest day first; in one day the change with the most lines first. A part stands once, at its
        /// newest day.
        recent: Vec<RecentChange>,
        /// Every folder that holds code itself, where the call named no concept.
        folders: Vec<String>,
        /// The clone holds the newest history alone.
        is_cut: bool,
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: WikiUnread,
    },
}

impl Operation for WikiRecent {
    const NAME: &'static str = "wiki_recent";
    const SUMMARY: &'static str = "The newest commits that said why and still stand, each at the part of the code it wrote most of.";
}

impl Fetch for WikiRecent {
    const DEADLINE: Duration = Duration::from_secs(60);
    type Input = WikiRecentInput;
    type Output = WikiRecentOutput;
    type Failure = Infallible;

    fn subject(input: &WikiRecentInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WikiRecent> for Reads {
    fn fetch(
        &self,
        input: WikiRecentInput,
        budget: &Budget,
    ) -> Result<WikiRecentOutput, Halt<Infallible>> {
        let concepts: Vec<String> = input
            .concepts
            .as_slice()
            .iter()
            .map(|slug| slug.as_str().to_string())
            .collect();
        let map = input.map.as_ref().filter(|_| !concepts.is_empty());
        let read = self.with_repository(input.repository_path.as_str(), budget, |asked| {
            let same = RecentAsked {
                held: asked.held(),
                map: map.map(|map| [map.open_id, map.revision, map.look]),
                concepts: concepts.clone(),
                minutes_east: input.minutes_east,
            };
            self.recent(same, || {
                self.recent_of(asked, map, &concepts, input.minutes_east)
            })
        })?;
        Ok(read.unwrap_or_else(|why| WikiRecentOutput::Unread { why }))
    }
}

impl Reads {
    fn recent_of(
        &self,
        asked: &Asked,
        map: Option<&AskedMap>,
        concepts: &[String],
        minutes_east: i32,
    ) -> Result<WikiRecentOutput, GitReadError> {
        let mut reasons = recent_reasons(&asked.at, COMMITS)?;
        reasons.truncate(REASONS);
        let oldest = reasons.last().map(|one| one.commit.clone());
        let moves = oldest.map_or(MovesOf::AllHistory, MovesOf::CommitsAfter);
        let Some(at_parts) = self.told_at_parts(asked, map, concepts, &reasons, Some(moves))?
        else {
            return Ok(WikiRecentOutput::MapMoved);
        };
        let folders = match map {
            Some(_) => Vec::new(),
            None => folders_of_code(&asked.at)?,
        };
        let day_at = |reason: usize| {
            let committed_at = &reasons.get(reason)?.committed_at;
            Moment::parse(committed_at).map(|at| day_of(at, minutes_east))
        };
        Ok(WikiRecentOutput::Read {
            recent: once_for_each_part(at_parts.told, day_at),
            folders,
            is_cut: !asked.at.cut().is_empty(),
        })
    }
}

/// The day of the person's calendar, counted from 1970.
fn day_of(at: Moment, minutes_east: i32) -> i64 {
    const MINUTES_OF_A_DAY: i64 = 24 * 60;
    let minutes = at.epoch_ms().div_euclid(60_000) + i64::from(minutes_east);
    minutes.div_euclid(MINUTES_OF_A_DAY)
}

/// Of each part its newest day's largest change.
fn once_for_each_part(
    mut told: Vec<Told>,
    day_at: impl Fn(usize) -> Option<i64>,
) -> Vec<RecentChange> {
    told.sort_by_key(|one| {
        (
            Reverse(day_at(one.reason)),
            Reverse(one.lines()),
            one.reason,
        )
    });
    let mut seen: HashSet<WikiPlace> = HashSet::new();
    told.retain(|one| seen.insert(one.change.part.clone()));
    told.into_iter().map(|one| one.change).collect()
}

#[cfg(test)]
#[path = "wiki_tests.rs"]
mod tests;
