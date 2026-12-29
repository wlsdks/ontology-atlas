use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Late};

use hardened_git::{CommitId, GitReadError, RepoPath, ending_by};
use standing_reasons::{At, Part, Standing, standing_at};

use super::operations::WikiRecentOutput;
use super::row::WikiUnread;
use crate::compositions::tickets::reads::FindBelongings;
use crate::{RepositoryAround, hardened_repository, locate_repository};

/// What the Wiki asks of the rest of the app.
pub(crate) struct Needs {
    pub(crate) is_granted: fn(&Path) -> bool,
    pub(crate) belongings: Box<FindBelongings>,
}

/// Parts kept in memory; a person looks at a few.
const MOST_KEPT: usize = 32;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) needs: Arc<Needs>,
    kept: Arc<Mutex<Kept>>,
}

/// What was read, for as long as no commit is made: a page asks again every few seconds.
#[derive(Default)]
struct Kept {
    /// The newest last.
    parts: Vec<(PartAsked, Arc<Standing>)>,
    recent: Option<(RecentAsked, WikiRecentOutput)>,
}

/// All that the answer of the first screen follows from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct RecentAsked {
    pub(super) held: Held,
    /// The folder the window holds, by its three numbers.
    pub(super) map: Option<[u32; 3]>,
    pub(super) concepts: Vec<String>,
    pub(super) minutes_east: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct PartAsked {
    held: Held,
    part: Part,
}

/// The history an answer was read from: the rest of a shallow clone may be fetched while `HEAD` stays.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Held {
    top: PathBuf,
    commit: CommitId,
    cut: HashSet<CommitId>,
}

/// The repository a call is about, as it stood when the call came.
pub(super) struct Asked {
    pub(super) top: PathBuf,
    pub(super) at: At,
}

impl Asked {
    pub(super) fn held(&self) -> Held {
        Held {
            top: self.top.clone(),
            commit: self.at.commit().clone(),
            cut: self.at.cut().clone(),
        }
    }

    /// A path of the whole computer as this repository names it.
    pub(super) fn place_of(&self, whole: &Path) -> Option<RepoPath> {
        let below = confined_files::segments_below(&self.top, whole)?;
        if below.is_empty() {
            return Some(RepoPath::root());
        }
        RepoPath::from_parts(below.iter().map(String::as_str))
    }
}

impl Reads {
    pub(crate) fn of(needs: Needs) -> Self {
        Self {
            needs: Arc::new(needs),
            kept: Arc::default(),
        }
    }

    /// What `read` finds in the repository around `folder`, whose every run of Git ends within `budget`.
    pub(super) fn with_repository<T>(
        &self,
        folder: &str,
        budget: &Budget,
        read: impl FnOnce(&Asked) -> Result<T, GitReadError>,
    ) -> Result<Result<T, WikiUnread>, Late> {
        let until = Instant::now() + budget.share(Duration::MAX).left()?;
        let told = ending_by(Some(until), || {
            let asked = self.asked(Path::new(folder), until)?;
            read(&asked).map_err(unread)
        });
        // A read that was cut short says nothing of the repository.
        if told.is_err() && Instant::now() >= until {
            return Err(Late);
        }
        Ok(told)
    }

    fn asked(&self, folder: &Path, until: Instant) -> Result<Asked, WikiUnread> {
        if !(self.needs.is_granted)(folder) {
            return Err(WikiUnread::NotGranted);
        }
        let top = match locate_repository(folder, move || Instant::now() >= until) {
            Ok(RepositoryAround::At(top)) => top.into_path(),
            Ok(RepositoryAround::NoRepository) => return Err(WikiUnread::NoRepository),
            Ok(RepositoryAround::NotRead) => return Err(WikiUnread::Unreadable),
            Err(error) => return Err(unread(error)),
        };
        // A folder inside a repository says nothing of the rest of it.
        if !(self.needs.is_granted)(&top) {
            return Err(WikiUnread::NotGranted);
        }
        // As the map spells a path: on Windows Git's top begins with `\\?\`, where `/` parts no folders.
        let top = confined_files::real_path(&top).unwrap_or(top);
        let repository = hardened_repository(&top);
        let commit = repository.head().map_err(unread)?;
        let commit = commit.ok_or(WikiUnread::NoCommit)?;
        Ok(Asked {
            top,
            at: At::of(repository, commit).map_err(unread)?,
        })
    }

    /// The commits behind the code of `part`; the same answer while no commit is made.
    pub(super) fn standing(
        &self,
        asked: &Asked,
        part: Part,
    ) -> Result<Arc<Standing>, GitReadError> {
        let part = PartAsked {
            held: asked.held(),
            part,
        };
        let held = || self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((_, known)) = held().parts.iter().find(|(one, _)| *one == part) {
            return Ok(Arc::clone(known));
        }
        let standing = Arc::new(standing_at(&asked.at, &part.part)?);
        let mut kept = held();
        kept.parts
            .retain(|(one, _)| one.held.top != part.held.top || one.held == part.held);
        if kept.parts.len() >= MOST_KEPT {
            kept.parts.remove(0);
        }
        kept.parts.push((part, Arc::clone(&standing)));
        Ok(standing)
    }

    /// The answer to `asked`, which `read` finds when it is not the last one given.
    pub(super) fn recent(
        &self,
        asked: RecentAsked,
        read: impl FnOnce() -> Result<WikiRecentOutput, GitReadError>,
    ) -> Result<WikiRecentOutput, GitReadError> {
        let held = || self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((one, known)) = &held().recent
            && *one == asked
        {
            return Ok(known.clone());
        }
        let told = read()?;
        if !matches!(told, WikiRecentOutput::MapMoved) {
            held().recent = Some((asked, told.clone()));
        }
        Ok(told)
    }
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "it stands in `map_err`, which gives the error away"
)]
fn unread(error: GitReadError) -> WikiUnread {
    log::warn!("the wiki was not read: {error}");
    WikiUnread::Unreadable
}
