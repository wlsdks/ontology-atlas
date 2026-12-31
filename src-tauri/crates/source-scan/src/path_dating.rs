//! When a cited path last changed, from the history of the repository that holds it.
//!
//! A cited file is dated by the newest commit that touched it. A concept document is dated by its
//! bytes: the first commit at which it held the bytes it holds now, so a commit that only puts
//! earlier bytes back (an undo, a revert) returns the earlier date instead of a new one.

use std::collections::{HashMap, HashSet};

use hardened_git::{
    CommitId, GitReadError, GitRunError, RepoPath, Repository, TouchedCommit, each_at_once,
};

/// Paths one call dates at most. A screen paint asks about this many; concept documents are
/// asked first, so cited code cannot starve them of a date.
pub const MAX_DATED_PATHS: usize = 512;
/// How far back a walk reads: this many commits that touched one of its paths.
pub const DATING_WINDOW_COMMITS: usize = 3000;
/// Paths one `git log` is asked about. Git compares every entry of each folder it opens with every
/// path, so 444 paths in one walk took 3.9 s of CPU over 27,000 commits and in walks of 32 took 2.5.
const PATHS_A_WALK: usize = 32;
/// Walks of one ask at once. Its callers ask one page after another.
const WALKS_AT_ONCE: usize = 6;

/// What a path's date means.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dating {
    /// A cited file: the newest commit that touched it.
    NewestCommit,
    /// A concept document: the first commit that left it with the bytes it has now.
    FirstCommitWithPresentBytes,
}

/// A path to date, under the name its caller knows it by.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WantedPath {
    pub key: String,
    pub resolved: RepoPath,
    pub dating: Dating,
}

/// The commit that dates a path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DatingCommit {
    pub commit: CommitId,
    /// The commit time, `%cI`, with a zero offset written `Z` (see [`one_utc_form`]).
    pub committed_at: String,
}

/// What is known of a path once its history was read.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PathDate {
    /// `None` when nothing in the window touched it.
    pub date: Option<DatingCommit>,
    /// Of a concept document, the bytes it held in the window, the present ones first, each once.
    pub past: Vec<HeldBytes>,
}

impl PathDate {
    /// [`Self::past`] when it is all there is to know: a document whose name a folder had last is
    /// dated without its bytes.
    pub fn known_past(&self) -> Option<&[HeldBytes]> {
        (self.date.is_none() || !self.past.is_empty()).then_some(&self.past)
    }
}

/// Bytes a document held, and the first commit that left it with them; `None` for a commit a shallow
/// clone cuts the history at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldBytes {
    pub blob: String,
    pub first: Option<DatingCommit>,
}

/// `%cI` with a zero offset in one form: older git writes `+00:00` and newer git writes `Z`
/// for the same instant, so the answer would depend on the installed git. Another offset is
/// written the same by both and kept, so a commit still says the time zone it was made in.
pub(crate) fn one_utc_form(committed_at: &str) -> String {
    committed_at
        .strip_suffix("+00:00")
        .or_else(|| committed_at.strip_suffix("-00:00"))
        .map_or_else(|| committed_at.to_string(), |instant| format!("{instant}Z"))
}

/// Dates each wanted path, in the order given; a path nothing in the window touched is `None`.
/// Only the first [`MAX_DATED_PATHS`] are asked; the rest are `None`, so a caller cannot make one
/// walk read an unbounded list. A folder is touched by any file below it. The caller asks only when `HEAD` names a commit:
/// a `git log` that fails, an unborn branch included, is an error, so a repository that cannot
/// be read is never mistaken for a quiet one. The walk starts at `from`, or at what `HEAD` names
/// while it runs ([`Repository::touch_history`]).
///
/// A commit at which a shallow clone cuts the history dates nothing: Git shows it as if it had added
/// every file, so the path may be far older.
///
/// The paths are asked in small groups of neighbours, each a walk of its own with its own window, so a
/// busy file takes no room from a quiet one of another group.
///
/// Known limit: Git leaves out a side of a merge only when that adds nothing to any path of a group. So
/// where a merge took one side of a path and both sides had changed it, its date can depend on which
/// paths are asked with it. A date carried on (`carry_dates`) is always the one of the path alone.
pub fn date_paths(
    repository: &Repository,
    from: Option<&CommitId>,
    wanted: &[WantedPath],
    max_commits: usize,
) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
    let read = read_path_dates(repository, from, wanted, max_commits)?;
    Ok(read.into_iter().map(|path| path.date).collect())
}

/// [`date_paths`] with what each document held before.
pub fn read_path_dates(
    repository: &Repository,
    from: Option<&CommitId>,
    wanted: &[WantedPath],
    max_commits: usize,
) -> Result<Vec<PathDate>, GitReadError> {
    let asked = wanted.get(..MAX_DATED_PATHS).unwrap_or(wanted);
    if asked.is_empty() {
        return Ok(vec![PathDate::default(); wanted.len()]);
    }
    let cut_at = repository.shallow_commits()?;
    let mut places: Vec<usize> = (0..asked.len()).collect();
    places.sort_by_key(|place| asked.get(*place).map(|path| path.resolved.as_str()));
    let groups: Vec<&[usize]> = places.chunks(PATHS_A_WALK).collect();
    let walked = each_at_once(WALKS_AT_ONCE, &groups, |group| -> Result<_, GitReadError> {
        let group: Vec<WantedPath> = group
            .iter()
            .filter_map(|place| asked.get(*place).cloned())
            .collect();
        let paths: Vec<RepoPath> = group.iter().map(|path| path.resolved.clone()).collect();
        let commits = repository.touch_history(from, &paths, max_commits)?;
        Ok(fold_dating(&group, &commits, &cut_at))
    });
    let mut dated = vec![PathDate::default(); wanted.len()];
    for (group, dates) in groups.iter().zip(walked) {
        for (place, date) in group.iter().zip(dates?) {
            if let Some(slot) = dated.get_mut(*place) {
                *slot = date;
            }
        }
    }
    Ok(dated)
}

/// The newest commit that touched each of a few paths, each asked by itself: it costs as much as the
/// commits since that one, so it is for paths known to have changed lately.
pub fn date_recently_touched(
    repository: &Repository,
    from: &CommitId,
    paths: &[RepoPath],
) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
    let cut_at = repository.shallow_commits()?;
    let newest = each_at_once(WALKS_AT_ONCE, paths, |path| {
        repository.newest_touch(from, path)
    });
    newest
        .into_iter()
        .map(|found| {
            let found = found?.filter(|(commit, _)| !cut_at.contains(commit));
            Ok(found.map(|(commit, committed_at)| DatingCommit {
                commit,
                committed_at: one_utc_form(&committed_at),
            }))
        })
        .collect()
}

/// [`date_paths`] for any number of paths below `folder`, asked by the folder's name alone. Git
/// compares every entry of a changed folder with every path it is asked about, so thousands of
/// wanted files in one folder cost their square by name and one comparison each this way. `None`
/// when `max_commits` or more touched the folder: a quiet file's commit may lie past them.
pub fn date_folder(
    repository: &Repository,
    from: Option<&CommitId>,
    folder: &RepoPath,
    wanted: &[WantedPath],
    max_commits: usize,
) -> Result<Option<Vec<PathDate>>, GitReadError> {
    let commits = repository.touch_history(from, std::slice::from_ref(folder), max_commits)?;
    if commits.len() >= max_commits {
        return Ok(None);
    }
    let cut_at = repository.shallow_commits()?;
    Ok(Some(fold_dating(wanted, &commits, &cut_at)))
}

/// What [`date_crowded_folders`] found out.
pub struct CrowdedDates {
    /// In the order asked; without a date for a path nothing dates and for one still in `open`.
    pub dates: Vec<PathDate>,
    /// The places of the paths still to be dated by name, in the order of the paths, so that a page
    /// of [`MAX_DATED_PATHS`] opens few folders in every commit.
    pub open: Vec<usize>,
}

/// The first half of dating any number of paths: a folder that holds more of `wanted` than one page
/// is asked as a folder. The rest, and a folder whose history is too long to be read whole, are left
/// open.
pub fn date_crowded_folders(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
) -> Result<CrowdedDates, GitReadError> {
    let mut by_folder: HashMap<&str, Vec<usize>> = HashMap::new();
    for (place, path) in wanted.iter().enumerate() {
        let folder = path.resolved.as_str().rsplit_once('/');
        let folder = folder.map_or("", |(folder, _)| folder);
        by_folder.entry(folder).or_default().push(place);
    }
    let mut dates = vec![PathDate::default(); wanted.len()];
    let mut open = Vec::new();
    for (folder, places) in by_folder {
        let root = folder.is_empty().then(RepoPath::root);
        let folder = root.or_else(|| RepoPath::from_parts(folder.split('/')));
        let Some(folder) = folder.filter(|_| places.len() > MAX_DATED_PATHS) else {
            open.extend(places);
            continue;
        };
        // As many commits as the folder's pages by name would read together.
        let window = DATING_WINDOW_COMMITS * places.len().div_ceil(MAX_DATED_PATHS);
        let paths: Vec<WantedPath> = places
            .iter()
            .filter_map(|place| wanted.get(*place).cloned())
            .collect();
        match date_folder(repository, Some(from), &folder, &paths, window) {
            Ok(Some(found)) => {
                for (place, date) in places.into_iter().zip(found) {
                    if let Some(slot) = dates.get_mut(place) {
                        *slot = date;
                    }
                }
            }
            Ok(None) | Err(GitReadError::Run(GitRunError::OutputTooLarge)) => open.extend(places),
            Err(error) => return Err(error),
        }
    }
    open.sort_unstable_by_key(|place| wanted.get(*place).map(|path| path.resolved.as_str()));
    Ok(CrowdedDates { dates, open })
}

/// What is known about one wanted path while the commits are read newest first.
#[derive(Default)]
struct Reading {
    dated_by: Option<usize>,
    /// As [`PathDate::past`], each with the place of its commit. Empty when the newest commit that
    /// touched the document's name touched a folder of that name.
    held: Vec<(String, usize)>,
}

/// The rule of [`date_paths`] over the commits git listed, newest first, with `cut_at` the ones a
/// shallow clone ends at. Each touched path is
/// looked up as itself and as each folder above it, so the work is the lines of the log times
/// their depth, not times the number of wanted paths.
fn fold_dating(
    wanted: &[WantedPath],
    commits: &[TouchedCommit],
    cut_at: &HashSet<CommitId>,
) -> Vec<PathDate> {
    let mut by_place: HashMap<&str, Vec<usize>> = HashMap::new();
    for (position, path) in wanted.iter().enumerate() {
        by_place
            .entry(path.resolved.as_str())
            .or_default()
            .push(position);
    }
    let mut readings: Vec<Reading> = wanted.iter().map(|_| Reading::default()).collect();
    for (commit_position, commit) in commits.iter().enumerate() {
        for touch in &commit.touches {
            let mut note = |places: Option<&Vec<usize>>, exact: bool| {
                for position in places.into_iter().flatten() {
                    if let (Some(reading), Some(path)) =
                        (readings.get_mut(*position), wanted.get(*position))
                    {
                        reading.touched(path.dating, &touch.blob, exact, commit_position);
                    }
                }
            };
            note(by_place.get(touch.path.as_str()), true);
            note(by_place.get("."), false);
            for (slash, _) in touch.path.match_indices('/') {
                note(
                    by_place.get(touch.path.get(..slash).unwrap_or_default()),
                    false,
                );
            }
        }
    }
    let dating = |place: usize| {
        let commit = commits
            .get(place)
            .filter(|commit| !cut_at.contains(&commit.commit))?;
        Some(DatingCommit {
            commit: commit.commit.clone(),
            committed_at: one_utc_form(&commit.committed_at),
        })
    };
    readings
        .into_iter()
        .map(|reading| PathDate {
            date: reading.dated_by.and_then(dating),
            past: reading
                .held
                .into_iter()
                .map(|(blob, place)| HeldBytes {
                    blob,
                    first: dating(place),
                })
                .collect(),
        })
        .collect()
}

impl Reading {
    fn touched(&mut self, dating: Dating, blob: &str, exact: bool, commit_position: usize) {
        let is_newest = self.dated_by.is_none();
        self.dated_by.get_or_insert(commit_position);
        let notes_bytes = dating == Dating::FirstCommitWithPresentBytes && exact;
        if !notes_bytes || (!is_newest && self.held.is_empty()) {
            return;
        }
        match self.held.iter().position(|(held, _)| held == blob) {
            Some(place) => {
                if let Some((_, first)) = self.held.get_mut(place) {
                    *first = commit_position;
                }
                if place == 0 {
                    self.dated_by = Some(commit_position);
                }
            }
            None => self.held.push((blob.to_string(), commit_position)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use hardened_git::Touch;

    fn commit(letter: char, at: &str, touches: &[(&str, &str)]) -> TouchedCommit {
        TouchedCommit {
            commit: CommitId::new(&letter.to_string().repeat(40)).expect("id"),
            committed_at: at.to_string(),
            touches: touches
                .iter()
                .map(|(path, blob)| Touch {
                    blob: (*blob).to_string(),
                    path: (*path).to_string(),
                })
                .collect(),
        }
    }

    fn wanted(key: &str, dating: Dating) -> WantedPath {
        WantedPath {
            key: key.to_string(),
            resolved: RepoPath::new(key).expect("path"),
            dating,
        }
    }

    fn at(dated: &[PathDate], position: usize) -> Option<&str> {
        dated
            .get(position)?
            .date
            .as_ref()
            .map(|dating| dating.committed_at.as_str())
    }

    #[test]
    fn a_zero_offset_reads_the_same_from_every_git_and_another_offset_is_kept() {
        let history = [
            commit('b', "2026-09-21T14:13:20+00:00", &[("src/a.ts", "a2")]),
            commit('a', "2026-09-21T23:13:20+09:00", &[("src/b.ts", "b1")]),
        ];
        let dated = fold_dating(
            &[
                wanted("src/a.ts", Dating::NewestCommit),
                wanted("src/b.ts", Dating::NewestCommit),
            ],
            &history,
            &HashSet::new(),
        );
        assert_eq!(at(&dated, 0), Some("2026-09-21T14:13:20Z"));
        assert_eq!(at(&dated, 1), Some("2026-09-21T23:13:20+09:00"));
    }

    #[test]
    fn a_document_is_dated_by_its_bytes_and_a_cited_file_or_folder_by_its_newest_commit() {
        // Newest first: c puts back the bytes a wrote (an undo), b changed them in between.
        let history = [
            commit(
                'c',
                "2026-03",
                &[("docs/note.md", "aaa"), ("src/app.ts", "s3")],
            ),
            commit(
                'b',
                "2026-02",
                &[("docs/note.md", "bbb"), ("src/lib/x.ts", "x2")],
            ),
            commit(
                'a',
                "2026-01",
                &[("docs/note.md", "aaa"), ("src/app.ts", "s1")],
            ),
        ];
        let asked = [
            wanted("docs/note.md", Dating::FirstCommitWithPresentBytes),
            wanted("docs/note.md", Dating::NewestCommit),
            wanted("src/app.ts", Dating::NewestCommit),
            wanted("src/lib", Dating::NewestCommit),
            wanted("src/never.ts", Dating::NewestCommit),
        ];
        let dated = fold_dating(&asked, &history, &HashSet::new());
        assert_eq!(
            at(&dated, 0),
            Some("2026-01"),
            "an undo returns the date of the bytes it put back"
        );
        assert_eq!(at(&dated, 1), Some("2026-03"));
        assert_eq!(at(&dated, 2), Some("2026-03"));
        assert_eq!(
            at(&dated, 3),
            Some("2026-02"),
            "a folder is touched by a file below it"
        );
        assert_eq!(at(&dated, 4), None);
    }
}
