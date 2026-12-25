//! A merge that Git stopped on a conflict: what is left to settle, one file settled, the commit that ends
//! it, and the way back to before it. For any other act Git stopped in, it names the files and gives the
//! commands of a terminal.
//!
//! It stands on `git-review`: a file is held before it is given up, and a commit made, as there.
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

pub mod commands;
mod merge_stop;
#[cfg(test)]
mod no_secret_leaves_tests;
#[cfg(test)]
mod test_support;

#[cfg(test)]
use git_calls::kept_indexes::PageIndexes;
use git_calls::{classify, repo, runner, running, turn};
