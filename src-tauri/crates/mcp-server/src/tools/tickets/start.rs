//! `start_ticket`: writes the ticket of a piece of work, or answers with the one its branch has.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use serde::Serialize;
use work_tickets::{
    Begun, Found, GitNow, GitSays, LeftLine, NewTicket, Plan, Scope, Taker, Ticket, TicketNumber,
    TicketStore, WrittenBy, may_change_the_same,
};

use super::asked::Start;
use super::concept_places::ConceptPlaces;
use super::{newest, places, standing};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::ToolError;

const MOST_LINES_QUOTED: usize = 20;
const MOST_SHARING: usize = 10;
const MOST_SAME: usize = 20;
const MOST_LABELS: usize = 20;

#[derive(Serialize)]
struct Answer<'a> {
    ticket: String,
    /// `null` of a worktree with no branch checked out.
    branch: Option<&'a str>,
    folder: String,
    already_open: bool,
    /// Whose words `asked` and `done_when` are.
    written_by: &'static str,
    /// The agent that works on it, by the name its program gives.
    agent: Option<&'a str>,
    asked: &'a str,
    /// The lines left by others that this ticket was made of.
    from: Vec<LineOfAnother>,
    /// Lines past the first 20.
    from_not_shown: usize,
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
    let asked = Start::read(arguments)?;
    let here = standing(context.config(), asked.folder.as_deref())?;
    let top = here.place.folder.clone();
    let plan = Plan {
        may_change: places(&asked.may_change, "may_change", &top)?,
        must_not_change: places(&asked.must_not_change, "must_not_change", &top)?,
        must_not: asked.must_not,
        done_when: asked.done_when,
    };
    let agent = Some(context.client_name()).filter(|name| !name.trim().is_empty());
    let taker = Taker {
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
    answered(context, &here.afterwards(), ends, &begun)
}

fn answered(
    context: &CallContext<'_>,
    store: &TicketStore,
    ends: Instant,
    begun: &Begun,
) -> Result<ToolOutput, ToolError> {
    let ticket = begun.ticket();
    let all = newest(store)?;
    let others: Vec<&Ticket> = all.iter().collect();
    let mine = ticket.scope();
    let theirs: Vec<Scope> = all.iter().flat_map(Ticket::scope).collect();
    let map = ConceptPlaces::of(context, store, ends, None, mine.iter().chain(&theirs));
    let not_known = RefCell::new(BTreeSet::from_iter(map.not_known(&mine)));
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
    let folder = ticket.folder.as_deref().unwrap_or_else(|| store.top());
    ToolOutput::json(&Answer {
        ticket: ticket.number.to_string(),
        branch: ticket.branch.as_deref(),
        folder: folder.display().to_string(),
        already_open: matches!(begun, Begun::AlreadyOpen(_)),
        written_by: match ticket.written_by {
            WrittenBy::Agent => "agent",
            WrittenBy::Person => "person",
            WrittenBy::Start => "start",
        },
        agent: ticket.agent.as_deref(),
        asked: &ticket.asked,
        from: quoted(store, &ticket.from),
        from_not_shown: ticket.from.len().saturating_sub(MOST_LINES_QUOTED),
        done_when: ticket.done_when.iter().map(|it| it.text.as_str()).collect(),
        may_change_the_same: sharing.collect(),
        concepts_not_known: not_known.into_inner(),
        labels_in_use: labels(&all),
        looked_through: all.len(),
    })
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
