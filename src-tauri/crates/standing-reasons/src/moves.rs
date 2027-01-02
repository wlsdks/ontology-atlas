//! The name a file has today, where a commit said why it changed it under an earlier one.

use std::collections::{HashMap, HashSet};

use hardened_git::{CommitId, GitReadError, RepoPath};
use repository_survey::names_written_code;

use crate::at::At;
use crate::recent::RecentReason;
use crate::standing::LONGEST_FILE;

/// Times one file is followed from name to name.
const MOST_MOVES: usize = 8;

/// Every file of a commit's tree that is short enough to be read, by name.
pub struct FilesNow(HashSet<String>);

impl FilesNow {
    pub fn of(at: &At) -> Result<Self, GitReadError> {
        let files = at.repository.files_at(&at.commit, &[RepoPath::root()])?;
        let read = files.into_iter().filter(|file| file.bytes <= LONGEST_FILE);
        Ok(Self(read.map(|file| file.path).collect()))
    }

    pub(crate) fn has(&self, file: &RepoPath) -> bool {
        self.0.contains(file.as_str())
    }
}

/// The names that commits gave files, by the name before. More of them than a file had do no harm: whoever asks
/// where a reason stands asks Git for the lines, and a file that is another one has none of them.
#[derive(Debug, Clone, Default)]
pub struct Moves(HashMap<RepoPath, Vec<RepoPath>>);

impl Moves {
    /// Those of the commits that `at` reaches and `older` does not, or of all.
    /// O(commits), each compared with the one before it.
    pub fn between(at: &At, older: Option<&CommitId>) -> Result<Self, GitReadError> {
        let mut moves = Self::default();
        let by_commit = at.repository.renames_between(&at.commit, older)?;
        for (from, to) in by_commit.into_values().flatten() {
            moves.learn(from, to);
        }
        Ok(moves)
    }

    #[must_use]
    pub fn and(mut self, others: Self) -> Self {
        for (from, names) in others.0 {
            for to in names {
                self.learn(from.clone(), to);
            }
        }
        self
    }

    fn learn(&mut self, from: RepoPath, to: RepoPath) {
        let names = self.0.entry(from).or_default();
        if !names.contains(&to) {
            names.push(to);
        }
    }

    /// The files of today that `file` may have become. A name that stands is followed too, as another file may have it
    /// by now.
    fn now(&self, file: &RepoPath, now: &FilesNow) -> Vec<RepoPath> {
        let mut seen: HashSet<&RepoPath> = HashSet::from([file]);
        let mut last = vec![file];
        let mut found = Vec::new();
        for _ in 0..MOST_MOVES {
            let next = last.iter().filter_map(|name| self.0.get(*name)).flatten();
            last = next.filter(|name| seen.insert(name)).collect();
            let of_today = last.iter().copied();
            found.extend(of_today.filter(|name| now.has(name)).cloned());
        }
        found.retain(|name| names_written_code(name.as_str()));
        found
    }
}

impl RecentReason {
    /// Whether a file it changed has another name today, or is gone.
    pub fn misses_a_file(&self, now: &FilesNow) -> bool {
        self.files.iter().any(|file| !now.has(file))
    }

    /// With the names its files have today: those that kept theirs first, and none that is gone.
    #[must_use]
    pub fn by_the_names_of(mut self, now: &FilesNow, moves: &Moves) -> Self {
        let (kept, gone): (Vec<_>, Vec<_>) = self.files.into_iter().partition(|file| now.has(file));
        let mut files = kept;
        for name in gone.iter().flat_map(|file| moves.now(file, now)) {
            if !files.contains(&name) {
                files.push(name);
            }
        }
        self.files = files;
        self
    }
}
