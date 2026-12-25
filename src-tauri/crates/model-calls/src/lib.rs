//! What Atlas asks a language model, and what of it leaves the computer: the one HTTP client, the key
//! of each vendor in the system's key store, the log of what was sent, a chat, a check of a
//! connection, and what a text means as numbers.
//!
//! A key leaves this process only for the host it is for. A body goes out only with the line the log
//! already holds for it. Nothing here knows a window, a grant or an agent's turn: the app asks for a
//! request, names the folder of its line and passes in what its tools find in a body.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test runs this binary again and stands a server beside it"
    )
)]

#[cfg(test)]
use ::test_folder;

mod address;
pub mod chat;
pub mod cloud_model;
mod embed;
pub mod fetch;
pub mod http;
pub mod llm_audit;
pub mod local_endpoint;
pub mod logged;
pub mod meaning;
pub mod provider_name;
pub mod requests;
pub mod secrets;
#[expect(
    unsafe_code,
    reason = "the one module that makes system calls with no safe wrapper"
)]
mod system_calls;
pub mod verify;

#[cfg(test)]
mod tests;
