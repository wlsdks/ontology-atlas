//! Which account a repository has, and what choosing each other one would come to there.

use std::path::{Path, PathBuf};

use atlas_contract::{Count, wire};
use confined_files::repository_folder;
use git_calls::accepted_keys;
use git_calls::key_command::KeyPath;
use git_calls::repo::find_repo_root;
use git_calls::runner::{named_programs, only_key, run_git};
use granted_vault::{AskedVault, GrantedVault};

use super::GitAccounts;
use super::account::{GitAccount, GitAccountId, GitAccountRow, SignsIn};
use super::failure::GitAccountFailure;
use super::kept::{Choice, Kept};
use super::lines::{
    Before, Line, ORIGIN, SSH_COMMAND, of_account, of_the_default, saved_sign_in_key,
};
use super::origin::{Origin, SignInKept};
use crate::identity::own_config::Place;
use crate::identity::settings::{Field, Settings, Surroundings, as_printed};

/// The accounts, for the one repository that is open.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountsNow {
    /// `null` where Git has no name or no email on this computer.
    pub(crate) default_account: Option<DefaultAccountHere>,
    pub(crate) accounts: Vec<GitAccountHere>,
    pub(crate) chosen: ChosenAccount,
    /// Why the sign-in stays as it is whichever account is chosen.
    pub(crate) sign_in_kept: Option<SignInKept>,
    pub(crate) remote_host: Option<String>,
    /// The address `origin` gets with any key, where it changes.
    pub(crate) key_address: Option<String>,
    /// A key needs the SSH address of `origin` typed: Atlas does not know how this host writes one.
    pub(crate) needs_key_address: bool,
    /// The address `origin` had before a key was chosen; every other way of signing in gives it back.
    pub(crate) earlier_address: Option<String>,
    /// Commits that no remote has; each keeps its email.
    pub(crate) unpushed: Count,
    pub(crate) has_submodules: bool,
    pub(crate) program: Option<NamedProgram>,
    /// Where the key this repository signs in with should be and is not.
    pub(crate) key_gone_from: Option<String>,
    /// The variable Atlas was started with that says how to sign in, over every setting.
    pub(crate) variable: Option<String>,
}

/// What Git has for this computer. It is found there and kept nowhere.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DefaultAccount {
    pub(crate) name: String,
    pub(crate) email: String,
    pub(crate) file: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DefaultAccountHere {
    pub(crate) name: String,
    pub(crate) email: String,
    pub(crate) file: String,
    pub(crate) comes_to: ComesTo,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountHere {
    pub(crate) account: GitAccountRow,
    pub(crate) comes_to: ComesTo,
}

/// What a press writes here.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ComesTo {
    pub(crate) lines: Vec<SettingLine>,
    /// The address `origin` gets, where it changes.
    pub(crate) address: Option<String>,
    /// A key, and a host whose SSH address Atlas does not know: the press needs it typed.
    pub(crate) needs_address: bool,
    /// The saved sign-in is for another host than the remote's, or the remote is reached by SSH.
    pub(crate) is_sign_in_unused: bool,
}

/// One line of the repository's own settings; without a value it is taken out.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SettingLine {
    pub(crate) key: String,
    pub(crate) value: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ChosenAccount {
    /// Git has no name for this computer, and the repository none either.
    Nobody,
    ThisComputers,
    Account {
        id: GitAccountId,
        /// `false` where a terminal or an agent changed the name, the email or the sign-in since.
        matches: bool,
    },
    /// The repository has settings of its own that are no account of the list.
    Own,
}

/// The repository names a program to sign in with that was not chosen here, and Atlas starts none.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NamedProgram {
    /// The key, where the program is `ssh` in the one form Atlas writes and nothing else is named.
    pub(crate) key: Option<String>,
}

/// A repository the page may ask of.
pub(crate) struct Asked {
    pub(crate) top: PathBuf,
    pub(crate) repository: PathBuf,
}

impl Asked {
    pub(crate) fn of(vault: &AskedVault) -> Result<Self, GitAccountFailure> {
        // The code folder of a vault has its own Git screen.
        let granted = vault.granted().or_else(|refused| {
            GrantedVault::named_or_code(vault.as_named())
                .map_err(|_| GitAccountFailure::Vault(refused))
        })?;
        let top = find_repo_root(&granted).map_err(|_| GitAccountFailure::GitStopped)?;
        let top = top.ok_or(GitAccountFailure::NoRepository)?;
        Ok(Self {
            repository: repository_folder(&top),
            top,
        })
    }
}

/// What a repository says of itself, read once for every row.
pub(crate) struct Here<'a> {
    pub(crate) settings: Settings<'a>,
    pub(crate) origin: Origin,
    origin_url: Option<String>,
    own_key: Option<KeyPath>,
}

impl<'a> Here<'a> {
    pub(crate) fn read(
        top: &Path,
        surroundings: &'a Surroundings,
    ) -> Result<Self, GitAccountFailure> {
        let stopped = |error: String| GitAccountFailure::of_git(&error);
        let settings = Settings::read(top, surroundings).map_err(stopped)?;
        let place = Place::of(top, &settings).map_err(stopped)?;
        let config = place.own().unwrap_or_else(|| Path::new(""));
        let origin = Origin::of(&settings, config);
        let origin_url = settings.last(ORIGIN).and_then(|entry| entry.text());
        let origin_url = origin_url.map(str::to_string);
        let mut commands = settings
            .of_this_repository()
            .filter(|entry| entry.key == as_printed(SSH_COMMAND));
        let own_key = match (commands.next(), commands.next()) {
            (Some(only), None) => only.text().and_then(KeyPath::of_command),
            _ => None,
        };
        drop(commands);
        Ok(Self {
            settings,
            origin,
            origin_url,
            own_key,
        })
    }

    pub(crate) fn before<'b>(&'b self, choice: Option<&'b Choice>) -> Before<'b> {
        Before {
            origin: &self.origin,
            origin_url: self.origin_url.as_deref(),
            has_own_key: self.own_key.is_some(),
            choice,
        }
    }

    pub(crate) fn default_account(&self) -> Option<DefaultAccount> {
        default_account(&self.settings)
    }

    /// Whether the next commit carries the account's name and email, and the repository signs in as it
    /// does.
    fn has(&self, account: &GitAccount) -> bool {
        let is = |field, wanted: &str| {
            let of_both = [self.settings.author(field), self.settings.committer(field)];
            of_both
                .iter()
                .all(|found| found.as_ref().and_then(|it| it.value.as_deref()) == Some(wanted))
        };
        is(Field::Name, &account.name)
            && is(Field::Email, &account.email)
            && (self.origin.kept().is_some() || self.signs_in_as(account))
    }

    fn signs_in_as(&self, account: &GitAccount) -> bool {
        let has_no_command = || {
            let mut own = self.settings.of_this_repository();
            !own.any(|entry| entry.key == as_printed(SSH_COMMAND))
        };
        match &account.signs_in {
            SignsIn::Key { .. } => self.own_key.is_some() && self.own_key == account.signs_in.key(),
            SignsIn::Saved { user, host } => {
                let named = self.settings.last(&saved_sign_in_key(host));
                has_no_command() && named.and_then(|entry| entry.text()) == Some(user)
            }
            SignsIn::Computer => has_no_command(),
        }
    }

    fn has_settings_of_its_own(&self) -> bool {
        self.settings.are_of_this_repository()
            || self
                .settings
                .of_this_repository()
                .any(|entry| entry.key == as_printed(SSH_COMMAND))
    }

    fn chosen(&self, kept: &Kept, choice: Option<&Choice>) -> ChosenAccount {
        let account = |account: &GitAccount, matches| ChosenAccount::Account {
            id: GitAccountId::of(account.id),
            matches,
        };
        if let Some(chosen) = choice.and_then(|choice| kept.account(choice.account)) {
            return account(chosen, self.has(chosen));
        }
        if self.has_settings_of_its_own() {
            let same = kept.accounts.iter().find(|account| self.has(account));
            return same.map_or(ChosenAccount::Own, |same| account(same, true));
        }
        if self.default_account().is_some() {
            ChosenAccount::ThisComputers
        } else {
            ChosenAccount::Nobody
        }
    }

    fn comes_to(&self, lines: Vec<Line>, signs_in: &SignsIn) -> ComesTo {
        let address = lines.iter().find(|line| line.key == ORIGIN);
        let address = address.and_then(|line| line.value.clone());
        let is_sign_in_unused = match (signs_in, &self.origin) {
            (SignsIn::Saved { .. }, Origin::Ssh { .. }) => address.is_none(),
            (SignsIn::Saved { host, .. }, Origin::Https { host: remote, .. }) => host != remote,
            _ => false,
        };
        ComesTo {
            address,
            needs_address: false,
            is_sign_in_unused,
            lines: lines
                .into_iter()
                .map(|Line { key, value }| SettingLine { key, value })
                .collect(),
        }
    }

    fn of_account(&self, account: &GitAccount, choice: Option<&Choice>) -> ComesTo {
        match of_account(account, self.before(choice), None) {
            Ok(plan) => self.comes_to(plan.lines, &account.signs_in),
            Err(refused) => ComesTo {
                lines: Vec::new(),
                address: None,
                needs_address: refused == GitAccountFailure::AddressNeeded,
                is_sign_in_unused: false,
            },
        }
    }
}

fn default_account(settings: &Settings<'_>) -> Option<DefaultAccount> {
    let (name, _) = settings.of_the_person(Field::Name)?;
    let (email, file) = settings.of_the_person(Field::Email)?;
    Some(DefaultAccount {
        name: name.trim().to_string(),
        email: email.trim().to_string(),
        file: file.to_string_lossy().into_owned(),
    })
}

/// A count that Git does not give is told as none: the line that needs it is left out.
fn unpushed(top: &Path) -> u64 {
    let asked = ["rev-list", "--count", "HEAD", "--not", "--remotes", "--"];
    let counted = run_git(top, &asked).ok().filter(|out| out.success);
    counted.map_or(0, |out| out.stdout.trim().parse().unwrap_or(0))
}

fn variable(surroundings: &Surroundings) -> Option<String> {
    let named = ["GIT_SSH_COMMAND", "GIT_SSH"];
    let mut set = named
        .into_iter()
        .filter(|name| surroundings.get(name).is_some());
    set.next().map(str::to_string)
}

fn program(top: &Path) -> Result<Option<NamedProgram>, GitAccountFailure> {
    let named = named_programs(top, &["fetch"]);
    let named = named.map_err(|error| GitAccountFailure::of_git(&error))?;
    let key = only_key(&named);
    let accepted = accepted_keys::accepted_in(top);
    let is_accepted = key.as_ref().map(KeyPath::command) == accepted && accepted.is_some();
    Ok((!named.is_empty() && !is_accepted).then(|| NamedProgram {
        key: key
            .filter(KeyPath::is_there)
            .map(|key| key.as_str().to_string()),
    }))
}

impl GitAccounts {
    pub(crate) fn read_here(
        &self,
        vault: &AskedVault,
    ) -> Result<GitAccountsNow, GitAccountFailure> {
        let asked = Asked::of(vault)?;
        let surroundings = self.surroundings();
        let here = Here::read(&asked.top, &surroundings)?;
        let kept = self.0.file.read()?;
        let choice = kept.repositories.get(&asked.repository);
        let default_account = here.default_account().map(|found| DefaultAccountHere {
            name: found.name,
            email: found.email,
            file: found.file,
            comes_to: here.comes_to(
                of_the_default(here.before(choice)).lines,
                &SignsIn::Computer,
            ),
        });
        let accounts = kept.accounts.iter().map(|account| GitAccountHere {
            account: account.row(),
            comes_to: here.of_account(account, choice),
        });
        let (key_address, needs_key_address) = match &here.origin {
            Origin::Https { ssh, .. } => (ssh.clone(), ssh.is_none()),
            _ => (None, false),
        };
        let gone = here.own_key.as_ref().filter(|key| !key.is_there());
        Ok(GitAccountsNow {
            default_account,
            accounts: accounts.collect(),
            chosen: here.chosen(&kept, choice),
            sign_in_kept: here.origin.kept(),
            remote_host: here.origin.host().map(str::to_string),
            key_address,
            needs_key_address,
            earlier_address: here.before(choice).earlier_address().map(str::to_string),
            unpushed: Count::of(if here.origin == Origin::Absent {
                0
            } else {
                unpushed(&asked.top)
            }),
            has_submodules: asked.top.join(".gitmodules").exists(),
            program: program(&asked.top)?,
            key_gone_from: gone.map(|key| key.as_str().to_string()),
            variable: variable(&surroundings),
        })
    }

    /// Outside every repository, where no `includeIf` of one has a say.
    pub(crate) fn default_of_this_computer(&self) -> Option<DefaultAccount> {
        let folder = self.0.data_folder.as_deref()?;
        let surroundings = self.surroundings();
        let settings = Settings::read(folder, &surroundings).ok()?;
        default_account(&settings)
    }
}
