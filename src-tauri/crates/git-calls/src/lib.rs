//! Every run of Git the app starts, which repository a folder is in, and whose turn it is to change one.
//! It decides nothing of a page: what a commit, a pull or a discard is, its caller says.
//!
//! - [`runner`]: the one hardened way the app starts Git: no prompt, no program the repository names, no
//!   console window, and the index never written by a read. A run that changes something takes a turn.
//! - [`source_run`]: a read of a connected source, as Git prints it.
//! - [`bounded_read`]: a read that ends at a number of bytes and at a deadline.
//! - [`turn`] and [`running`]: whose turn it is to change a repository, and what was pressed there and
//!   has not ended.
//! - [`side_by_side`]: two reads at once, where neither needs the other.
//! - [`changed`] and [`own_commit`]: a change Atlas makes by itself, and whether Git knows a name for it.
//! - [`repo`], [`worktree_places`], [`code_sources`] and [`base_line`]: which repository a folder is in,
//!   where its worktrees lie, where the code of a vault is and which branch work lands on.
//! - [`remote_address`]: where `origin` is, without what signs in with the address.
//! - [`key_command`] and [`accepted_keys`]: the one form in which a repository may name a key to sign in
//!   with, and where the person chose it.
//! - [`branch_checkout`]: which worktree has a branch.
//! - [`in_base`]: whether that branch has the work of a commit.
//! - [`classify`]: what Git's own words say went wrong.
//! - [`written_over`]: where a fetch or a merge would write over a branch of the person's.
//! - [`hidden_edits`]: the edits a clean `git status` leaves out.
//! - [`index_lock`]: Git's lock of the index, for a step that must delete nothing it did not compare.
//! - [`kept_indexes`]: the indexes kept for the questions a page repeats.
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

pub mod accepted_keys;
pub mod base_line;
pub mod bounded_read;
pub mod branch_checkout;
pub mod changed;
pub mod classify;
pub mod code_sources;
pub mod hidden_edits;
pub mod in_base;
pub mod index_lock;
pub mod kept_indexes;
pub mod key_command;
pub mod own_commit;
pub mod remote_address;
pub mod repo;
#[expect(
    clippy::disallowed_types,
    reason = "the one module that starts Git; `clippy.toml` refuses a program everywhere else"
)]
pub mod runner;
pub mod running;
pub mod side_by_side;
pub mod source_run;
mod stand_in;
#[cfg(any(test, feature = "test-hooks"))]
pub mod test_git;
#[cfg(test)]
mod test_support;
pub mod turn;
pub mod worktree_places;
pub mod written_over;

pub use stand_in::GIT_STANDS_IN;

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// look for the Git of a test.
pub fn refuse_the_git_of_a_test() {
    let is_looked_for = GIT_STANDS_IN;
    assert!(
        !is_looked_for,
        "this build is for tests and may start another Git: start the app with `pnpm desktop:dev`"
    );
}
