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
    /// There are more past those that were read.
    pub goes_on: bool,
}

#[derive(Default)]
struct Met {
    left: Vec<LineId>,
    took_up: Vec<TakenUp>,
}

/// Every ticket a line named so far, and those of them that wait to be read, the nearest first.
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
    /// The ticket `number`, which waits to be read that `way` if this is the first word of it.
    fn meet(&mut self, number: TicketNumber, way: Way) -> &mut Met {
        self.met.entry(number).or_insert_with(|| {
            match way {
                Way::Back => self.before.push_back(number),
                Way::On => self.after.push_back(number),
            }
            Met::default()
        })
    }

    fn follow(&mut self, ticket: &Ticket, way: Way) {
        match way {
            Way::Back => {
                let mut from = ticket.from.clone();
                from.sort_by_key(|line| std::cmp::Reverse(line.ticket));
                for line in from {
                    self.meet(line.ticket, way).left.push(line.line);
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
pub fn linked<File>(
    number: TicketNumber,
    opened: File,
    until: Instant,
    ticket_in: impl Fn(&File) -> Option<&Ticket>,
    mut read: impl FnMut(TicketNumber) -> Option<File>,
) -> Links<File> {
    let mut walk = Walk::default();
    walk.met.insert(number, Met::default());
    if let Some(ticket) = ticket_in(&opened) {
        walk.follow(ticket, Way::Back);
        walk.follow(ticket, Way::On);
    }
    let mut files = BTreeMap::from([(number, Some(opened))]);
    let mut goes_on = false;
    while let Some((next, way)) = walk.next(files.len()) {
        if files.len() > MOST_LINKED || Instant::now() >= until {
            goes_on = true;
            break;
        }
        let file = read(next);
        if let Some(ticket) = file.as_ref().and_then(&ticket_in) {
            walk.follow(ticket, way);
        }
        files.insert(next, file);
    }
    let tickets = files.into_iter().map(|(number, file)| {
        let met = walk.met.remove(&number).unwrap_or_default();
        let ticket = file.as_ref().and_then(&ticket_in);
        let left = ticket.into_iter().flat_map(Ticket::left);
        let left = left.filter(|left| met.left.contains(&left.line));
        Linked {
            number,
            left: left.map(|left| left.text.clone()).collect(),
            took_up: met.took_up,
            file,
        }
    });
    Links {
        tickets: tickets.collect(),
        goes_on,
    }
}
