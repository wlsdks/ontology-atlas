//! What became of the lines a person had a ticket written for. Such a line stays whatever the limits say of
//! it: clean tickets lower its share, and it must not vanish on its best day.

use std::collections::HashMap;

use atlas_contract::Moment;
use ticket_ties::Tie;
use work_tickets::{Scope, TicketNumber};

use super::compared::{Compared, Lately, ScopeId, ScopeNow};
use super::often::{Folders as _, Line, PartId, Since, SinceThen, Standing, is_lately};
use crate::compositions::work_changes::operations::MapRead;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Work {
    /// No ticket is to settle it, or none any more.
    Nobody,
    OnIt(TicketNumber),
    /// Main has the ticket.
    Since {
        ticket: TicketNumber,
        since: Since,
    },
}

impl Work {
    /// Whether the person may have a ticket written for the line.
    pub(crate) fn may_begin(self) -> bool {
        match self {
            Self::Nobody => true,
            Self::OnIt(_) => false,
            Self::Since { since, .. } => since.then() == SinceThen::AsOften,
        }
    }
}

/// How an unmerged ticket stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Unmerged {
    /// Its branch is gone and its work was not seen in main.
    Gone,
    /// `is_new`: it was written in the days the lines are counted over.
    Stands { is_new: bool },
}

#[derive(Debug, Default)]
pub(crate) struct Told {
    pub(crate) lines: Vec<(Line, Work)>,
    /// Those that a third of the tickets do not go any more.
    pub(crate) calmer: Vec<(Line, Work)>,
}

/// `stands` tells of a ticket that main does not have; `None` of one that is not there.
pub(crate) fn told(
    standing: &Standing,
    compared: &Compared<'_>,
    stands: impl Fn(TicketNumber) -> Option<Unmerged>,
    now_ms: i64,
) -> Told {
    let often = match standing {
        Standing::NoneMerged | Standing::NoneLately | Standing::TooManyWithoutScope => {
            return Told::default();
        }
        Standing::Few | Standing::NoLine => &[][..],
        Standing::Lines(lines) => lines,
    };
    let mut works = works(compared, &stands, now_ms);
    let mut told = Told::default();
    for line in often {
        let work = works.remove(&(line.from, line.to));
        told.puts(*line, work.map_or(Work::Nobody, |work| work.work));
    }
    let kept = works.into_iter().filter(|(_, work)| work.keeps);
    let kept = kept.filter(|((from, to), _)| compared.may_lead(*from, *to));
    for ((from, to), one) in kept {
        let (changed, of) = compared.count(from, to, |_| true);
        // With no ticket left for the part there is nothing to say of it.
        if of > 0 {
            let line = Line {
                from,
                to,
                changed,
                of,
            };
            told.puts(line, one.work);
        }
    }
    for lines in [&mut told.lines, &mut told.calmer] {
        lines.sort_unstable_by(|(one, _), (other, _)| one.before(other));
    }
    told
}

impl Told {
    fn puts(&mut self, line: Line, work: Work) {
        let is_calmer =
            matches!(work, Work::Since { since, .. } if since.then() == SinceThen::Calmer);
        let lines = if is_calmer {
            &mut self.calmer
        } else {
            &mut self.lines
        };
        lines.push((line, work));
    }
}

/// A ticket that settles the line between two places of today.
pub(super) struct Mending {
    pub(super) number: TicketNumber,
    /// When main took it; `None` too where nobody wrote that down.
    pub(super) landed_at: Option<Moment>,
    pub(super) is_landed: bool,
    pub(super) from: PartId,
    pub(super) to: PartId,
}

/// The lines that tickets were written to settle, by the parts their ends are now.
pub(super) fn mending_now(
    mended: Vec<(&Tie, [ScopeId; 2])>,
    scopes: &[ScopeNow],
    map: MapRead,
) -> Vec<Mending> {
    let mending = mended.into_iter().filter_map(|(tie, ends)| {
        let [from, to] = ends.map(|end| end_now(scopes.get(end)?, map));
        Some(Mending {
            number: tie.number,
            landed_at: tie.landed.as_ref().and_then(|landed| landed.at),
            is_landed: tie.landed.is_some(),
            from: from?,
            to: to?,
        })
    });
    mending.collect()
}

/// The part that the end of a settled line is; without a map a concept is none.
fn end_now(end: &ScopeNow, map: MapRead) -> Option<PartId> {
    let is_concept = matches!(end.scope, Scope::Concept(_));
    end.part.filter(|_| !is_concept || map == MapRead::Read)
}

struct OfLine {
    work: Work,
    /// Whether the line stays for it though the limits do not hold.
    keeps: bool,
}

/// What each line has: the newest ticket that main does not have, else the one that landed last. O(tickets ×
/// lines settled from one part).
fn works(
    compared: &Compared<'_>,
    stands: &impl Fn(TicketNumber) -> Option<Unmerged>,
    now_ms: i64,
) -> HashMap<(PartId, PartId), OfLine> {
    let mut works = HashMap::new();
    let mut landed: HashMap<(PartId, PartId), &Mending> = HashMap::new();
    for one in &compared.mending {
        let line = (one.from, one.to);
        if one.is_landed {
            let is_later = landed
                .get(&line)
                .is_none_or(|last| last.landed_at < one.landed_at);
            if is_later && one.landed_at.is_some_and(|at| is_lately(at, now_ms)) {
                landed.insert(line, one);
            }
        } else if let Some(Unmerged::Stands { is_new }) = stands(one.number) {
            works.entry(line).or_insert(OfLine {
                work: Work::OnIt(one.number),
                keeps: is_new,
            });
        }
    }
    for (line, one) in landed {
        works.entry(line).or_insert_with(|| {
            let begun_since = |ticket: &Lately<'_>| ticket.tie.began > one.landed_at;
            let (changed, of) = compared.count(line.0, line.1, begun_since);
            OfLine {
                work: Work::Since {
                    ticket: one.number,
                    since: Since { changed, of },
                },
                keeps: true,
            }
        });
    }
    works
}

impl Compared<'_> {
    /// Of the compared tickets for `from` that `counts`, how many changed `to` outside their scope, and all.
    fn count(
        &self,
        from: PartId,
        to: PartId,
        counts: impl Fn(&Lately<'_>) -> bool,
    ) -> (usize, usize) {
        let of = self.compared();
        let of = of.filter(|ticket| ticket.parts.meant_for.contains(&from) && counts(ticket));
        of.fold((0, 0), |(changed, of), ticket| {
            let went = ticket.parts.outside.contains(&to);
            (changed + usize::from(went), of + 1)
        })
    }

    /// The tickets behind a line, the one merged last first.
    pub(crate) fn behind(&self, from: PartId, to: PartId) -> impl Iterator<Item = TicketNumber> {
        let of = self.compared().filter(move |ticket| {
            ticket.parts.meant_for.contains(&from) && ticket.parts.outside.contains(&to)
        });
        of.map(Lately::number)
    }
}

#[cfg(test)]
#[path = "settled_tests.rs"]
mod tests;
