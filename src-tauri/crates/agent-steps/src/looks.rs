//! How a worktree stood at two moments, and what is not the same.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

use agent_undo::ContentStore;
use confined_files::{FileStamp, now_nanoseconds, sha256_hex};

use crate::files::{
    FileKind, Stands, changed_since, folder_made_since, is_from_before, rights, stamp, stands,
    stood_at,
};
use crate::git::{Answer, Differs, Git, NoAnswer};
use crate::homes::Homes;
use crate::secrets::Secrets;
use crate::step::{FileCopy, StepFile};
use crate::step_log::now_ms;

/// New bytes that one look copies. What is past them is told as changed and has no way back.
const MOST_OF_A_LOOK: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Look {
    /// When it began, in milliseconds since 1970.
    pub(crate) at: i64,
    /// When it was over. A call that waited for it wrote nothing before.
    pub(crate) done: i64,
    pub(crate) differs: Differs,
    /// Those that differ from the commit.
    files: BTreeMap<String, Looked>,
    /// Those whose names or text may hold a secret. No copy is made of them.
    secret: BTreeMap<String, Option<FileStamp>>,
    /// Those that may stand otherwise than the commit has them, and nobody knows how.
    overlooked: BTreeSet<String>,
    pub(crate) homes: Homes,
}

/// The times of a disk may lie so many milliseconds behind the clock. On a Mac none of 4,000 writes did.
pub(crate) const DISK_LAGS_BY: i64 = if cfg!(target_os = "macos") { 0 } else { 20 };

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Looked {
    copy: Option<FileCopy>,
    stamp: Option<FileStamp>,
    rights: Option<u32>,
    /// It stood there before Git showed it, or may have, so it is not copied: the sum of its bytes.
    stood: Option<String>,
    /// Whether nobody can say that it did.
    is_unsure: bool,
}

impl Looked {
    fn is_as(&self, other: &Self) -> bool {
        let is_known = |one: &Self| one.copy.as_ref().is_none_or(|copy| copy.hash.is_some());
        self.copy == other.copy && (is_known(self) || self.stamp == other.stamp)
    }

    fn hash(&self) -> Option<&str> {
        self.copy.as_ref()?.hash.as_deref()
    }
}

/// What changed between two looks.
#[derive(Debug, Default)]
pub(crate) struct Changed {
    pub(crate) files: Vec<StepFile>,
    /// Two names of one file on the disk, where nobody can say which of them went.
    pub(crate) unsure: Vec<String>,
    pub(crate) was_there: Vec<String>,
    pub(crate) secret_names: u64,
    pub(crate) from_git: u64,
}

impl Changed {
    pub(crate) fn names(&self) -> impl Iterator<Item = &str> {
        let files = self.files.iter().map(|file| &file.path);
        let others = self.unsure.iter().chain(&self.was_there);
        files.chain(others).map(String::as_str)
    }
}

pub(crate) struct Looker<'a> {
    pub(crate) git: Git<'a>,
    pub(crate) copies: &'a ContentStore,
    pub(crate) is_withheld: &'a dyn Fn(&str) -> bool,
}

/// What is remembered of the files of a worktree from look to look.
#[derive(Default)]
pub(crate) struct Known {
    /// The copies of those that were not written since.
    copies: HashMap<String, (FileStamp, FileCopy)>,
    pub(crate) secrets: Secrets,
    /// The names that Git ignored at a look, one with a slash at its end for a folder with all that is in it.
    ignored: BTreeSet<String>,
}

/// Names of ignored files that are remembered from look to look. Past it only those of the last look are.
const MOST_IGNORED: usize = 200_000;

/// Whether a file that shows now stood in the folder before, where nobody saw it.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Stood {
    Surely,
    /// The folder it lies in was ignored whole, and nobody listed what was in it.
    MayBe,
}

impl Known {
    fn remembers(&mut self, ignored: BTreeSet<String>) {
        if self.ignored.len() + ignored.len() > MOST_IGNORED {
            self.ignored = ignored;
        } else {
            self.ignored.extend(ignored);
        }
    }

    /// Whoever writes a file anew, as `sed -i` does, gives it a new time of its making. So a file is known by
    /// its name too.
    fn stood(&self, top: &Path, name: &str, at: i64) -> Option<Stood> {
        if self.ignored.contains(name) || stood_at(top, name, at) {
            return Some(Stood::Surely);
        }
        let mut folders = name.match_indices('/').map(|(end, _)| name.get(..=end));
        let is_in_one = folders.any(|one| one.is_some_and(|one| self.ignored.contains(one)));
        is_in_one.then_some(Stood::MayBe)
    }
}

/// A file on both sides.
struct Side<'a> {
    name: &'a str,
    before: Looked,
    after: Looked,
}

impl Side<'_> {
    fn is_changed(&self) -> bool {
        !self.before.is_as(&self.after)
    }
}

/// Whether what stands in the file was written before `at`, and so by no call that waited until then.
fn is_older_than(top: &Path, side: &Side<'_>, at: i64) -> bool {
    side.after.copy.is_some() && !changed_since(top, side.name, at)
}

/// Of a file that is not copied.
fn not_copied(top: &Path, name: &str, stood: Stood) -> Looked {
    let stands = stands(top, name);
    let (kind, sum) = match &stands {
        Stands::NoFile => return Looked::default(),
        Stands::NotRead { kind } => (*kind, String::new()),
        Stands::File { kind, bytes } => (*kind, sha256_hex(bytes)),
    };
    Looked {
        copy: Some(FileCopy { kind, hash: None }),
        stamp: stamp(top, name),
        rights: rights(top, name),
        stood: Some(sum),
        is_unsure: stood == Stood::MayBe,
    }
}

impl Looker<'_> {
    /// Whether the copy that was made was not swept since.
    fn still_holds(&self, copy: &FileCopy) -> bool {
        let hash = copy.hash.as_deref();
        hash.is_none_or(|hash| self.copies.length_of(hash).is_some())
    }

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

    /// `before` is the look since which nobody but the calls that ran is known to have worked here.
    pub(crate) fn look(&self, known: &mut Known, before: Option<&Look>) -> Answer<Look> {
        let top = self.git.top;
        let at = now_ms();
        let (differs, hidden) = self.git.shown_and_hidden()?;
        let mut ignored = hidden.ignored;
        let mut files = BTreeMap::new();
        let mut secret = BTreeMap::new();
        let mut to_read = Vec::new();
        for name in &differs.names {
            let read_at = now_nanoseconds();
            let now = stamp(top, name);
            if (self.is_withheld)(name) {
                secret.insert(name.clone(), now);
                continue;
            }
            let earlier = before.and_then(|before| before.files.get(name));
            match (known.copies.get(name), now, earlier) {
                (Some((then, copy)), Some(now), _) if *then == now && self.still_holds(copy) => {
                    let looked = Looked {
                        copy: Some(copy.clone()),
                        stamp: Some(now),
                        rights: rights(top, name),
                        ..Looked::default()
                    };
                    files.insert(name.clone(), looked);
                }
                (_, now, Some(earlier)) if earlier.stood.is_some() && earlier.stamp == now => {
                    files.insert(name.clone(), earlier.clone());
                }
                _ => to_read.push((name, read_at, now)),
            }
        }
        let stood = self.stood_unseen(before, &to_read, known)?;
        if !to_read.is_empty() || !known.secrets.has_gathered() {
            let names = differs.names.iter().cloned();
            let head = differs.head.as_deref();
            known
                .secrets
                .gather(&self.git, self.is_withheld, head, names, &ignored)?;
        }
        ignored.extend(differs.others.iter().cloned());
        known.remembers(ignored);
        let mut copied: u64 = 0;
        for (name, read_at, now) in to_read {
            if let Some(stood) = stood.get(name.as_str()) {
                files.insert(name.clone(), not_copied(top, name, *stood));
                continue;
            }
            let is_too_much = now.is_some_and(|now| copied + now.size() > MOST_OF_A_LOOK);
            let stands = if is_too_much {
                Stands::NotRead {
                    kind: FileKind::Plain,
                }
            } else {
                stands(top, name)
            };
            if let Stands::File { bytes, .. } = &stands {
                if known.secrets.holds(bytes) {
                    secret.insert(name.clone(), now);
                    continue;
                }
                copied += bytes.len() as u64;
            }
            let copy = self.copied(stands)?;
            match (now, &copy) {
                (Some(now), Some(copy))
                    if now.is_settled_at(read_at) && stamp(top, name) == Some(now) =>
                {
                    known.copies.insert(name.clone(), (now, copy.clone()));
                }
                _ => {
                    known.copies.remove(name);
                }
            }
            let looked = Looked {
                copy,
                stamp: now,
                rights: rights(top, name),
                ..Looked::default()
            };
            files.insert(name.clone(), looked);
        }
        known.copies.retain(|name, _| files.contains_key(name));
        Ok(Look {
            at,
            done: now_ms() - DISK_LAGS_BY,
            differs,
            files,
            secret,
            overlooked: hidden.overlooked,
            homes: hidden.homes,
        })
    }

    /// Those that stood in the folder at the look before, where it did not show them: Git ignored them, or
    /// they lay elsewhere. A file that had its name then is none of them, but where one of those took its place.
    fn stood_unseen(
        &self,
        before: Option<&Look>,
        names: &[(&String, i128, Option<FileStamp>)],
        known: &Known,
    ) -> Answer<BTreeMap<String, Stood>> {
        let Some(before) = before else {
            return Ok(BTreeMap::new());
        };
        let is_from_before = |name: &str| is_from_before(self.git.top, name, before.at);
        let stood: BTreeMap<&str, Stood> = names
            .iter()
            .filter(|(name, _, now)| {
                let is_as_it_was = before.files.get(*name).is_some_and(|one| one.stamp == *now);
                before.has_no_file(name) != Some(false) || (!is_as_it_was && is_from_before(name))
            })
            .filter_map(|(name, ..)| {
                Some((name.as_str(), known.stood(self.git.top, name, before.at)?))
            })
            .collect();
        let clean = stood.keys().copied();
        let clean: Vec<&str> = clean
            .filter(|name| before.has_no_file(name).is_none())
            .collect();
        let committed = match &before.differs.head {
            Some(head) if !clean.is_empty() => self.git.names_of(head, &clean)?,
            _ => BTreeSet::new(),
        };
        let stood = stood
            .into_iter()
            .filter(|(name, _)| !committed.contains(*name) || is_from_before(name));
        Ok(stood
            .map(|(name, stood)| (name.to_owned(), stood))
            .collect())
    }

    pub(crate) fn changed(
        &self,
        before: &Look,
        after: &mut Look,
        known: &mut Known,
    ) -> Answer<Changed> {
        let mut found = Changed::default();
        let secret: BTreeSet<String> = before
            .secret
            .keys()
            .chain(after.secret.keys())
            .cloned()
            .collect();
        found.secret_names = secret
            .iter()
            .filter(|name| before.secret.get(*name) != after.secret.get(*name))
            .count() as u64;
        let heads = (
            before.differs.head.as_deref(),
            after.differs.head.as_deref(),
        );
        let between = match heads {
            (Some(one), Some(other)) if one != other => self.git.between(one, other)?,
            _ => BTreeSet::new(),
        };
        let is_open = |name: &&String| !secret.contains(*name) && !(self.is_withheld)(name);
        let names = before.files.keys().chain(after.files.keys());
        let mut names: BTreeSet<&str> = names
            .chain(&between)
            .filter(is_open)
            .map(String::as_str)
            .collect();
        let is_from_git = !between.is_empty() && self.is_from_git(before, after)?;
        if is_from_git {
            let clean = |name: &&str| !after.files.contains_key(*name) && between.contains(*name);
            let came: BTreeSet<&str> = names.iter().copied().filter(clean).collect();
            found.from_git = came.len() as u64;
            names.retain(|name| !came.contains(name));
        }
        if !between.is_empty() {
            let differs = after.differs.names.iter().cloned();
            // What Git ignores was read by the look.
            let ignored = BTreeSet::new();
            known
                .secrets
                .gather(&self.git, self.is_withheld, heads.1, differs, &ignored)?;
        }
        let came = |name: &str| is_from_git && between.contains(name);
        let sides = self.sides(before, after, &names, &came, known)?;
        found.secret_names += (names.len() - sides.len()) as u64;
        let unstashed = self.unstashed(before, after)?;
        let two_names = self.names_of_one_file(&sides);
        let mut gone = self.gone(&sides);
        let mut moved = Vec::new();
        for (at, mut side) in sides.into_iter().enumerate() {
            if !side.is_changed() {
                continue;
            }
            if two_names.contains(&at) {
                found.unsure.push(side.name.to_owned());
                continue;
            }
            if let Some(sum) = side.after.stood.take() {
                let Some(copy) = self.copied_where_known(&side, &sum, &mut gone)? else {
                    let names = if side.after.is_unsure {
                        &mut found.unsure
                    } else {
                        &mut found.was_there
                    };
                    names.push(side.name.to_owned());
                    continue;
                };
                side.after.copy = Some(copy);
                side.after.is_unsure = false;
                moved.push((side.name.to_owned(), side.after.clone()));
                if !side.is_changed() {
                    continue;
                }
            }
            let top = self.git.top;
            let is_moved = moved.iter().any(|(name, _)| name == side.name);
            let is_older = !is_moved && is_older_than(top, &side, before.done);
            let is_told = !before.is_overlooked(side.name) && !unstashed.contains(side.name);
            if is_older || !is_told {
                found.unsure.push(side.name.to_owned());
                continue;
            }
            let is_new = side.before.copy.is_none();
            let made_folder = is_new.then(|| folder_made_since(top, side.name, before.at));
            found.files.push(StepFile {
                path: side.name.to_owned(),
                before: side.before.copy,
                after: side.after.copy,
                rights: side.before.rights,
                made_folder: made_folder.flatten(),
            });
        }
        for (name, looked) in moved {
            after.files.entry(name).and_modify(|one| *one = looked);
        }
        Ok(found)
    }

    /// What stood elsewhere before, where nobody's text is lost with it: it is what the file was, or a file with
    /// these very bytes is gone, as the agent moved it here.
    fn copied_where_known(
        &self,
        side: &Side<'_>,
        sum: &str,
        gone: &mut Vec<String>,
    ) -> Answer<Option<FileCopy>> {
        let is_as_before = side.before.hash() == Some(sum);
        let from = gone.iter().position(|gone| gone == sum);
        let stands = stands(self.git.top, side.name);
        let is_known = is_as_before || from.is_some();
        if !is_known || !matches!(stands, Stands::File { .. }) {
            return Ok(None);
        }
        let copy = self.copied(stands)?;
        let copy = copy.filter(|copy| copy.hash.as_deref() == Some(sum));
        if let Some(from) = from.filter(|_| copy.is_some() && !is_as_before) {
            gone.swap_remove(from);
        }
        Ok(copy)
    }

    /// The files of the stashes that are gone. Whose it was that one held is told by nothing, and with it goes
    /// the last copy.
    fn unstashed(&self, before: &Look, after: &Look) -> Answer<BTreeSet<String>> {
        let mut files = BTreeSet::new();
        for stash in before.homes.stashes.difference(&after.homes.stashes) {
            files.extend(self.git.files_of_stash(stash)?);
        }
        Ok(files)
    }

    /// What each file was then and is now. Those that hold a secret are left out.
    fn sides<'a>(
        &self,
        before: &Look,
        after: &Look,
        names: &BTreeSet<&'a str>,
        came: &dyn Fn(&str) -> bool,
        known: &Known,
    ) -> Answer<Vec<Side<'a>>> {
        let mut most = MOST_OF_A_LOOK;
        let mut of_commit = |look: &Look, is_asked: &dyn Fn(&str) -> bool| {
            let asked = names.iter().copied().filter(|name| is_asked(name));
            let asked: BTreeSet<&str> = asked.collect();
            match &look.differs.head {
                Some(head) if !asked.is_empty() => self.git.as_checked_out(head, &asked, &mut most),
                _ => Ok(BTreeMap::new()),
            }
        };
        let mut old = of_commit(before, &|name| !before.files.contains_key(name))?;
        // A file that came with a commit and was then changed began as that commit has it.
        old.extend(of_commit(after, came)?);
        let mut new = of_commit(after, &|name| !after.files.contains_key(name))?;
        let mut sides = Vec::new();
        for name in names.iter().copied() {
            let (one, other) = (old.remove(name), new.remove(name));
            let holds_a_secret = |stands: &Option<Stands>| {
                let bytes = stands.as_ref().and_then(Stands::bytes);
                bytes.is_some_and(|bytes| known.secrets.holds(bytes))
            };
            if holds_a_secret(&one) || holds_a_secret(&other) {
                continue;
            }
            let earlier = before.files.get(name).filter(|_| !came(name));
            let one = match earlier {
                Some(looked) => looked.clone(),
                None => self.committed(one)?,
            };
            let other = match after.files.get(name) {
                Some(looked) => looked.clone(),
                None => self.clean(name, before, &one, other, known)?,
            };
            sides.push(Side {
                name,
                before: one,
                after: other,
            });
        }
        Ok(sides)
    }

    fn committed(&self, stands: Option<Stands>) -> Answer<Looked> {
        Ok(Looked {
            copy: self.copied(stands.unwrap_or(Stands::NoFile))?,
            ..Looked::default()
        })
    }

    /// Of a file that Git finds as the commit has it, or does not show.
    fn clean(
        &self,
        name: &str,
        before: &Look,
        one: &Looked,
        stands: Option<Stands>,
        known: &Known,
    ) -> Answer<Looked> {
        let top = self.git.top;
        if !matches!(stands, None | Some(Stands::NoFile)) {
            let may_have_stood = one.copy.is_none() || is_from_before(top, name, before.at);
            let stood = may_have_stood.then(|| known.stood(top, name, before.at));
            return match stood.flatten() {
                Some(stood) => Ok(not_copied(top, name, stood)),
                None => self.committed(stands),
            };
        }
        // Git ignores it by now, or it is gone.
        let hidden = not_copied(top, name, Stood::Surely);
        if hidden.copy.is_none() {
            return Ok(hidden);
        }
        let is_same = match (one.hash(), &hidden.stood) {
            (Some(hash), Some(sum)) => hash == sum,
            _ => one.stamp == hidden.stamp,
        };
        Ok(if is_same {
            one.clone()
        } else {
            Looked {
                stood: None,
                ..hidden
            }
        })
    }

    /// Where a disk takes two of the names for one file, and one of them came or went.
    fn names_of_one_file(&self, sides: &[Side<'_>]) -> BTreeSet<usize> {
        let mut by_file: HashMap<(u64, u64), Vec<usize>> = HashMap::new();
        for (at, side) in sides.iter().enumerate() {
            if let Some(stamp) = stamp(self.git.top, side.name) {
                by_file.entry(stamp.identity()).or_default().push(at);
            }
        }
        let comes_or_goes = |at: &usize| {
            let side = sides.get(*at);
            side.is_some_and(|side| side.before.copy.is_none() || side.after.copy.is_none())
        };
        by_file
            .into_values()
            .filter(|names| names.len() > 1 && names.iter().any(comes_or_goes))
            .flatten()
            .collect()
    }

    /// The bytes of the files that are gone from the disk.
    fn gone(&self, sides: &[Side<'_>]) -> Vec<String> {
        let gone = sides
            .iter()
            .filter(|side| side.after.copy.is_none() && stamp(self.git.top, side.name).is_none());
        gone.filter_map(|side| Some(side.before.hash()?.to_owned()))
            .collect()
    }

    /// Whether the commit it stands at now was not made in the meantime alone: a pull, a merge, a switch.
    fn is_from_git(&self, before: &Look, after: &Look) -> Answer<bool> {
        let (Some(one), Some(other)) = (&before.differs.head, &after.differs.head) else {
            return Ok(false);
        };
        // Git tells the time of a commit in whole seconds.
        let began = before.at.div_euclid(1_000);
        let has_switched = before.differs.branch != after.differs.branch;
        Ok(self.git.brought_others(one, other, began)?
            || (has_switched
                && self
                    .git
                    .made_at(&[other])?
                    .get(other)
                    .is_none_or(|made_at| *made_at < began)))
    }
}

impl Look {
    /// Whether Git was told to look past the file, and it did not show then.
    fn is_overlooked(&self, name: &str) -> bool {
        self.overlooked.contains(name) && !self.files.contains_key(name)
    }

    /// Those that differed and were written since they were read.
    pub(crate) fn rewritten(&self, top: &Path) -> impl Iterator<Item = String> {
        let files = self.files.iter();
        let files = files.filter(|(name, looked)| stamp(top, name) != looked.stamp);
        files.map(|(name, _)| name.clone())
    }

    /// The files that were copied, each with the sum of its bytes.
    pub(crate) fn copied(&self) -> impl Iterator<Item = (&str, &String)> {
        let files = self.files.iter();
        files.filter_map(|(name, looked)| {
            Some((name.as_str(), looked.copy.as_ref()?.hash.as_ref()?))
        })
    }

    /// Whether the name differed and had no file. `None` for one that did not differ, and then the commit
    /// says it.
    fn has_no_file(&self, name: &str) -> Option<bool> {
        if self.secret.contains_key(name) {
            return Some(false);
        }
        Some(self.files.get(name)?.copy.is_none())
    }
}
