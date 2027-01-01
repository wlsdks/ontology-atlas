//! Which lines of a repository's own settings a choice comes to. Every line Atlas writes stands here.

use git_calls::key_command::KeyPath;

use super::account::{GitAccount, SignsIn};
use super::failure::GitAccountFailure;
use super::kept::{Choice, MovedOrigin, SavedUser};
use super::origin::{Origin, typed_ssh_address};
use super::own_user::OwnUser;

pub(crate) const SSH_COMMAND: &str = "core.sshCommand";
pub(crate) const ORIGIN: &str = "remote.origin.url";
const NAME: &str = "user.name";
const EMAIL: &str = "user.email";

/// One setting; without a value it is taken out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Line {
    pub(crate) key: String,
    pub(crate) value: Option<String>,
}

impl Line {
    fn set(key: &str, value: impl Into<String>) -> Self {
        Self {
            key: key.to_string(),
            value: Some(value.into()),
        }
    }

    fn out(key: &str) -> Self {
        Self {
            key: key.to_string(),
            value: None,
        }
    }
}

/// What the sign-in comes to beside the lines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KeyChange {
    /// The sign-in stays as it is.
    Untouched,
    /// No key of this repository is accepted any more.
    None,
    Accepts(KeyPath),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Plan {
    pub(crate) lines: Vec<Line>,
    pub(crate) key: KeyChange,
    pub(crate) signs_in: SignsIn,
    /// `None` for this computer's default, which is not kept: a repository without a line has it.
    pub(crate) choice: Option<Choice>,
}

/// What stands in the repository before the choice.
#[derive(Clone, Copy)]
pub(crate) struct Before<'a> {
    pub(crate) origin: &'a Origin,
    pub(crate) origin_url: Option<&'a str>,
    /// The key of the line in Atlas's own form, where one stands.
    pub(crate) has_own_key: bool,
    pub(crate) own_users: &'a [OwnUser],
    pub(crate) choice: Option<&'a Choice>,
}

impl Before<'_> {
    fn moved(&self) -> Option<&MovedOrigin> {
        let moved = self.choice?.origin.as_ref()?;
        (self.origin_url == Some(moved.to.as_str())).then_some(moved)
    }

    fn earlier_user(&self) -> Option<&SavedUser> {
        self.choice?.saved_sign_in.as_ref()
    }

    /// Of the earlier choice alone: a name the person set for a host by hand is theirs, also where they
    /// set it over Atlas's.
    fn earlier_sign_in(&self, but: Option<&str>) -> Option<Line> {
        let saved = self.earlier_user()?;
        let same = || {
            self.own_users
                .iter()
                .filter(|own| own.is_of(&saved.setting))
        };
        let is_ours = same().next().is_some() && same().all(|own| own.is(saved));
        (is_ours && Some(saved.setting.as_str()) != but).then(|| Line::out(&saved.setting))
    }

    /// What the choice of a saved sign-in writes, unless it stands there already by another hand.
    fn written_user(&self, saved: SavedUser) -> Option<SavedUser> {
        let is_there = self.own_users.iter().any(|own| own.is(&saved));
        (!is_there || self.earlier_user() == Some(&saved)).then_some(saved)
    }

    /// What `origin` goes back to without a key.
    pub(crate) fn earlier_address(&self) -> Option<&str> {
        let is_kept = self.origin.kept().is_some();
        self.moved()
            .filter(|_| !is_kept)
            .map(|moved| moved.from.as_str())
    }

    fn origin_back(&self) -> Option<Line> {
        self.moved().map(|moved| Line::set(ORIGIN, &moved.from))
    }
}

pub(crate) fn saved_sign_in_key(host: &str) -> String {
    format!("credential.https://{host}.username")
}

/// This computer's default: what Atlas wrote goes, and so does a name or an email of the repository's
/// own, since the default is then the one on a commit.
pub(crate) fn of_the_default(before: Before<'_>) -> Plan {
    let mut lines = vec![Line::out(NAME), Line::out(EMAIL)];
    let mut key = KeyChange::Untouched;
    if before.origin.kept().is_none() {
        if before.has_own_key {
            lines.push(Line::out(SSH_COMMAND));
        }
        lines.extend(before.earlier_sign_in(None));
        lines.extend(before.origin_back());
        key = KeyChange::None;
    }
    Plan {
        lines,
        key,
        signs_in: SignsIn::Computer,
        choice: None,
    }
}

pub(crate) fn of_account(
    account: &GitAccount,
    before: Before<'_>,
    typed_address: Option<&str>,
) -> Result<Plan, GitAccountFailure> {
    let mut choice = Choice {
        account: account.id,
        saved_sign_in: None,
        left: None,
        origin: None,
        later: serde_json::Map::new(),
    };
    let mut lines = vec![
        Line::set(NAME, &account.name),
        Line::set(EMAIL, &account.email),
    ];
    if before.origin.kept().is_some() {
        // What an earlier choice left stays this repository's to take out later.
        if let Some(earlier) = before.choice {
            choice.saved_sign_in.clone_from(&earlier.saved_sign_in);
            choice.origin.clone_from(&earlier.origin);
        }
        return Ok(Plan {
            lines,
            key: KeyChange::Untouched,
            signs_in: account.signs_in.clone(),
            choice: Some(choice),
        });
    }
    let key = match &account.signs_in {
        SignsIn::Key { .. } => {
            let key = account.signs_in.key().ok_or(GitAccountFailure::KeyPath)?;
            lines.push(Line::set(SSH_COMMAND, key.command()));
            lines.extend(before.earlier_sign_in(None));
            choice.origin = before.moved().cloned();
            if let Origin::Web { url, ssh, .. } = before.origin {
                let to = match (ssh, typed_address) {
                    (Some(ssh), _) => ssh.clone(),
                    (None, Some(typed)) => {
                        typed_ssh_address(typed).ok_or(GitAccountFailure::AddressInvalid)?
                    }
                    (None, None) => return Err(GitAccountFailure::AddressNeeded),
                };
                lines.push(Line::set(ORIGIN, &to));
                let from = url.clone();
                choice.origin = Some(MovedOrigin { from, to });
            }
            KeyChange::Accepts(key)
        }
        SignsIn::Saved { user, host } => {
            let key = saved_sign_in_key(host);
            lines.push(Line::out(SSH_COMMAND));
            lines.extend(before.earlier_sign_in(Some(&key)));
            lines.push(Line::set(&key, user));
            lines.extend(before.origin_back());
            choice.saved_sign_in = before.written_user(SavedUser {
                setting: key,
                user: user.clone(),
            });
            KeyChange::None
        }
        SignsIn::Computer => {
            lines.push(Line::out(SSH_COMMAND));
            lines.extend(before.earlier_sign_in(None));
            lines.extend(before.origin_back());
            KeyChange::None
        }
    };
    Ok(Plan {
        lines,
        key,
        signs_in: account.signs_in.clone(),
        choice: Some(choice),
    })
}
