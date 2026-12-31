//! Tickets of a throwaway repository, written and read through the crate's own functions.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "the repositories are made by the plain Git, and the files are looked at as a person would"
)]

mod follows_a_rename;
mod git_cases;
mod kept_by_hand;
mod left_lines;
mod linked_tickets;
mod many_writers;
mod one_branch;
mod settles_a_line;
mod shop;
mod started_task;
mod whose_words;
mod written;
