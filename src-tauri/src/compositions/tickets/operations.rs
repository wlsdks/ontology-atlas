use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    act ticket_remove::TicketRemove;
    act ticket_settle::TicketSettle;
    act ticket_write::TicketWrite;
    act tickets_rule_add::TicketsRuleAdd;
    cue ticket_file_show::TicketFileShow;
    fetch ticket_open::TicketOpen;
    fetch tickets_list::TicketsList;
    fetch tickets_rule::TicketsRule;
    fetch tickets_search::TicketsSearch;
    fetch tickets_stamp::TicketsStampAsked;
    fetch work_without_ticket::WorkWithoutTicket;
}
