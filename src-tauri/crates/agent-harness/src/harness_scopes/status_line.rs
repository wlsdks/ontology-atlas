//! The status line Claude Code would draw in a folder, on an account. Atlas's own line runs it, so it goes
//! on showing (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception). Of each file
//! only this one entry is taken.

use std::ffi::OsStr;
use std::path::Path;

use serde::Deserialize;
use started_work::OwnStatusLine;

use super::open::{OpenFailure, SettingsBytes, read_settings_below};
use super::paths::{Platform, local_checkout};
use super::{CLAUDE_HOME_FILE, git};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    #[serde(default)]
    status_line: Entry,
}

/// An entry that is there and is not this shape is none Claude Code takes.
#[derive(Default, Deserialize)]
struct Entry {
    command: Option<String>,
}

/// None for a file, or an entry, that is not there.
fn command_in(base: &Path, relative: &[&str]) -> Result<Option<String>, ()> {
    command_of(read_settings_below(base, relative))
}

fn command_of(read: Result<SettingsBytes, OpenFailure>) -> Result<Option<String>, ()> {
    let read = match read {
        Ok(read) => read,
        Err(OpenFailure::Missing) => return Ok(None),
        Err(_) => return Err(()),
    };
    let settings: Settings = serde_json::from_slice(&read.bytes).map_err(|_| ())?;
    Ok(settings.status_line.command)
}

/// A person may keep this file elsewhere and link it here, so its last link is followed.
pub(super) fn settings_of_the_person(folder: &Path) -> Result<SettingsBytes, OpenFailure> {
    let file = folder.join(CLAUDE_HOME_FILE);
    let Ok(real) = confined_files::verbatim::canonicalize(&file) else {
        // A link to nothing is there all the same.
        return read_settings_below(folder, &[CLAUDE_HOME_FILE]);
    };
    let name = real.file_name().and_then(OsStr::to_str);
    let (Some(base), Some(name)) = (real.parent(), name) else {
        return Err(OpenFailure::NotAFile);
    };
    read_settings_below(base, &[name])
}

fn read(home: &Path, folder: &Path, account: Option<&Path>) -> Result<Option<String>, ()> {
    let main_checkout = git::worktree_layout(folder).and_then(|layout| layout.main_checkout);
    let local = local_checkout(Platform::current(), folder, main_checkout.as_deref());
    if let Some(command) = command_in(local, &[".claude", "settings.local.json"])? {
        return Ok(Some(command));
    }
    if let Some(command) = command_in(folder, &[".claude", "settings.json"])? {
        return Ok(Some(command));
    }
    match account {
        Some(account) => command_of(settings_of_the_person(account)),
        None => command_of(settings_of_the_person(&home.join(".claude"))),
    }
}

/// As the files say it now, the nearest first, as Claude Code merges them. Where one cannot be read, or
/// says it another way, nothing is known: a line set over it would hide the person's.
pub fn own_status_line(folder: &Path, account: Option<&Path>) -> OwnStatusLine {
    let Some(home) = machine_calls::home::home_folder() else {
        return OwnStatusLine::Unknown;
    };
    match read(&home, folder, account) {
        Ok(Some(command)) => OwnStatusLine::Command(command),
        Ok(None) => OwnStatusLine::None,
        Err(()) => OwnStatusLine::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::test_folder::TestFolder;

    fn line(command: &str) -> String {
        format!(
            r#"{{"env":{{"KEY":"secret"}},"statusLine":{{"type":"command","command":"{command}","padding":2}}}}"#
        )
    }

    #[test]
    fn the_nearest_settings_name_the_line_and_an_odd_file_names_none() {
        let desk = TestFolder::new("status-line");
        let (home, work, account) = (desk.join("home"), desk.join("work"), desk.join("account"));
        for folder in [&home, &work] {
            fs::create_dir_all(folder.join(".claude")).unwrap();
        }
        fs::create_dir(&account).unwrap();
        let of = |account| read(&home, &work, account);
        assert_eq!(of(None), Ok(None));

        let own = home.join(".claude/settings.json");
        fs::write(&own, line("own")).unwrap();
        assert_eq!(of(None), Ok(Some("own".into())));
        assert_eq!(of(Some(&account)), Ok(None), "another account has its own");
        fs::write(desk.join("dotfiles.json"), line("linked")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(desk.join("dotfiles.json"), account.join("settings.json"))
            .unwrap();
        #[cfg(unix)]
        assert_eq!(of(Some(&account)), Ok(Some("linked".into())));

        fs::write(work.join(".claude/settings.json"), "{}").unwrap();
        assert_eq!(of(None), Ok(Some("own".into())));
        fs::write(work.join(".claude/settings.json"), line("project")).unwrap();
        assert_eq!(of(None), Ok(Some("project".into())));
        let local = work.join(".claude/settings.local.json");
        fs::write(&local, line("local")).unwrap();
        assert_eq!(of(None), Ok(Some("local".into())));

        for odd in [
            "",
            "// a comment\n{}",
            r#"{"statusLine":"ls"}"#,
            r#"{"statusLine":null}"#,
            r#"{"statusLine":{"command":1}}"#,
        ] {
            fs::write(&local, odd).unwrap();
            assert_eq!(of(None), Err(()), "{odd}");
        }
    }
}
