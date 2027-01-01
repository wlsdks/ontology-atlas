//! Which account a repository has, and what choosing each other one would come to there.

use std::path::{Path, PathBuf};

use atlas_contract::{Count, wire};
use confined_files::repository_folder;
use git_calls::key_command::{KeyFile, KeyPath};
use git_calls::repo::find_repo_root;
use git_calls::runner::{acceptable_key, refused_programs, run_git};
use granted_vault::{AskedVault, GrantedVault};

use super::GitAccounts;
use super::account::{GitAccount, GitAccountId, GitAccountRow, KeyFileHere, SignsIn};
use super::earlier_name::{Earlier, EarlierName};
use super::failure::GitAccountFailure;
use super::kept::{Choice, Kept, SignInLeft};
use super::lines::{
    Before, Line, ORIGIN, Plan, SSH_COMMAND, of_account, of_the_default, saved_sign_in_key,
};
use super::origin::{Origin, Remote, SignInKept, Transport};
use super::own_user::{LeftUserName, OwnUser};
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
    /// The key this repository names, where `ssh` would not take it.
    pub(crate) unusable_key: Option<UnusableKey>,
    /// A user that the repository names for its sign-in, beside which no account of the list is told.
    pub(crate) left_user_name: Option<LeftUserName>,
    /// The variable Atlas was started with that says how `ssh` signs in, where it wins here.
    pub(crate) variable: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct UnusableKey {
    pub(crate) path: String,
    pub(crate) file: KeyFileHere,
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
    /// The saved sign-in is for another host than the remote's, or the remote is not reached by HTTPS.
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
    pub(crate) remote: Remote,
    origin_url: Option<String>,
    own_key: Option<KeyPath>,
    own_users: Vec<OwnUser>,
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
        let remote = Remote::of(&settings, config);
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
            own_users: OwnUser::all_in(&settings),
            settings,
            remote,
            origin_url,
            own_key,
        })
    }

    pub(crate) fn before<'b>(&'b self, choice: Option<&'b Choice>) -> Before<'b> {
        Before {
            origin: &self.remote.origin,
            origin_url: self.origin_url.as_deref(),
            has_own_key: self.own_key.is_some(),
            own_users: &self.own_users,
            choice,
        }
    }

    pub(crate) fn default_account(&self) -> Option<DefaultAccount> {
        default_account(&self.settings)
    }

    /// Whether the next commit carries the account's name and email.
    fn commits_as(&self, account: &GitAccount) -> bool {
        let is = |field, wanted: &str| {
            let of_both = [self.settings.author(field), self.settings.committer(field)];
            of_both
                .iter()
                .all(|found| found.as_ref().and_then(|it| it.value.as_deref()) == Some(wanted))
        };
        is(Field::Name, &account.name) && is(Field::Email, &account.email)
    }

    /// Whether the way of signing in is the one this choice of the account left.
    fn is_as_left(&self, account: &GitAccount, choice: &Choice) -> bool {
        let now = SignInLeft::of(&self.settings, &account.signs_in);
        choice.left.as_ref() == Some(&now)
    }

    /// Whether the variable, which wins over every setting, has a say in how the account signs in.
    fn is_decided_by_a_variable(&self, account: &GitAccount) -> bool {
        self.settings.variable(SSH_COMMAND_VARIABLE).is_some()
            && (matches!(account.signs_in, SignsIn::Key { .. })
                || self.remote.has_a_way_over(Transport::Ssh))
    }

    /// Whether the settings themselves say that the account signs in.
    fn signs_in_as(&self, account: &GitAccount) -> bool {
        let is_absent = self.remote.origin == Origin::Absent;
        let has_no_command = || {
            let mut own = self.settings.of_this_repository();
            !own.any(|entry| entry.key == as_printed(SSH_COMMAND))
        };
        match &account.signs_in {
            SignsIn::Key { .. } => {
                let has_key = self.own_key.is_some() && self.own_key == account.signs_in.key();
                has_key && (is_absent || self.remote.is_over(Transport::Ssh))
            }
            SignsIn::Saved { user, host } => {
                let setting = saved_sign_in_key(host);
                let named = self.settings.last(&setting);
                let mut users = self.own_users.iter();
                let is_there = self.remote.is_over(Transport::Https)
                    && self.remote.origin.host() == Some(host);
                has_no_command()
                    && named.and_then(|entry| entry.text()) == Some(user)
                    && users.all(|own| own.is_of(&setting) || !own.may_be_for(host))
                    && (is_absent || is_there)
            }
            SignsIn::Computer => {
                has_no_command() && self.own_users.is_empty() && self.remote.origin.kept().is_none()
            }
        }
    }

    fn has_settings_of_its_own(&self) -> bool {
        self.settings.are_of_this_repository()
            || !self.own_users.is_empty()
            || self
                .settings
                .of_this_repository()
                .any(|entry| entry.key == as_printed(SSH_COMMAND))
    }

    pub(crate) fn chosen(&self, kept: &Kept, choice: Option<&Choice>) -> ChosenAccount {
        let account = |account: &GitAccount, matches| ChosenAccount::Account {
            id: GitAccountId::of(account.id),
            matches,
        };
        let is_in_use = |account: &GitAccount, is_sign_in: bool| {
            self.commits_as(account) && is_sign_in && !self.is_decided_by_a_variable(account)
        };
        let of_choice = choice.and_then(|choice| Some((choice, kept.account(choice.account)?)));
        if let Some((choice, chosen)) = of_choice {
            let is_sign_in = self.signs_in_as(chosen) || self.is_as_left(chosen, choice);
            return account(chosen, is_in_use(chosen, is_sign_in));
        }
        if self.has_settings_of_its_own() {
            let accounts = kept.accounts.iter();
            let mut same = accounts.filter(|account| is_in_use(account, self.signs_in_as(account)));
            return match (same.next(), same.next()) {
                (Some(only), None) => account(only, true),
                _ => ChosenAccount::Own,
            };
        }
        if self.default_account().is_some() {
            ChosenAccount::ThisComputers
        } else {
            ChosenAccount::Nobody
        }
    }

    /// What becomes of the repository's own name and email once `wanted` stands in their place.
    pub(crate) fn earlier(
        &self,
        kept: &Kept,
        choice: Option<&Choice>,
        wanted: Option<&GitAccount>,
    ) -> Earlier {
        let mut own = self.settings.of_this_repository();
        let is_named =
            own.any(|entry| [Field::Name.key(), Field::Email.key()].contains(&&*entry.key));
        let in_use = self.chosen(kept, choice);
        if !is_named || matches!(in_use, ChosenAccount::Account { matches: true, .. }) {
            return Earlier::Same;
        }
        let text = |field: Field| {
            let text = self.settings.last(field.key())?.text()?.trim();
            Some(text.to_string())
        };
        let (Some(name), Some(email)) = (text(Field::Name), text(Field::Email)) else {
            return Earlier::OnlyByUndo;
        };
        let default = self.default_account();
        if default.is_some_and(|it| it.name == name && it.email == email) {
            return Earlier::Same;
        }
        let earlier = EarlierName { name, email };
        let chosen = choice.and_then(|choice| kept.account(choice.account));
        let stands_in = |account: Option<&GitAccount>| account.is_some_and(|it| earlier.is_of(it));
        if stands_in(wanted) || stands_in(chosen) {
            return Earlier::Same;
        }
        let is_on_the_list = kept.accounts.iter().any(|it| earlier.is_of(it));
        // After a choice the name is Atlas's own, of an account since removed, or another program's.
        if is_on_the_list || (choice.is_none() && earlier.may_be_listed()) {
            Earlier::OnTheList(earlier)
        } else {
            Earlier::OnlyByUndo
        }
    }

    /// Whether `plan` takes away a way of signing in that stands in the repository's settings.
    pub(crate) fn loses_its_sign_in(&self, plan: &Plan) -> bool {
        let is_sign_in =
            |key: &str| ![Field::Name.key(), Field::Email.key(), ORIGIN].contains(&key);
        let mut lines = plan.lines.iter().filter(|line| is_sign_in(&line.key));
        lines.any(|line| {
            let mut own = self.settings.of_this_repository();
            own.any(|entry| {
                entry.key == as_printed(&line.key) && entry.text() != line.value.as_deref()
            })
        })
    }

    fn comes_to(&self, lines: Vec<Line>, signs_in: &SignsIn) -> ComesTo {
        let address = lines.iter().find(|line| line.key == ORIGIN);
        let address = address.and_then(|line| line.value.clone());
        let moved = address.as_deref().map(Origin::of_address);
        let is_sign_in_unused = match (signs_in, moved.as_ref().unwrap_or(&self.remote.origin)) {
            (SignsIn::Saved { .. }, Origin::Ssh { .. }) => true,
            (
                SignsIn::Saved { host, .. },
                Origin::Web {
                    is_encrypted,
                    host: remote,
                    ..
                },
            ) => !is_encrypted || host != remote,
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

const SSH_COMMAND_VARIABLE: &str = "GIT_SSH_COMMAND";

/// `GIT_SSH` gives way to a key line, and `GIT_SSH_COMMAND` to none.
fn variable(settings: &Settings<'_>) -> Option<String> {
    let has_line = settings.last(SSH_COMMAND).is_some();
    let named = [SSH_COMMAND_VARIABLE, "GIT_SSH"].into_iter();
    let mut winning = named
        .take(if has_line { 1 } else { 2 })
        .filter(|name| settings.variable(name).is_some());
    winning.next().map(str::to_string)
}

fn program(top: &Path) -> Result<Option<NamedProgram>, GitAccountFailure> {
    let stopped = |error: String| GitAccountFailure::of_git(&error);
    let refused = refused_programs(top, &["fetch"]).map_err(stopped)?;
    if refused.is_empty() {
        return Ok(None);
    }
    let is_own = refused.iter().all(|program| program.inside.is_none());
    let key = acceptable_key(top, &["fetch"]).map_err(stopped)?;
    let key = key.filter(|key| is_own && key.file() == KeyFile::Usable);
    Ok(Some(NamedProgram {
        key: key.map(|key| key.as_str().to_string()),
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
        let (key_address, needs_key_address) = match &here.remote.origin {
            Origin::Web { ssh, .. } => (ssh.clone(), ssh.is_none()),
            _ => (None, false),
        };
        let own_key = here.own_key.as_ref();
        let unusable_key = own_key.filter(|key| key.file() != KeyFile::Usable);
        let unusable_key = unusable_key.map(|key| UnusableKey {
            path: key.as_str().to_string(),
            file: key.file().into(),
        });
        let chosen = here.chosen(&kept, choice);
        let users = here.own_users.iter();
        let mut left = users.filter(|_| chosen == ChosenAccount::Own);
        Ok(GitAccountsNow {
            default_account,
            accounts: accounts.collect(),
            left_user_name: left.next().map(OwnUser::shown),
            chosen,
            sign_in_kept: here.remote.origin.kept(),
            remote_host: here.remote.origin.host().map(str::to_string),
            key_address,
            needs_key_address,
            earlier_address: here.before(choice).earlier_address().map(str::to_string),
            unpushed: Count::of(if here.remote.origin == Origin::Absent {
                0
            } else {
                unpushed(&asked.top)
            }),
            has_submodules: asked.top.join(".gitmodules").exists(),
            program: program(&asked.top)?,
            unusable_key,
            variable: variable(&here.settings),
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
