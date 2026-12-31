//! When a ticket's work often leaves its scope: from the part it was meant for into another part that it
//! changed too. It knows neither the files nor the map nor the time; `P` names a part, in a steady order.
//!
//! A folder counts at every depth, and the limits choose: the deepest one they hold for is told. The folder of
//! each file alone would split one package into so many parts that no line ever gathers.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;

use atlas_contract::Moment;

use crate::compositions::tickets::keeps_left::DAY_MS;

pub(crate) const DAYS: i64 = 90;
/// With fewer tickets for a part nothing can be said of it.
pub(crate) const FEWEST_TICKETS: usize = 8;
const FEWEST_CHANGED: usize = 5;
/// One in this many tickets for the part changed the other one too.
const LEAST_SHARE: usize = 3;
/// How much more common the other part is there than in all tickets.
const TIMES_AS_COMMON: usize = 2;
/// A part that one in this many of all tickets changes goes along with everything.
const EVERYWHERE: usize = 5;
/// Where one in this many has no scope to compare with, the rest speak for too few.
const MOST_WITHOUT_SCOPE: usize = 3;
pub(crate) const LINES_NAMED: usize = 5;
pub(crate) const TICKETS_SHOWN: usize = 20;

pub(crate) fn is_lately(landed: Moment, now_ms: i64) -> bool {
    landed.epoch_ms() >= now_ms - DAYS * DAY_MS
}

/// How the folders among the parts lie in each other.
pub(crate) trait Folders<P> {
    /// The folder that `part` lies in; `None` of the top, and of what is no folder.
    fn above(&self, part: P) -> Option<P>;
    /// Not to the top, nor to a folder that `from` itself lies in.
    fn may_lead(&self, from: P, to: P) -> bool;
}

/// The parts of one ticket, each once in each list. With a folder stand all those above it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Parts<P> {
    /// Where its first scope is.
    pub(crate) meant_for: Vec<P>,
    pub(crate) changed: Vec<P>,
    /// Those of `changed` that hold a file which no place of the first scope covers.
    pub(crate) outside: Vec<P>,
}

/// Of `of` tickets for `from`, `changed` changed `to` outside their scope.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Line<P> {
    pub(crate) from: P,
    pub(crate) to: P,
    pub(crate) changed: usize,
    pub(crate) of: usize,
}

/// What the compared tickets tell together.
#[derive(Debug)]
pub(crate) struct Counted<P> {
    pub(crate) meant_for: HashMap<P, usize>,
    changed: HashMap<P, usize>,
    outside: HashMap<(P, P), usize>,
    tickets: usize,
}

impl<P: Copy + Ord + Hash> Counted<P> {
    /// O(tickets × places of a scope × places outside it).
    pub(crate) fn of<'a>(tickets: impl Iterator<Item = &'a Parts<P>>) -> Self
    where
        P: 'a,
    {
        let mut counted = Self {
            meant_for: HashMap::new(),
            changed: HashMap::new(),
            outside: HashMap::new(),
            tickets: 0,
        };
        for ticket in tickets {
            counted.tickets += 1;
            for from in &ticket.meant_for {
                *counted.meant_for.entry(*from).or_default() += 1;
                for to in &ticket.outside {
                    *counted.outside.entry((*from, *to)).or_default() += 1;
                }
            }
            for to in &ticket.changed {
                *counted.changed.entry(*to).or_default() += 1;
            }
        }
        counted
    }

    /// The highest share first, then the most tickets, then by the parts. Of folders in one another the
    /// deepest one the limits hold for is told, also where one above it has more tickets.
    pub(crate) fn lines(&self, folders: &impl Folders<P>) -> Vec<Line<P>> {
        let lines = self.outside.iter().map(|((from, to), changed)| Line {
            from: *from,
            to: *to,
            changed: *changed,
            of: self.meant_for.get(from).copied().unwrap_or_default(),
        });
        let often = lines.filter(|line| self.is_often(line));
        let mut lines: Vec<Line<P>> = often
            .filter(|line| folders.may_lead(line.from, line.to))
            .collect();
        let mut above_another = HashSet::new();
        for line in &lines {
            let above = std::iter::successors(folders.above(line.to), |to| folders.above(*to));
            for to in above {
                if !above_another.insert((line.from, to)) {
                    break;
                }
            }
        }
        lines.retain(|line| !above_another.contains(&(line.from, line.to)));
        lines.sort_unstable_by(|one, other| {
            let by_share = (other.changed * one.of).cmp(&(one.changed * other.of));
            let rest = |line: &Line<P>| (Reverse(line.changed), line.from, line.to);
            by_share.then_with(|| rest(one).cmp(&rest(other)))
        });
        lines
    }

    fn is_often(&self, line: &Line<P>) -> bool {
        let everywhere = self.changed.get(&line.to).copied().unwrap_or_default();
        line.of >= FEWEST_TICKETS
            && line.changed >= FEWEST_CHANGED
            && LEAST_SHARE * line.changed >= line.of
            && line.changed * self.tickets >= TIMES_AS_COMMON * everywhere * line.of
            && EVERYWHERE * everywhere <= self.tickets
    }

    fn has_enough(&self) -> bool {
        self.meant_for.values().any(|of| *of >= FEWEST_TICKETS)
    }
}

/// How many tickets were merged in the last [`DAYS`], and what of them can be compared.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Merged {
    pub(crate) lately: usize,
    pub(crate) without_scope: usize,
    pub(crate) is_any_ever: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Standing<P> {
    NoneMerged,
    NoneLately,
    TooManyWithoutScope,
    Few,
    NoLine,
    Lines(Vec<Line<P>>),
}

pub(crate) fn standing<P: Copy + Ord + Hash>(
    merged: Merged,
    counted: &Counted<P>,
    folders: &impl Folders<P>,
) -> Standing<P> {
    if !merged.is_any_ever {
        return Standing::NoneMerged;
    }
    if merged.lately == 0 {
        return Standing::NoneLately;
    }
    // With so few they are shown one by one, and who has no scope is seen there.
    if merged.lately >= FEWEST_TICKETS && MOST_WITHOUT_SCOPE * merged.without_scope > merged.lately
    {
        return Standing::TooManyWithoutScope;
    }
    if !counted.has_enough() {
        return Standing::Few;
    }
    match counted.lines(folders) {
        lines if lines.is_empty() => Standing::NoLine,
        lines => Standing::Lines(lines),
    }
}

#[cfg(test)]
#[path = "often_tests.rs"]
mod tests;
