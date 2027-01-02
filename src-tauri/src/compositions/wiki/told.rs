//! A reason stands at the part of the code that has the most of its lines.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::sync::Arc;

use hardened_git::{CommitId, GitReadError, RepoPath};
use standing_reasons::{FilesNow, RecentReason, folder_of, left_of};

use super::reads::{Asked, KnownMoves, MovesOf, Reads};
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
    /// No file that it stands in, here or at another part, has the name that the commit knew.
    pub(super) is_by_moves_alone: bool,
}

/// The reasons that still stand.
pub(super) struct ToldAtParts {
    pub(super) told: Vec<Told>,
    /// A file that a commit names is gone, and not all that moved is known.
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
    /// Each of `reasons` that still stands, once and in their order, where its lines are today: a file that `moves`
    /// tells of is followed. Without a map a part is a folder; `None` when the map is not held as the page knows it.
    pub(super) fn told_at_parts(
        &self,
        asked: &Asked,
        map: Option<&AskedMap>,
        concepts: &[String],
        said: &[RecentReason],
        moves: MovesOf,
    ) -> Result<Option<ToldAtParts>, GitReadError> {
        let now = FilesNow::of(&asked.at)?;
        let known = if said.iter().any(|one| one.misses_a_file(&now)) {
            self.moves(asked, moves)
        } else {
            KnownMoves::all(Arc::default())
        };
        let names_of_today = |one: RecentReason| one.by_the_names_of(&now, &known.moves);
        let reasons = &said.iter().cloned().map(names_of_today).collect::<Vec<_>>();
        let parts = match map {
            Some(map) => match self.concepts_of(asked, map, concepts, reasons) {
                Some(parts) => parts,
                None => return Ok(None),
            },
            None => folders_of(reasons),
        };
        let stands = stands_at(reasons, &parts);
        let left = left_of(&asked.at, &now, &asks_of(reasons, &stands))?;
        let told = stands.into_iter().zip(&left);
        let told = told.filter(|(_, left)| left.lines > 0);
        let told = told.filter_map(|(stands, left)| {
            let reason = reasons.get(stands.reason)?;
            let change = WikiChange::told(
                reason.commit.as_str(),
                &reason.committed_at,
                &reason.said,
                left,
            );
            let known = &said.get(stands.reason)?.files;
            let is_known = |path: &str| known.iter().any(|file| file.as_str() == path);
            Some(Told {
                is_by_moves_alone: !left.files.iter().any(|file| is_known(&file.path)),
                reason: stands.reason,
                change: RecentChange {
                    part: stands.part,
                    change,
                },
            })
        });
        let mut told: Vec<Told> = told.collect();
        told.sort_by_key(|one| (one.reason, Reverse(one.lines())));
        // Of a reason the part with the most lines is told, and another of its parts may hold the file it named.
        told.dedup_by(|other, kept| {
            let is_same = other.reason == kept.reason;
            if is_same {
                kept.is_by_moves_alone &= other.is_by_moves_alone;
            }
            is_same
        });
        Ok(Some(ToldAtParts {
            told,
            may_miss_moved: !known.are_all,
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
