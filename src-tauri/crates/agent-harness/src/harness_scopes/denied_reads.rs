//! What the settings of a run keep Claude Code from reading, as patterns below its folder. A saved copy of the
//! rules is made without those files (`.claude/rules/surface-exceptions-workshop.md`). Of each file only
//! `permissions.deny` is taken.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::ProbeFolder;
use serde::Deserialize;
use serde_json::Value;

use super::Host;
use super::open::{OpenFailure, SettingsBytes, read_settings_below};
use super::paths::{Base, scope_locations};
use super::start_mode::{LOCAL, PROJECT, local_places};
use super::status_line::settings_of_the_person;

#[derive(Default, Deserialize)]
struct Settings {
    #[serde(default)]
    permissions: Permissions,
}

#[derive(Default, Deserialize)]
struct Permissions {
    #[serde(default)]
    deny: Vec<Value>,
}

/// Whose file it is. A `/` alone begins at the folder of the project's own, and nowhere in the person's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Of {
    TheRun,
    ThePerson,
}

fn pattern_of(rule: &str, of: Of, home: &Path) -> Option<String> {
    let named = rule.strip_prefix("Read")?;
    if named.is_empty() {
        return Some("**".into());
    }
    let pattern = named.strip_prefix('(')?.strip_suffix(')')?;
    if let Some(below) = pattern.strip_prefix("~/") {
        return Some(format!("/{}/{below}", home.to_str()?));
    }
    let is_of_no_folder =
        of == Of::ThePerson && pattern.starts_with('/') && !pattern.starts_with("//");
    (!is_of_no_folder).then(|| pattern.to_owned())
}

/// `Err` for a file that is there and cannot be read as settings.
fn denied_in(read: Result<SettingsBytes, OpenFailure>) -> Result<Vec<String>, ()> {
    let read = match read {
        Ok(read) => read,
        Err(OpenFailure::Missing) => return Ok(Vec::new()),
        Err(_) => return Err(()),
    };
    let settings: Settings = serde_json::from_slice(&read.bytes).map_err(|_| ())?;
    let rules = settings.permissions.deny.into_iter();
    Ok(rules
        .filter_map(|rule| rule.as_str().map(str::to_owned))
        .collect())
}

/// The files that an administrator splits the managed settings into. None where the folder is not there.
fn parts_of(folder: &Path) -> Result<Vec<String>, ()> {
    if let Err(error) = std::fs::symlink_metadata(folder)
        && error.kind() == io::ErrorKind::NotFound
    {
        return Ok(Vec::new());
    }
    let names = ProbeFolder::open(folder).and_then(|folder| folder.names(""));
    let names = names.map_err(|_| ())?.into_iter();
    let names = names.map(|name| name.into_string().map_err(|_| ()));
    let is_part = |name: &String| Path::new(name).extension().is_some_and(|it| it == "json");
    names
        .filter(|name| name.as_ref().map_or(true, is_part))
        .collect()
}

fn read(
    managed: Option<(&Path, &[&str])>,
    home: &Path,
    folder: &Path,
    account: Option<&Path>,
) -> Result<Vec<String>, String> {
    let mut files: Vec<(PathBuf, Of, Result<Vec<String>, ()>)> = Vec::new();
    if let Some((base, file)) = managed {
        let named = file.iter().fold(base.to_owned(), |at, part| at.join(part));
        files.push((
            named.clone(),
            Of::TheRun,
            denied_in(read_settings_below(base, file)),
        ));
        let beside = named.with_extension("d");
        for part in parts_of(&beside).map_err(|()| beside.to_string_lossy().into_owned())? {
            let read = denied_in(read_settings_below(&beside, &[&part]));
            files.push((beside.join(&part), Of::TheRun, read));
        }
    }
    for place in local_places(folder) {
        let read = denied_in(read_settings_below(&place, LOCAL));
        files.push((LOCAL.iter().collect(), Of::TheRun, read));
    }
    let of_the_project = denied_in(read_settings_below(folder, PROJECT));
    files.push((PROJECT.iter().collect(), Of::TheRun, of_the_project));
    let own = account.map_or_else(|| home.join(".claude"), Path::to_owned);
    let of_the_person = denied_in(settings_of_the_person(&own));
    files.push((own.join("settings.json"), Of::ThePerson, of_the_person));

    let mut patterns = Vec::new();
    for (file, of, denied) in files {
        let denied = denied.map_err(|()| file.to_string_lossy().into_owned())?;
        let of_it = denied.iter().filter_map(|rule| pattern_of(rule, of, home));
        patterns.extend(of_it);
    }
    Ok(patterns)
}

/// For a run in `folder` on `account`, or on the terminal's own. `Err` names the settings that could not be
/// read: what they deny is not known then.
pub fn denied_reads(folder: &Path, account: Option<&Path>) -> Result<Vec<String>, String> {
    let home = machine_calls::home::home_folder().ok_or("~")?;
    let host = Host::current();
    let locations = scope_locations(host.platform);
    let managed = locations.iter().find(|one| one.base == Base::ClaudeManaged);
    let managed = host
        .claude_managed
        .as_deref()
        .zip(managed.map(|one| one.relative));
    read(managed, &home, folder, account)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::json;

    use super::*;
    use crate::test_folder::TestFolder;

    #[test]
    fn every_settings_file_of_a_run_counts_and_one_that_cannot_be_read_is_named() {
        let desk = TestFolder::new("denied-reads");
        let at = |name: &str| desk.join(name);
        let [home, work, account, managed] = ["home", "work", "account", "managed"].map(at);
        for folder in [
            &home.join(".claude"),
            &work.join(".claude"),
            &account,
            &managed,
        ] {
            fs::create_dir_all(folder).unwrap();
        }
        let of = |account| {
            read(
                Some((&managed, &["managed-settings.json"])),
                &home,
                &work,
                account,
            )
        };
        assert_eq!(of(None), Ok(vec![]));

        let denies = |file: &Path, rules: &[&str]| {
            let text = json!({ "env": { "KEY": "secret" }, "permissions": { "deny": rules } });
            fs::write(file, text.to_string()).unwrap();
        };
        denies(&managed.join("managed-settings.json"), &["Read(m.md)"]);
        denies(
            &work.join(".claude/settings.local.json"),
            &["Read(/l.md)", "Bash"],
        );
        denies(
            &work.join(".claude/settings.json"),
            &["Read(./p/**)", "Edit(e.md)"],
        );
        let split = managed.join("managed-settings.d");
        fs::create_dir(&split).unwrap();
        denies(&split.join("10-more.json"), &["Read(split.md)"]);
        fs::write(split.join("notes.txt"), "no settings").unwrap();
        let own = [
            "Read(/u.md)",
            "Read(u.md)",
            "Read(//abs/u.md)",
            "Read(~/u.md)",
        ];
        denies(&home.join(".claude/settings.json"), &own);
        denies(&account.join("settings.json"), &["Read", "ReadMe(x)"]);
        let of_the_run = ["m.md", "split.md", "/l.md", "./p/**"].map(str::to_owned);
        let in_the_home = format!("/{}/u.md", home.display());
        let of_the_person = ["u.md".to_owned(), "//abs/u.md".to_owned(), in_the_home];
        let found = of(None).unwrap();
        assert!(of_the_run.iter().all(|one| found.contains(one)));
        assert!(
            found.ends_with(&of_the_person) && !found.contains(&"/u.md".to_owned()),
            "{found:?}"
        );
        assert_eq!(of(Some(&account)).unwrap().last().unwrap(), "**");

        fs::write(split.join("20-odd.json"), "{").unwrap();
        assert!(of(None).unwrap_err().ends_with("20-odd.json"));
        fs::remove_file(split.join("20-odd.json")).unwrap();
        let of_the_project: PathBuf = PROJECT.iter().collect();
        for odd in [
            "",
            "// a comment\n{}",
            r#"{"permissions":{"deny":"Read(x)"}}"#,
        ] {
            fs::write(work.join(".claude/settings.json"), odd).unwrap();
            let unread = of(None).unwrap_err();
            assert_eq!(Path::new(&unread), of_the_project, "{odd}");
        }
    }
}
