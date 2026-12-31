//! What the concepts of a map had in the code and gave up since, by the lines that went from its notes in Git.
//! A concept that moved is still judged by what it had when a ticket for it began. It may be told more than it
//! had: that makes a figure too low, and never says of work inside a scope that it lay outside.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use confined_files::composed_name;
use vault_document::named_files;

use crate::compositions::tickets::git_reads::{self, GitFailed};
use crate::compositions::tickets::reads::{NamesNow, OnTheMap, Tops};
use crate::compositions::tickets::repository::locked;
use crate::compositions::work_changes::operations::AskedMap;

/// Later than any commit: of what the working tree alone has.
const NOT_COMMITTED: i64 = i64::MAX;
/// The first whole day from second 100,000,000 on. Git reads a lower number as a time of today.
const EARLIEST: i64 = 1158 * DAY;
const DAY: i64 = 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Left {
    /// As the note cited it, from its code folder.
    Cited(String),
    /// Alike, of what its text named.
    Named(String),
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

/// Places in the repository, each with the last second a concept had it.
#[derive(Default)]
pub(super) struct Had {
    pub(super) places: HashMap<String, i64>,
    /// Those of them that it cited itself.
    pub(super) cited: HashMap<String, i64>,
}

/// The notes that one commit changed, or what is not committed.
struct Commit {
    at: i64,
    changes: Vec<Change>,
}

/// The lines that went from the notes of a map, without what the revision of the map says of them.
struct Log {
    folder: PathBuf,
    head: String,
    since: i64,
    commits: Arc<Vec<Commit>>,
}

/// For which question a [`GivenUp`] was read.
#[derive(PartialEq, Eq)]
struct ReadFor {
    folder: PathBuf,
    map: [u32; 3],
    head: String,
    since: i64,
}

/// What was read last. An edit of the map reads only what is not committed again.
#[derive(Default)]
pub(crate) struct Held {
    log: Option<Log>,
    /// `None` in it where Git told nothing.
    told: Option<(ReadFor, Option<Arc<GivenUp>>)>,
}

impl Held {
    /// What was given up since the second `since`. `None` where that is not known: the map is in no repository,
    /// its history is not whole, or Git did not tell. A failure that may pass is not kept.
    pub(crate) fn told(
        held: &Mutex<Self>,
        folder: PathBuf,
        map: &AskedMap,
        names: &NamesNow,
        since: i64,
    ) -> Option<Arc<GivenUp>> {
        let newest = git_reads::whole_history_to(&folder)?;
        let since = since.max(EARLIEST);
        let question = ReadFor {
            folder,
            map: [map.open_id, map.revision, map.look],
            head: newest,
            since: since - since % DAY,
        };
        if let Some((answered, told)) = &locked(held).told
            && *answered == question
        {
            return told.clone();
        }
        let read = |commits: &Option<Arc<Vec<Commit>>>| match commits {
            Some(commits) => GivenUp::read(&question.folder, names, commits),
            None => Ok(None),
        };
        let told = Self::log(held, &question).and_then(|commits| read(&commits));
        let told = told.ok()?.map(Arc::new);
        locked(held).told = Some((question, told.clone()));
        told
    }

    fn log(held: &Mutex<Self>, asked: &ReadFor) -> Result<Option<Arc<Vec<Commit>>>, GitFailed> {
        if let Some(log) = &locked(held).log
            && log.folder == asked.folder
            && log.head == asked.head
            && log.since <= asked.since
        {
            return Ok(Some(Arc::clone(&log.commits)));
        }
        let Some(printed) = git_reads::changes_since(&asked.folder, asked.since)? else {
            return Ok(None);
        };
        let commits = printed.split('\0').skip(1).map(|commit| {
            let (at, changes) = commit.split_once('\n').unwrap_or((commit, ""));
            Some(Commit {
                at: at.parse().ok()?,
                changes: changes_in(changes)?,
            })
        });
        let Some(commits) = commits.collect::<Option<Vec<Commit>>>() else {
            return Ok(None);
        };
        let commits = Arc::new(commits);
        locked(held).log = Some(Log {
            folder: asked.folder.clone(),
            head: asked.head.clone(),
            since: asked.since,
            commits: Arc::clone(&commits),
        });
        Ok(Some(commits))
    }
}

impl GivenUp {
    /// `Ok(None)` where what Git printed cannot be read.
    fn read(
        folder: &Path,
        names: &NamesNow,
        committed: &[Commit],
    ) -> Result<Option<Self>, GitFailed> {
        let followed = git_reads::files_followed(folder).ok_or(GitFailed)?;
        let followed = followed.iter().filter_map(|file| note_at(file)).collect();
        let on_disk = git_reads::changes_on_disk(folder)?;
        let Some(changes) = on_disk.and_then(|printed| changes_in(&printed)) else {
            return Ok(None);
        };
        let not_committed = Commit {
            at: NOT_COMMITTED,
            changes,
        };
        let mut reading = Reading::of(names);
        for commit in std::iter::once(&not_committed).chain(committed) {
            reading.takes(commit);
        }
        Ok(Some(reading.ends(followed)))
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
            Left::Cited(_) | Left::Named(_) => None,
        })
    }

    /// The places in the repository that `concept` had and gave up, each with the last second it had them. One
    /// given up with a concept went when that did, and not later.
    pub(super) fn of(&self, concept: &str, on_the_map: &OnTheMap, tops: &Tops) -> Had {
        let mut had = Had::default();
        let put = |places: &mut HashMap<String, i64>, place: String, at: i64| {
            let last = places.entry(place).or_insert(at);
            *last = at.max(*last);
        };
        let roots = on_the_map
            .reach_of(concept)
            .map_or(&[][..], |reach| &reach.roots);
        let from_each_root = |path: &str| {
            let whole = roots.iter().map(|root| root.join(path));
            whole
                .filter_map(|whole| tops.below(&whole))
                .collect::<Vec<_>>()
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
                    put(&mut had.places, place.text().to_string(), until);
                }
            }
            let own = std::iter::once(&concept);
            let contained = reach.into_iter().flat_map(|reach| &reach.notes);
            let notes: HashSet<&String> = own.chain(contained).collect();
            let left = notes
                .into_iter()
                .filter_map(|note| {
                    Some((
                        until.is_none() && *note == concept,
                        self.by_concept.get(note)?,
                    ))
                })
                .flat_map(|(is_own, left)| left.iter().map(move |left| (is_own, left)));
            for (is_own, (at, left)) in left {
                let at = until.map_or(*at, |until: i64| until.min(*at));
                match left {
                    Left::Concept(other) => waiting.push((other.clone(), Some(at))),
                    Left::Cited(path) | Left::Named(path) => {
                        for place in from_each_root(path) {
                            if is_own && matches!(left, Left::Cited(_)) {
                                put(&mut had.cited, place.clone(), at);
                            }
                            put(&mut had.places, place, at);
                        }
                    }
                }
            }
        }
        had
    }
}

/// The slug of the note in `file`; `None` of another file.
fn note_at(file: &str) -> Option<String> {
    Some(composed_name(file.strip_suffix(".md")?).into_owned())
}

/// What one commit changed in one note.
#[derive(Default)]
struct Change {
    note: String,
    is_made: bool,
    is_deleted: bool,
    /// Those that can say what the concept has.
    removed: Vec<String>,
}

/// The changes of the notes in what `git diff` prints. `None` where one cannot be read.
fn changes_in(printed: &str) -> Option<Vec<Change>> {
    let mut changes = Vec::new();
    let mut change = Change::default();
    let mut file = None;
    let mut is_text = false;
    let mut ends = |change: Change, file: Option<String>| {
        if let Some(note) = file.as_deref().and_then(note_at) {
            changes.push(Change { note, ..change });
        }
    };
    for line in printed.split('\n') {
        if line.starts_with("diff --git ") {
            ends(std::mem::take(&mut change), file.take());
            is_text = false;
        } else if line.starts_with("@@ ") {
            is_text = true;
        } else if is_text {
            let removed = line.strip_prefix('-');
            let removed = removed.map(|line| line.trim_end_matches('\r'));
            let removed = removed.filter(|line| tells_what_it_has(line));
            change.removed.extend(removed.map(str::to_string));
        } else if let Some(name) = ["--- ", "+++ "]
            .iter()
            .find_map(|side| line.strip_prefix(*side))
        {
            if name != "/dev/null" {
                file = Some(name_in(name)?);
            }
        } else if line.starts_with("Binary files ") && line.contains(".md") {
            return None;
        } else {
            change.is_made |= line.starts_with("new file mode ");
            change.is_deleted |= line.starts_with("deleted file mode ");
        }
    }
    ends(change, file);
    Some(changes)
}

/// The name after `a/` or `b/`. Git puts one with a quote, a backslash or a control character in quotes; of
/// those the last is not read. One with a space in it ends with a tab.
fn name_in(printed: &str) -> Option<String> {
    let printed = printed.trim_end_matches('\t');
    let quoted = printed.strip_prefix('"');
    let Some(quoted) = quoted.and_then(|name| name.strip_suffix('"')) else {
        return printed.get(2..).map(str::to_string);
    };
    let mut name = String::new();
    let mut letters = quoted.chars();
    while let Some(letter) = letters.next() {
        name.push(match letter {
            '\\' => letters
                .next()
                .filter(|letter| matches!(letter, '"' | '\\'))?,
            letter => letter,
        });
    }
    name.get(2..).map(str::to_string)
}

fn tells_what_it_has(line: &str) -> bool {
    let mut stated = ["uid:", "domain:", "path:"].iter();
    stated.any(|field| line.starts_with(field))
        || !listed(line).is_empty()
        || named_files(line).next().is_some()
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

    /// The newest commit goes first.
    fn takes(&mut self, commit: &Commit) {
        // The names a commit took away are known before any of its lines are read by them.
        for change in commit.changes.iter().filter(|change| change.is_deleted) {
            let mut removed = change.removed.iter();
            let uid = removed.find_map(|line| line.strip_prefix("uid:"));
            let now = self.names.of(&change.note, uid.map(value));
            // Its slug leads to another concept by now.
            let concept = now.map_or_else(|| format!("{}\0", change.note), ToString::to_string);
            self.begins(&change.note, concept);
        }
        for change in &commit.changes {
            self.takes_change(change, commit.at);
        }
    }

    fn takes_change(&mut self, change: &Change, at: i64) {
        let life = match self.in_life.get(&change.note) {
            Some(life) => *life,
            None => self.begins(&change.note, change.note.clone()),
        };
        let Some(life) = self.lives.get_mut(life) else {
            return;
        };
        if change.is_made {
            life.made_at = Some(at);
        }
        let concept = life.concept.clone();
        for line in &change.removed {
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

    /// The concept of today that a note of that time called `stated`.
    fn slug_of(&self, stated: &str) -> String {
        let life = self.in_life.get(stated);
        match life.and_then(|life| self.lives.get(*life)) {
            Some(life) => life.concept.clone(),
            None => self.names.of(stated, None).unwrap_or(stated).to_string(),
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
        if let Some(domain) = line.strip_prefix("domain:") {
            let own = Left::Concept(concept.to_string());
            return vec![(self.slug_of(value(domain)), own)];
        }
        let of_text = named_files(line).map(|path| Left::Named(path.to_string()));
        let mut left: Vec<Left> = of_text.collect();
        if let Some(path) = line.strip_prefix("path:") {
            left.push(Left::Cited(value(path).to_string()));
        }
        for item in listed(line) {
            let contained = self.slug_of(item);
            if contains(concept, &contained) {
                left.push(Left::Concept(contained));
            } else if item.contains('/') && kind_folder(&contained).is_none() {
                left.push(Left::Cited(item.to_string()));
            }
        }
        left.into_iter()
            // `path:` with nothing after it cited nothing.
            .filter(|left| !matches!(left, Left::Cited(path) if path.is_empty()))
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
