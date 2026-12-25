//! What the agents of started tasks ask the person, told to whoever shows it, and the person's answer:
//! `started-work` knows whose a request is, the terminal host holds it, and the door lets an answer
//! through once.

pub(crate) mod operations;
pub(crate) mod reads;

#[cfg(all(test, target_os = "macos"))]
pub(crate) mod tests;
