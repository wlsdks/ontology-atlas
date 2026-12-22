//! Whether this repository has programs that Git runs at a commit or before a push.

use std::collections::BTreeMap;
use std::fs::Metadata;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::coded_error::coded;
use crate::git::held_files::readable;
use crate::git::runner::{run_git, run_git_with_input};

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
        let folder = folder(repo_root)?;
        let configured = configured(repo_root)?;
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

/// Where the hook files are. The setting is read from the person's and the repository's own config:
/// Atlas's runs carry another value for themselves, under the `command` scope.
fn folder(repo_root: &Path) -> Result<PathBuf, String> {
    let ask = [
        "config",
        "--type=path",
        "--show-scope",
        "-z",
        "--get-all",
        "core.hooksPath",
    ];
    // It ends with an error, too, when the setting is nowhere.
    let answer = run_git_with_input(repo_root, &ask, b"")?;
    let own = pairs(&answer.stdout).filter(|(scope, _)| scope != "command");
    if let Some((_, folder)) = own.last() {
        return Ok(repo_root.join(folder));
    }
    let common = run_git(repo_root, &["rev-parse", "--git-common-dir"])?;
    if !common.success {
        return Err(coded("git-command-failed", common.stderr));
    }
    let common = common.stdout.trim_end_matches(['\r', '\n']);
    Ok(repo_root.join(common).join("hooks"))
}

/// The events of the hooks that a config names (`hook.<name>.event`), as newer Gits run them.
fn configured(repo_root: &Path) -> Result<Vec<String>, String> {
    let ask = [
        "config",
        "--show-scope",
        "-z",
        "--get-regexp",
        r"^hook\..*\.(event|enabled)$",
    ];
    let answer = run_git_with_input(repo_root, &ask, b"")?;
    let mut by_name: BTreeMap<String, (Vec<String>, bool)> = BTreeMap::new();
    for (scope, line) in pairs(&answer.stdout) {
        let (key, value) = line.split_once('\n').unwrap_or((&line, "true"));
        let Some((name, variable)) = key.rsplit_once('.') else {
            continue;
        };
        if scope == "command" {
            continue;
        }
        let (events, enabled) = by_name
            .entry(name.to_string())
            .or_insert_with(|| (Vec::new(), true));
        match variable {
            // An empty value takes back the ones before it.
            "event" if value.is_empty() => events.clear(),
            "event" => events.push(value.to_string()),
            _ => *enabled = !matches!(value, "false" | "no" | "off" | "0"),
        }
    }
    let run = by_name.into_values().filter(|(_, enabled)| *enabled);
    Ok(run.flat_map(|(events, _)| events).collect())
}

/// The scope and the value of each line of `--show-scope -z`.
fn pairs(answer: &[u8]) -> impl Iterator<Item = (String, String)> {
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    std::iter::from_fn(move || Some((fields.next()?, fields.next()?)))
}
