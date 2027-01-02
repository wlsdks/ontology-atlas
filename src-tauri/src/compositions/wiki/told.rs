//! A reason stands at the part of the code that has the most of its lines.

use std::cmp::Reverse;
use std::collections::HashMap;

use hardened_git::{CommitId, GitReadError, RepoPath};
use standing_reasons::{FilesNow, RecentReason, folder_of, left_of};

use super::reads::{Asked, MovesOf, Reads};
use super::row::{RecentChange, WikiChange, WikiPlace};
use crate::compositions::work_changes::operations::AskedMap;

/// Of one commit: the parts it may stand at, those with the most of its files first, and the files read of each.
const PARTS_OF_ONE: usize = 3;
const FILES_OF_ONE: usize = 8;

/// A reason whose lines still stand, at the part with the most of them.
pub(super) struct Told {
    /// Its place in the list of reasons.
    pub(super) reason: usize,
    pub(super) change: RecentChange,
    /// It stands nowhere by the names that its files had in the commit.
    pub(super) is_by_moves_alone: bool,
}

/// The reasons that still stand.
pub(super) struct ToldAtParts {
    pub(super) told: Vec<Told>,
    /// A file that a commit names is gone, and where it moved to was not asked.
    pub(super) may_miss_moved: bool,
}

impl Told {
    pub(super) fn lines(&self) -> u64 {
        self.change.change.lines.get()
    }
}

/// For each reason, the parts each of its files is of.
type PartsOfFiles = Vec<Vec<Vec<WikiPlace>>>;

impl Reads {
    /// Each of `said` that still stands, once and in their order, where its lines are today. With `followed` a file that
    /// moved is followed. Without a map a part is a folder; `None` when the map is not held as the page knows it.
    pub(super) fn told_at_parts(
        &self,
        asked: &Asked,
        map: Option<&AskedMap>,
        concepts: &[String],
        said: &[RecentReason],
        followed: Option<MovesOf>,
    ) -> Result<Option<ToldAtParts>, GitReadError> {
        let now = FilesNow::of(&asked.at)?;
        let misses_a_file: Vec<usize> = (0..said.len())
            .filter(|at| said.get(*at).is_some_and(|one| one.misses_a_file(&now)))
            .collect();
        let may_miss_moved = followed.is_none() && !misses_a_file.is_empty();
        let followed = followed.filter(|_| !misses_a_file.is_empty());
        let moves = followed.map(|of| self.moves(asked, of));
        // First each by the names it knew, then those that miss a file by the names of today: what a moved file adds
        // takes no reason away that is found without it.
        let by_names_of_today = moves.iter().flat_map(|moves| {
            let missing = misses_a_file.iter().filter_map(|at| said.get(*at));
            missing.map(|one| one.clone().by_the_names_of(&now, moves))
        });
        let looked_for: Vec<RecentReason> = said.iter().cloned().chain(by_names_of_today).collect();
        let parts = match map {
            Some(map) => match self.concepts_of(asked, map, concepts, &looked_for) {
                Some(parts) => parts,
                None => return Ok(None),
            },
            None => folders_of(&looked_for),
        };
        let stands = stands_at(&looked_for, &parts);
        let left = left_of(&asked.at, &now, &asks_of(&looked_for, &stands))?;
        let told = stands.into_iter().zip(&left);
        let told = told.filter(|(_, left)| left.lines > 0);
        let told = told.filter_map(|(stands, left)| {
            let one = looked_for.get(stands.reason)?;
            let change = WikiChange::told(one.commit.as_str(), &one.committed_at, &one.said, left);
            let missing_at = stands.reason.checked_sub(said.len());
            Some(Told {
                is_by_moves_alone: missing_at.is_some(),
                reason: missing_at
                    .map_or(Some(stands.reason), |at| misses_a_file.get(at).copied())?,
                change: RecentChange {
                    part: stands.part,
                    change,
                },
            })
        });
        let mut told: Vec<Told> = told.collect();
        told.sort_by_key(|one| (one.reason, Reverse(one.lines())));
        told.dedup_by(|other, kept| {
            let is_same = other.reason == kept.reason;
            if is_same {
                kept.is_by_moves_alone &= other.is_by_moves_alone;
            }
            is_same
        });
        Ok(Some(ToldAtParts {
            told,
            may_miss_moved,
        }))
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
    /// Its place in the list of reasons that were looked for.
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
