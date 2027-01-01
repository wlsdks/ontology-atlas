//! Who was the first to leave a text in the folder, as far as looks said. What an agent only writes once more is
//! not its own: an undo could take out the last place that somebody else's words have.

use std::collections::{HashMap, HashSet};

use super::{Whose, hash_of, whose};
use crate::looks::{Changed, Look};
use crate::step::{FileCopy, OfRequest, Step, StepFile, WholeCopies};

/// Texts that are remembered while the app is open.
const MOST_TEXTS: usize = 400_000;

/// Where a text was seen, which is known by the sum of its bytes.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) enum Seen {
    In {
        path: String,
        hash: String,
    },
    /// In a file of any name that differed from the commit.
    Uncommitted {
        hash: String,
    },
}

impl Seen {
    fn all_of(path: &str, hash: &str) -> [Self; 2] {
        let (path, hash) = (path.to_owned(), hash.to_owned());
        let uncommitted = Self::Uncommitted { hash: hash.clone() };
        [Self::In { path, hash }, uncommitted]
    }
}

/// The agent that was the first to leave it so, and for an uncommitted text the one that wrote all of it. `None`
/// for anybody else, and where words of somebody else may be in it.
#[derive(Default)]
pub(crate) struct LeftFirst(HashMap<Seen, Option<Whose>>);

impl LeftFirst {
    /// Where nobody was seen to leave what `file` became.
    pub(crate) fn news_of(&self, file: &StepFile) -> Vec<Seen> {
        let hash = hash_of(file.after.as_ref());
        let seen = hash.map(|hash| Seen::all_of(&file.path, hash));
        let seen = seen.into_iter().flatten();
        seen.filter(|one| !self.0.contains_key(one)).collect()
    }

    /// The change that was `news` when it was seen is of `by` after all.
    pub(crate) fn turns_out_of(&mut self, by: Option<&Whose>, file: &StepFile, news: &[Seen]) {
        for one in news {
            self.0.remove(one);
        }
        self.leaves(by, file);
    }

    fn leaves(&mut self, by: Option<&Whose>, file: &StepFile) {
        let Some(hash) = hash_of(file.after.as_ref()) else {
            return;
        };
        let wrote_all = by.filter(|by| self.is_all_of(by, file.before.as_ref()));
        let [here, uncommitted] = Seen::all_of(&file.path, hash);
        let wrote_all = wrote_all.cloned();
        self.0.entry(here).or_insert_with(|| by.cloned());
        self.0.entry(uncommitted).or_insert(wrote_all);
    }

    /// Whether nobody else has uncommitted words in what stood before.
    pub(super) fn is_all_of(&self, agent: &Whose, before: Option<&FileCopy>) -> bool {
        before.is_none_or(|before| {
            before.hash.clone().is_some_and(|hash| {
                let first = self.0.get(&Seen::Uncommitted { hash });
                first.is_none_or(|first| first.as_ref() == Some(agent))
            })
        })
    }

    pub(crate) fn is_left_by_others<'a>(
        &mut self,
        texts: impl Iterator<Item = (&'a str, &'a String)>,
    ) {
        for (path, hash) in texts {
            for one in Seen::all_of(path, hash) {
                self.0.entry(one).or_insert(None);
            }
        }
    }

    /// `ours` are what calls left for sure, by whose they are. All else that a look found is of others.
    pub(crate) fn remembers(
        &mut self,
        look: Option<&Look>,
        changed: Option<&Changed>,
        ours: &[Step],
    ) {
        if self.0.len() > MOST_TEXTS {
            self.0.clear();
        }
        for file in changed.iter().flat_map(|changed| &changed.files) {
            // The commit may have it.
            if let Some(hash) = hash_of(file.before.as_ref()) {
                let [here, _] = Seen::all_of(&file.path, hash);
                self.0.entry(here).or_insert(None);
            }
        }
        for step in ours {
            for file in &step.files {
                self.leaves(whose(step.of()).as_ref(), file);
            }
        }
        self.is_left_by_others(look.into_iter().flat_map(Look::copied));
    }

    /// Whether `file` stands again as it stood before this agent touched it, as somebody else wrote it.
    pub(crate) fn is_brought_back(
        &self,
        steps: &[Step],
        of: Option<&OfRequest>,
        file: &StepFile,
    ) -> bool {
        let Some(now) = hash_of(file.after.as_ref()) else {
            return false;
        };
        let [here, _] = Seen::all_of(&file.path, now);
        if let Some(first) = self.0.get(&here) {
            return *first != whose(of);
        }
        // From before the app was opened.
        for step in steps {
            for one in step.files.iter().filter(|one| one.path == file.path) {
                if hash_of(one.before.as_ref()) == Some(now) {
                    return true;
                }
                if hash_of(one.after.as_ref()) == Some(now) {
                    return whose(step.of()) != whose(of);
                }
            }
        }
        false
    }

    /// Whether `file` is a whole copy of a text with words of somebody else that they had not committed.
    pub(crate) fn is_a_copy_of_others(
        &self,
        steps: &[Step],
        of: Option<&OfRequest>,
        file: &StepFile,
    ) -> bool {
        let Some(hash) = hash_of(file.after.as_ref()) else {
            return false;
        };
        let uncommitted = Seen::Uncommitted { hash: hash.clone() };
        let Some(first) = self.0.get(&uncommitted) else {
            return false;
        };
        let agent = whose(of);
        *first != agent && !agent.is_some_and(|agent| wrote_all_of(&agent, hash, steps))
    }
}

/// Whether the steps say that `agent` wrote the whole text. The first look since the app was opened finds it, and
/// not whose it is.
fn wrote_all_of(agent: &Whose, hash: &str, steps: &[Step]) -> bool {
    let (mut own, mut others) = (HashSet::<&str>::new(), HashSet::<&str>::new());
    for step in steps {
        let is_its_step = step.of().is_some_and(|of| of.whose() == *agent);
        let stood = step
            .files
            .iter()
            .filter_map(|file| hash_of(file.before.as_ref()));
        let unsure = step.untold.texts.iter().map(|text| &text.hash);
        let of_others = stood.chain(unsure).map(String::as_str);
        others.extend(of_others.filter(|hash| !own.contains(hash)));
        for file in &step.files {
            let is_from_its_own = match &file.before {
                None => step.whole_copies == WholeCopies::ToldApart,
                Some(before) => {
                    let before = before.hash.as_deref();
                    before.is_some_and(|before| own.contains(before))
                }
            };
            let Some(after) = hash_of(file.after.as_ref()) else {
                continue;
            };
            if is_its_step && is_from_its_own && !others.contains(&**after) {
                own.insert(after);
            } else if !own.contains(&**after) {
                others.insert(after);
            }
        }
    }
    own.contains(hash)
}
