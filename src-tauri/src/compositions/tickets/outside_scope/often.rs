//! When a ticket's work often leaves its scope: from the part it was meant for into another part that it
//! changed too. It knows neither the files nor the map nor the time.
//!
//! A folder counts at every depth, and the limits choose: the deepest one they hold for is told. The folder of
//! each file alone would split one package into so many parts that no line ever gathers.

use std::cmp::{Ordering, Reverse};
use std::collections::HashSet;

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
/// Nobody reads more, and a few tickets with many places make hundreds of thousands.
pub(crate) const MOST_WEAKER: usize = 100;
pub(crate) const TICKETS_SHOWN: usize = 20;

pub(crate) fn is_lately(landed: Moment, now_ms: i64) -> bool {
    landed.epoch_ms() >= now_ms - DAYS * DAY_MS
}

/// The number of a part among all there are, in a steady order.
pub(crate) type PartId = usize;

/// How the folders among the parts lie in each other.
pub(crate) trait Folders {
    /// The folder that `part` lies in; `None` of the top, and of what is no folder.
    fn above(&self, part: PartId) -> Option<PartId>;
    /// Not to the top, nor to a folder that `from` itself lies in.
    fn may_lead(&self, from: PartId, to: PartId) -> bool;
}

/// The parts of one ticket, each once in each list. With a folder stand all those above it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Parts {
    /// Where its first scope is.
    pub(crate) meant_for: Vec<PartId>,
    pub(crate) changed: Vec<PartId>,
    /// Those of `changed` that hold a file which no place of the first scope covers.
    pub(crate) outside: Vec<PartId>,
}

/// Of `of` tickets for `from`, `changed` changed `to` outside their scope.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Line {
    pub(crate) from: PartId,
    pub(crate) to: PartId,
    pub(crate) changed: usize,
    pub(crate) of: usize,
}

impl Line {
    /// The highest share first, then the most tickets, then by the parts.
    pub(crate) fn before(&self, other: &Self) -> Ordering {
        let by_share = (other.changed * self.of).cmp(&(self.changed * other.of));
        let rest = |line: &Self| (Reverse(line.changed), line.from, line.to);
        by_share.then_with(|| rest(self).cmp(&rest(other)))
    }
}

/// Of `of` tickets begun since a line was settled, `changed` went its way again; of `untold` more nobody can tell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Since {
    pub(crate) changed: usize,
    pub(crate) of: usize,
    pub(crate) untold: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SinceThen {
    TooFewToTell,
    Calmer,
    AsOften,
}

impl Since {
    pub(crate) const fn then(self) -> SinceThen {
        if self.of < FEWEST_TICKETS {
            SinceThen::TooFewToTell
        } else if LEAST_SHARE * self.changed < self.of {
            SinceThen::Calmer
        } else {
            SinceThen::AsOften
        }
    }
}

/// A figure for each part.
#[derive(Debug, Clone)]
pub(crate) struct Figures(Vec<usize>);

impl Figures {
    pub(crate) fn none(parts: usize) -> Self {
        Self(vec![0; parts])
    }

    pub(crate) fn of(&self, part: PartId) -> usize {
        self.0.get(part).copied().unwrap_or_default()
    }

    /// Answers the one that stood there.
    pub(crate) fn put(&mut self, part: PartId, figure: usize) -> usize {
        let at = self.0.get_mut(part);
        at.map_or(0, |at| std::mem::replace(at, figure))
    }

    /// Answers how many there were before.
    fn one_more(&mut self, part: PartId) -> usize {
        self.put(part, self.of(part) + 1)
    }

    pub(crate) fn each(&self) -> impl Iterator<Item = (PartId, usize)> {
        let figures = self.0.iter().copied().enumerate();
        figures.filter(|(_, figure)| *figure > 0)
    }
}

/// What the compared tickets tell together.
#[derive(Debug)]
pub(crate) struct Counted {
    /// The tickets for each part.
    pub(crate) meant_for: Figures,
    changed: Figures,
    /// For each part with enough tickets, how many of them changed each part outside their scope.
    outside: Vec<(PartId, PartId, usize)>,
    tickets: usize,
}

impl Counted {
    /// O(parts + tickets × places of a scope × places outside it). `parts` is how many there are.
    pub(crate) fn of<'a>(parts: usize, tickets: impl Iterator<Item = &'a Parts> + Clone) -> Self {
        let (mut meant_for, mut changed) = (Figures::none(parts), Figures::none(parts));
        let mut of_part: Vec<(PartId, &Parts)> = Vec::new();
        for ticket in tickets.clone() {
            for from in &ticket.meant_for {
                meant_for.one_more(*from);
                of_part.push((*from, ticket));
            }
            for to in &ticket.changed {
                changed.one_more(*to);
            }
        }
        // Part after part, so one row of figures is enough for them all.
        of_part.sort_unstable_by_key(|(from, _)| *from);
        let mut outside = Vec::new();
        let mut met = Vec::new();
        let mut counts = Figures::none(parts);
        for own in of_part.chunk_by(|(one, _), (other, _)| one == other) {
            let Some((from, _)) = own.first().filter(|_| own.len() >= FEWEST_TICKETS) else {
                continue;
            };
            for to in own.iter().flat_map(|(_, ticket)| &ticket.outside) {
                if counts.one_more(*to) == 0 {
                    met.push(*to);
                }
            }
            outside.extend(met.drain(..).map(|to| (*from, to, counts.put(to, 0))));
        }
        Self {
            meant_for,
            changed,
            outside,
            tickets: tickets.count(),
        }
    }

    /// In the order of [`Line::before`]. Of folders in one another the
    /// deepest one the limits hold for is told, also where one above it has more tickets.
    pub(crate) fn lines(&self, folders: &impl Folders) -> Vec<Line> {
        let lines = self.outside.iter().map(|(from, to, changed)| Line {
            from: *from,
            to: *to,
            changed: *changed,
            of: self.meant_for.of(*from),
        });
        let often = lines.filter(|line| self.is_often(line));
        let mut lines: Vec<Line> = often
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
        lines.sort_unstable_by(Line::before);
        lines
    }

    fn is_often(&self, line: &Line) -> bool {
        let everywhere = self.changed.of(line.to);
        line.of >= FEWEST_TICKETS
            && line.changed >= FEWEST_CHANGED
            && LEAST_SHARE * line.changed >= line.of
            && line.changed * self.tickets >= TIMES_AS_COMMON * everywhere * line.of
            && EVERYWHERE * everywhere <= self.tickets
    }

    fn has_enough(&self) -> bool {
        self.meant_for.each().any(|(_, of)| of >= FEWEST_TICKETS)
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
pub(crate) enum Standing {
    NoneMerged,
    NoneLately,
    TooManyWithoutScope,
    Few,
    NoLine,
    Lines(Vec<Line>),
}

pub(crate) fn standing(merged: Merged, counted: &Counted, folders: &impl Folders) -> Standing {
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
