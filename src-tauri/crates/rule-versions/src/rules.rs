//! The files Claude Code reads at the root of a project, read whole.

use std::collections::{BTreeMap, VecDeque};
use std::io;
use std::path::{Component, Path, PathBuf};

use confined_files::{
    EntryKind, PlainParts, ProbeFolder, RepositoryFileRefusal, is_credential_name, is_within,
    leads_to_file, real_path, segments_below,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::PLACE;
use crate::brought_in::brought_in;
use crate::read_locks::ReadLocks;

/// As deep as Claude Code follows an `@` from the file it began in.
const DEEPEST: usize = 4;
const LONGEST_FILE: u64 = 4 * 1024 * 1024;
pub(crate) const LONGEST_ALL: usize = 16 * 1024 * 1024;
const MOST_FILES: usize = 2_000;
const DEEPEST_FOLDER: usize = 16;

/// Texts by their path below the root, with `/` between the parts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Rules(BTreeMap<String, Held>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
enum Held {
    Text(String),
    /// Its text was read through a link, at `real` below the root: what keeps that from being read counts also
    /// once the link is gone.
    Behind {
        text: String,
        real: String,
    },
}

impl Held {
    fn text(&self) -> &str {
        let (Self::Text(text) | Self::Behind { text, .. }) = self;
        text
    }

    fn real(&self) -> Option<&str> {
        match self {
            Self::Text(_) => None,
            Self::Behind { real, .. } => Some(real),
        }
    }
}

/// The file that keeps the whole from being saved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotRead {
    /// Below the root.
    pub file: String,
    /// Where it names another file, counted from 1.
    pub line: Option<usize>,
    pub why: WhyNotRead,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNotRead {
    /// A relative `@`, or a link, to what is outside the project: the copy would lose it without a word.
    LeadsOutside,
    /// It brings in a file named like a secret, which Atlas never copies.
    NamesASecret,
    TooLarge,
    Unreadable,
}

impl Rules {
    /// What a run that starts at `root` reads of the project's own, under `locks`. Nothing at all is an answer
    /// too.
    pub fn read(root: &Path, locks: &ReadLocks) -> Result<Self, NotRead> {
        let mut reading = Reading::at(root, locks)?;
        reading.instruction_files()?;
        reading.rule_files(&PLACE[..2], 0)?;
        reading.follow()?;
        Ok(Self(reading.texts))
    }

    /// Without what `locks` keep from being read at `root` by now: from the copy it could be read.
    #[must_use]
    pub fn that_may_be_read(mut self, root: &Path, locks: &ReadLocks) -> Self {
        let real = real_path(root).unwrap_or_else(|_| root.to_owned());
        self.0.retain(|file, held| {
            let leads_to = real_path(&root.join(file)).ok();
            let leads_to = leads_to.and_then(|to| segments_below(&real, &to));
            let leads_to = leads_to.map(|to| to.join("/"));
            let names = [Some(file.as_str()), held.real(), leads_to.as_deref()];
            let mut names = names.into_iter().flatten();
            !names.any(|name| is_locked(locks, [root, &real], name))
        });
        self
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn files(&self) -> impl Iterator<Item = (&str, &str)> {
        self.0
            .iter()
            .map(|(path, held)| (path.as_str(), held.text()))
    }

    /// The same for the same files with the same texts, and for no other.
    pub(crate) fn fingerprint(&self) -> String {
        let mut hash = Sha256::new();
        let mut add = |part: &str| {
            hash.update(part.len().to_be_bytes());
            hash.update(part);
        };
        for (path, held) in &self.0 {
            add(path);
            add(held.text());
            if let Some(real) = held.real() {
                // No path is empty, so this is not the next one.
                add("");
                add(real);
            }
        }
        hash.finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }
}

/// A file whose text is held and whose `@` are still to be followed.
struct ToFollow {
    file: String,
    depth: usize,
}

struct Reading<'a> {
    root: ProbeFolder,
    /// As the caller names it.
    named: &'a Path,
    locks: &'a ReadLocks,
    texts: BTreeMap<String, Held>,
    to_follow: VecDeque<ToFollow>,
    held: usize,
}

impl<'a> Reading<'a> {
    fn at(root: &'a Path, locks: &'a ReadLocks) -> Result<Self, NotRead> {
        Ok(Self {
            root: ProbeFolder::open(root).map_err(|_| unreadable(""))?,
            named: root,
            locks,
            texts: BTreeMap::new(),
            to_follow: VecDeque::new(),
            held: 0,
        })
    }

    /// `AGENTS.md` by itself is read only where no `CLAUDE.md` is.
    fn instruction_files(&mut self) -> Result<(), NotRead> {
        let mut is_one_read = false;
        for file in ["CLAUDE.md", ".claude/CLAUDE.md"] {
            is_one_read |= self.own_file(file)?;
        }
        if !is_one_read {
            self.own_file("AGENTS.md")?;
        }
        Ok(())
    }

    fn is_locked(&self, file: &str, real: &str) -> bool {
        let roots = [self.named, self.root.path()];
        is_locked(self.locks, roots, file) || is_locked(self.locks, roots, real)
    }

    /// Whether it is read there.
    fn own_file(&mut self, file: &str) -> Result<bool, NotRead> {
        let Some(real) = self.leads_to(file)? else {
            return Ok(false);
        };
        if self.is_locked(file, &real) {
            return Ok(false);
        }
        let Some(text) = self.text_at(&real, file)? else {
            return Err(unreadable(file));
        };
        self.hold(file.to_owned(), real, text, 0)?;
        Ok(true)
    }

    fn rule_files(&mut self, folder: &[&str], depth: usize) -> Result<(), NotRead> {
        let shown = folder.join("/");
        let Some(real) = self.leads_to(&shown)? else {
            return Ok(());
        };
        if depth > DEEPEST_FOLDER {
            return Err(unreadable(&shown));
        }
        let names = match self.root.names(&real) {
            Ok(names) => names,
            Err(error) if error.kind() == io::ErrorKind::NotADirectory => return Ok(()),
            Err(_) => return Err(unreadable(&shown)),
        };
        for name in names {
            let name = name.to_str().ok_or_else(|| unreadable(&shown))?;
            let mut below = folder.to_vec();
            below.push(name);
            if below == PLACE {
                continue;
            }
            let file = below.join("/");
            let Some(real) = self.leads_to(&file)? else {
                continue;
            };
            if self.is_folder(&real) {
                self.rule_files(&below, depth + 1)?;
            } else if Path::new(name).extension().is_some_and(|it| it == "md")
                && !self.is_locked(&file, &real)
            {
                let text = self.text_at(&real, &file)?;
                let text = text.ok_or_else(|| unreadable(&file))?;
                self.hold(file, real, text, 0)?;
            }
        }
        Ok(())
    }

    fn is_folder(&self, real: &str) -> bool {
        let facts = self.root.facts(real);
        facts.is_ok_and(|facts| facts.is_some_and(|facts| facts.kind == EntryKind::Directory))
    }

    fn follow(&mut self) -> Result<(), NotRead> {
        while let Some(ToFollow { file, depth }) = self.to_follow.pop_front() {
            if depth == DEEPEST {
                continue;
            }
            let found = self.texts.get(&file).map(|held| brought_in(held.text()));
            for named in found.unwrap_or_default() {
                let refused = |why| NotRead {
                    file: file.clone(),
                    line: Some(named.line),
                    why,
                };
                // These read the same from wherever they are named.
                if named.path.starts_with("~/") || named.path.starts_with('/') {
                    continue;
                }
                let folder = file.rsplit_once('/').map_or("", |(folder, _)| folder);
                let Some(below) = below_the_root(folder, &named.path) else {
                    let there = self.root.path().join(folder).join(&named.path);
                    if leads_to_file(&there) {
                        return Err(refused(WhyNotRead::LeadsOutside));
                    }
                    continue;
                };
                if self.texts.contains_key(&below) || !leads_to_file(&self.root.path().join(&below))
                {
                    continue;
                }
                if is_locked(self.locks, [self.named, self.root.path()], &below) {
                    continue;
                }
                if below.split('/').any(is_secret_name) {
                    return Err(refused(WhyNotRead::NamesASecret));
                }
                let found = self.leads_to(&below).map_err(|found| refused(found.why))?;
                let Some(real) = found.filter(|real| !self.is_locked(&below, real)) else {
                    continue;
                };
                if self.is_held_as(&below, &real) {
                    continue;
                }
                // The copy has one of its own there.
                if below.eq_ignore_ascii_case(".gitignore") {
                    return Err(refused(WhyNotRead::Unreadable));
                }
                let text = self.text_at(&real, &below);
                // What is no text, as a picture, Claude Code does not bring in either.
                if let Some(text) = text.map_err(|found| refused(found.why))? {
                    self.hold(below, real, text, depth + 1)?;
                }
            }
        }
        Ok(())
    }

    /// Whether the file is held already, spelled another way on a disk that takes both for one.
    fn is_held_as(&self, file: &str, real: &str) -> bool {
        self.texts.iter().any(|(name, held)| {
            name.to_lowercase() == file.to_lowercase() && held.real().unwrap_or(name) == real
        })
    }

    /// The real path of `file` below the root, through every link. `None` where nothing stands.
    fn leads_to(&self, file: &str) -> Result<Option<String>, NotRead> {
        let real = match real_path(&self.root.path().join(file)) {
            Ok(real) => real,
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
                ) =>
            {
                return Ok(None);
            }
            Err(_) => return Err(unreadable(file)),
        };
        if !is_within(self.root.path(), &real) {
            return Err(NotRead {
                file: file.to_owned(),
                line: None,
                why: WhyNotRead::LeadsOutside,
            });
        }
        let parts = segments_below(self.root.path(), &real);
        Ok(Some(parts.ok_or_else(|| unreadable(file))?.join("/")))
    }

    /// `None` where it is no text.
    fn text_at(&self, real: &str, shown: &str) -> Result<Option<String>, NotRead> {
        let refused = |why| NotRead {
            file: shown.to_owned(),
            line: None,
            why,
        };
        let parts: Vec<&str> = real.split('/').collect();
        let parts = PlainParts::new(&parts).map_err(|_| refused(WhyNotRead::Unreadable))?;
        let is_private = |path: &str| path.split('/').any(is_secret_name);
        let judged = self
            .root
            .read_judged_file(&parts, LONGEST_FILE, &is_private);
        let bytes = judged
            .map_err(|refusal| {
                refused(match refusal {
                    RepositoryFileRefusal::HiddenOrCredential => WhyNotRead::NamesASecret,
                    RepositoryFileRefusal::TooLarge => WhyNotRead::TooLarge,
                    _ => WhyNotRead::Unreadable,
                })
            })?
            .bytes;
        Ok(String::from_utf8(bytes)
            .ok()
            .filter(|text| !text.contains('\0')))
    }

    fn hold(
        &mut self,
        file: String,
        real: String,
        text: String,
        depth: usize,
    ) -> Result<(), NotRead> {
        self.held += text.len();
        if self.held > LONGEST_ALL || self.texts.len() == MOST_FILES {
            return Err(NotRead {
                file,
                line: None,
                why: WhyNotRead::TooLarge,
            });
        }
        let held = if real == file {
            Held::Text(text)
        } else {
            Held::Behind { text, real }
        };
        self.texts.insert(file.clone(), held);
        self.to_follow.push_back(ToFollow { file, depth });
        Ok(())
    }
}

fn is_locked(locks: &ReadLocks, roots: [&Path; 2], file: &str) -> bool {
    roots.iter().any(|root| locks.keep(root, file))
}

fn unreadable(file: &str) -> NotRead {
    NotRead {
        file: file.to_owned(),
        line: None,
        why: WhyNotRead::Unreadable,
    }
}

fn is_secret_name(name: &str) -> bool {
    is_credential_name(name) || name.to_ascii_lowercase().starts_with(".env")
}

/// `named` as `folder` reads it, below the root. `None` where it leaves the root, also to come back.
fn below_the_root(folder: &str, named: &str) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    for part in PathBuf::from(folder).join(named).components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::Normal(name) => parts.push(name.to_str()?.to_owned()),
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

#[cfg(test)]
mod tests;
