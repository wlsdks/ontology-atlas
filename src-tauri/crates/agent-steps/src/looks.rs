//! How a worktree stood at two moments, and what is not the same.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use agent_undo::ContentStore;
use confined_files::FileStamp;

use crate::files::{Stands, stamp, stands};
use crate::git::{Answer, Differs, Git, NoAnswer};
use crate::step::{FileCopy, StepFile};

/// New bytes that one look copies. What is past them is told as changed and has no way back.
const MOST_OF_A_LOOK: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Look {
    pub(crate) differs: Differs,
    /// Those that differ from the commit.
    files: BTreeMap<String, Looked>,
    /// Those whose names may hold a secret. Nothing of them is read.
    secret: BTreeMap<String, Option<FileStamp>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Looked {
    copy: Option<FileCopy>,
    stamp: Option<FileStamp>,
}

impl Looked {
    fn is_as(&self, other: &Self) -> bool {
        let is_known = |one: &Self| one.copy.as_ref().is_none_or(|copy| copy.hash.is_some());
        self.copy == other.copy && (is_known(self) || self.stamp == other.stamp)
    }
}

/// What changed between two looks.
#[derive(Debug, Default)]
pub(crate) struct Changed {
    pub(crate) files: Vec<StepFile>,
    pub(crate) secret_names: u64,
    pub(crate) from_git: u64,
}

pub(crate) struct Looker<'a> {
    pub(crate) git: Git<'a>,
    pub(crate) copies: &'a ContentStore,
    pub(crate) is_withheld: &'a dyn Fn(&str) -> bool,
}

/// The copies of files that were not written since.
pub(crate) type Known = HashMap<String, (FileStamp, FileCopy)>;

fn now_ns() -> i128 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |since| {
        i128::try_from(since.as_nanos()).unwrap_or(i128::MAX)
    })
}

impl Looker<'_> {
    fn copied(&self, stands: Stands) -> Answer<Option<FileCopy>> {
        Ok(match stands {
            Stands::NoFile => None,
            Stands::NotRead { kind } => Some(FileCopy { kind, hash: None }),
            Stands::File { kind, bytes } => {
                let hash = self.copies.keep(&bytes).map_err(|_| NoAnswer)?;
                let hash = Some(hash);
                Some(FileCopy { kind, hash })
            }
        })
    }

    pub(crate) fn look(&self, top: &Path, known: &mut Known) -> Answer<Look> {
        let differs = self.git.differs()?;
        let mut files = BTreeMap::new();
        let mut secret = BTreeMap::new();
        let mut copied: u64 = 0;
        for name in &differs.names {
            let read_at = now_ns();
            let now = stamp(top, name);
            if (self.is_withheld)(name) {
                secret.insert(name.clone(), now);
                continue;
            }
            let copy = match (known.get(name), now) {
                (Some((then, copy)), Some(now)) if *then == now => Some(copy.clone()),
                _ if now.is_some_and(|now| copied + now.size() > MOST_OF_A_LOOK) => {
                    self.copied(Stands::NotRead {
                        kind: crate::files::FileKind::Plain,
                    })?
                }
                _ => {
                    let stands = stands(top, name);
                    if let Stands::File { bytes, .. } = &stands {
                        copied += bytes.len() as u64;
                    }
                    self.copied(stands)?
                }
            };
            match (now, &copy) {
                (Some(now), Some(copy))
                    if now.is_settled_at(read_at) && stamp(top, name) == Some(now) =>
                {
                    known.insert(name.clone(), (now, copy.clone()));
                }
                _ => {
                    known.remove(name);
                }
            }
            files.insert(name.clone(), Looked { copy, stamp: now });
        }
        known.retain(|name, _| differs.names.contains(name));
        Ok(Look {
            differs,
            files,
            secret,
        })
    }

    /// `began` is when the first look was made, in milliseconds since 1970.
    pub(crate) fn changed(&self, before: &Look, after: &Look, began: i64) -> Answer<Changed> {
        let mut found = Changed::default();
        let names = before.secret.keys().chain(after.secret.keys());
        let names: BTreeSet<&String> = names.collect();
        found.secret_names = names
            .into_iter()
            .filter(|name| before.secret.get(*name) != after.secret.get(*name))
            .count() as u64;
        let heads = (
            before.differs.head.as_deref(),
            after.differs.head.as_deref(),
        );
        let mut names: BTreeSet<&str> = before
            .files
            .keys()
            .chain(after.files.keys())
            .map(String::as_str)
            .collect();
        let between = match heads {
            (Some(one), Some(other)) if one != other => self.git.between(one, other)?,
            _ => BTreeSet::new(),
        };
        let is_open = |name: &&String| !(self.is_withheld)(name);
        names.extend(between.iter().filter(is_open).map(String::as_str));
        let is_from_git = !between.is_empty() && self.is_from_git(before, after, began)?;
        if is_from_git {
            let clean = |name: &&str| !after.files.contains_key(*name) && between.contains(*name);
            let came: BTreeSet<&str> = names.iter().copied().filter(clean).collect();
            found.from_git = came.len() as u64;
            names.retain(|name| !came.contains(name));
        }
        let of_commit = |head: Option<&str>, look: &Look| {
            let clean = |name: &&str| !look.files.contains_key(*name);
            let asked: BTreeSet<&str> = names.iter().copied().filter(clean).collect();
            match head {
                Some(head) if !asked.is_empty() => self.git.as_checked_out(head, &asked),
                _ => Ok(BTreeMap::new()),
            }
        };
        // A file that came with a commit and was then changed began as that commit has it.
        let mut old = of_commit(heads.0, before)?;
        if is_from_git {
            let changed: BTreeSet<&str> = names
                .iter()
                .copied()
                .filter(|name| between.contains(*name))
                .collect();
            if let (Some(head), false) = (heads.1, changed.is_empty()) {
                old.extend(self.git.as_checked_out(head, &changed)?);
            }
        }
        let mut new = of_commit(heads.1, after)?;
        for name in names {
            let side =
                |look: &Look, clean: &mut BTreeMap<String, Stands>, from_the_commit: bool| {
                    let looked = look.files.get(name).filter(|_| !from_the_commit);
                    looked.cloned().map_or_else(
                        || {
                            let copy = self.copied(clean.remove(name).unwrap_or(Stands::NoFile))?;
                            Ok(Looked { copy, stamp: None })
                        },
                        Ok,
                    )
                };
            let one = side(before, &mut old, is_from_git && between.contains(name))?;
            let other = side(after, &mut new, false)?;
            if !one.is_as(&other) {
                found.files.push(StepFile {
                    path: name.to_owned(),
                    before: one.copy,
                    after: other.copy,
                });
            }
        }
        Ok(found)
    }

    /// Whether the commit it stands at now was not made in the meantime alone: a pull, a merge, a switch.
    fn is_from_git(&self, before: &Look, after: &Look, began: i64) -> Answer<bool> {
        let (Some(one), Some(other)) = (&before.differs.head, &after.differs.head) else {
            return Ok(false);
        };
        // Git tells the time of a commit in whole seconds.
        let began = began.div_euclid(1_000);
        let has_switched = before.differs.branch != after.differs.branch;
        Ok(self.git.brought_others(one, other, began)?
            || (has_switched && self.git.made_at(other)? < began))
    }
}
