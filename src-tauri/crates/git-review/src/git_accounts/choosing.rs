//! An account written to a repository's own settings, and put back.

use std::path::{Path, PathBuf};

use act_door::Turn;
use confined_files::sha256_hex;
use git_calls::accepted_keys;
use git_calls::key_command::KeyPath;
use uuid::Uuid;

use super::GitAccounts;
use super::failure::GitAccountFailure;
use super::kept::{Choice, Kept};
use super::lines::{KeyChange, ORIGIN, Plan, of_account, of_the_default};
use super::standing::{Asked, Here};
use crate::identity::carried;
use crate::identity::own_config::{LockedConfig, Place};
use crate::identity::settings::{Field, Settings, Source};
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

    fn of(&self, number: u32) -> Option<PutBack> {
        let mut held = self.held.iter();
        held.find_map(|(kept, put_back)| (*kept == number).then(|| put_back.clone()))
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
}

impl SeenSettings {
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
            match &plan.key {
                KeyChange::Accepts(key) if !key.is_there() => Err(GitAccountFailure::KeyGone),
                _ => Ok(plan),
            }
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
        Ok(SeenSettings {
            config: sha256_hex(&text),
            plan: plan(choosing, &here, &self.0.file.read()?)?,
        })
    }

    /// Writes every line or none, and answers the number of the way back.
    pub(crate) fn choose(
        &self,
        turn: &Turn,
        choosing: &Choosing,
        seen: &SeenSettings,
    ) -> Result<u32, GitAccountFailure> {
        let Asked { top, repository } = &choosing.asked;
        let plan = &seen.plan;
        let surroundings = self.surroundings();
        let settings = Settings::read(top, &surroundings)
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        let config = own_config(&choosing.asked, &settings)?;
        let mut locked = LockedConfig::of(turn, top, &surroundings, config)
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
        let put_back = PutBack {
            repository: repository.clone(),
            settings: undo
                .after(&locked, set)
                .map_err(|error| GitAccountFailure::of_git(&error))?,
            accepted: accepted_keys::accepted_in(top).and_then(|line| KeyPath::of_command(&line)),
            choice: self.0.file.read()?.repositories.remove(repository),
        };
        self.stand(top, repository, &plan.key, plan.choice.as_ref())
            .and_then(|()| {
                locked
                    .take_place()
                    .map_err(|error| GitAccountFailure::of_git(&error))
            })
            .inspect_err(|_| self.as_before(top, &put_back))?;
        Ok(self.choices().keep(put_back))
    }

    /// The acceptance and the choice stand before the lines do: without them the lines start nothing.
    fn stand(
        &self,
        top: &Path,
        repository: &Path,
        key: &KeyChange,
        choice: Option<&Choice>,
    ) -> Result<(), GitAccountFailure> {
        match key {
            KeyChange::Untouched => {}
            KeyChange::None => accepted_keys::accept(top, None)
                .map_err(|error| GitAccountFailure::of_a_file(&error))?,
            KeyChange::Accepts(key) => accepted_keys::accept(top, Some(key))
                .map_err(|error| GitAccountFailure::of_a_file(&error))?,
        }
        self.0.file.set_choice(repository, choice)
    }

    fn as_before(&self, top: &Path, put_back: &PutBack) {
        let accepted = accepted_keys::accept(top, put_back.accepted.as_ref());
        let choice = self
            .0
            .file
            .set_choice(&put_back.repository, put_back.choice.as_ref());
        if accepted.is_err() || choice.is_err() {
            log::warn!("git accounts: what stood before a choice could not be kept again");
        }
    }

    /// The settings as they stand, where the choice `number` can be put back in this repository.
    pub(crate) fn look_before_putting_back(
        &self,
        asked: &Asked,
        number: u32,
    ) -> Result<String, GitAccountFailure> {
        let held = self.choices().of(number);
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
    ) -> Result<(), GitAccountFailure> {
        let held = self.choices().of(number);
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
        held.settings
            .put_back(&mut locked)
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        locked
            .take_place()
            .map_err(|error| GitAccountFailure::of_git(&error))?;
        // From here the repository is back; a key that is not accepted starts nothing.
        self.as_before(&asked.top, &held);
        self.choices().held.retain(|(kept, _)| *kept != number);
        Ok(())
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
    }
    Ok(())
}
