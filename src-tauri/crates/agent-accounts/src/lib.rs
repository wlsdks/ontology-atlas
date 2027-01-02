//! The accounts of Claude Code a person uses side by side. An account is a name and the folder Claude
//! Code keeps it in, never a sign-in: nothing here opens a file of such a folder, and Atlas writes, links and
//! removes nothing there. Who is signed in, only the tool says.
//!
//! On the disk is one small list, with each account's name, folder and the address last accepted, and
//! which one new tasks and each project open on, and beside it the last figures of each account's plan, as
//! Claude Code told them (`.claude/rules/surface-exceptions-workshop.md`, the
//! thirteenth exception).

#![forbid(unsafe_code)]

mod account_list;
mod accounts;
mod folders;
mod kept_usage;

pub use account_list::{Account, AccountId, Unreadable};
pub use accounts::{
    AccountRow, Accounts, Chosen, FoundFolder, Listed, MOST_ACCOUNTS, OpensOn, Refusal, SignedIn,
};
pub use folders::is_an_account_folder;
pub use kept_usage::{Figures, Limit, Usage};
