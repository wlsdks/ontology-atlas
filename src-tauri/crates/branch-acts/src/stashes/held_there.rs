//! Whether a folder has already what a commit of Atlas's holds, and the room for it in a new one.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use git_calls::runner::{file_names, run_git_with_input};
use shown_changes::held_files::{HeldFiles, bytes_of, readable};

use super::Stash;

const NOTHING: &str = "000000";

/// A name with the text it has in one of the held trees; `None` where it is deleted there.
struct Wanted {
    name: Vec<u8>,
    id: Option<String>,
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
                .map(|(name, id)| Wanted { name, id: Some(id) }),
        );
    }
    let staged = entries(top, &["ls-files", "-s", "-z"])?;
    let committed = entries(top, &["ls-tree", "-r", "-z", "--full-tree", "HEAD"])?;
    let names: BTreeSet<_> = wanted.iter().map(|it| it.name.as_slice()).collect();
    let on_disk = texts_on_disk(top, &names)?;
    let is_there = |it: &Wanted| match &it.id {
        None => !on_disk.contains_key(it.name.as_slice()) || !committed.contains_key(&it.name),
        Some(id) => {
            on_disk.get(it.name.as_slice()) == Some(id)
                || staged.get(&it.name) == Some(id)
                || committed.get(&it.name) == Some(id)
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
        let (mode, id) = (facts.next(), facts.nth(1));
        Wanted {
            name: name.clone(),
            id: id.filter(|_| mode != Some(NOTHING)).map(String::from),
        }
    });
    Ok(wanted.collect())
}

/// The names of a tree or of the index, each with the id of its text.
fn entries(top: &Path, ask: &[&str]) -> Result<BTreeMap<Vec<u8>, String>, String> {
    let listed = file_names(top, ask)?;
    let entry = |line: &Vec<u8>| {
        // `<mode> <kind> <id>` or `<mode> <id> <stage>`, a tab, and the name, which may hold a tab itself.
        let mut parts = line.splitn(2, |byte| *byte == b'\t');
        let facts = readable(parts.next()?);
        let id = facts.split(' ').find(|part| part.len() >= 40)?;
        Some((parts.next()?.to_vec(), id.to_string()))
    };
    Ok(listed.iter().filter_map(entry).collect())
}

/// The id Git would give the text of each file of `names` that stands in `top`.
fn texts_on_disk<'a>(
    top: &Path,
    names: &BTreeSet<&'a [u8]>,
) -> Result<BTreeMap<&'a [u8], String>, String> {
    let files = HeldFiles::of(top);
    let (mut regular, mut ids) = (Vec::new(), BTreeMap::new());
    for name in names {
        let place = files.path(name);
        match fs::symlink_metadata(&place) {
            // Git is given one name a line.
            Ok(found) if found.is_file() && !name.contains(&b'\n') => regular.push(*name),
            Ok(found) if found.is_symlink() => {
                let leads = fs::read_link(&place).map_err(|error| error.to_string())?;
                let asked = ["hash-object", "--stdin"];
                let said = run_git_with_input(top, &asked, &bytes_of(leads.as_os_str()))?;
                ids.insert(*name, readable(&said.stdout).trim().to_string());
            }
            Ok(_) => {
                ids.insert(*name, String::new());
            }
            Err(_) => {}
        }
    }
    if regular.is_empty() {
        return Ok(ids);
    }
    let asked = [regular.join(&b'\n'), b"\n".to_vec()].concat();
    let said = run_git_with_input(top, &["hash-object", "--stdin-paths"], &asked)?;
    let hashed = readable(&said.stdout);
    let hashed: Vec<_> = hashed.lines().collect();
    if hashed.len() != regular.len() {
        return Err("a file was not read".into());
    }
    ids.extend(
        regular
            .into_iter()
            .zip(hashed.into_iter().map(String::from)),
    );
    Ok(ids)
}

/// Takes away the new files of a folder made in this very press where `stash` has files of the same name:
/// the repository's own hook wrote them a moment ago, and the held ones are the person's.
pub(super) fn make_way(top: &Path, stash: &Stash) -> Result<(), String> {
    let Some(new) = &stash.new else {
        return Ok(());
    };
    let committed = entries(top, &["ls-files", "-s", "-z"])?;
    let files = HeldFiles::of(top);
    for name in entries(top, &["ls-tree", "-r", "-z", "--full-tree", new])?.keys() {
        let place = files.path(name);
        let is_below_a_link = place
            .ancestors()
            .skip(1)
            .take_while(|above| *above != top)
            .any(Path::is_symlink);
        if !committed.contains_key(name) && !is_below_a_link && !place.is_dir() {
            // One that stays is in the way, and all of the stash is held still.
            let _ = fs::remove_file(place);
        }
    }
    Ok(())
}
