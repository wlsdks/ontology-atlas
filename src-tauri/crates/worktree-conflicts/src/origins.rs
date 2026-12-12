//! Where the texts of a colliding file come from. Git follows renames, of files and of whole
//! folders, so what it stopped on under one name may hold lines a side had under another.

use std::collections::{BTreeMap, BTreeSet};

use hardened_git::CommitId;

use crate::detail::Sides;
use crate::git::{Git, NoAnswer};
use crate::trial::{Entry, Stages};

/// A path's blobs at one merge base and on one side; `None` where it is not there.
#[derive(Debug, PartialEq, Eq)]
struct Change {
    before: Option<String>,
    after: Option<String>,
}

/// What one side changed since each merge base. Several changes of a path come from several bases.
type Changes = BTreeMap<Vec<u8>, Vec<Change>>;

#[derive(Debug, Default)]
pub(crate) struct Origins {
    a: Changes,
    b: Changes,
}

impl Origins {
    /// Measured from the two commits' own merge bases: a branch that grew out of the other shares
    /// commits with it that the base branch lacks.
    pub(crate) fn read(git: &Git, sides: &Sides<'_>) -> Result<Self, NoAnswer> {
        let (a, b) = (sides.a.as_str(), sides.b.as_str());
        let bases = git.run(&["merge-base", "--all", a, b], None)?;
        let bases: Vec<CommitId> = bases
            .stdout_text()
            .lines()
            .filter_map(CommitId::new)
            .collect();
        // `<commit> <parent>` compares the commit with that parent, whatever its own are.
        let asked: String = [a, b]
            .iter()
            .flat_map(|side| bases.iter().map(move |base| (side, base)))
            .map(|(side, base)| format!("{side} {}\n", base.as_str()))
            .collect();
        let args = [
            "diff-tree",
            "--stdin",
            "-r",
            "--raw",
            "--no-abbrev",
            "--no-renames",
            "--ignore-submodules=none",
            "-z",
        ];
        let output = git.run(&args, Some(asked.as_bytes()))?;
        if bases.is_empty() || !output.success() {
            return Err(NoAnswer);
        }
        Self::parse(&output.stdout, a, b).ok_or(NoAnswer)
    }

    /// `<commit>`, then `:<mode> <mode> <blob> <blob> <letter>` and the path per change, each ended
    /// by a NUL.
    fn parse(printed: &[u8], a: &str, b: &str) -> Option<Self> {
        let mut origins = Self::default();
        let mut of_a = true;
        let mut fields = printed.split(|byte| *byte == 0).filter(|it| !it.is_empty());
        while let Some(field) = fields.next() {
            let field = String::from_utf8_lossy(field);
            let Some(facts) = field.strip_prefix(':') else {
                of_a = match field.trim() {
                    commit if commit == a => true,
                    commit if commit == b => false,
                    _ => return None,
                };
                continue;
            };
            let mut facts = facts.split(' ').skip(2);
            let mut blob = || {
                let blob = facts.next()?;
                Some(blob.bytes().any(|digit| digit != b'0').then(|| blob.into()))
            };
            let (before, after) = (blob()?, blob()?);
            let side = if of_a { &mut origins.a } else { &mut origins.b };
            let changes = side.entry(fields.next()?.to_vec()).or_default();
            changes.push(Change { before, after });
        }
        Some(origins)
    }

    fn all(&self) -> impl Iterator<Item = (&Vec<u8>, &Change)> {
        let of_side = |side| {
            let side: &Changes = side;
            side.iter()
                .flat_map(|(path, changes)| changes.iter().map(move |change| (path, change)))
        };
        of_side(&self.a).chain(of_side(&self.b))
    }

    /// Whether `path` is missing from a merge base and a side added it.
    fn is_added(&self, path: &Vec<u8>) -> bool {
        let of_path = [self.a.get(path), self.b.get(path)].into_iter().flatten();
        of_path.flatten().any(|change| change.before.is_none())
    }

    /// Whether each text is the one its commit has under `path` itself.
    fn are_its_own(&self, path: &Vec<u8>, stages: &Stages) -> bool {
        let changes_of = |side: &Changes, is_it: &dyn Fn(&Change) -> bool| {
            side.get(path)
                .is_some_and(|changes| changes.iter().any(is_it))
        };
        let on_side = |side: &Changes, entry: &Option<Entry>| match entry {
            Some(entry) => changes_of(side, &|change| change.after.as_ref() == Some(&entry.blob)),
            None => true,
        };
        let before = match &stages.before {
            Some(entry) => [&self.a, &self.b].into_iter().any(|side| {
                changes_of(side, &|change| change.before.as_ref() == Some(&entry.blob))
            }),
            None => true,
        };
        before && on_side(&self.a, &stages.a) && on_side(&self.b, &stages.b)
    }

    /// The name before one side renamed the file: one a side deleted, with the text before both.
    pub(crate) fn old_name(&self, path: &Vec<u8>, stages: &Stages) -> Option<&Vec<u8>> {
        let before = &stages.before.as_ref()?.blob;
        if self.are_its_own(path, stages) {
            return None;
        }
        self.all()
            .find(|(_, change)| change.after.is_none() && change.before.as_ref() == Some(before))
            .map(|(name, _)| name)
    }

    /// Whether a text of the file may be one a side or a merge base has under a name that looks
    /// like it holds secrets. Git does not say which names it followed, so any such name counts
    /// that a rename could start from, which is then gone from a side, or that a side gave a file.
    pub(crate) fn may_hold_secrets(
        &self,
        path: &Vec<u8>,
        stages: &Stages,
        holds_secrets: &dyn Fn(&Vec<u8>) -> bool,
    ) -> bool {
        let are_its_own = self.are_its_own(path, stages);
        if are_its_own && !self.is_added(path) {
            return false;
        }
        let could_be_followed: BTreeSet<&Vec<u8>> = self
            .all()
            .filter(|(_, change)| {
                change.after.is_none() || (!are_its_own && change.before.is_none())
            })
            .map(|(name, _)| name)
            .collect();
        could_be_followed.into_iter().any(holds_secrets)
    }
}
