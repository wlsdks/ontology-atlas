//! The agent protocol, JSON-RPC 2.0 with one message a line.

pub(crate) mod client;
#[cfg(test)]
mod goldens;
pub(crate) mod question;
pub(crate) mod wire;
