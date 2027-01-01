//! Whose name and email the next commit here carries, and setting them for this repository alone.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::path::Path;

use act_door::Turn;
use serde::Serialize;

use atlas_contract::coded_error::coded;
use git_calls::repo::find_repo_root;
use git_calls::runner::{LocalRun, run_git};
use git_calls::running::Doing;
use git_calls::turn::in_turn;
use granted_vault::GrantedVault;

pub(crate) mod own_config;
pub(crate) mod settings;
#[cfg(test)]
pub(crate) mod test_support;
#[cfg(test)]
mod tests;
pub(crate) mod undo;

use own_config::{LockedConfig, Place};
use settings::{Field, Found, Settings, Source, Surroundings};
use undo::Undo;

/// Commits looked at for the email that the next one would carry.
const COMMITS_LOOKED_AT: usize = 200;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    /// As Git writes it on the commit. `None` when a commit would stop for want of a name.
    name: Option<String>,
    /// As `name`; an empty email, which Git takes, is none.
    email: Option<String>,
    /// The strongest of the places that the name and the email come from.
    source: Option<Source>,
    /// The file, or the variable, that `source` is.
    source_name: Option<String>,
    /// Whether the commit form shows the line: a name or an email is missing, this repository sets
    /// its own, or none of the last [`COMMITS_LOOKED_AT`] commits carries the email.
    draw: bool,
    /// The repository's own settings hold a name or an email more than once; Git takes the last.
    set_twice: bool,
    /// Commits are signed, with a key that another setting names than the one of the email.
    may_be_unsigned: bool,
    /// What would keep [`git_identity_set`] from writing, as far as it is known before the press: a
    /// file that the repository's settings include is told only by the press.
    settings_elsewhere: Option<SettingsElsewhere>,
}

/// What stands in the way of a name in this repository's own settings.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsElsewhere {
    /// The file, or the variable.
    file: String,
    why: Why,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Why {
    /// The settings file is a link, or not in the Git folder of this repository.
    Outside,
    /// A variable that Atlas was started with would still win.
    Variable,
    /// Another setting would still win: a worktree's, one in an included file, or one of the author
    /// or the committer alone.
    Overruled,
}

impl SettingsElsewhere {
    fn wins(found: Found) -> Self {
        Self {
            why: if found.source == Source::Environment {
                Why::Variable
            } else {
                Why::Overruled
            },
            file: found.place,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitIdentitySet {
    Set {
        /// What [`git_identity_undo`] takes.
        undo: u32,
        identity: GitIdentity,
    },
    /// Nothing was written.
    Elsewhere(SettingsElsewhere),
}

/// `null` outside a repository, as the two below.
#[tauri::command(async)]
pub fn git_identity(vault_path: String) -> Result<Option<GitIdentity>, String> {
    actor_kit::blocking::in_place(|| {
        let surroundings = Surroundings::of_this_process();
        let Some(repo_root) = find_repo_root(&GrantedVault::named_or_code(&vault_path)?)? else {
            return Ok(None);
        };
        read_identity(&repo_root, &surroundings).map(Some)
    })
}

/// Only on a press. Writes `user.name` and `user.email` to this repository's own settings file and
/// nowhere else, both or neither.
#[tauri::command]
pub async fn git_identity_set(
    vault_path: String,
    name: String,
    email: String,
) -> Result<Option<GitIdentitySet>, String> {
    in_turn(vault_path, Doing::Settings, move |turn, vault| {
        let surroundings = Surroundings::of_this_process();
        let Some(repo_root) = find_repo_root(vault)? else {
            return Ok(None);
        };
        set_identity(turn, &repo_root, &surroundings, &name, &email).map(Some)
    })
    .await
}

/// Only on a press. Puts back what stood there before the [`git_identity_set`] that answered `undo`.
#[tauri::command]
pub async fn git_identity_undo(
    vault_path: String,
    undo: u32,
) -> Result<Option<GitIdentity>, String> {
    in_turn(vault_path, Doing::Settings, move |turn, vault| {
        let surroundings = Surroundings::of_this_process();
        let Some(repo_root) = find_repo_root(vault)? else {
            return Ok(None);
        };
        undo_identity(turn, &repo_root, &surroundings, undo).map(Some)
    })
    .await
}

fn read_identity(repo_root: &Path, surroundings: &Surroundings) -> Result<GitIdentity, String> {
    let settings = Settings::read(repo_root, surroundings)?;
    let place = Place::of(repo_root, &settings)?;
    let author_name = settings.author(Field::Name);
    let author_email = settings.author(Field::Email);
    // Git stops for a missing committer too, whoever the author is.
    let given = |author: &Option<Found>, field| {
        let author = author.as_ref()?.value.clone()?;
        settings.committer(field)?.value.map(|_| author)
    };
    let mut name = given(&author_name, Field::Name);
    let mut email = given(&author_email, Field::Email);
    if name.is_some() && email.is_some() {
        match carried(repo_root, surroundings, &[])? {
            Some((as_written, address)) => {
                name = Some(as_written);
                email = Some(address).filter(|address| !address.is_empty());
            }
            // Of letters that Git leaves out of a name it had none left.
            None => name = None,
        }
    }
    let strongest = [author_email.as_ref(), author_name.as_ref()]
        .into_iter()
        .flatten()
        .reduce(|email, name| {
            if name.source > email.source {
                name
            } else {
                email
            }
        });
    let may_be_unsigned = email.is_some()
        && author_email
            .as_ref()
            .is_some_and(|email| settings.signs_with_a_key_from_elsewhere(email));
    let is_known = |email: &str| is_in_last_commits(repo_root, email);
    let set_twice = place
        .own()
        .is_some_and(|config| settings.are_set_twice_in(config));
    let settings_elsewhere = match place {
        Place::Own(_) => settings.stronger_than_own().map(SettingsElsewhere::wins),
        Place::Elsewhere(elsewhere) => Some(elsewhere),
    };
    Ok(GitIdentity {
        draw: name.is_none()
            || settings.are_of_this_repository()
            || !email.as_deref().is_some_and(is_known),
        name,
        email,
        source: strongest.map(|found| found.source),
        source_name: strongest.map(|found| found.place.clone()),
        set_twice,
        may_be_unsigned,
        settings_elsewhere,
    })
}

/// The name and email as Git writes them on a commit, which leaves some letters out; `None` where it
/// would refuse to make one. `settings` are `-c` pairs beside those that stand.
pub(crate) fn carried(
    repo_root: &Path,
    surroundings: &Surroundings,
    settings: &[&str],
) -> Result<Option<(String, String)>, String> {
    // Without this Git makes an email up from the computer's name.
    let args = ["-c", "user.useConfigOnly=true", "var", "GIT_AUTHOR_IDENT"];
    let output = surroundings.git(repo_root, LocalRun::Read, &[settings, &args].concat())?;
    if !output.success() {
        return Ok(None);
    }
    let printed = String::from_utf8_lossy(&output.stdout);
    let parsed = printed
        .rsplit_once('>')
        .and_then(|(person, _)| person.split_once(" <"));
    match parsed {
        Some((name, email)) => Ok(Some((name.to_string(), email.to_string()))),
        None => Err(coded("git-command-failed", "git var")),
    }
}

/// `false` before the first commit.
fn is_in_last_commits(repo_root: &Path, email: &str) -> bool {
    let count = format!("--max-count={COMMITS_LOOKED_AT}");
    let args = [
        "log",
        &count,
        "--encoding=UTF-8",
        "--format=%ae",
        "HEAD",
        "--",
    ];
    run_git(repo_root, &args)
        .is_ok_and(|out| out.success && out.stdout.lines().any(|line| line == email))
}

/// Git takes any words for an email, and no service then knows whose commit it is. A computer's own
/// name is a host too.
pub(crate) fn is_address(email: &str) -> bool {
    let parts = email.rsplit_once('@');
    parts.is_some_and(|(person, host)| !person.is_empty() && !host.is_empty())
        && !email.contains(char::is_whitespace)
}

fn set_identity(
    turn: &Turn,
    repo_root: &Path,
    surroundings: &Surroundings,
    name: &str,
    email: &str,
) -> Result<GitIdentitySet, String> {
    let wanted = [(Field::Name, name.trim()), (Field::Email, email.trim())];
    if wanted
        .iter()
        .any(|(_, value)| value.is_empty() || value.contains(char::is_control))
        || !is_address(email.trim())
    {
        return Err(coded("git-identity-invalid", ""));
    }
    let settings = Settings::read(repo_root, surroundings)?;
    let config = match Place::of(repo_root, &settings)? {
        Place::Own(config) => config,
        Place::Elsewhere(elsewhere) => return Ok(GitIdentitySet::Elsewhere(elsewhere)),
    };
    let mut locked = LockedConfig::of(turn, repo_root, surroundings, config)?;
    let undo = Undo::before(&locked, wanted.map(|(field, _)| field.key()))?;
    for (field, value) in wanted {
        locked.set(field.key(), value)?;
    }
    let after = settings.with_local(locked.entries(true)?);
    for (field, value) in wanted {
        for found in [after.author(field), after.committer(field)] {
            let Some(found) = found.filter(|found| found.value.as_deref() != Some(value)) else {
                continue;
            };
            return Ok(GitIdentitySet::Elsewhere(SettingsElsewhere::wins(found)));
        }
    }
    // Git leaves signs at the ends out, so one of signs alone is no name and no email.
    let as_settings = wanted.map(|(field, value)| format!("{}={value}", field.key()));
    let [name, email] = as_settings.each_ref().map(String::as_str);
    match carried(repo_root, surroundings, &["-c", name, "-c", email])? {
        Some((_, email)) if !email.is_empty() => {}
        _ => return Err(coded("git-identity-invalid", "")),
    }
    let undo = undo.after(&locked, wanted.map(|(_, value)| Some(value.to_string())))?;
    locked.take_place()?;
    Ok(GitIdentitySet::Set {
        undo: undo::keep(undo),
        identity: read_identity(repo_root, surroundings)?,
    })
}

fn undo_identity(
    turn: &Turn,
    repo_root: &Path,
    surroundings: &Surroundings,
    number: u32,
) -> Result<GitIdentity, String> {
    let settings = Settings::read(repo_root, surroundings)?;
    let place = Place::of(repo_root, &settings)?;
    let (Some(config), Some(undo)) = (place.own(), undo::kept(number)) else {
        return Err(coded("git-identity-undo-gone", ""));
    };
    if undo.config != config {
        return Err(coded("git-identity-undo-gone", ""));
    }
    let mut locked = LockedConfig::of(turn, repo_root, surroundings, config.to_path_buf())?;
    undo.put_back(&mut locked)?;
    locked.take_place()?;
    undo::forget(number);
    read_identity(repo_root, surroundings)
}
