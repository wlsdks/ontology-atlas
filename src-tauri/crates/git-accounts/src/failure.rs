use atlas_contract::{FailureClass, FailureCode, lists_codes};
use confined_files::StoredError;
use git_calls::key_command::{KeyFile, KeyPath};
use granted_vault::VaultRefused;

use crate::identity::settings::{Found, Source};

/// Why an account was not read, kept or chosen. Each of them left every file as it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GitAccountFailure {
    Vault(VaultRefused),
    NoRepository,
    GitStopped,
    /// Another Git writes the repository's settings.
    Busy,
    /// The list is damaged. The next account that is added begins a new one.
    ListDamaged,
    /// The list is a newer Atlas's.
    ListNewer,
    NotKept,
    /// No account of the list has this id.
    NotListed,
    TooMany,
    /// The repository has a name of its own, and the list no room to keep it.
    NoRoomForEarlierName,
    LabelEmpty,
    /// A label, a name or an email has a character that nobody sees.
    InvisibleCharacter,
    /// Git would make no commit under this name or email.
    NoIdentity,
    /// `ssh` would rewrite the key's place.
    KeyPath,
    KeyGone,
    /// Others may read the key's file, so `ssh` would leave it out.
    KeyOpen,
    /// No user name, or no host a sign-in could be saved for.
    SavedSignIn,
    /// The key needs the SSH address of this host, which Atlas does not know.
    AddressNeeded,
    AddressInvalid,
    /// A rule of Git's (`url.*.insteadOf`) leads `origin` another way than the account signs in by.
    AddressRule,
    /// The repository names a user for the sign-in, and Atlas did not write that.
    OwnUser,
    /// The settings file is not the repository's own to write.
    SettingsOutside,
    /// A variable Atlas was started with would still win.
    SettingsVariable,
    /// Another setting would still win.
    SettingsOverruled,
    UndoGone,
    /// The repository does not name this key alone.
    NotThisKey,
}

#[lists_codes]
impl FailureCode for GitAccountFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::NoRepository => "git-repo-missing",
            Self::GitStopped => "git-command-failed",
            Self::Busy => "git-settings-busy",
            Self::ListDamaged => "git-accounts-damaged",
            Self::ListNewer => "git-accounts-newer",
            Self::NotKept => "git-accounts-not-kept",
            Self::NotListed => "git-account-gone",
            Self::TooMany => "git-accounts-too-many",
            Self::NoRoomForEarlierName => "git-account-earlier-name",
            Self::LabelEmpty => "git-account-label",
            Self::InvisibleCharacter => "git-account-invisible",
            Self::NoIdentity => "git-identity-invalid",
            Self::KeyPath => "git-key-path",
            Self::KeyGone => "git-key-gone",
            Self::KeyOpen => "git-key-open",
            Self::SavedSignIn => "git-account-saved-sign-in",
            Self::AddressNeeded => "git-account-address-needed",
            Self::AddressInvalid => "git-account-address",
            Self::AddressRule => "git-account-address-rule",
            Self::OwnUser => "git-account-own-user",
            Self::SettingsOutside => "git-account-settings-outside",
            Self::SettingsVariable => "git-account-settings-variable",
            Self::SettingsOverruled => "git-account-settings-overruled",
            Self::UndoGone => "git-account-undo-gone",
            Self::NotThisKey => "git-key-not-alone",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Busy => FailureClass::NotNow,
            Self::NotListed | Self::UndoGone | Self::NotThisKey => FailureClass::Changed,
            Self::TooMany
            | Self::NoRoomForEarlierName
            | Self::LabelEmpty
            | Self::InvisibleCharacter
            | Self::NoIdentity
            | Self::KeyPath
            | Self::SavedSignIn
            | Self::AddressNeeded
            | Self::AddressInvalid => FailureClass::Invalid,
            Self::NoRepository
            | Self::GitStopped
            | Self::ListDamaged
            | Self::ListNewer
            | Self::NotKept
            | Self::KeyGone
            | Self::KeyOpen
            | Self::AddressRule
            | Self::OwnUser
            | Self::SettingsOutside
            | Self::SettingsVariable
            | Self::SettingsOverruled => FailureClass::Outside,
        }
    }
}

impl GitAccountFailure {
    /// Why `ssh` would leave the key out.
    pub(crate) fn check_key(key: &KeyPath) -> Result<(), Self> {
        match key.file() {
            KeyFile::Usable => Ok(()),
            KeyFile::Gone => Err(Self::KeyGone),
            KeyFile::OpenToOthers => Err(Self::KeyOpen),
        }
    }

    /// What a run of Git, or the settings file, was refused with.
    pub(crate) fn of_git(error: &str) -> Self {
        match error.split(':').next() {
            Some("git-settings-busy") => Self::Busy,
            Some("git-identity-invalid") => Self::NoIdentity,
            _ => Self::GitStopped,
        }
    }

    pub(crate) fn wins(found: &Found) -> Self {
        Self::of_a_stronger(found.source)
    }

    pub(crate) fn of_a_stronger(source: Source) -> Self {
        if source == Source::Environment {
            Self::SettingsVariable
        } else {
            Self::SettingsOverruled
        }
    }
}

impl GitAccountFailure {
    /// A file of Atlas's own that stays as it was, for the reason the app's log has.
    pub(crate) fn of_a_file(error: &StoredError) -> Self {
        match error {
            StoredError::WrittenByNewerAtlas => Self::ListNewer,
            error => {
                log::warn!("git accounts: not kept: {error}");
                Self::NotKept
            }
        }
    }
}
