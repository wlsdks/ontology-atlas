//! The permission mode a new session of Claude Code would start in, by the same rule as the row of
//! Guardrails. A panel names it to leave plan mode, which Claude Code else brings back as a conversation goes on.
//! Of each file only the modes are taken.

use std::path::{Path, PathBuf};

use super::open::{OpenFailure, SettingsBytes, read_settings_below};
use super::parse::parse_claude_settings;
use super::paths::{Base, Platform, Scope, local_checkout, scope_locations};
use super::skip_asking::fields::{Mode, SkipFields};
use super::skip_asking::mode_of_a_start;
use super::status_line::settings_of_the_person;
use super::{Host, git};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartMode {
    Asks,
    AcceptsEdits,
    Plans,
    Auto,
    DeniesWhatWouldAsk,
    BypassesPermissions,
}

pub(super) const LOCAL: &[&str] = &[".claude", "settings.local.json"];
pub(super) const PROJECT: &[&str] = &[".claude", "settings.json"];

type Fields = Option<SkipFields>;

/// `Err` for a file that is there and cannot be read as settings.
fn fields_of(read: Result<SettingsBytes, OpenFailure>) -> Result<Fields, ()> {
    match read {
        Ok(read) => parse_claude_settings(&read.bytes)
            .map(|parsed| Some(parsed.skip))
            .ok_or(()),
        Err(OpenFailure::Missing) => Ok(None),
        Err(_) => Err(()),
    }
}

/// Where a run in `folder` reads [`LOCAL`]: at the repository's root, and one that an earlier version left where
/// it started.
pub(super) fn local_places(folder: &Path) -> Vec<PathBuf> {
    let main_checkout = git::worktree_layout(folder).and_then(|layout| layout.main_checkout);
    let local = local_checkout(Platform::current(), folder, main_checkout.as_deref());
    let mut places: Vec<_> = git::root_of(local).into_iter().collect();
    places.extend([local.to_path_buf(), folder.to_path_buf()]);
    places
}

/// Of two that name a mode the root's counts, and either turns auto mode off.
fn local_fields(folder: &Path) -> Result<Fields, ()> {
    let mut found: Fields = None;
    for place in local_places(folder) {
        let Some(fields) = fields_of(read_settings_below(&place, LOCAL))? else {
            continue;
        };
        found = Some(match found {
            None => fields,
            Some(nearer) => SkipFields {
                default_mode: nearer.default_mode.or(fields.default_mode),
                disable_auto_mode: nearer.disable_auto_mode.or(fields.disable_auto_mode),
                ..nearer
            },
        });
    }
    Ok(found)
}

fn read(
    managed: Option<(&Path, &[&str])>,
    folder: &Path,
    account: &Path,
    ran: Option<&str>,
) -> Option<StartMode> {
    let managed = managed.map_or(Ok(None), |(base, file)| {
        fields_of(read_settings_below(base, file))
    });
    let files = [
        (Scope::Managed, managed.ok()?),
        (Scope::Local, local_fields(folder).ok()?),
        (
            Scope::Project,
            fields_of(read_settings_below(folder, PROJECT)).ok()?,
        ),
        (
            Scope::User,
            fields_of(settings_of_the_person(account)).ok()?,
        ),
    ];
    Some(match mode_of_a_start(&files, ran)? {
        Mode::Manual => StartMode::Asks,
        Mode::AcceptEdits => StartMode::AcceptsEdits,
        Mode::Plan => StartMode::Plans,
        Mode::Auto => StartMode::Auto,
        Mode::DontAsk => StartMode::DeniesWhatWouldAsk,
        Mode::BypassPermissions => StartMode::BypassesPermissions,
    })
}

/// In `folder`, for the account whose settings stand in `account` and the version `ran` of Claude Code. It
/// asks where a file cannot be read or names what is not known here: that is never less than the person's own.
pub fn own_start_mode(folder: &Path, account: &Path, ran: Option<&str>) -> StartMode {
    let host = Host::current();
    let locations = scope_locations(host.platform);
    let managed = locations.iter().find(|one| one.base == Base::ClaudeManaged);
    let managed = host
        .claude_managed
        .as_deref()
        .zip(managed.map(|one| one.relative));
    read(managed, folder, account, ran).unwrap_or(StartMode::Asks)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::test_folder::TestFolder;

    struct Files {
        desk: TestFolder,
    }

    impl Files {
        fn new() -> Self {
            let desk = TestFolder::new("start-mode");
            for folder in ["work/.claude", "account", "managed"] {
                fs::create_dir_all(desk.join(folder)).unwrap();
            }
            Self { desk }
        }

        fn mode(&self) -> Option<StartMode> {
            self.mode_of(Some("2.1.358"))
        }

        fn mode_of(&self, ran: Option<&str>) -> Option<StartMode> {
            let managed = self.desk.join("managed");
            let managed = Some((managed.as_path(), &["settings.json"][..]));
            let (work, account) = (self.desk.join("work"), self.desk.join("account"));
            read(managed, &work, &account, ran)
        }

        fn says(&self, file: &str, permissions: &str) {
            let text = format!(r#"{{"permissions":{permissions}}}"#);
            fs::write(self.desk.join(file), text).unwrap();
        }
    }

    #[test]
    fn the_file_that_counts_most_names_the_mode() {
        let files = Files::new();
        for (file, word, is) in [
            ("account/settings.json", "auto", StartMode::Auto),
            (
                "work/.claude/settings.json",
                "dontAsk",
                StartMode::DeniesWhatWouldAsk,
            ),
            (
                "work/.claude/settings.local.json",
                "acceptEdits",
                StartMode::AcceptsEdits,
            ),
            ("managed/settings.json", "plan", StartMode::Plans),
        ] {
            files.says(file, &format!(r#"{{"defaultMode":"{word}"}}"#));
            assert_eq!(files.mode(), Some(is), "{file}");
        }
    }

    #[test]
    fn where_no_file_names_one_it_is_the_built_in_of_the_version_that_ran() {
        let files = Files::new();
        for (ran, is) in [
            (Some("2.1.282"), StartMode::Asks),
            (Some("2.1.283"), StartMode::Auto),
            (Some("2.1.284"), StartMode::Auto),
            (Some("2.1.285"), StartMode::Asks),
            (Some("2.1.325"), StartMode::Asks),
            (Some("2.1.326"), StartMode::Auto),
            (Some("2.2.0"), StartMode::Auto),
            (Some("3.0.300"), StartMode::Auto),
            (Some("2.1"), StartMode::Asks),
            (Some("2.1.358-beta"), StartMode::Asks),
            (None, StartMode::Asks),
        ] {
            assert_eq!(files.mode_of(ran), Some(is), "{ran:?}");
        }
        files.says("account/settings.json", r#"{"disableAutoMode":"disable"}"#);
        assert_eq!(files.mode(), Some(StartMode::Asks), "turned off");
        files.says("account/settings.json", r#"{"defaultMode":"auto"}"#);
        assert_eq!(files.mode_of(None), Some(StartMode::Auto), "named");
    }

    #[test]
    fn a_repository_loosens_nothing_and_what_is_not_understood_names_no_mode() {
        let files = Files::new();
        let project = "work/.claude/settings.json";
        files.says(project, r#"{"defaultMode":"bypassPermissions"}"#);
        assert_eq!(files.mode(), Some(StartMode::Asks));
        files.says(
            "account/settings.json",
            r#"{"defaultMode":"bypassPermissions"}"#,
        );
        assert_eq!(files.mode(), Some(StartMode::BypassesPermissions));
        files.says(project, r#"{"defaultMode":"a mode of tomorrow"}"#);
        assert_eq!(files.mode(), None);
        fs::write(files.desk.join(project), "{").unwrap();
        assert_eq!(files.mode(), None);
        files.says(project, r#"{"disableAutoMode":"disable"}"#);
        files.says("account/settings.json", r#"{"defaultMode":"auto"}"#);
        assert_eq!(files.mode(), Some(StartMode::Asks));
    }
}
