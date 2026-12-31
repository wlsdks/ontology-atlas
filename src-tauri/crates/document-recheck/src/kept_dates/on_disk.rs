//! The kept dates as text, so that the app begins where it left off. They are read back as what was
//! kept at an older commit: the commits since then are asked before any of it is an answer.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

use hardened_git::{CommitId, HistoryState, RepoPath};
use serde::{Deserialize, Serialize};
use source_scan::{Dating, DatingCommit, HeldBytes, MovedFile, PathDate, WantedPath};

use super::{KeptMove, KeptRepository};

/// Raise it when a rule changes that decides a date or a move (`source_scan::path_dating`,
/// `moved_files`, `carried_dates`): what an earlier rule answered is then read anew.
const FORMAT: u32 = 1;

/// The place of a commit in [`Repository::commits`]; `None` for a path nothing dates.
type Commit = Option<usize>;
/// The bytes a path held, each with the commit that first left them.
type Past = Vec<(String, Commit)>;

#[derive(Serialize, Deserialize)]
struct Kept {
    format: u32,
    repositories: Vec<Repository>,
}

#[derive(Serialize, Deserialize)]
struct Repository {
    root: PathBuf,
    head: String,
    shallow: String,
    grafts: String,
    replaced: String,
    commits: Vec<(String, String)>,
    /// Each with the bytes it held, where they are known.
    documents: Vec<(String, Commit, Option<Past>)>,
    code: Vec<(String, Commit)>,
    moves: Vec<Move>,
}

#[derive(Serialize, Deserialize)]
struct Move {
    names: Vec<String>,
    /// Where it stands now: its later names and what dates it.
    moved: Option<(Vec<String>, Commit)>,
}

/// What one folder may leave in its index of a repository that other folders are kept from too.
pub(super) struct Share<'a> {
    pub(super) kept: &'a KeptRepository,
    /// Where its notes stand; `None` in a repository it only cites.
    pub(super) notes_below: Option<&'a RepoPath>,
    pub(super) cites: Option<&'a HashSet<RepoPath>>,
}

impl Share<'_> {
    fn has_note(&self, path: &RepoPath) -> bool {
        self.notes_below.is_some_and(|folder| {
            let below = path.as_str().strip_prefix(folder.as_str());
            *folder == RepoPath::root() || below.is_some_and(|below| below.starts_with('/'))
        })
    }

    fn has_code(&self, path: &RepoPath) -> bool {
        self.cites.is_some_and(|cites| cites.contains(path))
    }
}

pub(super) fn written<'a>(shares: impl Iterator<Item = Share<'a>>) -> String {
    let kept = Kept {
        format: FORMAT,
        repositories: shares.filter_map(|share| Repository::of(&share)).collect(),
    };
    serde_json::to_string(&kept).unwrap_or_default()
}

/// Nothing for a text of another format or a damaged one. `new_id` names each repository.
pub(super) fn read(text: &str, new_id: impl Fn() -> u64) -> Vec<KeptRepository> {
    let kept: Option<Kept> = serde_json::from_str(text).ok();
    let kept = kept.filter(|kept| kept.format == FORMAT);
    let repositories = kept.into_iter().flat_map(|kept| kept.repositories);
    repositories
        .filter_map(|repository| repository.kept(new_id()))
        .collect()
}

/// Gives each commit its place.
#[derive(Default)]
struct Commits {
    listed: Vec<(String, String)>,
    places: HashMap<CommitId, usize>,
}

impl Commits {
    fn place(&mut self, date: &DatingCommit) -> usize {
        *self.places.entry(date.commit.clone()).or_insert_with(|| {
            let commit = date.commit.as_str().to_string();
            self.listed.push((commit, date.committed_at.clone()));
            self.listed.len() - 1
        })
    }
}

fn texts(paths: &[RepoPath]) -> Vec<String> {
    paths.iter().map(|path| path.as_str().to_string()).collect()
}

fn paths(texts: &[String]) -> Option<Vec<RepoPath>> {
    texts.iter().map(|text| path_of(text)).collect()
}

fn path_of(text: &str) -> Option<RepoPath> {
    // By its parts, as the folders were placed: a name may begin with a space.
    RepoPath::from_parts(text.split('/'))
}

impl Repository {
    /// `None` when its shallow file or its grafts are no text.
    fn of(share: &Share<'_>) -> Option<Self> {
        let kept = share.kept;
        let mut commits = Commits::default();
        let notes = kept
            .documents
            .iter()
            .filter(|(path, _)| share.has_note(path));
        let documents = notes.map(|(path, date)| {
            let past = kept.pasts.get(path).map(|past| {
                past.iter()
                    .map(|held| {
                        let first = held.first.as_ref().map(|first| commits.place(first));
                        (held.blob.clone(), first)
                    })
                    .collect()
            });
            let date = date.as_deref().map(|date| commits.place(date));
            (path.as_str().to_string(), date, past)
        });
        let documents = documents.collect();
        let code = kept.code.iter().filter(|(path, _)| share.has_code(path));
        let code = code.map(|(path, date)| {
            let date = date.as_deref().map(|date| commits.place(date));
            (path.as_str().to_string(), date)
        });
        let code = code.collect();
        let moves = kept.moves.iter().filter(|(path, _)| share.has_code(path));
        let moves = moves.map(|(_, kept)| Move {
            names: texts(&kept.names),
            moved: kept.moved.as_deref().map(|moved| {
                let dated = commits.place(&moved.dated);
                (texts(&moved.later_names), Some(dated))
            }),
        });
        let moves = moves.collect();
        let (shallow, grafts, replaced) = kept.state.rewritten_parents();
        Some(Self {
            root: kept.root.clone(),
            head: kept.state.head().as_str().to_string(),
            shallow: str::from_utf8(shallow).ok()?.to_string(),
            grafts: str::from_utf8(grafts).ok()?.to_string(),
            replaced: replaced.to_string(),
            commits: commits.listed,
            documents,
            code,
            moves,
        })
    }

    /// `None` when a part does not read as what it was written as.
    fn kept(self, id: u64) -> Option<KeptRepository> {
        let head = CommitId::new(&self.head)?;
        let state = HistoryState::new(head, self.shallow.into(), self.grafts.into(), self.replaced);
        let commits: Vec<DatingCommit> = self
            .commits
            .into_iter()
            .map(|(commit, committed_at)| {
                let commit = CommitId::new(&commit)?;
                Some(DatingCommit {
                    commit,
                    committed_at,
                })
            })
            .collect::<Option<_>>()?;
        let dated = |place: Commit| match place {
            None => Some(None),
            Some(place) => commits.get(place).cloned().map(Some),
        };
        let mut kept = KeptRepository::new(&self.root, state, id);
        for (path, date, past) in self.documents {
            let past = past.map(|past| {
                let every = past.into_iter().map(|(blob, first)| {
                    let first = dated(first)?;
                    Some(HeldBytes { blob, first })
                });
                every.collect::<Option<Vec<_>>>()
            });
            let path = wanted(&path, Dating::FirstCommitWithPresentBytes)?;
            let date = dated(date)?;
            let past = past.unwrap_or_else(|| Some(Vec::new()))?;
            kept.insert(&path, PathDate { date, past });
        }
        for (path, date) in self.code {
            let path = wanted(&path, Dating::NewestCommit)?;
            let read = PathDate {
                date: dated(date)?,
                past: Vec::new(),
            };
            kept.insert(&path, read);
        }
        for Move { names, moved } in self.moves {
            let names = paths(&names)?;
            let moved = match moved {
                None => None,
                Some((later_names, date)) => Some(Arc::new(MovedFile {
                    later_names: paths(&later_names)?,
                    dated: dated(date)??,
                })),
            };
            let gone = names.first()?.clone();
            kept.moves.insert(gone, KeptMove { names, moved });
        }
        Some(kept)
    }
}

fn wanted(path: &str, dating: Dating) -> Option<WantedPath> {
    Some(WantedPath {
        key: String::new(),
        resolved: path_of(path)?,
        dating,
    })
}
