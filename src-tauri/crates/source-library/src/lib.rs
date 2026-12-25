//! The documents a person gathers into a vault, and the code folder its project describes.
//!
//! - [`library`]: the documents found, picked, dropped or brought from another vault, their copies in
//!   `sources/`, and what an agent's page may say of them.
//! - [`project_source`]: the commands behind the connected code folder, over the crate `project-source`,
//!   which owns the measure of a folder and the record of the connection.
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
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

pub mod library;
pub mod project_source;
