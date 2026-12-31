//! The texts of files whose names may hold a secret, to know one that stands under another name.
//!
//! Only sums of their lines are held, and only in memory.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasher as _, RandomState};
use std::path::Path;

use confined_files::FileStamp;

use crate::files::{Stands, stamp, stands};
use crate::git::{Answer, Git, NamedObject};

/// A shorter line says little, as a brace does.
const SHORTEST_LINE: usize = 8;
/// A key or a file of settings is far smaller.
const LARGEST: u64 = 1024 * 1024;
const MOST_FILES: usize = 500;

#[derive(Default)]
struct Lines {
    whole: u64,
    lines: HashSet<u64>,
}

#[derive(Default)]
pub(crate) struct Secrets {
    sums: RandomState,
    on_disk: HashMap<String, (FileStamp, Lines)>,
    /// By the object of Git.
    committed: HashMap<String, Lines>,
    /// The commits whose files were looked through.
    commits: HashSet<String>,
}

impl Secrets {
    /// One that is gone since is remembered, as its text may stand somewhere else by now.
    pub(crate) fn gather(
        &mut self,
        git: &Git<'_>,
        is_withheld: &dyn Fn(&str) -> bool,
        head: Option<&str>,
        differs: impl Iterator<Item = String>,
    ) -> Answer<()> {
        if let Some(head) = head.filter(|head| !self.commits.contains(*head)) {
            let named = git.files_of(head)?.into_iter();
            let is_wanted = |one: &NamedObject| {
                one.size <= LARGEST
                    && is_withheld(&one.name)
                    && !self.committed.contains_key(&one.object)
            };
            let objects: Vec<String> = named
                .filter(is_wanted)
                .take(MOST_FILES)
                .map(|one| one.object)
                .collect();
            let texts = git.objects(&objects)?;
            for (object, text) in objects.into_iter().zip(texts) {
                let lines = self.lines_of(&text);
                self.committed.insert(object, lines);
            }
            self.commits.insert(head.to_owned());
        }
        let hidden = git.ignored()?;
        let hidden = hidden.into_iter().flat_map(|name| inside(git.top, name));
        let names = differs.chain(hidden).filter(|name| is_withheld(name));
        for name in names.take(MOST_FILES) {
            let Some(now) = stamp(git.top, &name).filter(|now| now.size() <= LARGEST) else {
                continue;
            };
            if self
                .on_disk
                .get(&name)
                .is_some_and(|(then, _)| *then == now)
            {
                continue;
            }
            if let Stands::File { bytes, .. } = stands(git.top, &name) {
                let lines = self.lines_of(&bytes);
                self.on_disk.insert(name, (now, lines));
            }
        }
        Ok(())
    }

    pub(crate) fn has_gathered(&self) -> bool {
        !self.commits.is_empty()
    }

    /// Whether `text` is one of them, or shares half the lines of the shorter of the two.
    pub(crate) fn holds(&self, text: &[u8]) -> bool {
        let committed = self.committed.values();
        let mut all = committed.chain(self.on_disk.values().map(|(_, lines)| lines));
        if text.trim_ascii().is_empty() {
            return false;
        }
        let ours = self.lines_of(text);
        all.any(|secret| {
            let shared = secret.lines.intersection(&ours.lines).count();
            let shorter = secret.lines.len().min(ours.lines.len());
            secret.whole == ours.whole || (shared > 0 && shared * 2 >= shorter)
        })
    }

    fn lines_of(&self, text: &[u8]) -> Lines {
        let lines = text.split(|byte| *byte == b'\n').map(<[u8]>::trim_ascii);
        let lines = lines.filter(|line| line.len() >= SHORTEST_LINE);
        Lines {
            whole: self.sums.hash_one(text.trim_ascii()),
            lines: lines.map(|line| self.sums.hash_one(line)).collect(),
        }
    }
}

/// The files right in an ignored folder, which Git gives as one name.
fn inside(top: &Path, name: String) -> Vec<String> {
    if !name.ends_with('/') {
        return vec![name];
    }
    let names = crate::files::names_in(&top.join(&name), MOST_FILES);
    names.iter().map(|one| format!("{name}{one}")).collect()
}
