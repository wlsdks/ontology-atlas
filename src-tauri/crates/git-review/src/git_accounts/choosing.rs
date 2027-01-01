//! An account written to a repository's own settings, and put back.

use std::path::{Path, PathBuf};

use act_door::Turn;
use confined_files::sha256_hex;
use git_calls::accepted_keys;
use git_calls::key_command::KeyPath;
use uuid::Uuid;

use super::GitAccounts;
use super::account::SignsIn;
use super::earlier_name::{Earlier, EarlierName, KeptName};
use super::failure::GitAccountFailure;
use super::kept::{Choice, Kept, SignInLeft};
use super::lines::{
    KeyChange, ORIGIN, Plan, SSH_COMMAND, of_account, of_the_default, saved_sign_in_key,
};
use super::operations::{GitAccountChosen, GitAccountPutBackDone, LostPart};
use super::origin::{Remote, Transport};
use super::own_user::OwnUser;
use super::standing::{Asked, ChosenAccount, Here};
use crate::identity::carried;
use crate::identity::own_config::{LockedConfig, Place};
use crate::identity::settings::{Field, Settings, Source, as_printed};
use crate::identity::undo::Undo;

/// Undos held at once, the oldest forgotten first: the page offers the last one of a repository.
const HELD: usize = 32;

#[derive(Default)]
pub(crate) struct Choices {
    last: u32,
    held: Vec<(u32, PutBack)>,
}

/// What one choice replaced.
#[derive(Clone)]
struct PutBack {
    repository: PathBuf,
    settings: Undo,
    beside: Beside,
    /// The account that the choice put on the list. The way back leaves it there.
    added: Option<Uuid>,
}

/// What Atlas keeps of a repository beside the repository's own settings.
#[derive(Clone)]
struct Beside {
    accepted: Option<KeyPath>,
    choice: Option<Choice>,
}

impl Choices {
    fn keep(&mut self, put_back: PutBack) -> u32 {
        if self.held.len() >= HELD {
            self.held.remove(0);
        }
        self.last += 1;
        self.held.push((self.last, put_back));
        self.last
    }

    /// What choice `number` replaced, where no later one wrote to the same settings: every worktree of a
    /// repository shares them.
    fn of_the_latest(&self, number: u32) -> Option<PutBack> {
        let at = self.held.iter().position(|(kept, _)| *kept == number)?;
        let (_, put_back) = self.held.get(at)?;
        let mut later = self.held.iter().skip(at + 1);
        let is_latest = later.all(|(_, other)| {
            other.settings.config != put_back.settings.config
                && other.repository != put_back.repository
        });
        is_latest.then(|| put_back.clone())
    }
}

/// The account that is to be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Wanted {
    Default,
    Account(Uuid),
}

pub(crate) struct Choosing {
    pub(crate) asked: Asked,
    pub(crate) wanted: Wanted,
    /// The SSH address, for a host Atlas does not know.
    pub(crate) typed_address: Option<String>,
}

/// What the choice rests on: the settings file, and every line that would be written.
#[derive(PartialEq)]
pub(crate) struct SeenSettings {
    config: String,
    plan: Plan,
    earlier: Earlier,
    /// The repository signs in some way of its own, which the plan takes away.
    loses_sign_in: bool,
}

impl SeenSettings {
    pub(crate) fn keeps_a_name(&self) -> bool {
        matches!(self.earlier, Earlier::OnTheList(_))
    }

    /// Whether `origin` gets another address.
    pub(crate) fn moves_origin(&self) -> bool {
        self.plan.lines.iter().any(|line| line.key == ORIGIN)
    }
}

fn own_config(asked: &Asked, settings: &Settings<'_>) -> Result<PathBuf, GitAccountFailure> {
    match Place::of(&asked.top, settings).map_err(|error| GitAccountFailure::of_git(&error))? {
        Place::Own(config) => Ok(config),
        Place::Elsewhere(_) => Err(GitAccountFailure::SettingsOutside),
    }
}

fn plan(choosing: &Choosing, here: &Here<'_>, kept: &Kept) -> Result<Plan, GitAccountFailure> {
    let before = here.before(kept.repositories.get(&choosing.asked.repository));
    match choosing.wanted {
        Wanted::Default if here.default_account().is_none() => Err(GitAccountFailure::NoIdentity),
        Wanted::Default => Ok(of_the_default(before)),
        Wanted::Account(id) => {
            let account = kept.account(id).ok_or(GitAccountFailure::NotListed)?;
            let plan = of_account(account, before, choosing.typed_address.as_deref())?;
            if let KeyChange::Accepts(key) = &plan.key {
                GitAccountFailure::check_key(key)?;
            }
            Ok(plan)
        }
    }
}

impl GitAccounts {
    pub(crate) fn look_before(
        &self,
        choosing: &Choosing,
    ) -> Result<SeenSettings, GitAccountFailure> {
        let surroundings = self.surroundings();
        let here = Here::read(&choosing.asked.top, &surroundings)?;
        let config = own_config(&choosing.asked, &here.settings)?;
        let text = std::fs::read(config).map_err(|_| GitAccountFailure::GitStopped)?;
        let kept = self.0.file.read()?;
        let plan = plan(choosing, &here, &kept)?;
        let choice = kept.repositories.get(&choosing.asked.repository);
        let is_own = here.chosen(&kept, choice) == ChosenAccount::Own;
        let wanted = plan.choice.as_ref();
        let wanted = wanted.and_then(|choice| kept.account(choice.account));
        let earlier = here.earlier(&kept, choice, wanted);
        if let Earlier::OnTheList(name) = &earlier {
            name.check_room(&kept)?;
        }
        Ok(SeenSettings {
            config: sha256_hex(&text),
            earlier,
            loses_sign_in: is_own && here.loses_its_sign_in(&plan),
            plan,
        })
    }

    /// Writes every line or none.
    pub(crate) fn choose(
        &self,
        turn: &Turn,
        choosing: &Choosing,
        seen: &SeenSettings,
    ) -> Result<GitAccountChosen, GitAccountFailure> {
        let Asked { top, repository } = &choosing.asked;
        let plan = &seen.plan;
        let surroundings = self.surroundings();
        let settings = Settings::read(top, &surroundings)
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        let config = own_config(&choosing.asked, &settings)?;
        let mut locked = LockedConfig::of(turn, top, &surroundings, config.clone())
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        if sha256_hex(&locked.before) != seen.config {
            return Err(GitAccountFailure::Busy);
        }
        let keys = plan.lines.iter().map(|line| line.key.as_str());
        let undo =
            Undo::before(&locked, keys).map_err(|error| GitAccountFailure::of_git(&error))?;
        for line in &plan.lines {
            let values: Vec<&str> = line.value.as_deref().into_iter().collect();
            locked
                .replace(&line.key, &values)
                .map_err(|error| GitAccountFailure::of_git(&error))?;
        }
        let after = settings.with_local(
            locked
                .entries(true)
                .map_err(|error| GitAccountFailure::of_git(&error))?,
        );
        refuse_what_would_not_count(&after, plan)?;
        refuse_another_sign_in(&after, plan, &config)?;
        if let (Some(name), Some(email)) =
            (value_of(plan, Field::Name), value_of(plan, Field::Email))
        {
            let as_settings = [format!("user.name={name}"), format!("user.email={email}")];
            let [name, email] = as_settings.each_ref().map(String::as_str);
            match carried(top, &surroundings, &["-c", name, "-c", email])
                .map_err(|error| GitAccountFailure::of_git(&error))?
            {
                Some((_, email)) if !email.is_empty() => {}
                _ => return Err(GitAccountFailure::NoIdentity),
            }
        }
        let set = plan.lines.iter().map(|line| line.value.clone());
        let choice = plan.choice.clone().map(|choice| Choice {
            left: Some(SignInLeft::of(&after, &plan.signs_in)),
            ..choice
        });
        let mut put_back = PutBack {
            repository: repository.clone(),
            settings: undo
                .after(&locked, set)
                .map_err(|error| GitAccountFailure::of_git(&error))?,
            beside: self.beside(top, repository)?,
            added: None,
        };
        let earlier = match &seen.earlier {
            Earlier::OnTheList(name) => Some(name),
            Earlier::Same | Earlier::OnlyByUndo => None,
        };
        let named = self
            .stand(top, repository, &plan.key, choice.as_ref(), earlier)
            .inspect_err(|_| self.as_before(top, repository, &put_back.beside, None))?;
        locked.take_place().map_err(|error| {
            self.as_before(top, repository, &put_back.beside, named.as_ref());
            GitAccountFailure::of_git(&error)
        })?;
        put_back.added = named.as_ref().and_then(|named| named.added);
        let loses_name = seen.earlier == Earlier::OnlyByUndo;
        Ok(GitAccountChosen {
            undo: self.choices().keep(put_back),
            earlier_name: named.map(|named| named.label),
            only_by_undo: LostPart::of(loses_name, seen.loses_sign_in),
        })
    }

    /// The acceptance and the choice stand before the lines do: without them the lines start nothing.
    fn stand(
        &self,
        top: &Path,
        repository: &Path,
        key: &KeyChange,
        choice: Option<&Choice>,
        earlier: Option<&EarlierName>,
    ) -> Result<Option<KeptName>, GitAccountFailure> {
        match key {
            KeyChange::Untouched => {}
            KeyChange::None => accepted_keys::accept(top, None)
                .map_err(|error| GitAccountFailure::of_a_file(&error))?,
            KeyChange::Accepts(key) => accepted_keys::accept(top, Some(key))
                .map_err(|error| GitAccountFailure::of_a_file(&error))?,
        }
        self.0.file.set_choice(repository, choice, earlier)
    }

    fn beside(&self, top: &Path, repository: &Path) -> Result<Beside, GitAccountFailure> {
        let accepted = accepted_keys::accepted_in(top);
        Ok(Beside {
            accepted: accepted.and_then(|line| KeyPath::of_command(&line)),
            choice: self.0.file.read()?.repositories.remove(repository),
        })
    }

    fn as_before(&self, top: &Path, repository: &Path, before: &Beside, named: Option<&KeptName>) {
        let accepted = accepted_keys::accept(top, before.accepted.as_ref());
        let choice = self
            .0
            .file
            .set_choice(repository, before.choice.as_ref(), None);
        let added = named.and_then(|named| named.added);
        let taken_out = added.map_or(Ok(()), |id| self.0.file.take_out(id));
        if accepted.is_err() || choice.is_err() || taken_out.is_err() {
            log::warn!("git accounts: what stood before a choice could not be kept again");
        }
    }

    /// The settings as they stand, where the choice `number` can be put back in this repository.
    pub(crate) fn look_before_putting_back(
        &self,
        asked: &Asked,
        number: u32,
    ) -> Result<String, GitAccountFailure> {
        let held = self.choices().of_the_latest(number);
        let held = held.filter(|held| held.repository == asked.repository);
        let held = held.ok_or(GitAccountFailure::UndoGone)?;
        let text = std::fs::read(&held.settings.config);
        text.map(|text| sha256_hex(&text))
            .map_err(|_| GitAccountFailure::GitStopped)
    }

    pub(crate) fn put_back(
        &self,
        turn: &Turn,
        asked: &Asked,
        number: u32,
        seen: &str,
    ) -> Result<GitAccountPutBackDone, GitAccountFailure> {
        let held = self.choices().of_the_latest(number);
        let held = held.ok_or(GitAccountFailure::UndoGone)?;
        let surroundings = self.surroundings();
        let settings = Settings::read(&asked.top, &surroundings)
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        let config = own_config(asked, &settings)?;
        if held.repository != asked.repository || held.settings.config != config {
            return Err(GitAccountFailure::UndoGone);
        }
        let locked = LockedConfig::of(turn, &asked.top, &surroundings, config);
        let mut locked = locked.map_err(|error| GitAccountFailure::of_git(&error))?;
        if sha256_hex(&locked.before) != seen {
            return Err(GitAccountFailure::Busy);
        }
        let left = held.settings.put_back(&mut locked);
        let left = left.map_err(|error| GitAccountFailure::of_git(&error))?;
        // An acceptance goes with its line: over another program's line the earlier one says nothing.
        let is_line_back = held.settings.holds(SSH_COMMAND) && !left.contains(&SSH_COMMAND);
        let key = match &held.beside.accepted {
            _ if !is_line_back => KeyChange::Untouched,
            Some(key) => KeyChange::Accepts(key.clone()),
            None => KeyChange::None,
        };
        let now = self.beside(&asked.top, &asked.repository)?;
        self.stand(
            &asked.top,
            &asked.repository,
            &key,
            held.beside.choice.as_ref(),
            None,
        )
        .and_then(|_| {
            locked
                .take_place()
                .map_err(|error| GitAccountFailure::of_git(&error))
        })
        .inspect_err(|_| self.as_before(&asked.top, &asked.repository, &now, None))?;
        self.choices().held.retain(|(kept, _)| *kept != number);
        let kept = self.0.file.read().unwrap_or_default();
        let still_listed = held.added.and_then(|id| kept.account(id));
        Ok(GitAccountPutBackDone {
            left: left.into_iter().map(str::to_string).collect(),
            stays_listed: still_listed.map(|account| account.label.clone()),
        })
    }
}

fn value_of(plan: &Plan, field: Field) -> Option<&str> {
    let mut lines = plan.lines.iter();
    lines.find(|line| line.key == field.key())?.value.as_deref()
}

/// A worktree's settings, an included file or a variable can win over what the repository's file says.
fn refuse_what_would_not_count(after: &Settings<'_>, plan: &Plan) -> Result<(), GitAccountFailure> {
    if let Some(found) = after.stronger_than_own() {
        return Err(GitAccountFailure::wins(&found));
    }
    for line in plan.lines.iter().filter(|line| line.key != ORIGIN) {
        let last = after.last(&line.key);
        let stands = match &line.value {
            Some(value) => last.is_none_or(|entry| entry.text() == Some(value)),
            None => last.is_none_or(|entry| entry.source < Source::Repository),
        };
        if let (false, Some(entry)) = (stands, last) {
            return Err(GitAccountFailure::of_a_stronger(entry.source));
        }
        // Git reads the last one, and Atlas signs in with a key only where it is the only one.
        if line.key == SSH_COMMAND {
            let of_repository = after.of_this_repository();
            let same = of_repository.filter(|entry| entry.key == as_printed(SSH_COMMAND));
            if same.count() != usize::from(line.value.is_some()) {
                return Err(GitAccountFailure::SettingsOverruled);
            }
        }
    }
    Ok(())
}

/// Where the lines would stand and the repository would sign in another way all the same.
fn refuse_another_sign_in(
    after: &Settings<'_>,
    plan: &Plan,
    config: &Path,
) -> Result<(), GitAccountFailure> {
    if plan.key == KeyChange::Untouched || plan.choice.is_none() {
        return Ok(());
    }
    let remote = Remote::of(after, config);
    let is_kept = remote.origin.kept().is_some();
    let users = OwnUser::all_in(after);
    let (is_led_away, has_another_user) = match &plan.signs_in {
        SignsIn::Key { .. } => {
            let is_led_away = remote.is_turned && !remote.is_over(Transport::Ssh);
            (is_kept || is_led_away, false)
        }
        SignsIn::Saved { host, .. } => {
            let setting = saved_sign_in_key(host);
            let mut users = users.iter();
            let has_another = users.any(|own| !own.is_of(&setting) && own.may_be_for(host));
            (is_kept || remote.is_turned, has_another)
        }
        SignsIn::Computer => (false, !users.is_empty()),
    };
    if is_led_away {
        Err(GitAccountFailure::AddressRule)
    } else if has_another_user {
        Err(GitAccountFailure::OwnUser)
    } else {
        Ok(())
    }
}
