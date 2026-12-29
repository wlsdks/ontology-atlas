//! The changed files as `git status` lists them, one row for each.

use std::collections::HashMap;
use std::path::Path;

use hardened_git::GitOutput;

use super::super::PageIndexes;
use super::super::classify::first_nonempty_line;
use super::super::runner::{run_git_with_input, run_repeated_question};
use atlas_contract::coded_error::coded;
use shown_changes::held_files::{HeldFiles, alike, readable};
use shown_changes::scoped_reads::joined;
use shown_changes::unseen_edits::{marked_names, unseen_among};

/// What a side of a change holds under a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Mode {
    Nothing,
    File,
    Program,
    Link,
    /// A commit of another repository.
    Repository,
}

impl Mode {
    fn read(octal: &str) -> Option<Self> {
        match octal {
            "000000" => Some(Self::Nothing),
            "100755" => Some(Self::Program),
            "120000" => Some(Self::Link),
            "160000" => Some(Self::Repository),
            _ => octal.starts_with("100").then_some(Self::File),
        }
    }

    pub(in super::super) fn is_text_or_binary(self) -> bool {
        matches!(self, Self::File | Self::Program)
    }
}

/// How the file differs from the last commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum How {
    Added,
    Modified,
    Deleted,
    Renamed,
    Conflict,
}

/// How much of the change stands in the index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Staged {
    Nothing,
    Whole,
    Partly,
}

/// Where Git learned of the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Known {
    /// Its index, or the last commit.
    Tracked,
    /// Nowhere: a new file.
    New,
    /// Nowhere: a folder that is a repository of its own.
    NewRepository,
    /// It is told to assume the file unchanged, and the file is not.
    Unseen,
}

/// What stands apart in the folder of another repository.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(in super::super) struct Inside {
    /// It stands on another commit than the index holds.
    pub(in super::super) is_moved: bool,
    /// It holds changes of its own that no commit does.
    pub(in super::super) is_changed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangedFile {
    /// From the top of the repository.
    pub path: String,
    /// The name it had in the last commit, when Git reads a rename.
    pub(in super::super) old_path: Option<String>,
    pub(in super::super) how: How,
    pub(in super::super) staged: Staged,
    /// In the last commit, and in a conflict on this side.
    pub(in super::super) old_mode: Mode,
    /// Empty where the last commit holds nothing, and for an edit Git does not see.
    pub(in super::super) old_id: String,
    pub(in super::super) disk_mode: Mode,
    /// For a commit of another repository.
    pub(in super::super) inside: Option<Inside>,
    pub(super) known: Known,
    /// The file that stands here is one that Git holds under another name as well, which this disk
    /// takes for the same: in other letter case, or with its letters composed otherwise.
    pub(super) has_another_name: bool,
    /// The object of our side and whether the other side has one, for a conflict.
    pub(super) sides: Option<(String, bool)>,
}

impl ChangedFile {
    /// The name the last commit has it by.
    pub(in super::super) fn committed_path(&self) -> &str {
        self.old_path.as_deref().unwrap_or(&self.path)
    }

    /// Its text in the commit `head`, as Git is asked to compare with it. Where a merge took a file
    /// along to its new name, no commit has our side under that name.
    pub(in super::super) fn committed_text(&self, head: &str) -> String {
        if self.how == How::Conflict {
            self.old_id.clone()
        } else {
            format!("{head}:{}", self.committed_path())
        }
    }

    /// Whether nothing but the commit another repository stands on differs, as after a move of this one:
    /// Git leaves that folder to the person, and no text in it is unsaved.
    pub fn only_stands_on_another_commit(&self) -> bool {
        let apart = Inside {
            is_moved: true,
            is_changed: false,
        };
        self.inside == Some(apart) && self.staged == Staged::Nothing && self.how == How::Modified
    }

    /// Whether it holds an edit Git was told not to look at.
    pub(in super::super) fn is_unseen(&self) -> bool {
        self.known == Known::Unseen
    }

    pub(in super::super) fn is_repository(&self) -> bool {
        self.known == Known::NewRepository
            || self.inside.is_some()
            || self.old_mode == Mode::Repository
            || self.disk_mode == Mode::Repository
    }
}

#[derive(Debug)]
pub struct Listing {
    /// The last commit, `None` before the first.
    pub(in super::super) head: Option<String>,
    /// `None` when `HEAD` is on no branch.
    pub(in super::super) branch: Option<String>,
    /// In the order Git prints them.
    pub files: Vec<ChangedFile>,
}

const STATUS: [&str; 8] = [
    "status",
    "--porcelain=v2",
    "-z",
    "--branch",
    "--no-ahead-behind",
    "--untracked-files=all",
    "--find-renames",
    "--ignore-submodules=none",
];

impl Listing {
    /// Every changed file, an edit Git was told not to look for among them.
    pub(in super::super) fn read(repo_root: &Path) -> Result<Self, String> {
        Self::answered(repo_root, |args| run_git_with_input(repo_root, args, b""))
    }

    /// [`Self::read`] for a page, which asks again and again and changes no file by the answer.
    pub(in super::super) fn shown(repo_root: &Path, indexes: &PageIndexes) -> Result<Self, String> {
        Self::answered(repo_root, |args| {
            run_repeated_question(repo_root, args, indexes)
        })
    }

    fn answered(
        repo_root: &Path,
        ask: impl FnOnce(&[&str]) -> Result<GitOutput, String>,
    ) -> Result<Self, String> {
        let (status, index) = std::thread::scope(|scope| {
            let index = scope.spawn(|| {
                let names = marked_names(repo_root, ".")?;
                let unseen = unseen_among(repo_root, ".", &names)?;
                Ok::<_, String>((names, unseen))
            });
            let status = ask(&STATUS);
            (status, joined(index))
        });
        let mut listing = Self::listed(&status?)?;
        let (names, unseen) = index??;
        listing.complete(repo_root, &names, &unseen);
        Ok(listing)
    }

    /// [`Self::read`] where the [`marked_names`] and the unseen edits among them are read already.
    pub fn read_beside(
        repo_root: &Path,
        names: &[Vec<u8>],
        unseen: &[Vec<u8>],
    ) -> Result<Self, String> {
        let mut listing = Self::listed(&run_git_with_input(repo_root, &STATUS, b"")?)?;
        listing.complete(repo_root, names, unseen);
        Ok(listing)
    }

    fn listed(status: &GitOutput) -> Result<Self, String> {
        if !status.success() {
            let said = first_nonempty_line(&String::from_utf8_lossy(&status.stderr));
            return Err(coded("git-status-failed", said.unwrap_or_default()));
        }
        parsed(&status.stdout)
            .ok_or_else(|| coded("git-status-failed", "an answer nobody can read"))
    }

    fn complete(&mut self, repo_root: &Path, names: &[Vec<u8>], unseen: &[Vec<u8>]) {
        self.one_row_for_a_file(repo_root, names);
        for name in unseen {
            self.add_unseen(repo_root, readable(name));
        }
    }

    /// Drops the line of a new file that is none: one taken out of Git and kept on disk, whose
    /// removal has a line, and one that Git holds under a name which only this disk takes for the
    /// same. `index` has the [`marked_names`].
    ///
    /// The disk is asked of no file but one whose name is like another of Git's.
    fn one_row_for_a_file(&mut self, repo_root: &Path, index: &[Vec<u8>]) {
        let is_new = |file: &ChangedFile| matches!(file.known, Known::New | Known::NewRepository);
        let is_asked = |file: &ChangedFile| {
            is_new(file) || matches!(file.how, How::Added | How::Renamed | How::Deleted)
        };
        let asked = self.files.iter().filter(|file| is_asked(file));
        let mut like: HashMap<Vec<u8>, Vec<&[u8]>> = asked
            .map(|file| (alike(file.path.as_bytes()), Vec::new()))
            .collect();
        if like.is_empty() {
            return;
        }
        let deleted = self.files.iter().filter(|file| file.how == How::Deleted);
        let deleted: Vec<String> = deleted.map(|file| file.path.clone()).collect();
        let index = index.iter().filter_map(|name| name.get(2..));
        for name in index.chain(deleted.iter().map(String::as_bytes)) {
            if let Some(names) = like.get_mut(&alike(name)) {
                names.push(name);
            }
        }
        let disk = HeldFiles::of(repo_root);
        self.files.retain_mut(|file| {
            let path = file.path.as_bytes();
            let Some(names) = like.get(&alike(path)).filter(|_| is_asked(file)) else {
                return true;
            };
            file.has_another_name = disk.has_another_name(path, names.iter().copied());
            !is_new(file) || !(file.has_another_name || names.contains(&path))
        });
    }

    fn add_unseen(&mut self, repo_root: &Path, name: String) {
        let listed = self.files.iter_mut().find(|file| file.path == name);
        if let Some(file) = listed {
            // Its staged change is listed, and what stands on disk is another text.
            file.known = Known::Unseen;
            file.staged = Staged::Partly;
            return;
        }
        let stands = std::fs::symlink_metadata(repo_root.join(&name)).is_ok();
        self.files.push(ChangedFile {
            path: name,
            old_path: None,
            how: if stands { How::Modified } else { How::Deleted },
            staged: Staged::Nothing,
            old_mode: Mode::File,
            old_id: String::new(),
            disk_mode: if stands { Mode::File } else { Mode::Nothing },
            inside: None,
            known: Known::Unseen,
            has_another_name: false,
            sides: None,
        });
    }
}

/// `None` when a line is not one of the format's.
fn parsed(status: &[u8]) -> Option<Listing> {
    let mut listing = Listing {
        head: None,
        branch: None,
        files: Vec::new(),
    };
    let mut lines = status
        .split(|byte| *byte == 0)
        .filter(|line| !line.is_empty())
        .map(readable);
    while let Some(line) = lines.next() {
        let (sort, rest) = line.split_once(' ')?;
        match sort {
            "#" => match rest.split_once(' ')? {
                ("branch.oid", id) => listing.head = (id != "(initial)").then(|| id.to_string()),
                ("branch.head", name) => {
                    listing.branch = (name != "(detached)").then(|| name.to_string());
                }
                _ => {}
            },
            "1" => listing.files.push(tracked(rest, None)?),
            "2" => {
                let old = lines.next()?;
                listing.files.push(tracked(rest, Some(old))?);
            }
            "u" => listing.files.push(in_conflict(rest)?),
            "?" => listing.files.push(new(rest)),
            _ => return None,
        }
    }
    Some(listing)
}

fn new(path: &str) -> ChangedFile {
    let folder = path.strip_suffix('/');
    ChangedFile {
        path: folder.unwrap_or(path).to_string(),
        old_path: None,
        how: How::Added,
        staged: Staged::Nothing,
        old_mode: Mode::Nothing,
        old_id: String::new(),
        disk_mode: if folder.is_some() {
            Mode::Repository
        } else {
            Mode::File
        },
        inside: None,
        known: if folder.is_some() {
            Known::NewRepository
        } else {
            Known::New
        },
        has_another_name: false,
        sides: None,
    }
}

/// `XY sub mH mI mW hH hI path`, with the likeness before the path where Git pairs a rename.
fn tracked(rest: &str, paired_with: Option<String>) -> Option<ChangedFile> {
    let fields = if paired_with.is_some() { 9 } else { 8 };
    let mut fields = rest.splitn(fields, ' ');
    let mut codes = fields.next()?.chars();
    let (index, disk) = (codes.next()?, codes.next()?);
    let inside = inside(fields.next()?);
    let (old_mode, _, disk_mode) = (
        Mode::read(fields.next()?)?,
        fields.next()?,
        Mode::read(fields.next()?)?,
    );
    let (old_id, _) = (fields.next()?, fields.next()?);
    let is_rename = paired_with.is_some() && (index == 'R' || disk == 'R');
    if paired_with.is_some() {
        fields.next()?;
    }
    let path = fields.next()?.to_string();
    // What only the other repository holds uncommitted is no change of this index.
    let is_disk_changed = disk != '.' && inside.is_none_or(|inside| inside.is_moved);
    let staged = match (index != '.', is_disk_changed) {
        (false, _) => Staged::Nothing,
        (true, false) => Staged::Whole,
        (true, true) => Staged::Partly,
    };
    let how = if disk_mode == Mode::Nothing {
        How::Deleted
    } else if is_rename {
        How::Renamed
    } else if old_mode == Mode::Nothing {
        How::Added
    } else {
        How::Modified
    };
    // A file renamed in the index and then deleted is the old file, gone.
    let (path, old_path) = match paired_with.filter(|_| is_rename) {
        Some(old) if how == How::Deleted => (old, None),
        old => (path, old),
    };
    Some(ChangedFile {
        path,
        old_path,
        how,
        staged,
        old_mode,
        old_id: if old_mode == Mode::Nothing {
            String::new()
        } else {
            old_id.to_string()
        },
        disk_mode,
        inside,
        known: Known::Tracked,
        has_another_name: false,
        sides: None,
    })
}

/// `N...`, or `S` with a letter for each way the other repository stands apart.
fn inside(field: &str) -> Option<Inside> {
    let apart = field.strip_prefix('S')?;
    Some(Inside {
        is_moved: apart.contains('C'),
        is_changed: apart.contains(['M', 'U']),
    })
}

/// `XY sub m1 m2 m3 mW h1 h2 h3 path`: the common text, ours, theirs and the disk.
fn in_conflict(rest: &str) -> Option<ChangedFile> {
    let fields: Vec<&str> = rest.splitn(10, ' ').collect();
    let [_, _, _, ours, theirs, disk, _, our_id, _, path] = fields.as_slice() else {
        return None;
    };
    let (ours, theirs) = (Mode::read(ours)?, Mode::read(theirs)?);
    let our_id = if ours == Mode::Nothing { "" } else { our_id };
    Some(ChangedFile {
        path: (*path).to_string(),
        old_path: None,
        how: How::Conflict,
        staged: Staged::Nothing,
        old_mode: ours,
        old_id: our_id.to_string(),
        disk_mode: Mode::read(disk)?,
        inside: None,
        known: Known::Tracked,
        has_another_name: false,
        sides: Some((our_id.to_string(), theirs != Mode::Nothing)),
    })
}
