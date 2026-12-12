//! Git's own merge of two commits, tried without a working tree. New objects go into the read's
//! temporary folder; the repository's are read as alternates. The exit status is the verdict: 0
//! merged, 1 stopped on a conflict, anything else says nothing about the two branches.

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::path::Path;

use hardened_git::{CommitId, GitOutput};

use crate::detail::{describe, MergeDrivers, NamedFile, Sides};
use crate::git::{Git, NoAnswer};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Verdict {
    Clean,
    Collides(Vec<NamedFile>),
    /// Git exited without a verdict, or with a conflict that names no file.
    Failed,
}

/// Where a read's trial merges write and read objects, and the merge programs the config names.
pub(crate) struct TrialObjects {
    folder: OsString,
    alternates: OsString,
    merge_drivers: MergeDrivers,
}

impl TrialObjects {
    /// `folder` is an empty folder the caller removes. The repository's own alternates are found
    /// by Git through its object folder.
    pub(crate) fn new(git: &Git, folder: &Path) -> Option<Self> {
        let printed = git.text(&[
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "objects",
        ])?;
        let mut alternates = quoted(printed.strip_suffix('\n').unwrap_or(&printed));
        if let Some(inherited) = git.inherited(ALTERNATES).filter(|list| !list.is_empty()) {
            alternates.push(if cfg!(windows) { ";" } else { ":" });
            alternates.push(inherited);
        }
        Some(Self {
            folder: folder.as_os_str().to_os_string(),
            alternates,
            merge_drivers: MergeDrivers::read(git).ok()?,
        })
    }

    pub(crate) fn merge_drivers(&self) -> &MergeDrivers {
        &self.merge_drivers
    }

    /// Runs with the trial's objects, reading `.gitattributes` from `attributes` instead of from
    /// whatever the repository's folder has checked out (Git 2.41; an older one reads the folder).
    pub(crate) fn run(
        &self,
        git: &Git,
        attributes: &CommitId,
        args: &[&str],
        stdin: Option<&[u8]>,
    ) -> Result<GitOutput, NoAnswer> {
        git.run_in(
            git.root(),
            args,
            stdin,
            &[
                ("GIT_OBJECT_DIRECTORY", &self.folder),
                (ALTERNATES, &self.alternates),
                ("GIT_ATTR_SOURCE", OsStr::new(attributes.as_str())),
            ],
        )
    }
}

const ALTERNATES: &str = "GIT_ALTERNATE_OBJECT_DIRECTORIES";

/// The list separates folders by `:` (`;` on Windows), which a folder's name may hold, so it is
/// written quoted.
fn quoted(folder: &str) -> OsString {
    let escaped = folder.replace('\\', "\\\\").replace('"', "\\\"");
    OsString::from(format!("\"{escaped}\""))
}

/// The file of one conflict as each side has it: the stages of Git's index.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Stages {
    pub(crate) before: Option<Entry>,
    pub(crate) a: Option<Entry>,
    pub(crate) b: Option<Entry>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Entry {
    pub(crate) mode: String,
    pub(crate) blob: String,
}

/// Merges the two sides' commits, and describes each file it stopped on. No answer means a run was
/// cut off or printed too much.
pub(crate) fn try_merge(
    git: &Git,
    objects: &TrialObjects,
    sides: &Sides<'_>,
) -> Result<Verdict, NoAnswer> {
    let output = objects.run(
        git,
        sides.a,
        &[
            "merge-tree",
            "--write-tree",
            "--no-messages",
            "-z",
            sides.a.as_str(),
            sides.b.as_str(),
        ],
        None,
    )?;
    match output.code {
        Some(0) => Ok(Verdict::Clean),
        Some(1) => {
            let stopped_on = conflicts(&output.stdout, [sides.a.as_str(), sides.b.as_str()]);
            if stopped_on.is_empty() {
                return Ok(Verdict::Failed);
            }
            describe(git, objects, sides, &stopped_on).map(Verdict::Collides)
        }
        _ => Ok(Verdict::Failed),
    }
}

/// `<tree>`, then `<mode> <blob> <stage>\t<path>` per stage, each ended by a NUL.
fn conflicts(printed: &[u8], sides: [&str; 2]) -> BTreeMap<Vec<u8>, Stages> {
    let mut files: BTreeMap<Vec<u8>, Stages> = BTreeMap::new();
    for row in printed.split(|byte| *byte == 0).skip(1) {
        let Some(tab) = row.iter().position(|byte| *byte == b'\t') else {
            continue;
        };
        let facts = String::from_utf8_lossy(row.get(..tab).unwrap_or_default());
        let mut facts = facts.split(' ');
        let (Some(mode), Some(blob), Some(stage)) = (facts.next(), facts.next(), facts.next())
        else {
            continue;
        };
        let stages = files
            .entry(own_name(row.get(tab + 1..).unwrap_or_default(), sides).to_vec())
            .or_default();
        let slot = match stage {
            "1" => &mut stages.before,
            "2" => &mut stages.a,
            _ => &mut stages.b,
        };
        *slot = Some(Entry {
            mode: mode.to_string(),
            blob: blob.to_string(),
        });
    }
    files
}

/// A file that meets a folder of its name is listed as `<path>~<commit>`, with `_<number>` after it
/// when that is taken too.
fn own_name<'a>(listed: &'a [u8], sides: [&str; 2]) -> &'a [u8] {
    let Some(mark) = listed.iter().rposition(|byte| *byte == b'~') else {
        return listed;
    };
    let (path, after) = listed.split_at(mark);
    let after = after.get(1..).unwrap_or_default();
    let is_side = |side: &str| {
        after
            .strip_prefix(side.as_bytes())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(b"_"))
    };
    if sides.into_iter().any(is_side) {
        path
    } else {
        listed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_alternate_folder_whose_name_holds_the_separator_stays_one_folder() {
        assert_eq!(quoted("/a:b/objects"), "\"/a:b/objects\"");
        assert_eq!(quoted("C:\\r \"x\""), "\"C:\\\\r \\\"x\\\"\"");
    }

    #[test]
    fn a_path_with_spaces_tabs_and_other_bytes_is_one_file() {
        let printed =
            b"tree\x00100644 aa 1\tn \ta\xff\x00100644 bb 2\tn \ta\xff\x00100644 cc 3\tn \ta\xff\x00";
        let files = conflicts(printed, ["1a", "2b"]);
        assert_eq!(files.len(), 1);
        let stages = &files[&b"n \ta\xff".to_vec()];
        assert!(stages.before.is_some() && stages.a.is_some() && stages.b.is_some());
        assert!(conflicts(b"tree\0", ["1a", "2b"]).is_empty());
    }

    #[test]
    fn a_file_listed_beside_a_folder_of_its_name_has_its_own_name() {
        for (listed, name) in [
            ("lib~1a", "lib"),
            ("a~b/lib~2b_0", "a~b/lib"),
            ("notes~", "notes~"),
            ("lib~1abc", "lib~1abc"),
            ("lib", "lib"),
        ] {
            let found = own_name(listed.as_bytes(), ["1a", "2b"]);
            assert_eq!(found, name.as_bytes(), "{listed}");
        }
    }
}
