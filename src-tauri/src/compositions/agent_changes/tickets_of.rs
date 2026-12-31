//! Which ticket a request worked on. No ticket names a request, so this goes by the branch and the time.

use std::path::Path;

use agent_steps::Step;
use atlas_contract::wire;
use work_tickets::{Found, NEWEST, Ticket, TicketStore};

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketOf {
    /// `T-214`.
    pub(crate) number: String,
    pub(crate) title: String,
}

/// Those of the repository that an agent or a person began.
pub(super) fn begun_tickets(top: &Path) -> Vec<Ticket> {
    let Ok(store) = TicketStore::of(top) else {
        return Vec::new();
    };
    let found = store.newest(NEWEST).unwrap_or_default().into_iter();
    found
        .filter_map(|(_, found)| match found {
            Found::Ticket(ticket) if ticket.began.is_some() => Some(*ticket),
            _ => None,
        })
        .collect()
}

/// The last one that its branch had begun by the time of the step. One written during the first request
/// is of that request too.
pub(super) fn ticket_of(tickets: &[Ticket], step: &Step) -> Option<TicketOf> {
    let agent = &step.of()?.agent;
    let of_place: Vec<&Ticket> = tickets
        .iter()
        .filter(|ticket| is_of_place(ticket, step))
        .collect();
    let of_agent = of_place
        .iter()
        .filter(|ticket| ticket.agent.as_deref().is_none_or(|by| is_same(by, agent)))
        .copied()
        .collect::<Vec<_>>();
    let among = if of_agent.is_empty() {
        of_place
    } else {
        of_agent
    };
    let began = |ticket: &&Ticket| {
        ticket
            .began
            .map_or(i64::MAX, atlas_contract::Moment::epoch_ms)
    };
    let by_then = among.iter().filter(|ticket| began(ticket) <= step.ended_at);
    let ticket = by_then
        .max_by_key(|ticket| began(ticket))
        .or_else(|| among.iter().min_by_key(|ticket| began(ticket)))?;
    Some(TicketOf {
        number: ticket.number.to_string(),
        title: ticket.title.clone(),
    })
}

fn is_of_place(ticket: &Ticket, step: &Step) -> bool {
    let Some(branch) = step.branch.as_deref() else {
        return ticket.branch.is_none() && ticket.folder.as_deref() == Some(&*step.folder);
    };
    let went_on = ticket.went_on.iter();
    let mut went_on = went_on.flat_map(|on| [Some(on.branch.as_str()), on.from.as_deref()]);
    ticket.branch.as_deref() == Some(branch) || went_on.any(|one| one == Some(branch))
}

/// `Claude Code` and `claude` are one.
fn is_same(written: &str, command: &str) -> bool {
    written.to_lowercase().contains(&command.to_lowercase())
}
