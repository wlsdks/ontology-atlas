//! What was read of paths at one commit, carried on to another.

use std::collections::HashSet;

use carried_history::{Asked, End, Followed, LOG_OPTIONS, Step, Until, follow, steps_in};
use hardened_git::{CommitId, GitReadError, RepoPath, Repository};

use crate::path_dating::{Dating, DatingCommit, HeldBytes, PathDate, one_utc_form};

/// The commits between the two that are read. Past them a path is asked about anew, which costs about
/// as much.
const MAX_COMMITS_BETWEEN: usize = 3000;

/// A path whose date at the older commit is known, or one never asked about.
#[derive(Debug, Clone, Copy)]
pub struct KnownPath<'a> {
    pub path: &'a RepoPath,
    pub dating: Dating,
    /// What a document had held by the older commit, nothing for one no commit had touched; `None`
    /// where that is not known.
    pub past: Option<&'a [HeldBytes]>,
}

/// What the commits between say of a path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Carried {
    /// None of them changed it: what was known at the older commit holds.
    AsKnown,
    Now(PathDate),
    /// It has to be read from the newer commit.
    Unknown,
}

/// What was known at the older commit, as it stands at the newer one.
pub struct CarriedOn {
    /// In the order of the paths.
    pub paths: Vec<Carried>,
    /// In the order of the trails: whether what [`crate::trace_moves`] said of a file still holds.
    pub trails: Vec<bool>,
}

/// Carries what is known of `known` at `older` on to `newer`, and tells which of the moved files,
/// each given by all the names of its trail, nothing touched since. The two commits may lie on
/// different lines. The caller has made sure that no graft, replaced object or cut of a shallow clone
/// changed since ([`hardened_git::HistoryState::differs_by_head_alone`]).
pub fn carry_dates(
    repository: &Repository,
    older: &CommitId,
    newer: &CommitId,
    known: &[KnownPath<'_>],
    trails: &[&[RepoPath]],
) -> Result<CarriedOn, GitReadError> {
    let printed = repository.log_between(newer, older, &LOG_OPTIONS, MAX_COMMITS_BETWEEN)?;
    let cut_at = repository.shallow_commits()?;
    let Some(steps) = steps_in(&printed) else {
        return Ok(CarriedOn {
            paths: vec![Carried::Unknown; known.len()],
            trails: vec![false; trails.len()],
        });
    };
    let paths = known.iter().map(|path| Asked {
        path: path.path.as_str(),
        until: match path.dating {
            Dating::NewestCommit => Until::NewestChange,
            Dating::FirstCommitWithPresentBytes => Until::OlderCommit,
        },
    });
    let names = trails.iter().copied().flatten().map(|name| Asked {
        path: name.as_str(),
        until: Until::NewestChange,
    });
    let asked: Vec<Asked<'_>> = paths.chain(names).collect();
    let mut followed = follow(&steps, newer.as_str(), older.as_str(), &asked);
    let mut of_names = followed.split_off(known.len()).into_iter();
    let dating = |place: usize| {
        let step: &Step<'_> = steps.get(place)?;
        let commit = CommitId::new(step.commit)?;
        (!cut_at.contains(&commit)).then(|| DatingCommit {
            commit,
            committed_at: one_utc_form(step.committed_at),
        })
    };
    // A move is looked for on every side of a merge, so a change beside the followed way counts too.
    let changed: HashSet<&str> = if trails.is_empty() {
        HashSet::new()
    } else {
        let changes = steps.iter().flat_map(|step| &step.changes);
        changes.map(|change| change.path).collect()
    };
    let is_untouched = |names: &&[RepoPath]| {
        let ends = of_names.by_ref().take(names.len());
        // Every one of its names is taken, so that the next trail begins at its own.
        let moved_on = ends.filter(|name| name.end != End::AtOlder).count();
        moved_on == 0 && names.iter().all(|name| !changed.contains(name.as_str()))
    };
    Ok(CarriedOn {
        paths: known
            .iter()
            .zip(&followed)
            .map(|(path, followed)| carried_on(path, followed, &dating).unwrap_or(Carried::Unknown))
            .collect(),
        trails: trails.iter().map(is_untouched).collect(),
    })
}

/// `None` where only Git can tell.
fn carried_on(
    path: &KnownPath<'_>,
    followed: &Followed<'_>,
    dating: &dyn Fn(usize) -> Option<DatingCommit>,
) -> Option<Carried> {
    match (followed.end, followed.changes.as_slice()) {
        (End::Unknown, _) => None,
        (End::Found, [(place, _), ..]) => Some(Carried::Now(PathDate {
            date: Some(dating(*place)?),
            past: Vec::new(),
        })),
        (_, []) => Some(Carried::AsKnown),
        (_, changes) => {
            let earlier = path.past?;
            let mut past: Vec<HeldBytes> = Vec::with_capacity(changes.len() + earlier.len());
            for (place, blob) in changes {
                hold(&mut past, blob, Some(dating(*place)?));
            }
            for held in earlier {
                hold(&mut past, &held.blob, held.first.clone());
            }
            let date = past.first().and_then(|present| present.first.clone());
            Some(Carried::Now(PathDate { date, past }))
        }
    }
}

/// Notes that `first`, older than all noted, left the document with `blob`.
fn hold(past: &mut Vec<HeldBytes>, blob: &str, first: Option<DatingCommit>) {
    match past.iter_mut().find(|held| held.blob == blob) {
        Some(held) => held.first = first,
        None => past.push(HeldBytes {
            blob: blob.to_string(),
            first,
        }),
    }
}
