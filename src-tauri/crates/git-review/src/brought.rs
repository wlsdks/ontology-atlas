//! The files a merge writes, and which of them lie in the folder with its text and in no commit: a merge
//! that was given up or cut off can leave them, and nobody's work is in them.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use shown_changes::held_files::readable;

use crate::runner::{file_names, run_git, run_git_with_input};

/// By name `<mode> <id>` of what the merge makes of each file; empty where it takes the file away.
pub struct Brought(BTreeMap<Vec<u8>, Vec<u8>>);

impl Brought {
    /// What differs from the commit `head` in `tree`, a tree or a commit.
    pub fn of(top: &Path, head: &str, tree: &str) -> Result<Self, String> {
        let ask = [
            "diff-tree",
            "-r",
            "-z",
            "--raw",
            "--no-abbrev",
            "--no-renames",
            head,
            tree,
        ];
        let found = file_names(top, &ask)?;
        let (pairs, _) = found.as_chunks::<2>();
        let made = |raw: &[u8]| {
            // `:<mode> <mode> <id> <id> <how>`
            let fields: Vec<&[u8]> = raw.split(|byte| *byte == b' ').collect();
            match fields[..] {
                [_, mode, _, id, _] if mode != b"000000" => [mode, b" ", id].concat(),
                _ => Vec::new(),
            }
        };
        let all = pairs.iter().map(|[raw, name]| (name.clone(), made(raw)));
        Ok(Self(all.collect()))
    }

    pub fn names(&self) -> BTreeSet<String> {
        self.0.keys().map(|name| readable(name)).collect()
    }

    /// The files the merge takes away.
    pub fn taken(&self) -> impl Iterator<Item = &[u8]> {
        let taken = self.0.iter().filter(|(_, made)| made.is_empty());
        taken.map(|(name, _)| name.as_slice())
    }

    /// Those on disk as the merge writes them, or gone where it takes them away, of the ones `is_asked`.
    /// A link and a name with a line break or quotes are left out.
    pub fn left(
        &self,
        top: &Path,
        is_asked: impl Fn(&String) -> bool,
    ) -> Result<BTreeSet<String>, String> {
        let mut left = BTreeSet::new();
        let mut asked = Vec::new();
        for (name, made) in &self.0 {
            let name = readable(name);
            if !is_asked(&name) {
                continue;
            }
            match fs::symlink_metadata(top.join(&name)) {
                Err(_) if made.is_empty() => {
                    left.insert(name);
                }
                Ok(stands) if stands.is_file() && !name.contains(['\n', '"']) => {
                    asked.push((name, made));
                }
                _ => {}
            }
        }
        if asked.is_empty() {
            return Ok(left);
        }
        let lines: String = asked.iter().flat_map(|(name, _)| [name, "\n"]).collect();
        let ids = run_git_with_input(top, &["hash-object", "--stdin-paths"], lines.as_bytes())?;
        if ids.success() {
            let ids = ids.stdout.split(|byte| *byte == b'\n');
            let is_as_made = |made: &[u8], id: &[u8]| !id.is_empty() && made.ends_with(id);
            let alike = asked
                .into_iter()
                .zip(ids)
                .filter(|((_, made), id)| is_as_made(made, id));
            left.extend(alike.map(|((name, _), _)| name));
        }
        Ok(left)
    }
}

/// The files with the very text of one of the noted `trees`, and another than the last commit has.
pub fn left_of(top: &Path, trees: &[String]) -> Result<BTreeSet<String>, String> {
    let mut left = BTreeSet::new();
    for tree in trees {
        let object = format!("{tree}^{{tree}}");
        // One Git cleared away can be compared with no more.
        if run_git(top, &["rev-parse", "--verify", "-q", &object])?.success {
            let brought = Brought::of(top, "HEAD", &object)?;
            left.extend(brought.left(top, |name| fs::symlink_metadata(top.join(name)).is_ok())?);
        }
    }
    Ok(left)
}
