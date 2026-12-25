//! What the screens of an open folder ask of Rust, and what a person writes there.
//!
//! - [`open_vault`]: the folder each window has open, held in memory: every map view, search and list of
//!   it, and the saves of the editor.
//! - [`source_text`] and [`source_search`]: the text of a raw source, and one search over all of them.
//! - [`organization`]: the screens of an organization folder, a person's writes there, and the judge of
//!   an agent's.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use test_git_settings as _;

pub mod open_vault;
pub mod organization;
pub mod source_search;
pub mod source_text;
