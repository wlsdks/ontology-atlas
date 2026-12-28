use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Moment, Operation, Subject, Text, wire};
use hardened_git::{CommitId, GitReadError, RepoPath};
use standing_reasons::{MOST_SHAPES, RecentReason, folder_of, folders_of_code, left_of, recent_reasons};

use crate::compositions::wiki::reads::{Asked, RecentAsked, Reads};
use crate::compositions::wiki::row::{LONGEST_PATH, WikiChange, WikiUnread};
use crate::compositions::work_changes::operations::AskedMap;

pub(crate) struct WikiRecent;

const MOST_CONCEPTS: usize = 4000;
/// Commits looked through, and those of them that said why whose code is read.
const COMMITS: usize = 300;
const REASONS: usize = 60;
/// Of one commit: the parts it may stand at, those with the most of its files first, and the files read of each.
const PARTS_OF_ONE: usize = 3;
const FILES_OF_ONE: usize = 8;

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
    },
    /// The folder is held at another revision by now, so the page asks again.
    MapMoved,
    Unread {
        why: WikiUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RecentChange {
    pub(crate) part: WikiPlace,
    pub(crate) change: WikiChange,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) enum WikiPlace {
    Concept { slug: String },
    Folder { path: String },
}

impl Operation for WikiRecent {
    const NAME: &'static str = "wiki_recent";
    const SUMMARY: &'static str =
        "The newest commits that said why and still stand, each at the part of the code it wrote most of.";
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
                top: asked.top.clone(),
                at: asked.at.clone(),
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

/// For each reason, the parts each of its files is of.
type PartsOfFiles = Vec<Vec<Vec<WikiPlace>>>;

impl Reads {
    fn recent_of(
        &self,
        asked: &Asked,
        map: Option<&AskedMap>,
        concepts: &[String],
        minutes_east: i32,
    ) -> Result<WikiRecentOutput, GitReadError> {
        let mut reasons = recent_reasons(&asked.repository, &asked.at, COMMITS)?;
        reasons.truncate(REASONS);
        let (parts, folders) = match map {
            Some(map) => match self.concepts_of(asked, map, concepts, &reasons) {
                Some(parts) => (parts, Vec::new()),
                None => return Ok(WikiRecentOutput::MapMoved),
            },
            None => (
                folders_of(&reasons),
                folders_of_code(&asked.repository, &asked.at)?,
            ),
        };
        let stands = stands_at(&reasons, &parts);
        let left = left_of(&asked.repository, &asked.at, &asks_of(&reasons, &stands))?;
        let told = stands.into_iter().zip(&left);
        let told = told.filter(|(_, left)| left.lines > 0);
        let told = told.filter_map(|(stands, left)| {
            let reason = reasons.get(stands.reason)?;
            let at = Moment::parse(&reason.committed_at)?;
            let change = WikiChange::told(
                reason.commit.as_str(),
                &reason.committed_at,
                &reason.said,
                left,
                MOST_SHAPES,
            );
            Some(Told {
                reason: stands.reason,
                day: day_of(at, minutes_east),
                change: RecentChange {
                    part: stands.part,
                    change,
                },
            })
        });
        Ok(WikiRecentOutput::Read {
            recent: once_for_each_part(told.collect()),
            folders,
        })
    }

    /// `None` when the map is not held as the page knows it.
    fn concepts_of(
        &self,
        asked: &Asked,
        map: &AskedMap,
        concepts: &[String],
        reasons: &[RecentReason],
    ) -> Option<PartsOfFiles> {
        let whole = |file: &RepoPath| vec![format!("{}/{}", asked.top.display(), file.as_str())];
        let files: Vec<Vec<String>> = reasons
            .iter()
            .flat_map(|reason| reason.files.iter().map(whole))
            .collect();
        let told = (self.needs.belongings)(map, &files, concepts)?;
        let mut files = told.files.into_iter().map(|file| {
            let its = file.lies_in.into_iter();
            its.map(|slug| WikiPlace::Concept { slug }).collect()
        });
        let of_reason = |reason: &RecentReason| files.by_ref().take(reason.files.len()).collect();
        Some(reasons.iter().map(of_reason).collect())
    }
}

fn folders_of(reasons: &[RecentReason]) -> PartsOfFiles {
    let folder = |file: &RepoPath| {
        let path = folder_of(file.as_str()).to_string();
        vec![WikiPlace::Folder { path }]
    };
    let of_reason = |reason: &RecentReason| reason.files.iter().map(folder).collect();
    reasons.iter().map(of_reason).collect()
}

/// A part that a reason may stand at, with its files there.
struct StandsAt {
    /// Its place in the list of reasons, the newest first.
    reason: usize,
    part: WikiPlace,
    files: Vec<RepoPath>,
}

fn stands_at(reasons: &[RecentReason], parts: &PartsOfFiles) -> Vec<StandsAt> {
    let mut all = Vec::new();
    for (at, (reason, of_files)) in reasons.iter().zip(parts).enumerate() {
        let mut by_part: HashMap<&WikiPlace, Vec<RepoPath>> = HashMap::new();
        for (file, parts) in reason.files.iter().zip(of_files) {
            for part in parts {
                by_part.entry(part).or_default().push(file.clone());
            }
        }
        let mut by_part: Vec<(&WikiPlace, Vec<RepoPath>)> = by_part.into_iter().collect();
        by_part.sort_by(|(one, its), (other, others)| {
            others.len().cmp(&its.len()).then_with(|| one.cmp(other))
        });
        let first = by_part.into_iter().take(PARTS_OF_ONE);
        all.extend(first.map(|(part, mut files)| {
            files.truncate(FILES_OF_ONE);
            StandsAt {
                reason: at,
                part: part.clone(),
                files,
            }
        }));
    }
    all
}

fn asks_of(reasons: &[RecentReason], stands: &[StandsAt]) -> Vec<(CommitId, Vec<RepoPath>)> {
    let asks = stands.iter().filter_map(|stands| {
        let reason = reasons.get(stands.reason)?;
        Some((reason.commit.clone(), stands.files.clone()))
    });
    asks.collect()
}

/// The day of the person's calendar, counted from 1970.
fn day_of(at: Moment, minutes_east: i32) -> i64 {
    const MINUTES_OF_A_DAY: i64 = 24 * 60;
    let minutes = at.epoch_ms().div_euclid(60_000) + i64::from(minutes_east);
    minutes.div_euclid(MINUTES_OF_A_DAY)
}

struct Told {
    /// As in [`StandsAt`].
    reason: usize,
    day: i64,
    change: RecentChange,
}

impl Told {
    fn lines(&self) -> u64 {
        self.change.change.lines.get()
    }
}

/// Each reason at the part where most of it stands, and of one part its newest day's largest.
fn once_for_each_part(mut told: Vec<Told>) -> Vec<RecentChange> {
    told.sort_by_key(|one| (one.reason, Reverse(one.lines())));
    told.dedup_by_key(|one| one.reason);
    told.sort_by_key(|one| (Reverse(one.day), Reverse(one.lines()), one.reason));
    let mut seen: HashSet<WikiPlace> = HashSet::new();
    told.retain(|one| seen.insert(one.change.part.clone()));
    told.into_iter().map(|one| one.change).collect()
}

#[cfg(test)]
#[path = "wiki_tests.rs"]
mod tests;
