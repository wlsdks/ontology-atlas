//! What the concepts of a map had in the code and gave up since, by the lines that went from its notes in Git.
//! A concept that moved is still judged by what it had when a ticket for it began. It may be told more than it
//! had: that makes a figure too low, and never says of work inside a scope that it lay outside.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use confined_files::composed_name;
use vault_document::named_files;

use crate::compositions::tickets::git_reads;
use crate::compositions::tickets::reads::{NamesNow, OnTheMap, Tops};
use crate::compositions::tickets::repository::locked;
use crate::compositions::work_changes::operations::AskedMap;

/// Later than any commit: of what the working tree alone has.
const NOT_COMMITTED: i64 = i64::MAX;
const DAY: i64 = 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Left {
    /// As the note stated it, from its code folder.
    Code(String),
    /// By the slug of its note, with all it has.
    Concept(String),
}

/// One file from when it was made until it was deleted.
struct Life {
    /// The concept of today it is, or the slug it had.
    concept: String,
    /// `None` where it was there before what was read.
    made_at: Option<i64>,
}

/// Times are seconds since 1970, of the commit by which `HEAD` got the change.
pub(crate) struct GivenUp {
    by_concept: HashMap<String, Vec<(i64, Left)>>,
    /// Since when each concept that was not there all the time can be told of.
    told_from: HashMap<String, i64>,
    /// The notes Git follows. Of another one it tells nothing of what was there before.
    followed: HashSet<String>,
}

/// For which question a [`GivenUp`] was read.
#[derive(PartialEq, Eq)]
struct ReadFor {
    folder: PathBuf,
    map: [u32; 3],
    head: String,
}

/// The last answer, `None` in it where Git told nothing.
#[derive(Default)]
pub(crate) struct Held(Option<(ReadFor, i64, Option<Arc<GivenUp>>)>);

impl Held {
    /// What was given up since the second `since`. `None` where that is not known: the map is in no repository,
    /// its history is not whole, or Git did not tell.
    pub(crate) fn told(
        held: &Mutex<Self>,
        folder: PathBuf,
        map: &AskedMap,
        names: &NamesNow,
        since: i64,
    ) -> Option<Arc<GivenUp>> {
        let newest = git_reads::whole_history_to(&folder)?;
        let question = ReadFor {
            folder,
            map: [map.open_id, map.revision, map.look],
            head: newest,
        };
        let since = since.max(0);
        let since = since - since % DAY;
        if let Some((answered, from, told)) = &locked(held).0
            && *answered == question
            && *from <= since
        {
            return told.clone();
        }
        let told = GivenUp::read(&question.folder, names, since).map(Arc::new);
        locked(held).0 = Some((question, since, told.clone()));
        told
    }
}

impl GivenUp {
    fn read(folder: &Path, names: &NamesNow, since: i64) -> Option<Self> {
        let followed = git_reads::files_followed(folder)?;
        let committed = git_reads::changes_since(folder, since)?;
        let not_committed = git_reads::changes_on_disk(folder)?;
        let followed = followed.iter().filter_map(|file| note_at(file)).collect();
        let mut reading = Reading::of(names);
        reading.takes(&not_committed, NOT_COMMITTED);
        for commit in committed.split('\0').skip(1) {
            let (at, changes) = commit.split_once('\n').unwrap_or((commit, ""));
            reading.takes(changes, at.parse().ok()?);
        }
        Some(reading.ends(followed))
    }

    /// Whether all that `concept` had at the second `at` can be told.
    pub(super) fn tells_of(&self, concept: &str, at: i64) -> bool {
        let from = self.told_from.get(concept);
        self.followed.contains(concept) && from.is_none_or(|from| *from <= at)
    }

    /// The concepts that another one gave up, which the map has to be asked about as well.
    pub(super) fn concepts(&self) -> impl Iterator<Item = &str> {
        let left = self.by_concept.values().flatten();
        left.filter_map(|(_, left)| match left {
            Left::Concept(concept) => Some(&**concept),
            Left::Code(_) => None,
        })
    }

    /// The places in the repository that `concept` had and gave up, each with the last second it had them. One
    /// given up with a concept went when that did, and not later.
    pub(super) fn of(
        &self,
        concept: &str,
        on_the_map: &OnTheMap,
        tops: &Tops,
    ) -> HashMap<String, i64> {
        let mut places: HashMap<String, i64> = HashMap::new();
        let mut had = |place: String, at: i64| {
            let last = places.entry(place).or_insert(at);
            *last = at.max(*last);
        };
        let roots = on_the_map
            .reach_of(concept)
            .map_or(&[][..], |reach| &reach.roots);
        let from_each_root = |path: &str| {
            let whole = roots.iter().map(|root| root.join(path));
            let places = whole.filter_map(|whole| tops.place_of(&whole));
            let places = places.map(|place| place.text().to_string());
            places.collect::<Vec<_>>()
        };
        let mut seen: HashMap<String, i64> = HashMap::new();
        let mut waiting = vec![(concept.to_string(), None)];
        while let Some((concept, until)) = waiting.pop() {
            let reach = on_the_map.reach_of(&concept);
            if let Some(until) = until {
                if seen.get(&concept).is_some_and(|seen| *seen >= until) {
                    continue;
                }
                seen.insert(concept.clone(), until);
                for place in on_the_map.paths_of(&concept) {
                    had(place.text().to_string(), until);
                }
            }
            let own = std::iter::once(&concept);
            let contained = reach.into_iter().flat_map(|reach| &reach.notes);
            let notes: HashSet<&String> = own.chain(contained).collect();
            let left = notes
                .into_iter()
                .filter_map(|note| self.by_concept.get(note));
            for (at, left) in left.flatten() {
                let at = until.map_or(*at, |until: i64| until.min(*at));
                match left {
                    Left::Concept(other) => waiting.push((other.clone(), Some(at))),
                    Left::Code(path) => {
                        for place in from_each_root(path) {
                            had(place, at);
                        }
                    }
                }
            }
        }
        places
    }
}

/// The slug of the note in `file`; `None` of another file.
fn note_at(file: &str) -> Option<String> {
    Some(composed_name(file.strip_suffix(".md")?).into_owned())
}

/// What one commit changed in one note.
#[derive(Default)]
struct Change<'a> {
    before: Option<&'a str>,
    now: Option<&'a str>,
    is_made: bool,
    is_deleted: bool,
    /// Git told only that it changed.
    is_not_text: bool,
    removed: Vec<&'a str>,
}

struct Reading<'a> {
    names: &'a NamesNow,
    given_up: HashMap<String, HashMap<Left, i64>>,
    lives: Vec<Life>,
    /// The life each file is in, going back.
    in_life: HashMap<String, usize>,
}

impl<'a> Reading<'a> {
    fn of(names: &'a NamesNow) -> Self {
        Self {
            names,
            given_up: HashMap::new(),
            lives: Vec::new(),
            in_life: HashMap::new(),
        }
    }

    /// The changes of one commit, as `git diff` prints them. The newest commit goes first.
    fn takes(&mut self, printed: &str, at: i64) {
        let mut change = Change::default();
        let mut is_text = false;
        for line in printed.split('\n') {
            if line.starts_with("diff --git ") {
                self.ends_change(&std::mem::take(&mut change), at);
                is_text = false;
            } else if line.starts_with("@@ ") {
                is_text = true;
            } else if is_text {
                change.removed.extend(line.strip_prefix('-'));
            } else if let Some(name) = line.strip_prefix("--- a/") {
                change.before = Some(name);
            } else if let Some(name) = line.strip_prefix("+++ b/") {
                change.now = Some(name);
            } else {
                change.is_made |= line.starts_with("new file mode ");
                if let Some(names) = line.strip_prefix("Binary files ") {
                    let before = names.split_once(" and b/").map(|(before, _)| before);
                    change.before = before.and_then(|name| name.strip_prefix("a/"));
                    change.is_not_text = true;
                }
                change.is_deleted |= line.starts_with("deleted file mode ");
            }
        }
        self.ends_change(&change, at);
    }

    fn ends_change(&mut self, change: &Change<'_>, at: i64) {
        // A name with a space in it ends with a tab.
        let name = change
            .before
            .or(change.now)
            .map(|name| name.trim_end_matches('\t'));
        let Some(note) = name.and_then(note_at) else {
            return;
        };
        let removed = || {
            change
                .removed
                .iter()
                .map(|line| line.trim_end_matches('\r'))
        };
        if change.is_deleted {
            let uid = removed()
                .find_map(|line| line.strip_prefix("uid:"))
                .map(value);
            let now = self.names.of(&note, uid);
            // Its slug leads to another concept by now.
            let concept = now.map_or_else(|| format!("{note}\0"), ToString::to_string);
            self.begins(&note, concept);
        }
        let life = match self.in_life.get(&note) {
            Some(life) => *life,
            None => self.begins(&note, note.clone()),
        };
        let Some(life) = self.lives.get_mut(life) else {
            return;
        };
        if change.is_made || change.is_not_text {
            life.made_at = life.made_at.max(Some(at));
        }
        let concept = life.concept.clone();
        for line in removed() {
            for (of, left) in self.left_by(line, &concept) {
                let last = self
                    .given_up
                    .entry(of)
                    .or_default()
                    .entry(left)
                    .or_insert(at);
                *last = at.max(*last);
            }
        }
    }

    fn begins(&mut self, note: &str, concept: String) -> usize {
        self.lives.push(Life {
            concept,
            made_at: None,
        });
        self.in_life.insert(note.to_string(), self.lives.len() - 1);
        self.lives.len() - 1
    }

    /// What a line that went from the note of `concept` had said, by the concept that had it.
    fn left_by(&self, line: &str, concept: &str) -> Vec<(String, Left)> {
        let slug = |stated: &str| self.names.of(stated, None).unwrap_or(stated).to_string();
        if let Some(domain) = line.strip_prefix("domain:") {
            let own = Left::Concept(concept.to_string());
            return vec![(slug(value(domain)), own)];
        }
        let of_text = named_files(line).map(|path| Left::Code(path.to_string()));
        let mut left: Vec<Left> = of_text.collect();
        if let Some(path) = line.strip_prefix("path:") {
            left.push(Left::Code(value(path).to_string()));
        }
        for item in listed(line) {
            let contained = slug(item);
            if contains(concept, &contained) {
                left.push(Left::Concept(contained));
            } else if item.contains('/') && kind_folder(&contained).is_none() {
                left.push(Left::Code(item.to_string()));
            }
        }
        left.into_iter()
            .map(|left| (concept.to_string(), left))
            .collect()
    }

    fn ends(self, followed: HashSet<String>) -> GivenUp {
        let mut told_from: HashMap<String, i64> = HashMap::new();
        for life in &self.lives {
            let from = life.made_at.unwrap_or(i64::MIN);
            let first = told_from.entry(life.concept.clone()).or_insert(from);
            *first = from.min(*first);
        }
        let by_concept = self.given_up.into_iter().map(|(concept, left)| {
            let left = left.into_iter().map(|(left, at)| (at, left));
            (concept, left.collect())
        });
        GivenUp {
            by_concept: by_concept.collect(),
            told_from,
            followed,
        }
    }
}

/// The text of a value on one line of frontmatter.
fn value(stated: &str) -> &str {
    let stated = stated.split_once(" #").map_or(stated, |(value, _)| value);
    stated.trim().trim_matches(['"', '\''])
}

/// The items of a list on this line: `- one`, or `field: [one, another]`.
fn listed(line: &str) -> Vec<&str> {
    if let Some(item) = line.trim_start().strip_prefix("- ") {
        return vec![value(item)];
    }
    let within = line
        .split_once(": [")
        .and_then(|(_, items)| items.split_once(']'));
    within.map_or_default(|(items, _)| items.split(',').map(value).collect())
}

const KIND_FOLDERS: [&str; 5] = [
    "project",
    "domains",
    "capabilities",
    "elements",
    "documents",
];

fn kind_folder(slug: &str) -> Option<usize> {
    let (folder, _) = slug.split_once('/')?;
    KIND_FOLDERS.iter().position(|kind| *kind == folder)
}

/// Whether a list of `concept` that names `other` can say that it contains it; between two of one kind it says
/// that one depends on the other.
fn contains(concept: &str, other: &str) -> bool {
    let above = kind_folder(concept).unwrap_or_default();
    kind_folder(other).is_some_and(|kind| above < kind)
}
