//! Where a ticket stands. Nobody writes it: it is worked out from Git and from what runs.

use crate::ticket::Ticket;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TicketState {
    /// Written by a person, and no agent works on it.
    NotTaken,
    /// No commit yet.
    NotBegun,
    Working,
    WaitsForYou,
    /// Ended, or nobody seen at it, and not in main.
    AtRest,
    Merged,
    /// Its branch is not there any more, or another ticket follows it, and its work was not seen in main.
    Gone,
    NotKnown,
}

/// What is seen of an agent where the work is done.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentNow {
    Works,
    WaitsForYou,
    NobodySeen,
    NotKnown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GitSays {
    NotKnown,
    Known {
        /// Main has the newest commit made in the work.
        is_in_main: bool,
        /// Its branch exists; of a worktree without one, the worktree.
        is_there: bool,
        /// No newer ticket stands on the same branch.
        is_followed: bool,
    },
}

pub fn state(ticket: &Ticket, git: GitSays, agent: AgentNow) -> TicketState {
    if !ticket.is_taken() {
        return TicketState::NotTaken;
    }
    if ticket.landed.is_some() {
        return TicketState::Merged;
    }
    let GitSays::Known {
        is_in_main,
        is_there,
        is_followed,
    } = git
    else {
        return TicketState::NotKnown;
    };
    // Before the agent: its program may stand open in the folder for days after the merge.
    if is_in_main {
        return TicketState::Merged;
    }
    if !is_there || !is_followed {
        return TicketState::Gone;
    }
    match agent {
        AgentNow::Works => TicketState::Working,
        AgentNow::WaitsForYou => TicketState::WaitsForYou,
        AgentNow::NobodySeen | AgentNow::NotKnown => {
            if ticket.commit.is_some() || ticket.closed.is_some() {
                TicketState::AtRest
            } else {
                TicketState::NotBegun
            }
        }
    }
}
