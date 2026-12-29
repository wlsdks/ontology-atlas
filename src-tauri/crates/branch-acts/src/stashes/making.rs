//! A stash as Git makes one, made by Atlas, so that it is known to the byte what is in it before a file
//! moves: Git writes it back into a folder of its own, and that is compared with the person's files.
//! Git's own `stash push` clears the folder at once, whatever another program wrote there meanwhile.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use act_door::Turn;
use atlas_contract::coded_error::coded;
use confined_files::sha256_hex;
use git_calls::runner::{
    file_names, run_git, run_git_on_index, run_git_write, run_git_write_on_index,
};
use shown_changes::held_files::{HeldFiles, alike, readable};
use uuid::Uuid;

use super::file_bytes::{FileBytes, Stands};
use super::set_aside::{Place, private_folder};
use crate::here::Here;
use crate::refusal::{BranchRefusal, Halted, NotStashable, unless_empty};

/// Made and named by nobody yet, with what the folder needs so that it holds none of it.
pub(super) struct Made {
    pub(super) hash: String,
    pub(super) message: String,
    pub(super) places: Vec<Place>,
    /// What was staged, as Git tells it.
    pub(super) staged: Vec<u8>,
    /// Every name that differs as the last commit has it, for `update-index --index-info`. Also what is
    /// not staged: Git calls a file changed by its length alone, and line ends may change that.
    pub(super) unstaged: Vec<u8>,
    /// Holds the committed files of `places`.
    _apart: Apart,
}

/// What differs from the last commit in the index asked.
const DIFFERS: [&str; 7] = [
    "diff",
    "--cached",
    "--raw",
    "--no-abbrev",
    "-z",
    "--no-renames",
    "--ignore-submodules=none",
];
const REPOSITORY: &str = "160000";
const NOTHING: &str = "000000";
pub(super) const ATTRIBUTES: &[u8] = b".gitattributes";

/// The folder may go right after. Git leaves it to the system when a new object reaches the disk, and a
/// power cut could then take both.
pub(super) const FLUSHED: [&str; 4] =
    ["-c", "core.fsync=committed", "-c", "core.fsyncMethod=batch"];

/// What is staged here now.
pub(super) fn staged_now(top: &Path) -> Result<Vec<u8>, String> {
    let args = [&DIFFERS[..], &["HEAD", "--"]].concat();
    let out = git_calls::runner::run_git_with_input(top, &args, &[])?;
    answered(out)
}

fn answered(out: hardened_git::GitOutput) -> Result<Vec<u8>, String> {
    if out.success() {
        return Ok(out.stdout);
    }
    let said = out.stderr_text();
    Err(coded(
        "git-command-failed",
        said.lines().next().unwrap_or_default(),
    ))
}

/// One name of [`DIFFERS`].
struct Differs {
    name: Vec<u8>,
    committed: (String, String),
    now: (String, String),
}

fn differing(raw: &[u8]) -> Vec<Differs> {
    let fields: Vec<_> = raw
        .split(|byte| *byte == 0)
        .filter(|it| !it.is_empty())
        .collect();
    let (entries, _) = fields.as_chunks::<2>();
    let entry = |[facts, name]: &[&[u8]; 2]| {
        // `:<old mode> <new mode> <old id> <new id> <status>`
        let facts = readable(facts.strip_prefix(b":").unwrap_or(facts));
        let mut facts = facts.split(' ').map(String::from);
        let mut next = || facts.next().unwrap_or_default();
        let (old_mode, mode, old, id) = (next(), next(), next(), next());
        Differs {
            name: name.to_vec(),
            committed: (old_mode, old),
            now: (mode, id),
        }
    };
    entries.iter().map(entry).collect()
}

fn is_file(entry: &(String, String)) -> bool {
    entry.0 != NOTHING && entry.0 != REPOSITORY
}

/// Makes the stash of what is in the folder of `here`, and proves it. Nothing is written but objects
/// that nothing names, and files apart from the folder. `ignored` are taken as new files are.
pub(super) fn make(
    turn: &Turn,
    top: &Path,
    here: &Here,
    message: Option<&str>,
    ignored: &[String],
) -> Result<Made, Halted> {
    let apart = Apart::new().map_err(|error| coded("git-command-failed", error))?;
    let head = here.head.as_deref().ok_or(BranchRefusal::NoCommit)?;
    let git = OnIndexes {
        turn,
        top,
        apart: &apart,
    };

    let index = run_git(top, &["rev-parse", "--git-path", "index"])?;
    let index = top.join(index.stdout.trim_end_matches(['\r', '\n']));
    for copy in ["staged", "changed"] {
        copied_index(&index, &apart.file(copy))
            .map_err(|error| coded("git-command-failed", error))?;
    }
    let head_and_end = [head, "--"];
    let raw = |index| git.asks(index, &[&DIFFERS[..], &head_and_end].concat(), &[]);
    let staged = raw("staged")?;
    let changed = [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--ignore-submodules=all",
        "--",
    ];
    let changed = git.asks("staged", &changed, &[])?;
    let adds = ["update-index", "--add", "--remove", "-z", "--stdin"];
    git.writes("changed", &adds, &changed)?;
    let others = file_names(top, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    // A repository of its own, which Git leaves where it is.
    let others: Vec<_> = others
        .into_iter()
        .filter(|name| !name.ends_with(b"/"))
        .chain(ignored.iter().map(|name| name.clone().into_bytes()))
        .collect();
    git.writes("new", &adds, &listed(&others))?;

    let on_disk = differing(&raw("changed")?);
    let new = git.asks("new", &["ls-files", "-s", "-z"], &[])?;
    let new = entries(&new);
    let mut texts: Vec<Held> = Vec::new();
    texts.extend(on_disk.iter().filter(|it| is_file(&it.now)).map(|it| Held {
        name: it.name.clone(),
        id: it.now.1.clone(),
        index: "changed",
    }));
    texts.extend(new.into_iter().map(|(name, id)| Held {
        name,
        id,
        index: "new",
    }));
    let gone: Vec<&Differs> = on_disk
        .iter()
        .filter(|it| !is_file(&it.now) && is_file(&it.committed))
        .collect();
    require_one_name_each(top, &texts, &gone)?;
    let is_converting_otherwise = texts.iter().any(|it| it.name.ends_with(ATTRIBUTES));
    let proved = git.proved(&texts, is_converting_otherwise)?;

    let committed: Vec<_> = on_disk.iter().filter(|it| is_file(&it.committed)).collect();
    let committed: Vec<_> = committed.into_iter().map(|it| it.name.clone()).collect();
    git.lays_out_committed(head, &committed, is_converting_otherwise)?;
    let files = HeldFiles::of(top);
    let mut places = Vec::new();
    for (it, mine) in texts.iter().zip(proved) {
        places.push(Place {
            name: files.on_disk(&it.name),
            mine: Some(mine),
            committed: apart.committed(&it.name)?,
        });
    }
    for it in gone {
        places.push(Place {
            name: it.name.clone(),
            mine: None,
            committed: apart.committed(&it.name)?,
        });
    }

    let (hash, message) = git.committed(here, head, message, !others.is_empty())?;
    Ok(Made {
        hash,
        message,
        places,
        unstaged: as_committed(differing(&staged), on_disk),
        staged,
        _apart: apart,
    })
}

/// Which files of each commit Git writes with other bytes by the rules here than by those of `rules`.
pub(super) fn written_otherwise(
    turn: &Turn,
    top: &Path,
    rules: &str,
    files: &[(&str, &[Vec<u8>])],
) -> Result<Vec<Vec<u8>>, String> {
    let mut differ = Vec::new();
    for (commit, names) in files.iter().filter(|(_, names)| !names.is_empty()) {
        let apart = Apart::new().map_err(|error| coded("git-command-failed", error))?;
        let git = OnIndexes {
            turn,
            top,
            apart: &apart,
        };
        git.writes("its", &["read-tree", commit], &[])?;
        git.lays_out("its", "there", names, Some(rules))?;
        git.lays_out("its", "here", names, None)?;
        let folders = ["there", "here"].map(|folder| apart.file(folder));
        for name in *names {
            let [there, here] = [&folders[0], &folders[1]].map(|folder| {
                match Stands::at(&HeldFiles::of(folder).path(name)) {
                    Ok(Stands::File(bytes)) => Ok(bytes),
                    _ => Err(coded("git-command-failed", "git checkout-index")),
                }
            });
            if there? != here? {
                differ.push(name.clone());
            }
        }
    }
    Ok(differ)
}

/// Lines for `update-index --index-info` that give each name back what the last commit has.
fn as_committed(staged: Vec<Differs>, on_disk: Vec<Differs>) -> Vec<u8> {
    let mut committed: BTreeMap<Vec<u8>, (String, String)> = BTreeMap::new();
    let all = staged.into_iter().chain(on_disk);
    committed.extend(all.map(|it| (it.name, it.committed)));
    // A name that goes may leave the room for one that comes.
    let (gone, back): (Vec<_>, Vec<_>) = committed.iter().partition(|(_, it)| it.0 == NOTHING);
    let line = |(name, (mode, id)): &(&Vec<u8>, &(String, String))| {
        let facts = match mode.as_str() {
            NOTHING => format!("0 {id}\t"),
            mode => format!("{mode} {id}\t"),
        };
        [facts.as_bytes(), name, b"\0"].concat()
    };
    gone.iter().chain(&back).flat_map(line).collect()
}

/// Refuses for a file that Git holds under one name and lists as new under another, as a Mac does for a
/// name committed with its syllables apart: it would be taken twice. And for a new name that differs
/// from a committed one only as such a disk does not tell, by its case say: one place would be both
/// cleared and filled.
fn require_one_name_each(top: &Path, held: &[Held], gone: &[&Differs]) -> Result<(), Halted> {
    let mut alikes: BTreeMap<Vec<u8>, Vec<&[u8]>> = BTreeMap::new();
    let gone = gone.iter().map(|it| &it.name);
    for name in held.iter().map(|it| &it.name).chain(gone) {
        alikes.entry(alike(name)).or_default().push(name);
    }
    let files = HeldFiles::of(top);
    let is_one_file = |names: &&Vec<&[u8]>| {
        let first = names.first();
        first.is_some_and(|name| files.has_another_name(name, names.iter().copied()))
    };
    let twins = alikes.values().filter(is_one_file);
    let twins = twins.filter_map(|names| Some(readable(names.first()?)));
    unless_empty(twins.collect(), |files| BranchRefusal::NotStashable {
        files,
        because: NotStashable::InPlaceOfCommitted,
    })
}

struct Held {
    name: Vec<u8>,
    id: String,
    index: &'static str,
}

/// The files of `ls-files -s -z`, each with its id.
fn entries(listed: &[u8]) -> Vec<(Vec<u8>, String)> {
    let entry = |line: &[u8]| {
        // `<mode> <id> <stage>`, a tab, and the name.
        let mut parts = line.splitn(2, |byte| *byte == b'\t');
        let facts = readable(parts.next()?);
        Some((parts.next()?.to_vec(), facts.split(' ').nth(1)?.to_string()))
    };
    listed.split(|byte| *byte == 0).filter_map(entry).collect()
}

fn listed(names: &[Vec<u8>]) -> Vec<u8> {
    names
        .iter()
        .flat_map(|name| [name.as_slice(), b"\0"].concat())
        .collect()
}

/// Git at work on indexes of this press alone.
struct OnIndexes<'a> {
    turn: &'a Turn,
    top: &'a Path,
    apart: &'a Apart,
}

impl OnIndexes<'_> {
    fn asks(&self, index: &str, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
        answered(run_git_on_index(
            self.top,
            args,
            &self.apart.file(index),
            stdin,
        )?)
    }

    fn writes(&self, index: &str, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
        let index = self.apart.file(index);
        answered(run_git_write_on_index(
            self.turn,
            self.top,
            &[&FLUSHED[..], args].concat(),
            &index,
            stdin,
            &[],
        )?)
    }

    fn tree(&self, index: &str) -> Result<String, String> {
        Ok(readable(&self.writes(index, &["write-tree"], &[])?)
            .trim()
            .to_string())
    }

    /// Lays `names` of `index` out below `folder` as Git writes them into a checkout. It says so of a
    /// file it cannot write, which is then not there.
    fn lays_out(
        &self,
        index: &str,
        folder: &str,
        names: &[Vec<u8>],
        attributes_of: Option<&str>,
    ) -> Result<(), String> {
        if names.is_empty() {
            return Ok(());
        }
        let prefix = format!("--prefix={}/", self.apart.file(folder).display());
        let args = ["checkout-index", "--quiet", &prefix, "-z", "--stdin"];
        let source = attributes_of.map(OsString::from);
        let variables = source.map(|source| ("GIT_ATTR_SOURCE", Some(source)));
        run_git_write_on_index(
            self.turn,
            self.top,
            &args,
            &self.apart.file(index),
            &listed(names),
            variables.as_slice(),
        )?;
        Ok(())
    }

    /// The bytes of each file, once it is sure that the stash holds them: Git writes back the same, or
    /// it keeps the text as it is. Refuses for a file of which it does neither.
    fn proved(&self, held: &[Held], is_exact: bool) -> Result<Vec<FileBytes>, Halted> {
        for index in ["changed", "new"] {
            let names: Vec<_> = held.iter().filter(|it| it.index == index).collect();
            let names: Vec<_> = names.into_iter().map(|it| it.name.clone()).collect();
            self.lays_out(index, "back", &names, None)?;
        }
        let files = HeldFiles::of(self.top);
        let back = self.apart.file("back");
        let back = HeldFiles::of(&back);
        let (mut proved, mut converted, mut written, mut replaced) =
            (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for it in held {
            let unread = |error| coded("git-command-failed", error);
            let mine = match Stands::at(&files.path(&it.name)).map_err(unread)? {
                Stands::File(mine) => mine,
                Stands::Other => {
                    replaced.push(readable(&it.name));
                    continue;
                }
                Stands::Nothing => {
                    written.push(readable(&it.name));
                    continue;
                }
            };
            let comes_back = matches!(
                Stands::at(&back.path(&it.name)).map_err(unread)?,
                Stands::File(back) if (&back.digest, back.is_link) == (&mine.digest, mine.is_link)
            );
            if (comes_back && !is_exact) || self.holds(it, &mine)? {
                proved.push(mine);
            } else if self.is_as_stored(it, &mine)? {
                converted.push(readable(&it.name));
            } else {
                written.push(readable(&it.name));
            }
        }
        unless_empty(replaced, |files| BranchRefusal::NotStashable {
            files,
            because: NotStashable::InPlaceOfCommitted,
        })?;
        unless_empty(written, |files| BranchRefusal::BeingWritten { files })?;
        unless_empty(converted, |files| BranchRefusal::Converted { files })?;
        Ok(proved)
    }

    /// Whether Git keeps this very text.
    fn holds(&self, it: &Held, mine: &FileBytes) -> Result<bool, String> {
        let kept = self.asks("changed", &["cat-file", "blob", &it.id], &[])?;
        Ok(sha256_hex(&kept) == mine.digest)
    }

    /// Whether the file is still what Git stored in its own form, so that only the form differs.
    fn is_as_stored(&self, it: &Held, mine: &FileBytes) -> Result<bool, String> {
        if mine.is_link {
            return Ok(false);
        }
        let name = readable(&it.name);
        let asked = run_git(self.top, &["hash-object", "--", &name])?;
        Ok(!asked.success || asked.stdout.trim() == it.id)
    }

    /// Lays out what the last commit has of `names`, by the attributes of that commit where the stash
    /// takes others along.
    fn lays_out_committed(
        &self,
        head: &str,
        names: &[Vec<u8>],
        is_converting_otherwise: bool,
    ) -> Result<(), String> {
        if names.is_empty() {
            return Ok(());
        }
        self.writes("committed", &["read-tree", head], &[])?;
        let source = is_converting_otherwise.then_some(head);
        self.lays_out("committed", "committed-files", names, source)?;
        // Without one of them the place would stay empty, as if the person had deleted the file.
        let laid_out = self.apart.file("committed-files");
        let laid_out = HeldFiles::of(&laid_out);
        let missing = |name: &Vec<u8>| fs::symlink_metadata(laid_out.path(name)).is_err();
        if names.iter().any(missing) {
            return Err(coded("git-command-failed", "git checkout-index"));
        }
        Ok(())
    }

    /// The commits of the stash, as `git stash` builds and names them.
    fn committed(
        &self,
        here: &Here,
        head: &str,
        message: Option<&str>,
        has_new: bool,
    ) -> Result<(String, String), String> {
        let on = here.branch.as_deref().unwrap_or("(no branch)");
        let tip = run_git(
            self.top,
            &["log", "-1", "--no-walk", "--format=%h %s", head],
        )?;
        let tip = format!("{on}: {}", tip.stdout.trim_end());
        let whose = self.whose()?;
        let commit = |tree: &str, parents: &[&str], message: &str| {
            let mut args = [&FLUSHED[..], &whose].concat();
            args.extend(["commit-tree", tree]);
            args.extend(parents.iter().flat_map(|parent| ["-p", parent]));
            args.extend(["-m", message]);
            let made = run_git_write(self.turn, self.top, &args)?;
            if made.success {
                Ok(made.stdout.trim().to_string())
            } else {
                Err(coded("git-command-failed", made.stderr.trim()))
            }
        };
        let index = commit(&self.tree("staged")?, &[head], &format!("index on {tip}"))?;
        let new = if has_new {
            let says = format!("untracked files on {tip}");
            Some(commit(&self.tree("new")?, &[], &says)?)
        } else {
            None
        };
        let message = match message {
            Some(message) => format!("On {on}: {message}"),
            None => format!("WIP on {tip}"),
        };
        let parents: Vec<&str> = [head, &index].into_iter().chain(new.as_deref()).collect();
        let hash = commit(&self.tree("changed")?, &parents, &message)?;
        Ok((hash, message))
    }

    /// Who made it: the person, or the name Git itself gives where it knows none.
    fn whose(&self) -> Result<Vec<&'static str>, String> {
        for who in ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"] {
            if !run_git(self.top, &["var", who])?.success {
                return Ok(vec![
                    "-c",
                    "user.name=git stash",
                    "-c",
                    "user.email=git@stash",
                ]);
            }
        }
        Ok(Vec::new())
    }
}

/// A folder of this press outside the repository, which only the person may look into, and which goes
/// with it.
struct Apart(PathBuf);

const APART: &str = "atlas-stash-";
/// Longer than any press.
const OF_NO_PRESS: Duration = Duration::from_hours(24);

/// Takes away what a crash left: it holds copies of the person's files.
fn sweep(within: &Path, now: SystemTime) {
    for entry in fs::read_dir(within).into_iter().flatten().flatten() {
        let is_ours = entry.file_name().to_string_lossy().starts_with(APART);
        let age = || {
            now.duration_since(entry.metadata().ok()?.modified().ok()?)
                .ok()
        };
        if is_ours && age().is_some_and(|age| age > OF_NO_PRESS) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

impl Apart {
    fn new() -> std::io::Result<Self> {
        // Nobody can have made it ready before.
        let name = format!("{APART}{}", Uuid::new_v4());
        let within = confined_files::real_path(&std::env::temp_dir())?;
        sweep(&within, SystemTime::now());
        let folder = within.join(name);
        private_folder(&folder)?;
        Ok(Self(folder))
    }

    fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    /// The committed file `name`, where there is one.
    fn committed(&self, name: &[u8]) -> Result<Option<(PathBuf, FileBytes)>, String> {
        let path = HeldFiles::of(&self.file("committed-files")).path(name);
        match Stands::at(&path) {
            Ok(Stands::File(bytes)) => Ok(Some((path, bytes))),
            Ok(_) => Ok(None),
            Err(error) => Err(coded("git-command-failed", error)),
        }
    }
}

impl Drop for Apart {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Git looks into a file that is as new as its index, so the copy keeps the time.
fn copied_index(index: &Path, copy: &Path) -> std::io::Result<()> {
    let written = match fs::metadata(index) {
        Err(error) if super::file_bytes::is_nothing(&error) => return Ok(()),
        found => found?.modified()?,
    };
    fs::copy(index, copy)?;
    fs::File::options()
        .write(true)
        .open(copy)?
        .set_modified(written)
}
