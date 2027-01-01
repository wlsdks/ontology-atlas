//! The users that a repository's own settings name for a saved sign-in (`credential.*.username`). Such a
//! name may be a token, so none is shown.

use atlas_contract::wire;
use git_calls::remote_address::without_sign_in;

use super::kept::SavedUser;
use crate::identity::settings::{Settings, as_printed};

/// A user that stands in the repository's settings and that Atlas did not write.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftUserName {
    /// `null` where it is for every host, or the setting does not say for which.
    pub(crate) host: Option<String>,
}

pub(crate) struct OwnUser {
    setting: String,
    user: Option<String>,
}

impl OwnUser {
    pub(crate) fn all_in(settings: &Settings<'_>) -> Vec<Self> {
        let own = settings.of_this_repository();
        let named = own.filter(|entry| {
            entry.key.starts_with("credential.") && entry.key.ends_with(".username")
        });
        let users = named.map(|entry| Self {
            setting: entry.key.clone(),
            user: entry.text().map(str::to_string),
        });
        users.collect()
    }

    pub(crate) fn is_of(&self, setting: &str) -> bool {
        self.setting == as_printed(setting)
    }

    pub(crate) fn is(&self, saved: &SavedUser) -> bool {
        self.is_of(&saved.setting) && self.user.as_deref() == Some(&saved.user)
    }

    fn host(&self) -> Option<String> {
        let address = self.setting.strip_prefix("credential.")?;
        let address = without_sign_in(address.strip_suffix(".username")?).address?;
        let (_, rest) = address.split_once("://")?;
        Some(rest.split('/').next()?.to_ascii_lowercase())
    }

    /// Whether Git may ask for this user at `host`: also where the setting does not say for which it is.
    pub(crate) fn may_be_for(&self, host: &str) -> bool {
        self.host().is_none_or(|named| named == host)
    }

    pub(crate) fn shown(&self) -> LeftUserName {
        LeftUserName { host: self.host() }
    }
}
