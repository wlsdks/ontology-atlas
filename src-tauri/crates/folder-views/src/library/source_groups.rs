//! The folder's sources counted by folder and by file type, kept per source so that a changed one
//! moves only its own counts.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use answer_format::utf16;

use super::composed;

const SOURCES: &str = "sources/";
/// Digits a number in a name is padded to, so that `batch-2` sorts before `batch-10`.
const NUMBER_WIDTH: usize = 12;

/// What became of a source, in the order every bar and legend shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SourceState {
    Compiled,
    Partial,
    Stale,
    Checking,
    Unreadable,
    NotCompiled,
}

impl SourceState {
    pub const COUNT: usize = 6;
}

#[derive(Debug, Clone, Copy)]
pub struct SourceRow<'a> {
    /// Under `sources/`.
    pub path: &'a str,
    /// The file type's extension, empty for none.
    pub format: &'a str,
    pub state: SourceState,
    /// Whether the write button acts on it.
    pub is_waiting: bool,
    /// The reader's day number of the page written from it.
    pub compiled_day: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SourceGrouping {
    Folder,
    Type,
}

/// What a group gathers; a folder counts everything beneath it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum SourceGroupKey {
    /// The files directly in `sources/`.
    Root,
    Folder(Arc<str>),
    Type(Arc<str>),
}

impl SourceGroupKey {
    /// The folder's name, or the file type's extension.
    pub fn name(&self) -> &str {
        match self {
            Self::Root => "sources",
            Self::Folder(name) | Self::Type(name) => name,
        }
    }

    /// The group a source counts in by folder.
    pub fn folder_of(path: &str) -> Self {
        first_folder(path).map_or(Self::Root, |name| Self::Folder(composed(name).into()))
    }

    /// `root`, `folder:<name>` or `type:<extension>`.
    pub fn text(&self) -> String {
        match self {
            Self::Root => "root".to_string(),
            Self::Folder(name) => format!("folder:{name}"),
            Self::Type(name) => format!("type:{name}"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceGroup {
    pub key: SourceGroupKey,
    pub total: u32,
    /// How many are in each [`SourceState`], in its order.
    pub by_state: [u32; SourceState::COUNT],
    pub waiting: u32,
    /// Lower case with its numbers padded; compared by UTF-16 unit.
    sort_name: Box<str>,
    /// How many pages were written on each day.
    days: BTreeMap<u32, u32>,
}

impl SourceGroup {
    fn new(key: SourceGroupKey) -> Self {
        Self {
            sort_name: sort_name(key.name()).into(),
            key,
            total: 0,
            by_state: [0; SourceState::COUNT],
            waiting: 0,
            days: BTreeMap::new(),
        }
    }

    /// The day of its newest page, dates after `today` left out.
    pub fn latest_day(&self, today: u32) -> Option<u32> {
        self.days.range(..=today).next_back().map(|(&day, _)| day)
    }

    pub(super) fn compare_names(&self, other: &Self) -> std::cmp::Ordering {
        utf16::compare(&self.sort_name, &other.sort_name)
            .then_with(|| utf16::compare(self.key.name(), other.key.name()))
    }

    fn count(&mut self, source: &Counted) {
        self.total += 1;
        self.waiting += u32::from(source.is_waiting);
        if let Some(count) = self.by_state.get_mut(source.state as usize) {
            *count += 1;
        }
        if let Some(day) = source.day {
            *self.days.entry(day).or_default() += 1;
        }
    }

    fn discount(&mut self, source: &Counted) {
        self.total -= 1;
        self.waiting -= u32::from(source.is_waiting);
        if let Some(count) = self.by_state.get_mut(source.state as usize) {
            *count -= 1;
        }
        if let Some(day) = source.day
            && let Some(count) = self.days.get_mut(&day)
        {
            *count -= 1;
            if *count == 0 {
                self.days.remove(&day);
            }
        }
    }
}

fn sort_name(name: &str) -> String {
    let name = name.to_lowercase();
    let mut padded = String::with_capacity(name.len() + NUMBER_WIDTH);
    let mut rest = name.as_str();
    while !rest.is_empty() {
        let is_digit = |character: char| character.is_ascii_digit();
        let (text, after) = rest.split_at(rest.find(is_digit).unwrap_or(rest.len()));
        let end = after.find(|character| !is_digit(character));
        let (digits, after) = after.split_at(end.unwrap_or(after.len()));
        padded.push_str(text);
        if !digits.is_empty() {
            padded.extend(std::iter::repeat_n(
                '0',
                NUMBER_WIDTH.saturating_sub(digits.len()),
            ));
            padded.push_str(digits);
        }
        rest = after;
    }
    padded
}

/// What one source counts as.
#[derive(Debug)]
struct Counted {
    format: Arc<str>,
    state: SourceState,
    is_waiting: bool,
    day: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SourcesShape {
    /// Groups by folder, the files directly in `sources/` among them.
    pub folders: u32,
    /// The same without those.
    pub first_level: u32,
    pub types: u32,
}

impl SourcesShape {
    /// By folder when there are two or more; by file type when there are two or more of those
    /// instead. A walk names one folder first, so nothing is judged before it has read them all.
    pub fn grouping(&self, has_read_all: bool) -> SourceGrouping {
        if has_read_all && self.first_level < 2 && self.types >= 2 {
            SourceGrouping::Type
        } else {
            SourceGrouping::Folder
        }
    }
}

/// The folder's sources, counted. A change costs O(changed).
#[derive(Debug, Default)]
pub struct SourceGroups {
    sources: HashMap<Box<str>, Counted>,
    root: Option<SourceGroup>,
    folders: HashMap<Arc<str>, SourceGroup>,
    types: HashMap<Arc<str>, SourceGroup>,
}

impl SourceGroups {
    pub fn new<'a>(sources: impl IntoIterator<Item = SourceRow<'a>>) -> Self {
        let mut groups = Self::default();
        groups.update([], sources);
        groups
    }

    /// Follows a change: the paths that left, and every source that arrived or changed.
    pub fn update<'a, 'b>(
        &mut self,
        removed: impl IntoIterator<Item = &'b str>,
        changed: impl IntoIterator<Item = SourceRow<'a>>,
    ) {
        for path in removed {
            if let Some(source) = self.sources.remove(path) {
                self.discount(path, &source);
            }
        }
        for row in changed {
            // Only a source with its page has that page's day.
            let day = row
                .compiled_day
                .filter(|_| row.state == SourceState::Compiled);
            let folder = match first_folder(row.path) {
                None => self
                    .root
                    .get_or_insert_with(|| SourceGroup::new(SourceGroupKey::Root)),
                Some(name) => group_of(&mut self.folders, &composed(name), SourceGroupKey::Folder),
            };
            let kind = group_of(&mut self.types, row.format, SourceGroupKey::Type);
            let SourceGroupKey::Type(format) = &kind.key else {
                continue;
            };
            let source = Counted {
                format: Arc::clone(format),
                state: row.state,
                is_waiting: row.is_waiting,
                day,
            };
            folder.count(&source);
            kind.count(&source);
            if let Some(before) = self.sources.insert(row.path.into(), source) {
                self.discount(row.path, &before);
            }
        }
    }

    fn discount(&mut self, path: &str, source: &Counted) {
        let name = first_folder(path).map(composed);
        match &name {
            None => {
                if let Some(root) = &mut self.root {
                    root.discount(source);
                }
                self.root.take_if(|root| root.total == 0);
            }
            Some(name) => discount_in(&mut self.folders, name, source),
        }
        discount_in(&mut self.types, &source.format, source);
    }

    /// The groups that hold a source, in no order.
    pub fn groups(&self, grouping: SourceGrouping) -> impl Iterator<Item = &SourceGroup> {
        let (root, named) = match grouping {
            SourceGrouping::Folder => (self.root.as_ref(), &self.folders),
            SourceGrouping::Type => (None, &self.types),
        };
        root.into_iter().chain(named.values())
    }

    pub fn shape(&self) -> SourcesShape {
        let count = |groups: &HashMap<_, _>| u32::try_from(groups.len()).unwrap_or(u32::MAX);
        let first_level = count(&self.folders);
        SourcesShape {
            folders: first_level + u32::from(self.root.is_some()),
            first_level,
            types: count(&self.types),
        }
    }
}

fn group_of<'groups>(
    groups: &'groups mut HashMap<Arc<str>, SourceGroup>,
    name: &str,
    key: fn(Arc<str>) -> SourceGroupKey,
) -> &'groups mut SourceGroup {
    let name = match groups.get_key_value(name) {
        Some((name, _)) => Arc::clone(name),
        None => name.into(),
    };
    let entry = groups.entry(name);
    let name = Arc::clone(entry.key());
    entry.or_insert_with(|| SourceGroup::new(key(name)))
}

fn discount_in(groups: &mut HashMap<Arc<str>, SourceGroup>, name: &str, source: &Counted) {
    if let Some(group) = groups.get_mut(name) {
        group.discount(source);
        if group.total == 0 {
            groups.remove(name);
        }
    }
}

/// The folder directly under `sources/` a path sits in.
fn first_folder(path: &str) -> Option<&str> {
    let below = path.strip_prefix(SOURCES).unwrap_or(path);
    below.split_once('/').map(|(folder, _)| folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_in_a_name_sort_by_their_value() {
        assert_eq!(sort_name("Batch-2"), "batch-000000000002");
        assert_eq!(sort_name("2b10"), "000000000002b000000000010");
        assert_eq!(sort_name("1234567890123"), "1234567890123");
        assert_eq!(sort_name("plain"), "plain");
    }
}
