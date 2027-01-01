//! `start_ticket`: writes the ticket of a piece of work, or answers with the one its branch has. With `take`
//! alone it reads one, so that an agent knows what a person asked before it says where that will reach.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::Instant;

use serde::Serialize;
use work_tickets::{
    Begun, Found, GitNow, GitSays, LeftLine, Mends, Mention, NewTicket, NotWritten, Plan, Scope,
    Taker, Ticket, TicketNumber, TicketStore, WrittenBy, may_change_the_same,
};

use super::asked::{Start, StartCall};
use super::concept_places::{ConceptPlaces, Own, Uids};
use super::{newest, places, standing};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::ToolError;

const MOST_LINES_QUOTED: usize = 20;
const MOST_SHARING: usize = 10;
const MOST_SAME: usize = 20;
const MOST_LABELS: usize = 20;
const WHAT_SETTLES_TELLS: &str = "`settles` tells the past: tickets for `scope` often changed `also_changed` too. It is no permission to change more.";

/// How the call came to the ticket it answers with.
enum Came {
    /// It wrote the ticket, or the first plan into it, and `named` these places.
    Wrote { named: Vec<Scope> },
    /// It stood open, and nothing was written.
    WasOpen,
    /// It was asked only to read it.
    Read,
}

#[derive(Serialize)]
struct Answer<'a> {
    ticket: String,
    /// `null` of a worktree with no branch checked out.
    branch: Option<&'a str>,
    /// `null` until an agent took it.
    folder: Option<String>,
    already_open: bool,
    /// Whether an agent works on it, this one or another.
    taken: bool,
    /// The call that takes a ticket this one only read.
    next: Option<String>,
    /// Whose words `asked` is. The points and limits may be of the agent that took it.
    written_by: &'static str,
    /// The agent that works on it, by the name its program gives.
    agent: Option<&'a str>,
    title: &'a str,
    asked: &'a str,
    /// All it may change by now.
    may_change: Vec<String>,
    must_not_change: Vec<&'a str>,
    must_not: &'a [String],
    /// The lines left by others that this ticket was made of.
    from: Vec<LineOfAnother>,
    /// Lines past the first 20.
    from_not_shown: usize,
    /// The line of Relations a person had it written for.
    settles: Option<SettledLine<'a>>,
    /// In the order `close` answers them.
    done_when: Vec<&'a str>,
    may_change_the_same: Vec<Sharing<'a>>,
    /// Concepts of this ticket and of the open ones it was held against, whose files the vault does not
    /// tell: a ticket may change the same place there unseen.
    concepts_not_known: BTreeSet<String>,
    labels_in_use: Vec<String>,
    /// How many tickets were looked through for the two lists.
    looked_through: usize,
}

/// Tickets with one place as their scope often changed the other one as well. `null` is a concept that is
/// gone, whose name another one has now; `concepts_not_known` has that name.
#[derive(Serialize)]
struct SettledLine<'a> {
    scope: Option<&'a str>,
    also_changed: Option<&'a str>,
}

impl<'a> SettledLine<'a> {
    fn of(line: &'a Mends) -> Self {
        let name_now = |place: &'a Scope| match place {
            Scope::LostConcept(_) => None,
            Scope::Concept(_) | Scope::Path(_) => Some(place.text()),
        };
        Self {
            scope: name_now(&line.from),
            also_changed: name_now(&line.to),
        }
    }
}

#[derive(Serialize)]
struct LineOfAnother {
    /// `T-460 L1`.
    line: String,
    about: String,
    /// `null` where its ticket is gone or cannot be read.
    text: Option<String>,
}

#[derive(Serialize)]
struct Sharing<'a> {
    ticket: String,
    branch: Option<&'a str>,
    title: &'a str,
    same: Vec<String>,
}

pub(super) fn call(
    context: &CallContext<'_>,
    arguments: &Arguments,
) -> Result<ToolOutput, ToolError> {
    let asked = match StartCall::read(arguments)? {
        StartCall::Read { number, folder } => {
            return shown(context, number, folder.as_deref());
        }
        StartCall::Write(asked) => asked,
    };
    write(context, asked)
}

/// The ticket as it stands, to be read before it is taken.
fn shown(
    context: &CallContext<'_>,
    number: TicketNumber,
    folder: Option<&Path>,
) -> Result<ToolOutput, ToolError> {
    let here = standing(context.config(), folder)?;
    let ticket = match here.store.read(number)? {
        Found::Ticket(ticket) => ticket,
        Found::Newer => return Err(NotWritten::Newer.into()),
        Found::Damaged => return Err(NotWritten::Damaged.into()),
    };
    let ends = here.ends;
    answered(context, &here.afterwards(), ends, &ticket, &Came::Read)
}

fn write(context: &CallContext<'_>, asked: Start) -> Result<ToolOutput, ToolError> {
    let here = standing(context.config(), asked.folder.as_deref())?;
    let top = here.place.folder.clone();
    let plan = Plan {
        may_change: places(&asked.may_change, "may_change", &top, context.config())?,
        must_not_change: places(
            &asked.must_not_change,
            "must_not_change",
            &top,
            context.config(),
        )?,
        must_not: asked.must_not,
        done_when: asked.done_when,
    };
    let named = [plan.may_change.clone(), plan.must_not_change.clone()].concat();
    let agent = Some(context.client_name()).filter(|name| !name.trim().is_empty());
    let taker = Taker {
        began: None,
        agent,
        place: here.place.clone(),
    };
    let begun = match asked.take {
        Some(number) => here.store.take(number, &taker, &plan)?,
        None => here.store.begin(&NewTicket {
            written_by: WrittenBy::Agent,
            asked: asked.asked.unwrap_or_default(),
            asked_is: asked.asked_is,
            title: asked.title,
            plan,
            taker: Some(taker),
        })?,
    };
    let ends = here.ends;
    let came = match begun {
        Begun::New(_) => Came::Wrote { named },
        Begun::AlreadyOpen(_) => Came::WasOpen,
    };
    answered(context, &here.afterwards(), ends, begun.ticket(), &came)
}

fn answered(
    context: &CallContext<'_>,
    store: &TicketStore,
    ends: Instant,
    written: &Ticket,
    came: &Came,
) -> Result<ToolOutput, ToolError> {
    let mut all = newest(store)?;
    let mut ticket = written.clone();
    let own = Own {
        ticket: &mut ticket,
        uids: match came {
            Came::Wrote { named } => Uids::Of {
                named,
                there: Mention::Plan,
            },
            Came::WasOpen | Came::Read => Uids::Left,
        },
    };
    let number = written.number;
    let places_told = |one: &Ticket| {
        let mut places = one.scope();
        // Of the others no answer tells what they settle.
        if one.number == number {
            places.extend(places_to_settle(one));
        }
        places
    };
    let map = ConceptPlaces::of(context, store, ends, None, own, &mut all, places_told);
    let ticket = &ticket;
    let others: Vec<&Ticket> = all.iter().collect();
    let mine = ticket.scope();
    let to_settle: Vec<Scope> = places_to_settle(ticket).collect();
    let not_known = map.not_known(mine.iter().chain(&to_settle));
    let not_known = RefCell::new(BTreeSet::from_iter(not_known));
    let paths_of = |slug: &str| {
        let paths = map.paths_of(slug);
        if paths.is_empty() {
            not_known.borrow_mut().insert(slug.to_string());
        }
        paths
    };
    let sharing = may_change_the_same(ticket, &others, paths_of, |others| {
        match GitNow::of(store) {
            Ok(now) => now.says(others),
            // Then every one of them is told.
            Err(_) => vec![GitSays::NotKnown; others.len()],
        }
    });
    let sharing = sharing.into_iter().take(MOST_SHARING).map(|one| Sharing {
        ticket: one.ticket.number.to_string(),
        branch: one.ticket.branch.as_deref(),
        title: &one.ticket.title,
        same: one.places.into_iter().take(MOST_SAME).collect(),
    });
    let folder = ticket.folder.as_deref();
    let next = if !ticket.is_taken() {
        Some(format!(
            "Nothing was written. To take it, call start_ticket with take \"{number}\", may_change and done_when; its own points come first."
        ))
    } else if ticket.closed.is_none() && ticket.waits_for_a_plan() {
        Some(
            "Nothing was written. This task was started in Atlas and waits for your plan: call start_ticket in its worktree with take, may_change and done_when."
                .to_owned(),
        )
    } else if ticket.closed.is_none() {
        Some(format!(
            "Do one point of done_when at a time. As soon as you saw it met, and before you go on to the next, call update_ticket with ticket \"{number}\" and checked: the person watches it fill in."
        ))
    } else {
        None
    };
    let next = next.map(|next| match ticket.mends {
        Some(_) => format!("{next} {WHAT_SETTLES_TELLS}"),
        None => next,
    });
    ToolOutput::json(&Answer {
        ticket: ticket.number.to_string(),
        branch: ticket.branch.as_deref(),
        folder: folder.map(|folder| folder.display().to_string()),
        already_open: match came {
            Came::Wrote { .. } => false,
            Came::WasOpen => true,
            Came::Read => ticket.is_taken() && ticket.closed.is_none(),
        },
        taken: ticket.is_taken(),
        next,
        written_by: match ticket.written_by {
            WrittenBy::Agent => "agent",
            WrittenBy::Person => "person",
            WrittenBy::Start => "start",
        },
        agent: ticket.agent.as_deref(),
        title: &ticket.title,
        asked: &ticket.asked,
        may_change: mine.iter().map(|it| it.text().to_string()).collect(),
        must_not_change: ticket.must_not_change.iter().map(Scope::text).collect(),
        must_not: &ticket.must_not,
        from: quoted(store, &ticket.from),
        from_not_shown: ticket.from.len().saturating_sub(MOST_LINES_QUOTED),
        settles: ticket.mends.as_ref().map(SettledLine::of),
        done_when: ticket.done_when.iter().map(|it| it.text.as_str()).collect(),
        may_change_the_same: sharing.collect(),
        concepts_not_known: not_known.into_inner(),
        labels_in_use: labels(&all),
        looked_through: all.len(),
    })
}

fn places_to_settle(ticket: &Ticket) -> impl Iterator<Item = Scope> {
    let line = ticket.mends.iter();
    line.flat_map(|line| [line.from.clone(), line.to.clone()])
}

fn quoted(store: &TicketStore, lines: &[LeftLine]) -> Vec<LineOfAnother> {
    let mut read: BTreeMap<TicketNumber, Option<Ticket>> = BTreeMap::new();
    let shown = lines.iter().take(MOST_LINES_QUOTED);
    shown
        .map(|line| {
            let ticket = read
                .entry(line.ticket)
                .or_insert_with(|| match store.read(line.ticket) {
                    Ok(Found::Ticket(ticket)) => Some(*ticket),
                    _ => None,
                });
            let left = ticket
                .as_ref()
                .and_then(|it| it.left().find(|left| left.line == line.line));
            LineOfAnother {
                line: line.to_string(),
                about: left.map_or_else(String::new, |left| left.about.clone()),
                text: left.map(|left| left.text.clone()),
            }
        })
        .collect()
}

/// The labels most tickets use, so that an agent takes one of them again. One that a single ticket has is
/// no habit yet, and may be any text.
fn labels(tickets: &[Ticket]) -> Vec<String> {
    let mut used: BTreeMap<&str, usize> = BTreeMap::new();
    for ticket in tickets {
        let mut here: Vec<&str> = ticket.left().map(|left| left.about.as_str()).collect();
        here.sort_unstable();
        here.dedup();
        for label in here.into_iter().filter(|label| !label.is_empty()) {
            *used.entry(label).or_default() += 1;
        }
    }
    let mut used: Vec<(&str, usize)> = used
        .into_iter()
        .filter(|(_, tickets)| *tickets > 1)
        .collect();
    used.sort_by_key(|(_, tickets)| std::cmp::Reverse(*tickets));
    let labels = used.into_iter().take(MOST_LABELS);
    labels.map(|(label, _)| label.to_string()).collect()
}
