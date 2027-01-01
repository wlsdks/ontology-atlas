//! What no Git read sends: the text of a file whose name says it holds a secret, before or after a
//! rename in the same change, and whatever a link leads to. Such a file is named, never read.
//!
//! The limit is what Git does not pair with the file the text came from, whatever its size: a small
//! or mostly new text once it is committed, an edited one Git was not told of until it is staged,
//! the second of two edited copies, a rename made by the merge commit itself, and in a stash a
//! tracked file with an edited copy of what was staged as new under a secret name. The one diff that
//! leaves the computer has no such limit: it is searched for the secret files' own lines. Of a file
//! that was secret before that diff starts, those are found by the renames Git pairs, and where Git
//! fails at it, as in a partial clone that lacks one of the texts, the file is withheld. So a text
//! copied by hand into another file before then is an ordinary one here, and so is one that another
//! file took after the start from a file that was secret before it. Also missed are, before the start:
//! names that were added, taken away or rewritten in over 200 commits, all names of one step back
//! together; a secret moved over a near copy of it, which Git reads as an edit; a text that both sides
//! of a merge held and one of them typed by hand; what a merge wrote itself, as a rename made while
//! merging, the start or any before it; and the files of a folder that the start does not have.

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Component, Path};

use confined_files::VaultRoot;
use hardened_git::{BlobAt, CommitId, RepoPath};
use serde::Serialize;

use crate::changes::{PorcelainRow, get_porcelain_status};
use crate::classify::refused_by_git;
use crate::named_commit::{NamedCommit, is_inside};
use crate::repo::{read_head, valid_hash};
use crate::runner::{hardened_repository, run_git};
use crate::scoped_reads::joined;
use atlas_contract::coded_error::coded;
use connected_code::code_reader::refusal::path_refusal;
use connected_code::code_reader::{HIDDEN, OUTSIDE};

mod of_task;
mod origin;
mod raw_diff;
mod secret_lines;
#[cfg(test)]
mod tests;

pub use of_task::TextOfTask;
pub use origin::came_from_secret;
use raw_diff::{Change, RENAMES_OVER, TEXTS_GONE, moved_names, read_changes};
pub use raw_diff::{DiffedFile, RENAMES, UNPAIRED};
pub use secret_lines::SecretLines;

/// Files named in one run, so a command line stays under Windows's 32,767 characters.
const FILES_PER_RUN: usize = 128;
/// Commits named in one run, for the same reason.
const COMMITS_PER_RUN: usize = 400;
/// Git runs waited for at one time.
const READERS: usize = 12;
/// The most of one secret file that is compared with a changed one; no key file comes near it.
const MAX_SECRET_BYTES: u64 = 1024 * 1024;

/// Ends of the hidden files that have a place for a login: an agent's servers and environment, a
/// package registry, a cloud, a cluster or a database, a vault's password, and a repository's own
/// settings with the address it fetches from.
const LOGIN_FILES: [&str; 21] = [
    "mcp.json",
    ".claude.json",
    ".claude/settings.json",
    ".codex/config.toml",
    ".gemini/settings.json",
    ".docker/config.json",
    ".kube/config",
    ".config/gh/hosts.yml",
    ".yarnrc.yml",
    ".dev.vars",
    ".m2/settings.xml",
    ".gradle/gradle.properties",
    ".terraformrc",
    ".databrickscfg",
    ".my.cnf",
    ".secrets",
    ".vault-token",
    ".vault_pass",
    ".vault_pass.txt",
    ".git/config",
    ".git/fetch_head",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Withheld {
    SecretName,
    /// A link, a folder or a device where a file was expected.
    NotAFile,
}

/// What a name says of the text under it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrivateName {
    Secret,
    /// A hidden settings file with a place for a login.
    LoginFile,
    /// It cannot be judged.
    Unclear,
}

impl PrivateName {
    /// `None` for a name that says nothing. A hidden file that is no secret is such a one: a person
    /// reads their own change, where the code reader opens any file.
    pub fn of(path: &str) -> Option<Self> {
        Some(match path_refusal(path)? {
            HIDDEN => {
                let lower = path.to_ascii_lowercase();
                let is_login = LOGIN_FILES.iter().any(|end| lower.ends_with(end));
                return (is_login || lower.contains(".secrets/")).then_some(Self::LoginFile);
            }
            OUTSIDE => Self::Unclear,
            _ => Self::Secret,
        })
    }
}

/// Whether the name says that the file holds a secret, or cannot be judged.
pub fn is_secret_name(path: &str) -> bool {
    PrivateName::of(path).is_some()
}

/// One change, a commit's or the uncommitted one, and the names whose text it withholds: a secret
/// one, and one that this same change gave a secret file's text. A later change shows that text as
/// any other, because the file is then an ordinary one under an ordinary name.
#[derive(Debug, Default)]
pub struct GuardedChange {
    /// Of the whole repository, a renamed file once: a diff of the folder alone reads a file moved
    /// in from outside as new, and would not see the name it came from.
    pub files: Vec<DiffedFile>,
    withheld: BTreeSet<String>,
    /// Empty but of a stash.
    stashed: StashedSecrets,
    /// Git could not pair the renames, so a renamed file is two of `files`.
    pub is_unpaired: bool,
}

/// What a stash tells of the secret files that were committed or staged when it was made.
#[derive(Debug, Default)]
struct StashedSecrets {
    /// The ids of the texts that no longer stand under their secret name, or may not.
    texts_left: BTreeSet<String>,
    /// One such name went or may have gone, so any other file could hold its text, edited too.
    is_one_gone: bool,
}

impl StashedSecrets {
    /// `files` is the stash's own change, `since_staged` how it differs from its index. Git keeps a file
    /// that was staged as new in the stash even where it was gone from the folder, so such a one tells
    /// nothing of where its text is.
    fn of(files: &[DiffedFile], since_staged: &[DiffedFile]) -> Self {
        let left = |file: &&DiffedFile| file.name_left().is_some_and(is_secret_name);
        let left: Vec<_> = files.iter().chain(since_staged).filter(left).collect();
        let is_new = |file: &&DiffedFile| {
            let name = file.names.last().filter(|name| is_secret_name(name));
            let was_rewritten = |name| since_staged.iter().any(|file| file.names.contains(name));
            file.code.starts_with(['A', 'R']) && name.is_some_and(|name| !was_rewritten(name))
        };
        let new: Vec<_> = files.iter().filter(is_new).collect();
        let stands = |file: &&DiffedFile| file.code.starts_with(['M', 'T']);
        let texts = left.iter().map(|file| &file.old_id);
        Self {
            is_one_gone: !new.is_empty() || !left.iter().all(stands),
            texts_left: texts
                .chain(new.iter().map(|file| &file.new_id))
                .cloned()
                .collect(),
        }
    }

    /// The names in `files` over exactly one of the texts.
    fn held_in(&self, files: &[DiffedFile]) -> BTreeSet<String> {
        let holds_one = |file: &&DiffedFile| self.texts_left.contains(&file.new_id);
        let holding = files.iter().filter(holds_one);
        holding.flat_map(|file| file.names.clone()).collect()
    }
}

impl GuardedChange {
    fn of(files: Vec<DiffedFile>) -> Self {
        let withheld = files
            .iter()
            .filter(|file| file.names.iter().any(|name| is_secret_name(name)))
            .flat_map(|file| file.names.clone())
            .collect();
        Self {
            files,
            withheld,
            stashed: StashedSecrets::default(),
            is_unpaired: false,
        }
    }

    /// The one change that `args` print, `ends` its commits. Git reads two texts to pair a rename;
    /// where this computer does not hold them, a partial clone, the files stay unpaired.
    fn read(repo_root: &Path, args: &[&str], ends: &[&str]) -> Result<Self, String> {
        let read = |options: &[&str]| {
            let changes = read_changes(repo_root, &[args, options].concat(), ends, &[])?;
            Ok::<_, String>(changes.into_iter().next().unwrap_or_default().files)
        };
        if let Ok(files) = read(&RENAMES) {
            return Ok(Self::of(files));
        }
        Ok(Self {
            is_unpaired: true,
            ..Self::of(read(&UNPAIRED)?)
        })
    }

    /// Withholds the names that `moved` found, and every file when it could not be told.
    fn withhold(&mut self, moved: Option<BTreeSet<String>>) {
        let every = || self.files.iter().flat_map(|file| file.names.clone());
        self.withheld
            .extend(moved.unwrap_or_else(|| every().collect()));
    }

    /// Repository-relative.
    pub fn withheld(&self) -> &BTreeSet<String> {
        &self.withheld
    }

    pub fn withheld_in(&self, vault_spec: &str) -> BTreeSet<String> {
        self.withheld
            .iter()
            .filter(|name| is_inside(name, vault_spec))
            .cloned()
            .collect()
    }

    /// Whether Git, asked for `path`, would print a withheld file: a pathspec matches everything
    /// below its name, so a file that became a folder matches what the folder holds.
    pub fn would_print(&self, path: &str) -> bool {
        self.withheld.iter().any(|name| is_at_or_below(name, path))
    }

    /// Whether the change holds a file of this name or below it, as Git spells them.
    pub fn reaches(&self, path: &str) -> bool {
        let mut names = self.files.iter().flat_map(|file| &file.names);
        names.any(|name| is_at_or_below(name, path))
    }

    /// Whether the change holds a file of exactly this name. Git is asked for no other: macOS has
    /// it compose a name it is given, so another spelling could be a withheld file's.
    pub fn holds(&self, path: &str) -> bool {
        let mut names = self.files.iter().flat_map(|file| &file.names);
        names.any(|name| name == path)
    }

    /// The secret names that no longer stand over their old text; only then can another file of the
    /// change hold it.
    fn secrets_gone(&self) -> BTreeSet<&str> {
        self.files
            .iter()
            .filter_map(DiffedFile::name_left)
            .filter(|name| is_secret_name(name))
            .collect()
    }

    /// The name `path` had before this change, as Git pairs them.
    pub fn renamed_from(&self, path: &str) -> Option<&str> {
        self.files.iter().find_map(|file| file.old_name_of(path))
    }

    /// `commit` against its first parent. Of a stash, what was staged under a secret name counts as
    /// what was committed under it does.
    pub fn of_commit(
        repo_root: &Path,
        vault_spec: &str,
        commit: &NamedCommit,
    ) -> Result<Self, String> {
        let shown = [&LOG_OF_FILES[..], &["--no-walk"]].concat();
        let mut change = Self::read(repo_root, &shown, &[&commit.hash])?;
        if commit.is_merge || !change.secrets_gone().is_empty() {
            let moved = moved_by_commits(repo_root, vault_spec, std::slice::from_ref(commit));
            change.withhold(moved.into_iter().next().flatten());
        }
        if let Some(stash) = commit.stash_parts(repo_root)? {
            change.withhold_staged(repo_root, commit, &stash.index)?;
        }
        Ok(change)
    }

    fn withhold_staged(
        &mut self,
        repo_root: &Path,
        stash: &NamedCommit,
        index: &str,
    ) -> Result<(), String> {
        let since = [index, &stash.hash];
        let since_staged = Self::read(repo_root, &["diff"], &since)?.files;
        self.stashed = StashedSecrets::of(&self.files, &since_staged);
        if self.stashed.texts_left.is_empty() {
            return Ok(());
        }
        let base = stash.first_parent.as_deref().unwrap_or(index);
        for ends in [[base, index], since] {
            self.withhold(moved_in_diff(repo_root, &["diff"], &ends, &[]));
        }
        self.withhold(Some(self.stashed.held_in(&self.files)));
        Ok(())
    }

    /// The files `untracked` holds of a stash whose own change is `stashed`. Git pairs no file of the
    /// one with a file of the other, so where a secret name went, any of these could hold its text and
    /// every one is withheld; where it stands over another text, those that hold the old one are.
    pub fn of_untracked(
        repo_root: &Path,
        untracked: &NamedCommit,
        stashed: &Self,
    ) -> Result<Self, String> {
        let mut change = Self::of_commit(repo_root, ".", untracked)?;
        if stashed.stashed.is_one_gone {
            change.withhold(None);
        }
        let held = stashed.stashed.held_in(&change.files);
        change.withhold(Some(held));
        Ok(change)
    }

    /// From the commit or tree `from` to `to`, as one change. What any commit of `range` took from
    /// a secret name counts, whatever was written since.
    pub fn between(repo_root: &Path, from: &str, to: &str, range: &str) -> Result<Self, String> {
        let mut change = Self::of_ends(repo_root, from, to)?;
        change.follow_secrets(repo_root, range);
        Ok(change)
    }

    /// [`Self::between`] as its two ends tell it: a text that left a secret name in one commit and
    /// was rewritten in a later one is not seen until [`Self::follow_secrets`] or
    /// [`came_from_secret`] looks at the commits.
    pub fn of_ends(repo_root: &Path, from: &str, to: &str) -> Result<Self, String> {
        let ends = [from, to];
        let mut change = Self::read(repo_root, &["diff"], &ends)?;
        if !change.secrets_gone().is_empty() {
            change.withhold(moved_in_diff(repo_root, &["diff"], &ends, &[]));
        }
        Ok(change)
    }

    /// Withholds every name that a commit of `range` gave a secret file's text.
    pub fn follow_secrets(&mut self, repo_root: &Path, range: &str) {
        let moved = moves_among(repo_root, ".", &[range], true);
        self.withhold(moved.ok().and_then(|moved| all_of(moved.into_values())));
    }

    /// What no commit holds yet. A file is withheld too when Git's index renamed it from a secret
    /// name, whatever was written since, and when it holds the bytes a secret file no longer does. An
    /// open merge withholds what the finished one will. Each read waits for a Git of its own, so those
    /// that need no other's answer run side by side.
    pub fn uncommitted(
        repo_root: &Path,
        vault_dir: &Path,
        vault_spec: &str,
    ) -> Result<Self, String> {
        let Some(head) = read_head(repo_root)? else {
            return Self::read(repo_root, &["diff"], &[]);
        };
        let (change, brought_in) = std::thread::scope(|scope| {
            let brought_in = scope.spawn(|| {
                let ranges = branches_being_merged(repo_root)?.into_iter();
                let ranges: Vec<String> = ranges.map(|it| format!("{head}..{it}")).collect();
                Ok::<_, String>(read_together(&ranges, |range| {
                    moves_among(repo_root, vault_spec, &[range], true)
                }))
            });
            let change = Self::read(repo_root, &["diff"], &["HEAD"]);
            (change, joined(brought_in))
        });
        let mut change = change?;
        for moved in brought_in?? {
            change.withhold(moved.ok().and_then(|moved| all_of(moved.into_values())));
        }
        let gone = change.secrets_gone();
        if gone.is_empty() {
            return Ok(change);
        }
        let (in_index, rows) = std::thread::scope(|scope| {
            let in_index = scope.spawn(|| moved_in_index(repo_root, vault_spec, &gone));
            let rows = get_porcelain_status(repo_root, vault_spec);
            // One that could not be read withholds every file, as Git's own failure does.
            (joined(in_index).ok().flatten(), rows)
        });
        let rows = rows?;
        let on_disk = moved_on_disk(repo_root, vault_dir, &rows, &head, &gone);
        // Untracked files are in no diff, so the rows name them when nothing can be told.
        let every = || -> BTreeSet<String> { rows.iter().map(|row| row.path.clone()).collect() };
        change.withheld.extend(on_disk.unwrap_or_else(|_| every()));
        change.withhold(in_index);
        Ok(change)
    }

    /// The change of the folder as `args` print it, without the withheld files and those of
    /// `unread`, which pass through a filter Atlas does not run. A diff Git refuses is empty.
    pub fn patch(
        &self,
        repo_root: &Path,
        args: &[&str],
        vault_spec: &str,
        unread: &[String],
    ) -> Result<String, String> {
        let patch = |paths: &[&str]| -> Result<String, String> {
            let mut run = args.to_vec();
            run.extend(["--patch", "-M", "--"]);
            run.extend(paths);
            let out = run_git(repo_root, &run)?;
            Ok(if out.success {
                out.stdout
            } else {
                String::new()
            })
        };
        if self.withheld.is_empty() && unread.is_empty() {
            return patch(&[vault_spec]);
        }
        let is_left_out = |name: &String| self.would_print(name) || unread.contains(name);
        let shown = self
            .files
            .iter()
            .filter(|file| !file.names.iter().any(is_left_out))
            .map(|file| file.names_in(vault_spec).collect::<Vec<_>>());
        let mut whole = String::new();
        for paths in runs_of(shown) {
            whole.push_str(&patch(&paths)?);
        }
        Ok(whole)
    }
}

/// One list of paths per run, a file's two names never parted: Windows starts no program with a
/// longer command line than 32,767 characters.
fn runs_of<'a>(files: impl Iterator<Item = Vec<&'a str>>) -> Vec<Vec<&'a str>> {
    const LONGEST: usize = 16 * 1024;
    let mut runs: Vec<Vec<&str>> = Vec::new();
    let mut length = LONGEST;
    for names in files.filter(|names| !names.is_empty()) {
        let more: usize = names.iter().map(|name| name.len() + 3).sum();
        if length + more > LONGEST {
            runs.push(Vec::new());
            length = 0;
        }
        length += more;
        if let Some(run) = runs.last_mut() {
            run.extend(names);
        }
    }
    runs
}

/// A `git log` that [`read_changes`] reads, a first commit's files and a merge's among them.
const LOG_OF_FILES: [&str; 5] = [
    "-c",
    "log.showRoot=true",
    "log",
    "--diff-merges=first-parent",
    "--format=%x00%H",
];

fn is_at_or_below(name: &str, path: &str) -> bool {
    name.strip_prefix(path)
        .is_some_and(|below| below.is_empty() || below.starts_with('/'))
}

/// All the names, or `None` when one of the reads could not tell.
fn all_of(read: impl Iterator<Item = Option<BTreeSet<String>>>) -> Option<BTreeSet<String>> {
    let read: Option<Vec<_>> = read.collect();
    Some(read?.into_iter().flatten().collect())
}

/// For each commit, the names of the folder that it gave a secret file's text. A merge's are also
/// those of the commits it brought in, whose renames its own diff shows as new files. `None` where
/// Git could not tell, as when a partial clone lacks a text it compares.
pub fn moved_by_commits(
    repo_root: &Path,
    vault_spec: &str,
    commits: &[NamedCommit],
) -> Vec<Option<BTreeSet<String>>> {
    let brought_in = |commit: &NamedCommit| {
        let first_parent = commit.first_parent.as_ref()?;
        commit
            .is_merge
            .then(|| format!("{first_parent}..{}", commit.hash))
    };
    let ranges: Vec<Option<String>> = commits.iter().map(brought_in).collect();
    // A range of one merge by its place among the commits; the commits themselves have no range.
    let mut asked: Vec<(Option<usize>, Vec<&str>)> = commits
        .chunks(COMMITS_PER_RUN)
        .map(|commits| {
            (
                None,
                commits.iter().map(|commit| commit.hash.as_str()).collect(),
            )
        })
        .collect();
    let ranges = ranges.iter().enumerate();
    asked.extend(ranges.filter_map(|(at, range)| Some((Some(at), vec![range.as_deref()?]))));

    let places: HashMap<&str, usize> = commits
        .iter()
        .enumerate()
        .map(|(at, commit)| (commit.hash.as_str(), at))
        .collect();
    let mut moved = vec![Some(BTreeSet::new()); commits.len()];
    let read = read_together(&asked, |(merge, ends)| {
        moves_among(repo_root, vault_spec, ends, merge.is_some())
    });
    for ((merge, ends), read) in asked.iter().zip(read) {
        let read = read.unwrap_or_else(|_| {
            let unread = ends.iter().map(|end| ((*end).to_string(), None));
            unread.collect()
        });
        for (hash, names) in read {
            let place = merge.or_else(|| places.get(hash.as_str()).copied());
            if let Some(commit) = place.and_then(|at| moved.get_mut(at)) {
                *commit = all_of([commit.take(), names].into_iter());
            }
        }
    }
    moved
}

/// The commits that a merge which has not ended brings in.
fn branches_being_merged(repo_root: &Path) -> Result<Vec<String>, String> {
    let place = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !place.success {
        return Err(refused_by_git(&place.stderr));
    }
    let git_dir = Path::new(place.stdout.trim_end_matches(['\r', '\n']));
    match fs::read_to_string(git_dir.join("MERGE_HEAD")) {
        Ok(branches) => {
            let named = branches.lines().filter(|branch| valid_hash(branch));
            Ok(named.map(str::to_string).collect())
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(coded("git-command-failed", error)),
    }
}

/// `read` of each item in its order, [`READERS`] at a time: each waits for its own Git or the disk.
fn read_together<T: Sync, R: Send>(
    items: &[T],
    read: impl Fn(&T) -> Result<R, String> + Sync,
) -> Vec<Result<R, String>> {
    let read = &read;
    let share = items.len().div_ceil(READERS).max(1);
    std::thread::scope(|scope| {
        let readers: Vec<_> = items
            .chunks(share)
            .map(|items| {
                let reader = scope.spawn(move || items.iter().map(read).collect::<Vec<_>>());
                (items.len(), reader)
            })
            .collect();
        let stopped = || Err(coded("git-command-failed", "a reader stopped"));
        let answers = readers.into_iter().flat_map(|(count, reader)| {
            let read = reader.join();
            read.unwrap_or_else(|_| std::iter::repeat_with(stopped).take(count).collect())
        });
        answers.collect()
    })
}

/// By hash, the names each of the commits `ends` gave a secret file's text, in a range also through
/// a rename of a rename; `None` where Git could not pair the files. Only the commits that take such
/// a text from its name are read for renames.
fn moves_among(
    repo_root: &Path,
    vault_spec: &str,
    ends: &[&str],
    is_range: bool,
) -> Result<HashMap<String, Option<BTreeSet<String>>>, String> {
    let walk: &[&str] = if is_range { &[] } else { &["--no-walk"] };
    let list = [&LOG_OF_FILES[..], walk, &TEXTS_GONE].concat();
    let texts_gone = read_changes(repo_root, &list, ends, &[])?;
    let pair = [&LOG_OF_FILES[..], &["--no-walk"], &RENAMES_OVER].concat();
    let mut read: HashMap<String, Option<Vec<DiffedFile>>> = HashMap::new();
    let mut followed = BTreeSet::new();
    loop {
        let mut gone = BTreeSet::new();
        let mut hashes = Vec::new();
        for change in &texts_gone {
            let mut secret = change
                .files
                .iter()
                .filter_map(DiffedFile::name_left)
                .filter(|name| followed.contains(*name) || is_secret_name(name))
                .peekable();
            if !read.contains_key(&change.hash) && secret.peek().is_some() {
                hashes.push(change.hash.as_str());
                gone.extend(secret);
            }
        }
        let paths = paths_with_folder(&gone, vault_spec);
        for hashes in hashes.chunks(COMMITS_PER_RUN) {
            // One that Git leaves out holds nothing of the folder, and is asked no second time.
            read.extend(
                hashes
                    .iter()
                    .map(|hash| ((*hash).to_string(), Some(Vec::new()))),
            );
            let changes = read_changes(repo_root, &pair, hashes, &paths);
            let paired = |change: Change| (change.hash, Some(change.files));
            if let Ok(changes) = changes {
                read.extend(changes.into_iter().map(paired));
                continue;
            }
            // One text that is not on this computer fails them all.
            for hash in hashes {
                match read_changes(repo_root, &pair, &[hash], &paths) {
                    Ok(changes) => read.extend(changes.into_iter().map(paired)),
                    Err(_) => {
                        read.insert((*hash).to_string(), None);
                    }
                }
            }
        }
        let known = followed.len();
        if is_range {
            for files in read.values().flatten() {
                followed.extend(moved_names(files, &followed));
            }
        }
        if hashes.is_empty() && followed.len() == known {
            let moved = |files: Vec<_>| moved_names(&files, &followed);
            return Ok(read
                .into_iter()
                .map(|(hash, files)| (hash, files.map(moved)))
                .collect());
        }
    }
}

/// Where a file that is gone could have been moved in the folder. Past what one command line holds
/// the whole repository is asked.
fn paths_with_folder<'a>(gone: &BTreeSet<&'a str>, vault_spec: &'a str) -> Vec<&'a str> {
    if vault_spec == "." || gone.len() > FILES_PER_RUN {
        return Vec::new();
    }
    gone.iter().copied().chain([vault_spec]).collect()
}

/// The names that a `diff` of `ends`, as `options` ask for it, gave a secret file's text.
fn moved_in_diff(
    repo_root: &Path,
    options: &[&str],
    ends: &[&str],
    paths: &[&str],
) -> Option<BTreeSet<String>> {
    let options = [options, &RENAMES_OVER].concat();
    let changes = read_changes(repo_root, &options, ends, paths).ok()?;
    let files = changes.into_iter().next().unwrap_or_default().files;
    Some(moved_names(&files, &BTreeSet::new()))
}

/// The names that Git's index or the files on disk gave the text of one of `gone`, as Git pairs
/// them.
fn moved_in_index(
    repo_root: &Path,
    vault_spec: &str,
    gone: &BTreeSet<&str>,
) -> Option<BTreeSet<String>> {
    let paths = paths_with_folder(gone, vault_spec);
    let read = |options: &[&str]| moved_in_diff(repo_root, options, &["HEAD"], &paths);
    std::thread::scope(|scope| {
        let staged = scope.spawn(|| read(&["diff", "--cached"]));
        let whole = read(&["diff"]);
        all_of([whole, joined(staged).ok().flatten()].into_iter())
    })
}

/// The changed files `rows` that hold exactly the last committed bytes of a file of `gone`, as a
/// move Git was not told of leaves them. An error when those bytes are not on this computer.
fn moved_on_disk(
    repo_root: &Path,
    vault_dir: &Path,
    rows: &[PorcelainRow],
    head: &str,
    gone: &BTreeSet<&str>,
) -> Result<BTreeSet<String>, String> {
    let failed = |error| coded("git-command-failed", error);
    let gone: Vec<BlobAt> = gone
        .iter()
        .filter_map(|path| {
            let (commit, path) = CommitId::new(head).zip(RepoPath::from_parts(path.split('/')))?;
            Some(BlobAt { commit, path })
        })
        .collect();
    let repository = hardened_repository(repo_root);
    let sizes = repository.blob_sizes(&gone).map_err(failed)?;
    if sizes.contains(&None) {
        return Err(coded("git-command-failed", "a text is not here"));
    }
    let longest = sizes.iter().flatten().copied().max().unwrap_or_default();
    if longest == 0 {
        return Ok(BTreeSet::new());
    }
    let compared: Vec<BlobAt> = gone
        .into_iter()
        .zip(sizes)
        .filter(|(_, size)| size.is_some_and(|size| (1..=MAX_SECRET_BYTES).contains(&size)))
        .map(|(blob, _)| blob)
        .collect();
    let secrets: BTreeSet<Vec<u8>> = repository
        .blobs(&compared)
        .map_err(failed)?
        .into_iter()
        .flatten()
        .map(without_carriage_returns)
        .collect();

    // Every line may have gained a carriage return on its way to the disk.
    let most = longest.min(MAX_SECRET_BYTES) * 2;
    let holds_secret = read_together(rows, |row| {
        let file = repo_root.join(&row.path);
        Ok(match read_without_links(vault_dir, &file, most) {
            FileOnDisk::Read(bytes) => secrets.contains(&without_carriage_returns(bytes)),
            // A secret file too long to compare could be this one.
            FileOnDisk::TooLarge => longest > MAX_SECRET_BYTES,
            FileOnDisk::Missing | FileOnDisk::NotAFile | FileOnDisk::Unreadable => false,
        })
    });
    let mut moved = BTreeSet::new();
    for (row, holds_secret) in rows.iter().zip(holds_secret) {
        if holds_secret? {
            moved.insert(row.path.clone());
        }
    }
    Ok(moved)
}

fn without_carriage_returns(mut bytes: Vec<u8>) -> Vec<u8> {
    bytes.retain(|byte| *byte != b'\r');
    bytes
}

pub enum FileOnDisk {
    Missing,
    /// See [`Withheld::NotAFile`].
    NotAFile,
    TooLarge,
    Unreadable,
    Read(Vec<u8>),
}

/// The file's bytes when it is a plain file of the folder that no link leads to.
#[expect(
    clippy::disallowed_methods,
    reason = "a vault or its whole repository, which git was asked about under the grant"
)]
pub fn read_without_links(vault_dir: &Path, file: &Path, max_bytes: u64) -> FileOnDisk {
    let metadata = match fs::symlink_metadata(file) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return FileOnDisk::Missing,
        Err(_) => return FileOnDisk::Unreadable,
    };
    if !metadata.is_file() || !is_reached_without_links(vault_dir, file) {
        return FileOnDisk::NotAFile;
    }
    if metadata.len() > max_bytes {
        return FileOnDisk::TooLarge;
    }
    let confined = VaultRoot::open(vault_dir)
        .ok()
        .and_then(|vault| vault.confined_file(file.strip_prefix(vault_dir).ok()?));
    let Some(confined) = confined else {
        return FileOnDisk::NotAFile;
    };
    match confined.read_snapshot() {
        Ok(Some(snapshot)) => FileOnDisk::Read(snapshot.bytes),
        Ok(None) => FileOnDisk::Missing,
        Err(_) => FileOnDisk::Unreadable,
    }
}

/// A link on the way leads to a file whose real name was never checked, inside the folder too. A name
/// that steps out of a folder is none that Git gives a file, though its list may hold one.
pub fn is_reached_without_links(vault_dir: &Path, file: &Path) -> bool {
    let mut place = vault_dir.to_path_buf();
    file.strip_prefix(vault_dir)
        .ok()
        .filter(|name| {
            name.components()
                .all(|part| matches!(part, Component::Normal(_)))
        })
        .and_then(Path::parent)
        .is_some_and(|folders| {
            folders.components().all(|folder| {
                place.push(folder);
                fs::symlink_metadata(&place).is_ok_and(|found| found.is_dir())
            })
        })
}
