//! What changed in a repository, and what of it a person may see. It shows nothing and changes nothing:
//! the crates of the Git screens, of Changes and of the recheck ask it, and none of them asks another
//! for it.
//!
//! - [`withheld`]: which file of a change holds a secret, by its name, its history or its lines.
//! - [`changes`]: the changed files of a folder, as Git's status prints them, with what each documents.
//! - [`passages`]: which words of a document changed.
//! - [`held_files`] and [`unseen_edits`]: a name as the disk spells it, and the edits Git was told to
//!   leave out.
//! - [`named_commit`]: a commit by its name, and a file in it.
//! - [`scoped_reads`]: the answer of a reader on another thread.
#![deny(unsafe_code)]
#![cfg_attr(
    any(test, feature = "test-hooks"),
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

pub mod changes;
pub mod held_files;
pub mod named_commit;
pub mod passages;
pub mod scoped_reads;
pub mod second_names;
#[cfg(any(test, feature = "test-hooks"))]
#[expect(
    clippy::unwrap_used,
    reason = "a test ends where a planted repository fails"
)]
pub mod test_support;
pub mod unseen_edits;
pub mod withheld;

use git_calls::{classify, repo, runner};
