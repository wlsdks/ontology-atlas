//! The wiki's column: pages by what they are, the ones that need a look first, the newest of each
//! group at its top.

use std::cmp::{Ordering, Reverse};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::utf16;

use super::composed;
use super::recorded_date::{ReaderClock, recorded_instant_ms};
use super::wiki_facts::{AgentFindings, SourceDoubt, WIKI};
use crate::name_order::{NameOrder, place_all};

/// At or under this many pages every group is listed whole; above it each shows its newest.
const WHOLE_LIMIT: usize = 200;
const NEWEST_SHOWN: usize = 5;

/// The checks a row names, the most serious first. The others stay in the check's own results.
const RULES: [&str; 10] = [
    "uncited-fact",
    "kind-present",
    "missing-field",
    "describes-target-missing",
    "bad-describes",
    "section-order",
    "bad-truncation-record",
    "bad-citation",
    "citation-target-missing",
    "dangling-wikilink",
];

/// Where a page is listed, in the order the groups are shown; folders go by name.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum WikiGroup {
    /// Every page with a reason, listed here beside its own group.
    Attention,
    Answers,
    /// A folder under `wiki/`.
    Folder(Arc<str>),
    /// At the top of `wiki/`, by how many sources it cites.
    SeveralSources,
    OneSource,
    NoSource,
}

impl WikiGroup {
    fn of(slug: &str, sources: usize) -> Self {
        let folder = slug
            .strip_prefix(WIKI)
            .and_then(|rest| rest.split_once('/'))
            .map(|(folder, _)| folder);
        match (folder, sources) {
            (Some("answers"), _) => Self::Answers,
            (Some(folder), _) => Self::Folder(folder.into()),
            (None, 0) => Self::NoSource,
            (None, 1) => Self::OneSource,
            (None, _) => Self::SeveralSources,
        }
    }

    fn rank(&self) -> u8 {
        match self {
            Self::Attention => 0,
            Self::Answers => 1,
            Self::Folder(_) => 2,
            Self::SeveralSources => 3,
            Self::OneSource => 4,
            Self::NoSource => 5,
        }
    }

    fn folder(&self) -> &str {
        match self {
            Self::Folder(folder) => folder,
            _ => "",
        }
    }
}

/// Why a page needs a look.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WikiReason {
    Disagreement,
    Superseded,
    Stale,
    Unhashed,
    /// The code of a check, without the part that names the place.
    Rule(&'static str),
    MissingLink,
}

/// A page with what is known of it.
#[derive(Debug, Clone, Copy)]
pub struct WikiPage<'a, Text> {
    pub slug: &'a str,
    pub title: &'a str,
    pub compiled_at: Option<&'a str>,
    /// How many sources it cites.
    pub sources: usize,
    /// The codes its check found, as `missing-field:title`.
    pub checks: &'a [Text],
    pub agent: AgentFindings,
    pub doubt: Option<SourceDoubt>,
}

/// A row of the column.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WikiEntry {
    pub slug: Box<str>,
    /// Composed, which is what the row shows.
    pub title: Box<str>,
    /// `None` for no date, or one the clock has not reached.
    pub written_at_ms: Option<i64>,
    /// Its own group.
    pub home: WikiGroup,
    /// The most serious first; empty when the page needs nobody.
    pub reasons: Vec<WikiReason>,
    /// The date it records; `written_at_ms` follows once the clock reaches it.
    recorded_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
pub struct WikiGroupView<'a> {
    pub group: &'a WikiGroup,
    /// Every page of it.
    pub count: usize,
    /// Newest first: the whole group, or only its newest in a large wiki.
    pub shown: &'a [Arc<WikiEntry>],
}

/// The column in one language, held between changes.
#[derive(Debug)]
pub struct WikiIndex {
    names: NameOrder,
    pages: HashMap<Box<str>, Arc<WikiEntry>>,
    groups: HashMap<WikiGroup, Vec<Arc<WikiEntry>>>,
    /// Pages dated past the clock, read again at every change.
    ahead: Vec<Arc<WikiEntry>>,
}

impl WikiIndex {
    /// O(pages), and one sort of each group.
    pub fn new<'a, Text: AsRef<str> + 'a>(
        names: NameOrder,
        clock: ReaderClock<'_>,
        pages: impl IntoIterator<Item = WikiPage<'a, Text>>,
    ) -> Self {
        let mut index = Self {
            names,
            pages: HashMap::new(),
            groups: HashMap::new(),
            ahead: Vec::new(),
        };
        index.update(clock, [], pages);
        index
    }

    /// Follows a change: the slugs that left, and every page that arrived, was saved or is judged
    /// differently. Answers the groups whose rows may differ. O(changed), and one pass over each of
    /// those groups.
    pub fn update<'a, 'b, Text: AsRef<str> + 'a>(
        &mut self,
        clock: ReaderClock<'_>,
        removed: impl IntoIterator<Item = &'b str>,
        changed: impl IntoIterator<Item = WikiPage<'a, Text>>,
    ) -> Vec<WikiGroup> {
        let mut gone: Vec<Arc<WikiEntry>> = Vec::new();
        for slug in removed {
            gone.extend(self.pages.remove(slug));
        }
        let mut placed = Vec::new();
        // Pages written in one run share one `compiled_at`.
        let mut read: HashMap<&str, Option<i64>> = HashMap::new();
        for page in changed {
            let recorded = page.compiled_at.and_then(|text| {
                *read
                    .entry(text)
                    .or_insert_with(|| recorded_instant_ms(text, clock.offset_minutes))
            });
            let entry = WikiEntry::of(&page, recorded, clock);
            if self.pages.get(page.slug).is_none_or(|held| **held != entry) {
                placed.push(self.place(entry, &mut gone));
            }
        }
        for entry in std::mem::take(&mut self.ahead) {
            let held = self.pages.get(&entry.slug);
            if !held.is_some_and(|held| Arc::ptr_eq(held, &entry)) {
                continue;
            }
            match entry
                .recorded_ms
                .filter(|&moment| clock.has_reached(moment))
            {
                None => self.ahead.push(entry),
                written_at_ms => {
                    let entry = WikiEntry {
                        written_at_ms,
                        ..WikiEntry::clone(&entry)
                    };
                    placed.push(self.place(entry, &mut gone));
                }
            }
        }
        let is_ahead = |entry: &&Arc<WikiEntry>| entry.written_at_ms != entry.recorded_ms;
        self.ahead.extend(placed.iter().filter(is_ahead).cloned());
        self.settle(&gone, placed)
    }

    /// Holds `entry`, and hands the one it replaces to `gone`.
    fn place(&mut self, entry: WikiEntry, gone: &mut Vec<Arc<WikiEntry>>) -> Arc<WikiEntry> {
        let entry = Arc::new(entry);
        gone.extend(self.pages.insert(entry.slug.clone(), Arc::clone(&entry)));
        entry
    }

    /// Takes the entries that are `gone` out of their groups and puts `placed` into theirs.
    fn settle(&mut self, gone: &[Arc<WikiEntry>], placed: Vec<Arc<WikiEntry>>) -> Vec<WikiGroup> {
        let gone_at: HashSet<*const WikiEntry> = gone.iter().map(Arc::as_ptr).collect();
        let mut arriving: HashMap<WikiGroup, Vec<Arc<WikiEntry>>> = HashMap::new();
        for entry in gone {
            for group in entry.groups() {
                arriving.entry(group).or_default();
            }
        }
        for entry in placed {
            for group in entry.groups() {
                arriving.entry(group).or_default().push(Arc::clone(&entry));
            }
        }
        let names = self.names;
        // Undated pages come last: `None` is below every date.
        let compare = |left: &Arc<WikiEntry>, right: &Arc<WikiEntry>| -> Ordering {
            right
                .written_at_ms
                .cmp(&left.written_at_ms)
                .then_with(|| names.compare(&left.title, &right.title))
                .then_with(|| utf16::compare(&left.slug, &right.slug))
        };
        for (group, entries) in &mut arriving {
            let list = self.groups.entry(group.clone()).or_default();
            if !gone_at.is_empty() {
                list.retain(|entry| !gone_at.contains(&Arc::as_ptr(entry)));
            }
            place_all(list, std::mem::take(entries), compare, |list| {
                list.sort_by(|left, right| utf16::compare(&left.slug, &right.slug));
                list.sort_by_cached_key(|entry| {
                    (Reverse(entry.written_at_ms), names.sort_key(&entry.title))
                });
            });
            if list.is_empty() {
                self.groups.remove(group);
            }
        }
        arriving.into_keys().collect()
    }

    /// Every group that has a page, in the order they are shown. O(groups log groups).
    pub fn groups(&self) -> Vec<WikiGroupView<'_>> {
        let mut groups: Vec<_> = self.groups.iter().collect();
        groups.sort_by(|(left, _), (right, _)| {
            left.rank()
                .cmp(&right.rank())
                .then_with(|| self.names.compare_total(left.folder(), right.folder()))
        });
        let limit = if self.pages.len() <= WHOLE_LIMIT {
            usize::MAX
        } else {
            NEWEST_SHOWN
        };
        groups
            .into_iter()
            .map(|(group, entries)| WikiGroupView {
                group,
                count: entries.len(),
                shown: entries.get(..limit).unwrap_or(entries),
            })
            .collect()
    }

    /// One group whole, newest first; empty when no page is in it.
    pub fn group(&self, group: &WikiGroup) -> &[Arc<WikiEntry>] {
        self.groups.get(group).map_or(&[], Vec::as_slice)
    }

    /// A page's row, for a search that names it.
    pub fn entry(&self, slug: &str) -> Option<&WikiEntry> {
        self.pages.get(slug).map(Arc::as_ref)
    }
}

impl WikiEntry {
    fn of<Text: AsRef<str>>(
        page: &WikiPage<'_, Text>,
        recorded_ms: Option<i64>,
        clock: ReaderClock<'_>,
    ) -> Self {
        Self {
            slug: page.slug.into(),
            title: composed(page.title).into(),
            written_at_ms: recorded_ms.filter(|&moment| clock.has_reached(moment)),
            home: WikiGroup::of(page.slug, page.sources),
            reasons: reasons(page),
            recorded_ms,
        }
    }

    fn groups(&self) -> impl Iterator<Item = WikiGroup> {
        let attention = (!self.reasons.is_empty()).then_some(WikiGroup::Attention);
        attention.into_iter().chain([self.home.clone()])
    }
}

fn reasons<Text: AsRef<str>>(page: &WikiPage<'_, Text>) -> Vec<WikiReason> {
    let mut reasons = Vec::new();
    if page.agent.disagreement {
        reasons.push(WikiReason::Disagreement);
    }
    if page.agent.superseded {
        reasons.push(WikiReason::Superseded);
    }
    reasons.extend(page.doubt.map(|doubt| match doubt {
        SourceDoubt::Stale => WikiReason::Stale,
        SourceDoubt::Unhashed => WikiReason::Unhashed,
    }));
    if !page.checks.is_empty() {
        let is_found = |rule: &str| {
            let mut codes = page.checks.iter().map(|code| rule_code(code.as_ref()));
            codes.any(|code| code == rule)
        };
        reasons.extend(
            RULES
                .into_iter()
                .filter(|rule| is_found(rule))
                .map(WikiReason::Rule),
        );
    }
    if page.agent.missing_link {
        reasons.push(WikiReason::MissingLink);
    }
    reasons
}

/// A check's code without the part that names the place.
fn rule_code(code: &str) -> &str {
    code.split_once(':').map_or(code, |(rule, _)| rule)
}
