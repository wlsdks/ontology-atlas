use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

pub(super) use ticket_open::{ChangedIn, LinesChanged, PlaceChanged, TicketFile};
pub(super) use tickets_list::{KeepsBeingLeft, LeftGroup, LeftLine};
pub(super) use tickets_outside_scope::{PartPlace, WentTo};
#[cfg(test)]
pub(super) use {
    ticket_open::TicketOpen, tickets_list::TicketsList, tickets_of_line::TicketsOfLine,
    tickets_outside_scope::TicketsOutsideScope, tickets_rule::TicketsRule,
    tickets_search::TicketsSearch, tickets_stamp::TicketsStamp,
    ticket_links::TicketLinks, ticket_open::TicketOpen, tickets_list::TicketsList,
    tickets_rule::TicketsRule, tickets_search::TicketsSearch, tickets_stamp::TicketsStamp,
};

act_door::operations! {
    pub(crate) register for Reads;
    act ticket_remove::TicketRemove;
    act ticket_settle::TicketSettle;
    act ticket_write::TicketWrite;
    act tickets_rule_add::TicketsRuleAdd;
    cue ticket_file_show::TicketFileShow;
    fetch ticket_links::TicketLinks;
    fetch ticket_open::TicketOpen;
    fetch tickets_list::TicketsList;
    fetch tickets_of_line::TicketsOfLine;
    fetch tickets_outside_scope::TicketsOutsideScope;
    fetch tickets_rule::TicketsRule;
    fetch tickets_search::TicketsSearch;
    fetch tickets_stamp::TicketsStamp;
    fetch work_without_ticket::WorkWithoutTicket;
}
