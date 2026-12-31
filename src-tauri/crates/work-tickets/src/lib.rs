//! The tickets agents write about their work: what was asked and may change, what was found, and what was
//! decided and left. Each is one Markdown file in `ontology-atlas/tickets/` of the Git folder that all
//! worktrees of a repository share, so that every agent sees it at once. A ticket is a record of work and
//! never the ontology.
//!
//! Nobody writes where a ticket stands: [`state`] works it out from what [`GitNow`] was told. Git is only
//! asked here. The place and what is kept there: `.claude/rules/surface-exceptions-workshop.md`.

#![forbid(unsafe_code)]

mod additions;
mod agent_name;
mod follow;
mod form;
mod git_now;
mod kept_text;
mod links;
mod overlap;
mod page;
mod place;
mod scope;
mod state;
mod store;
mod ticket;

pub use additions::{Addition, Checked, Close, GitFacts, Mentions, NewLeft, WorkPlace};
pub use follow::{ConceptUid, Mention, MentionedUid, NewestTickets, OnMap, WithoutUids};
pub use form::{
    Found, LONGEST_HOW, LONGEST_LABEL, LONGEST_LINE, LONGEST_TITLE, MOST_PLACES, MOST_POINTS,
    NewTicket, Plan, Taker,
};
pub use git_now::{GitNow, Landing};
pub use links::{LONGEST_WALK, Linked, Links, MOST_LINKED, TakenUp, Under, linked};
pub use overlap::{SharesPlaces, may_change_the_same};
pub use scope::{Scope, shared_places};
pub use state::{AgentNow, GitSays, TicketState, state};
pub use store::{
    Begun, MOST_LINES_SETTLED, NEWEST, NotSettled, NotWritten, Removed, TicketStore, WhyNotSettled,
};
pub use ticket::{
    AskedIs, Check, DoneWhen, Finding, Landed, Left, LeftLine, LineId, MOST_SEEN_IN, Mends, Met,
    Said, Settled, SettledAs, SettledBy, Ticket, TicketNumber, WentOn, Widened, WrittenBy,
};
