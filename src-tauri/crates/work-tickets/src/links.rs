//! The tickets one ticket is linked with. Only a left line that another ticket took up links two: `from`
//! there, `## Settled` here. A number in a text links nothing.

use std::collections::{BTreeMap, VecDeque};
use std::time::{Duration, Instant};

use crate::ticket::{LineId, SettledAs, Ticket, TicketNumber};

/// So many files one walk reads beside the opened one.
pub const MOST_LINKED: usize = 40;
/// How long one walk may read.
pub const LONGEST_WALK: Duration = Duration::from_millis(200);

/// A left line, and the ticket that left it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TakenUp {
    pub from: TicketNumber,
    pub text: String,
}

/// What stands under a number that a line names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Under<File> {
    Here(File),
    Deleted,
    /// No ticket ever had the number.
    NeverWas,
}

impl<File> Under<File> {
    const fn here(&self) -> Option<&File> {
        match self {
            Self::Here(file) => Some(file),
            Self::Deleted | Self::NeverWas => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Linked<File> {
    pub number: TicketNumber,
    /// `None` for one that is deleted.
    pub file: Option<File>,
    /// What it left that the tickets after it took up, as far as its file still says so.
    pub left: Vec<String>,
    pub took_up: Vec<TakenUp>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Links<File> {
    /// The lowest number first, the opened one among them, each once.
    pub tickets: Vec<Linked<File>>,
    /// Those a line names that are not linked by it: it was taken back, or no such ticket ever was.
    pub not_linked: Vec<TicketNumber>,
    /// There are more past those that were read.
    pub goes_on: bool,
}

/// A left line, and the ticket that says it was made of it.
struct NamedBy {
    line: LineId,
    by: TicketNumber,
}

impl NamedBy {
    /// Whether the ticket that left the line lets it stand. A write that was cut short leaves one it never
    /// settled.
    fn stands_in(&self, earlier: &Ticket) -> bool {
        let last = earlier.last_word_on(self.line);
        last.is_none_or(|how| how == SettledAs::Ticket(self.by))
    }
}

#[derive(Default)]
struct Met {
    left: Vec<NamedBy>,
    took_up: Vec<TakenUp>,
    is_waiting: bool,
    is_followed: bool,
}

impl Met {
    fn is_linked_with(&self, ticket: &Ticket) -> bool {
        !self.took_up.is_empty() || self.left.iter().any(|named| named.stands_in(ticket))
    }
}

/// Every ticket a line named so far, and those of them that wait to be followed, the nearest
/// first.
#[derive(Default)]
struct Walk {
    met: BTreeMap<TicketNumber, Met>,
    before: VecDeque<TicketNumber>,
    after: VecDeque<TicketNumber>,
}

#[derive(Clone, Copy)]
enum Way {
    Back,
    On,
}

impl Walk {
    /// The ticket `number`, which waits once to be followed that `way`: again when a later ticket names it, as
    /// the lines before may all have been taken back.
    fn meet(&mut self, number: TicketNumber, way: Way) -> &mut Met {
        let met = self.met.entry(number).or_default();
        if !met.is_followed && !met.is_waiting {
            met.is_waiting = true;
            match way {
                Way::Back => self.before.push_back(number),
                Way::On => self.after.push_back(number),
            }
        }
        met
    }

    fn follow_if_linked(&mut self, ticket: &Ticket, number: TicketNumber, way: Way) {
        let met = self.met.entry(number).or_default();
        met.is_waiting = false;
        if met.is_linked_with(ticket) {
            met.is_followed = true;
            self.follow(ticket, way);
        }
    }

    fn follow(&mut self, ticket: &Ticket, way: Way) {
        match way {
            Way::Back => {
                let mut from = ticket.from.clone();
                from.sort_by_key(|line| std::cmp::Reverse(line.ticket));
                for line in from {
                    self.meet(line.ticket, way).left.push(NamedBy {
                        line: line.line,
                        by: ticket.number,
                    });
                }
            }
            Way::On => {
                let settled = ticket.left().filter_map(|left| {
                    let Some(SettledAs::Ticket(by)) = ticket.settled_as(left.line) else {
                        return None;
                    };
                    Some((by, left))
                });
                let mut settled: Vec<_> = settled.collect();
                settled.sort_by_key(|(by, _)| *by);
                for (by, left) in settled {
                    self.meet(by, way).took_up.push(TakenUp {
                        from: ticket.number,
                        text: left.text.clone(),
                    });
                }
            }
        }
    }

    /// The two ways take turns, so that a ticket made of many still shows what took it up.
    fn next(&mut self, turn: usize) -> Option<(TicketNumber, Way)> {
        let before = |walk: &mut Self| Some((walk.before.pop_front()?, Way::Back));
        let after = |walk: &mut Self| Some((walk.after.pop_front()?, Way::On));
        if turn.is_multiple_of(2) {
            before(self).or_else(|| after(self))
        } else {
            after(self).or_else(|| before(self))
        }
    }
}

/// What `opened` was made of and what those were made of, and what took up its lines and what took up theirs.
/// Others that took up lines of the same earlier ticket are not among them. `read` answers with the file of a
/// ticket, and `ticket_in` with what it says, if it can be read. No file is read once `until` has passed.
/// A line the earlier ticket opened again, or settled otherwise, links no more.
pub fn linked<File>(
    number: TicketNumber,
    opened: File,
    until: Instant,
    ticket_in: impl Fn(&File) -> Option<&Ticket>,
    mut read: impl FnMut(TicketNumber) -> Under<File>,
) -> Links<File> {
    let mut walk = Walk::default();
    let met = Met {
        is_followed: true,
        ..Met::default()
    };
    walk.met.insert(number, met);
    if let Some(ticket) = ticket_in(&opened) {
        walk.follow(ticket, Way::Back);
        walk.follow(ticket, Way::On);
    }
    let mut files = BTreeMap::from([(number, Under::Here(opened))]);
    let mut goes_on = false;
    while let Some((next, way)) = walk.next(files.len()) {
        if walk.met.get(&next).is_some_and(|met| met.is_followed) {
            continue;
        }
        if !files.contains_key(&next) && (files.len() > MOST_LINKED || Instant::now() >= until) {
            goes_on = true;
            break;
        }
        let under = &*files.entry(next).or_insert_with(|| read(next));
        if let Some(ticket) = under.here().and_then(&ticket_in) {
            walk.follow_if_linked(ticket, next, way);
        }
    }
    let mut links = Links {
        tickets: Vec::new(),
        not_linked: Vec::new(),
        goes_on,
    };
    for (at, under) in files {
        let met = walk.met.remove(&at).unwrap_or_default();
        let ticket = under.here().and_then(&ticket_in);
        let is_linked = at == number || ticket.is_none_or(|ticket| met.is_linked_with(ticket));
        if !is_linked || matches!(under, Under::NeverWas) {
            links.not_linked.push(at);
            continue;
        }
        let mut left = Vec::new();
        if let Some(ticket) = ticket {
            let standing = met.left.iter().filter(|named| named.stands_in(ticket));
            let standing: Vec<LineId> = standing.map(|named| named.line).collect();
            let words = ticket.left().filter(|left| standing.contains(&left.line));
            left.extend(words.map(|line| line.text.clone()));
        }
        links.tickets.push(Linked {
            number: at,
            left,
            took_up: met.took_up,
            file: match under {
                Under::Here(file) => Some(file),
                Under::Deleted | Under::NeverWas => None,
            },
        });
    }
    links
}
