//! Whether a folder has already what a commit of Atlas's holds, and the room for it in a new one.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use git_calls::runner::{file_names, run_git_with_input};
use shown_changes::held_files::{HeldFiles, bytes_of, readable};

use super::Stash;
use super::holding::Into;

const NOTHING: &str = "000000";

const FILE: &str = "100644";
const PROGRAM: &str = "100755";
const LINK: &str = "120000";

/// A name with what it is in one of the held trees; `None` where it is deleted there.
struct Wanted {
    name: Vec<u8>,
    is: Option<Is>,
}

/// The id of a text, and whether it is a program or a link, as Git writes that.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Is {
    mode: String,
    id: String,
}

impl Is {
    fn new(mode: &str, id: &str) -> Self {
        let (mode, id) = (mode.to_string(), id.trim().to_string());
        Self { mode, id }
    }
}

/// Whether nothing of `stash` is missing in the worktree `top`: each text it holds is in the file of that
/// name, is staged for it, or is what the newest commit has. So it is where a press was cut off, and
/// where the person committed the files since.
pub(super) fn has_all_of(top: &Path, stash: &Stash) -> bool {
    is_nothing_missing(top, stash).unwrap_or(false)
}

fn is_nothing_missing(top: &Path, stash: &Stash) -> Result<bool, String> {
    let mut wanted = Vec::new();
    for tree in [&stash.hash, &stash.index] {
        wanted.extend(changed_between(top, &stash.base, tree)?);
    }
    if let Some(new) = &stash.new {
        let new = entries(top, &["ls-tree", "-r", "-z", "--full-tree", new])?;
        wanted.extend(
            new.into_iter()
                .map(|(name, is)| Wanted { name, is: Some(is) }),
        );
    }
    let staged = entries(top, &["ls-files", "-s", "-z"])?;
    let committed = entries(top, &["ls-tree", "-r", "-z", "--full-tree", "HEAD"])?;
    let names: BTreeSet<_> = wanted.iter().map(|it| it.name.as_slice()).collect();
    let on_disk = texts_on_disk(top, &names, &[])?;
    let is_there = |it: &Wanted| match &it.is {
        None => !on_disk.contains_key(it.name.as_slice()) || !committed.contains_key(&it.name),
        Some(is) => {
            on_disk.get(it.name.as_slice()) == Some(is)
                || staged.get(&it.name) == Some(is)
                || committed.get(&it.name) == Some(is)
        }
    };
    Ok(wanted.iter().all(is_there))
}

fn changed_between(top: &Path, base: &str, tree: &str) -> Result<Vec<Wanted>, String> {
    let ask = [
        "diff",
        "--raw",
        "--no-abbrev",
        "-z",
        "--no-renames",
        base,
        tree,
        "--",
    ];
    let said = file_names(top, &ask)?;
    let (pairs, _) = said.as_chunks::<2>();
    let wanted = pairs.iter().map(|[facts, name]| {
        // `:<old mode> <new mode> <old id> <new id> <status>`
        let facts = readable(facts);
        let mut facts = facts.split(' ').skip(1);
        let (mode, id) = (facts.next()?, facts.nth(1)?);
        Some(Wanted {
            name: name.clone(),
            is: (mode != NOTHING).then(|| Is::new(mode, id)),
        })
    });
    let wanted: Option<Vec<_>> = wanted.collect();
    wanted.ok_or_else(|| "a change was not read".into())
}

/// The names of a tree or of the index, each with what it is.
fn entries(top: &Path, ask: &[&str]) -> Result<BTreeMap<Vec<u8>, Is>, String> {
    let listed = file_names(top, ask)?;
    let entry = |line: &Vec<u8>| {
        // `<mode> <kind> <id>` or `<mode> <id> <stage>`, a tab, and the name, which may hold a tab itself.
        let mut parts = line.splitn(2, |byte| *byte == b'\t');
        let facts = readable(parts.next()?);
        let mode = facts.split(' ').next()?;
        let id = facts.split(' ').find(|part| part.len() >= 40)?;
        Some((parts.next()?.to_vec(), Is::new(mode, id)))
    };
    Ok(listed.iter().filter_map(entry).collect())
}

/// What Git would say of each file of `names` that stands in `top`: as it would store the text, or with
/// `--no-filters` as the bytes are.
fn texts_on_disk<'a>(
    top: &Path,
    names: &BTreeSet<&'a [u8]>,
    as_asked: &[&str],
) -> Result<BTreeMap<&'a [u8], Is>, String> {
    let files = HeldFiles::of(top);
    let (mut regular, mut ids) = (Vec::new(), BTreeMap::new());
    for name in names {
        let place = files.path(name);
        match fs::symlink_metadata(&place) {
            // Git is given one name a line.
            Ok(found) if found.is_file() && !name.contains(&b'\n') => {
                regular.push((*name, if is_program(&found) { PROGRAM } else { FILE }));
            }
            Ok(found) if found.is_symlink() => {
                let leads = fs::read_link(&place).map_err(|error| error.to_string())?;
                let asked = ["hash-object", "--stdin"];
                let said = run_git_with_input(top, &asked, &bytes_of(leads.as_os_str()))?;
                ids.insert(*name, Is::new(LINK, &readable(&said.stdout)));
            }
            Ok(_) => {
                ids.insert(*name, Is::new(NOTHING, ""));
            }
            Err(_) => {}
        }
    }
    if regular.is_empty() {
        return Ok(ids);
    }
    let names: Vec<_> = regular.iter().map(|(name, _)| *name).collect();
    let asked = [names.join(&b'\n'), b"\n".to_vec()].concat();
    let ask = [&["hash-object", "--stdin-paths"], as_asked].concat();
    let said = run_git_with_input(top, &ask, &asked)?;
    let hashed = readable(&said.stdout);
    let hashed: Vec<_> = hashed.lines().collect();
    if hashed.len() != regular.len() {
        return Err("a file was not read".into());
    }
    let regular = regular.into_iter().zip(hashed);
    ids.extend(regular.map(|((name, mode), id)| (name, Is::new(mode, id))));
    Ok(ids)
}

#[cfg(unix)]
fn is_program(found: &fs::Metadata) -> bool {
    std::os::unix::fs::PermissionsExt::mode(&found.permissions()) & 0o100 != 0
}

/// Windows has no such mark on a file.
#[cfg(not(unix))]
const fn is_program(_: &fs::Metadata) -> bool {
    false
}

/// Files moved out of the way of held ones, each beside its own place, until the held ones are back.
pub(super) struct MadeWay {
    moved: Vec<Moved>,
}

struct Moved {
    place: PathBuf,
    beside: PathBuf,
    /// Nobody needs it once the held ones are there.
    may_go: bool,
}

impl MadeWay {
    /// Makes room for the new files of `stash` in a folder that a press made, where the repository's own
    /// hook wrote others of the same names. In one that was left half made they may be a person's by now.
    /// One that does not move is in the way, and all of the stash is held still.
    pub(super) fn make(top: &Path, stash: &Stash, into: Into) -> Result<Self, String> {
        let mut moved = Vec::new();
        let Some(new) = stash.new.as_ref().filter(|_| into != Into::Standing) else {
            return Ok(Self { moved });
        };
        let committed = entries(top, &["ls-files", "-s", "-z"])?;
        let held = entries(top, &["ls-tree", "-r", "-z", "--full-tree", new])?;
        let files = HeldFiles::of(top);
        let names = held.keys().map(Vec::as_slice).collect();
        let on_disk = texts_on_disk(top, &names, &["--no-filters"])?;
        for (name, is) in &held {
            let Some(in_the_way) = first_in_the_way(&files, name) else {
                continue;
            };
            if committed.contains_key(in_the_way) {
                continue;
            }
            let is_same = in_the_way == name.as_slice() && on_disk.get(in_the_way) == Some(is);
            let place = files.path(in_the_way);
            if let Some(beside) = put_beside(&place, &stash.hash) {
                moved.push(Moved {
                    place,
                    beside,
                    may_go: into == Into::New || is_same,
                });
            }
        }
        Ok(Self { moved })
    }

    /// The held ones are there: what nobody needs goes, and what differs stays beside.
    pub(super) fn settle(self) {
        for it in self.moved.into_iter().filter(|it| it.may_go) {
            let _ = fs::remove_file(it.beside);
        }
    }

    /// The held ones are not there: each file has its place again, unless Git wrote another by then.
    pub(super) fn undo(self) {
        for it in self.moved {
            if fs::symlink_metadata(&it.place).is_err() {
                let _ = fs::rename(it.beside, it.place);
            }
        }
    }
}

/// The first part of the way to `name` that is no folder: the file itself, or a file or a link where a
/// folder has to be.
fn first_in_the_way<'a>(files: &HeldFiles, name: &'a [u8]) -> Option<&'a [u8]> {
    let ends = (0..name.len()).filter(|at| name.get(*at) == Some(&b'/'));
    ends.chain([name.len()])
        .filter_map(|end| name.get(..end))
        .find(|part| fs::symlink_metadata(files.path(part)).is_ok_and(|found| !found.is_dir()))
}

/// `words.json` becomes `words.json.before-1a2b3c4d5e6f`, and never takes the place of another.
fn put_beside(place: &Path, commit: &str) -> Option<PathBuf> {
    let named = |more: &str| {
        let mut beside = place.as_os_str().to_os_string();
        beside.push(format!(
            ".before-{}{more}",
            commit.get(..12).unwrap_or(commit)
        ));
        PathBuf::from(beside)
    };
    let beside = ["", "-2", "-3", "-4"]
        .map(named)
        .into_iter()
        .find(|beside| fs::symlink_metadata(beside).is_err())?;
    fs::rename(place, &beside).ok().map(|()| beside)
}
