//! The way of signing in as a choice left it, for a remote where the account's own lines do not say who
//! signs in: an address that signs in by itself, or a folder.

use confined_files::sha256_hex;

use super::account::SignsIn;
use super::kept::SignInLeft;
use super::lines::SSH_COMMAND;
use crate::identity::settings::{Settings, as_printed};

/// The list of accounts is no place for an address with a password, nor for a hash that one could be
/// guessed from.
const DIGITS: usize = 4;

impl SignInLeft {
    pub(crate) fn of(settings: &Settings<'_>, signs_in: &SignsIn) -> Self {
        let own = settings.of_this_repository().filter(|entry| {
            let sections = ["credential.", "remote."];
            entry.key == as_printed(SSH_COMMAND)
                || sections
                    .iter()
                    .any(|section| entry.key.starts_with(section))
        });
        let mut text = Vec::new();
        for entry in own.chain(settings.of_section("url")) {
            text.extend_from_slice(entry.key.as_bytes());
            text.push(0);
            text.extend_from_slice(entry.value.as_deref().unwrap_or_default());
            text.push(0);
        }
        Self {
            signs_in: signs_in.clone(),
            settings: sha256_hex(&text).chars().take(DIGITS).collect(),
        }
    }
}
