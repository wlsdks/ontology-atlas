//! Whether this repository has programs that Git runs at a commit or before a push.

use std::collections::BTreeMap;
use std::fs::Metadata;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::runner::{run_git, run_git_with_input};
use atlas_contract::coded_error::coded;
use shown_changes::held_files::readable;

/// Those Git runs for `git commit`, in their order.
const AT_A_COMMIT: [&str; 4] = [
    "pre-commit",
    "prepare-commit-msg",
    "commit-msg",
    "post-commit",
];
const BEFORE_A_PUSH: &str = "pre-push";

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Hooks {
    commit: bool,
    pre_push: bool,
}

impl Hooks {
    pub(super) fn read(repo_root: &Path) -> Result<Self, String> {
        let settings = settings(repo_root)?;
        let folder = folder(repo_root, &settings)?;
        let configured = configured(&settings);
        let runs = |event: &str| {
            let named = configured.iter().any(|named| named == event);
            named || std::fs::metadata(folder.join(event)).is_ok_and(|file| is_run(&file))
        };
        Ok(Self {
            commit: AT_A_COMMIT.into_iter().any(runs),
            pre_push: runs(BEFORE_A_PUSH),
        })
    }
}

/// Git leaves a hook alone that may not be run, and says so.
#[cfg(unix)]
fn is_run(file: &Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    file.is_file() && file.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn is_run(file: &Metadata) -> bool {
    file.is_file()
}

const FOLDER: &str = "core.hookspath";

/// The keys and values about hooks in the person's and the repository's own config, in the order Git
/// reads them. Atlas's runs carry other values for themselves, under the `command` scope.
fn settings(repo_root: &Path) -> Result<Vec<(String, String)>, String> {
    let ask = [
        "config",
        "--show-scope",
        "-z",
        "--get-regexp",
        r"^(core\.hookspath|hook\..*\.(event|enabled))$",
    ];
    // It ends with an error, too, when no such setting is anywhere.
    let answer = run_git_with_input(repo_root, &ask, b"")?;
    let own = pairs(&answer.stdout).filter(|(scope, _)| scope != "command");
    let settings = own.map(|(_, line)| {
        let (key, value) = line.split_once('\n').unwrap_or((&line, "true"));
        (key.to_string(), value.to_string())
    });
    Ok(settings.collect())
}

/// Where the hook files are.
fn folder(repo_root: &Path, settings: &[(String, String)]) -> Result<PathBuf, String> {
    if settings.iter().any(|(key, _)| key == FOLDER) {
        // Asked for again, as only Git spells out a `~` in it.
        let ask = [
            "config",
            "--type=path",
            "--show-scope",
            "-z",
            "--get-all",
            FOLDER,
        ];
        let answer = run_git_with_input(repo_root, &ask, b"")?;
        let own = pairs(&answer.stdout).filter(|(scope, _)| scope != "command");
        if let Some((_, folder)) = own.last() {
            return Ok(repo_root.join(folder));
        }
    }
    let common = run_git(repo_root, &["rev-parse", "--git-common-dir"])?;
    if !common.success {
        return Err(coded("git-command-failed", common.stderr));
    }
    let common = common.stdout.trim_end_matches(['\r', '\n']);
    Ok(repo_root.join(common).join("hooks"))
}

/// The events of the hooks that a config names (`hook.<name>.event`), as newer Gits run them.
fn configured(settings: &[(String, String)]) -> Vec<String> {
    let mut by_name: BTreeMap<&str, (Vec<&str>, bool)> = BTreeMap::new();
    for (key, value) in settings.iter().filter(|(key, _)| key != FOLDER) {
        let Some((name, variable)) = key.rsplit_once('.') else {
            continue;
        };
        let (events, enabled) = by_name.entry(name).or_insert_with(|| (Vec::new(), true));
        match variable {
            // An empty value takes back the ones before it.
            "event" if value.is_empty() => events.clear(),
            "event" => events.push(value),
            _ => *enabled = !matches!(value.as_str(), "false" | "no" | "off" | "0"),
        }
    }
    let run = by_name.into_values().filter(|(_, enabled)| *enabled);
    run.flat_map(|(events, _)| events)
        .map(str::to_string)
        .collect()
}

/// The scope and the value of each line of `--show-scope -z`.
fn pairs(answer: &[u8]) -> impl Iterator<Item = (String, String)> {
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    std::iter::from_fn(move || Some((fields.next()?, fields.next()?)))
}
