use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, TryLockError};
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Late};

use hardened_git::{CommitId, GitReadError, RepoPath, ending_by};
use standing_reasons::{At, Moves, Part, Standing, standing_at};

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

/// A longer look at a whole history is given up, and then what moved is found by its new name alone.
const LONGEST_LOOK_FOR_MOVES: Duration = Duration::from_secs(5);

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) needs: Arc<Needs>,
    kept: Arc<Mutex<Kept>>,
    /// Is held while the history is read, so that it is read once.
    moves: Arc<Mutex<Option<KeptMoves>>>,
}

/// Which commits may have moved a file that a reason names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum MovesOf {
    /// Read once and carried on from commit to commit.
    AllHistory,
    /// What was read of it so far, which makes nobody wait.
    HistoryAsRead,
    /// A few, read each time.
    CommitsAfter(CommitId),
}

/// The moves that are known, and whether they are all that were asked for.
pub(super) struct KnownMoves {
    pub(super) moves: Arc<Moves>,
    pub(super) are_all: bool,
}

impl KnownMoves {
    pub(super) fn all(moves: Arc<Moves>) -> Self {
        Self {
            moves,
            are_all: true,
        }
    }

    fn none() -> Self {
        Self {
            moves: Arc::default(),
            are_all: false,
        }
    }
}

/// What the whole history of a repository moved, up to one commit.
struct KeptMoves {
    held: Held,
    moves: Arc<Moves>,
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

impl Held {
    /// The same repository with as much of its history, at this commit or another.
    fn continues_as(&self, later: &Self) -> bool {
        self.top == later.top && self.cut == later.cut
    }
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
            moves: Arc::default(),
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

    /// None where Git cannot tell them in time: what it is asked for then stands at the files it can find.
    pub(super) fn moves(&self, asked: &Asked, of: MovesOf) -> KnownMoves {
        let until = Some(Instant::now() + LONGEST_LOOK_FOR_MOVES);
        ending_by(until, || match of {
            MovesOf::HistoryAsRead => self.moves_read_so_far(asked),
            MovesOf::AllHistory => KnownMoves::all(self.all_moves(asked)),
            MovesOf::CommitsAfter(older) => {
                KnownMoves::all(told_moves(Moves::between(&asked.at, Some(&older))))
            }
        })
    }

    /// Those up to an earlier commit serve too: what they leave out is found once all are read.
    fn moves_read_so_far(&self, asked: &Asked) -> KnownMoves {
        let held = asked.held();
        let kept = match self.moves.try_lock() {
            Ok(kept) => kept,
            Err(TryLockError::Poisoned(kept)) => kept.into_inner(),
            Err(TryLockError::WouldBlock) => return KnownMoves::none(),
        };
        let of_this = kept.as_ref().filter(|one| one.held.continues_as(&held));
        of_this.map_or_else(KnownMoves::none, |one| KnownMoves {
            moves: Arc::clone(&one.moves),
            are_all: one.held == held,
        })
    }

    fn all_moves(&self, asked: &Asked) -> Arc<Moves> {
        let held = asked.held();
        let mut kept = self.moves.lock().unwrap_or_else(PoisonError::into_inner);
        let before = kept.take();
        let before = before.filter(|one| one.held.continues_as(&held));
        let moves = match before {
            Some(before) if before.held == held => before.moves,
            // Of a branch that was left or written anew some stay that this one never had, which do no harm.
            Some(before) => {
                let newer = Moves::between(&asked.at, Some(&before.held.commit));
                match newer.or_else(|_| Moves::between(&asked.at, None)) {
                    Ok(newer) => Arc::new(Arc::unwrap_or_clone(before.moves).and(newer)),
                    unread => told_moves(unread),
                }
            }
            None => told_moves(Moves::between(&asked.at, None)),
        };
        *kept = Some(KeptMoves {
            held,
            moves: Arc::clone(&moves),
        });
        moves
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

fn told_moves(read: Result<Moves, GitReadError>) -> Arc<Moves> {
    let moves = read.inspect_err(|error| log::warn!("the files that moved were not read: {error}"));
    Arc::new(moves.unwrap_or_default())
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "it stands in `map_err`, which gives the error away"
)]
fn unread(error: GitReadError) -> WikiUnread {
    log::warn!("the wiki was not read: {error}");
    WikiUnread::Unreadable
}
