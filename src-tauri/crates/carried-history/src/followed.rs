//! The way of each path from the newer commit towards the older one.

use std::collections::HashMap;

use crate::log::{Change, Step};

/// How far a path is followed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Until {
    /// The newest commit that changed the path, or anything below it when it is a folder.
    NewestChange,
    /// The older commit, noting every change on the way. For a file: a folder that changed ends in
    /// [`End::Unknown`].
    OlderCommit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Asked<'a> {
    /// From the top of the repository; `.` for the top itself.
    pub path: &'a str,
    pub until: Until,
}

/// What the log says of one asked path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Followed<'a> {
    /// Newest first: the place of a commit in the log, and the object it left at the path. Of a
    /// folder, the object of one file below it.
    pub changes: Vec<(usize, &'a str)>,
    pub end: End,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    /// Asked until the newest change, and the one in `changes` is it.
    Found,
    /// On its way the path came to the older commit: what was known there holds, below `changes`.
    AtOlder,
    /// Only Git can tell. `changes` is to be left alone.
    Unknown,
}

/// The mode and the object of a path: what makes two commits alike in it.
type Value<'a> = (&'a str, &'a str);

/// Paths that stand at one commit, waiting for it to be read.
type Group = usize;

struct Way<'a> {
    until: Until,
    group: Option<Group>,
    /// What the path was at a merge that did not have it from its first parent. The second parent's
    /// line has to end in the same, or the merge itself wrote it.
    expected: Option<Value<'a>>,
    changes: Vec<(usize, &'a str)>,
    end: End,
}

/// Follows every asked path from `newer`, the first commit of `steps`, towards `older`.
/// O(changed paths × their depth + asked paths × log of them).
pub fn follow<'a>(
    steps: &[Step<'a>],
    newer: &str,
    older: &str,
    asked: &[Asked<'_>],
) -> Vec<Followed<'a>> {
    let mut places: HashMap<&str, Vec<usize>> = HashMap::with_capacity(asked.len());
    for (place, path) in asked.iter().enumerate() {
        places.entry(path.path).or_default().push(place);
    }
    let mut ways = Ways::starting_at(newer, asked);
    for (position, step) in steps.iter().enumerate() {
        let Some(group) = ways.waiting.remove(step.commit) else {
            continue;
        };
        for change in &step.changes {
            for (path, is_whole) in named_by(change.path) {
                for place in places.get(path).into_iter().flatten() {
                    ways.meet(*place, group, (position, step), *change, is_whole);
                }
            }
        }
        match step.parents.first() {
            Some(parent) => ways.go_on(group, parent),
            None => {
                ways.members.remove(&group);
            }
        }
    }
    ways.ended(older)
}

/// The path, and each folder above it up to the top.
fn named_by(path: &str) -> impl Iterator<Item = (&str, bool)> {
    let folders = path
        .match_indices('/')
        .filter_map(|(slash, _)| path.get(..slash));
    std::iter::once((path, true))
        .chain(folders.map(|folder| (folder, false)))
        .chain(std::iter::once((".", false)))
}

struct Ways<'a> {
    each: Vec<Way<'a>>,
    /// By commit, the paths that stand at it.
    waiting: HashMap<String, Group>,
    /// Who was put into a group. One that left it since names another group in its way.
    members: HashMap<Group, Vec<usize>>,
    groups: Group,
}

impl<'a> Ways<'a> {
    fn starting_at(newer: &str, asked: &[Asked<'_>]) -> Self {
        let each = asked.iter().map(|path| Way {
            until: path.until,
            group: Some(0),
            expected: None,
            changes: Vec::new(),
            end: End::Unknown,
        });
        Self {
            each: each.collect(),
            waiting: HashMap::from([(newer.to_string(), 0)]),
            members: HashMap::from([(0, (0..asked.len()).collect())]),
            groups: 1,
        }
    }

    /// `step` changed the path at `place`, if that stands in `group`.
    fn meet(
        &mut self,
        place: usize,
        group: Group,
        (position, step): (usize, &Step<'a>),
        change: Change<'a>,
        is_whole: bool,
    ) {
        let Some(way) = self.each.get_mut(place) else {
            return;
        };
        if way.group != Some(group) {
            return;
        }
        let value = (change.mode, change.object);
        if way
            .expected
            .is_some_and(|expected| !is_whole || expected != value)
        {
            way.group = None;
            return;
        }
        match step.parents.as_slice() {
            [] | [_] => {
                way.expected = None;
                way.changes.push((position, change.object));
                if way.until == Until::NewestChange {
                    way.end = End::Found;
                }
                if way.until == Until::NewestChange || !is_whole {
                    way.group = None;
                }
            }
            // Below a file taken away a folder may stand, which the second parent may have otherwise.
            [_, second] if is_whole && !change.takes_away() => {
                way.expected = Some(value);
                self.send(place, second);
            }
            _ => way.group = None,
        }
    }

    fn send(&mut self, place: usize, commit: &str) {
        let group = self.waiting.get(commit).copied().unwrap_or_else(|| {
            let group = self.groups;
            self.groups += 1;
            self.waiting.insert(commit.to_string(), group);
            group
        });
        self.members.entry(group).or_default().push(place);
        if let Some(way) = self.each.get_mut(place) {
            way.group = Some(group);
        }
    }

    /// Everyone still in `group` goes to `commit`. The smaller group joins the larger one, so a path
    /// changes its group at most a logarithm of times this way.
    fn go_on(&mut self, group: Group, commit: &str) {
        let Some(there) = self.waiting.get(commit).copied() else {
            self.waiting.insert(commit.to_string(), group);
            return;
        };
        let size = |group| self.members.get(&group).map_or(0, Vec::len);
        let (small, large) = if size(group) < size(there) {
            (group, there)
        } else {
            (there, group)
        };
        let joining = self.members.remove(&small).unwrap_or_default();
        let joined = self.members.entry(large).or_default();
        for place in joining {
            if let Some(way) = self.each.get_mut(place)
                && way.group == Some(small)
            {
                way.group = Some(large);
                joined.push(place);
            }
        }
        self.waiting.insert(commit.to_string(), large);
    }

    fn ended(self, older: &str) -> Vec<Followed<'a>> {
        let at_older = self.waiting.get(older).copied();
        let ended = self.each.into_iter().map(|way| {
            let is_there = way.group.is_some() && way.group == at_older && way.expected.is_none();
            Followed {
                changes: way.changes,
                end: if is_there { End::AtOlder } else { way.end },
            }
        });
        ended.collect()
    }
}
