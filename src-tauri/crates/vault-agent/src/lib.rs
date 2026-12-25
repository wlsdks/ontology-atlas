//! The agent that works on a vault with the person's own model, and what the app hands an agent of its
//! own: which server to start.
//!
//! - [`llm`]: the turn of a model with the folder's tools, the Compile turn, the check of a connection
//!   and the ticket of a request.
//! - [`vault_agent_tools`]: the bundled MCP server as a child of one conversation, and the writes held
//!   for the person.
//! - [`agent_setup`]: where that server lies for an agent program.
//! - [`jev`]: the evidence check a person sends to Jev.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test makes its repository with the plain Git"
    )
)]
#![cfg_attr(
    all(test, unix),
    expect(clippy::disallowed_types, reason = "a test stands a server beside it")
)]

#[cfg(test)]
use test_git_settings as _;

pub mod agent_setup;
pub mod jev;
pub mod llm;
#[cfg(test)]
use ::test_folder;
#[expect(
    clippy::disallowed_types,
    reason = "the one module that starts a program, the bundled server; `clippy.toml` refuses it everywhere else"
)]
pub mod vault_agent_tools;
