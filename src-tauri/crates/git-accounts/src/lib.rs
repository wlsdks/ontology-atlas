//! Whose name and sign-in a repository works under: the name and email of its next commit, and the Git
//! accounts a person registered.
//!
//! - `identity` reads the name and email the next commit carries, and holds the one way to write the
//!   repository's own settings file.
//! - `account` is one account and what may be typed into it, and `kept` the file that holds the list and
//!   what was chosen where. Neither holds a secret.
//! - `origin` reads where `origin` is, by what `reached` says Git makes of its address, and `lines` says which lines of the repository's own settings a
//!   choice comes to.
//! - `own_user` finds the users a repository names for its sign-in, and `sign_in_left` tells whether the
//!   way of signing in is still the one a choice left.
//! - `earlier_name` keeps in the list what a repository was named by before a choice.
//! - `choosing` writes them and puts them back; `standing` reads which account a repository has.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test makes its repositories with the plain Git"
    )
)]
#![cfg_attr(
    all(test, unix),
    expect(
        clippy::disallowed_types,
        reason = "a test starts the shell and the key programs of the computer"
    )
)]

#[cfg(test)]
use test_git_settings as _;

mod account;
mod choosing;
pub mod commands;
mod earlier_name;
mod failure;
mod identity;
mod kept;
mod lines;
mod operations;
mod origin;
mod own_user;
mod reached;
mod sign_in_left;
mod standing;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use choosing::Choices;
use identity::settings::Surroundings;
use kept::AccountFile;
pub use operations::register;

/// The app's one owner of them.
#[derive(Clone)]
pub struct GitAccounts(Arc<Shared>);

struct Shared {
    /// `None` where the app has no data folder: there is no account but this computer's default.
    data_folder: Option<PathBuf>,
    file: AccountFile,
    surroundings: Box<dyn Fn() -> Surroundings + Send + Sync>,
    /// What can be put back until Atlas closes.
    choices: Mutex<Choices>,
}

impl GitAccounts {
    /// `data_folder` keeps the list, and which repository may sign in with which key.
    pub fn new(data_folder: Option<&Path>) -> Self {
        if let Some(folder) = data_folder {
            git_calls::accepted_keys::keep_in(folder);
        }
        Self::among(data_folder, Box::new(Surroundings::of_this_process))
    }

    fn among(
        data_folder: Option<&Path>,
        surroundings: Box<dyn Fn() -> Surroundings + Send + Sync>,
    ) -> Self {
        Self(Arc::new(Shared {
            data_folder: data_folder.map(Path::to_path_buf),
            file: AccountFile::in_folder(data_folder),
            surroundings,
            choices: Mutex::default(),
        }))
    }

    fn surroundings(&self) -> Surroundings {
        (self.0.surroundings)()
    }

    fn choices(&self) -> MutexGuard<'_, Choices> {
        self.0
            .choices
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}
