//! The environment `git` is spawned with: no setting that conflicts with literal paths or relocates
//! the repository, no prompt, and no fetch on a local read.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;

/// Refused beside `--literal-pathspecs`: `git` stops with an error when both are set. An inherited
/// `GIT_LITERAL_PATHSPECS` goes too: the flag carries it, and `check-ignore`, which refuses it, runs
/// without the flag (`crate::argv`).
const CONFLICTING_PATHSPEC_ENV: [&str; 4] = [
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
];

/// A repository location inherited from the parent (a `git` hook sets them) would point `git` at
/// another repository, index or work tree than the folder `-C` names. `GIT_CONFIG` names the one
/// file `git config` reads, and no other verb obeys it, so a pre-read would look at another config
/// than the run. The last two send what `git` for Windows prints into a file.
const INHERITED_LOCATION_ENV: [&str; 7] = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_CONFIG",
    "GIT_REDIRECT_STDOUT",
    "GIT_REDIRECT_STDERR",
];

/// A local read must never fetch: in a partial clone a missing object is fetched through a
/// transport the repository's config names (`uploadpack`, `core.sshCommand`). The protocol list
/// also covers Git before 2.45. It must not write either ([`NO_OPTIONAL_LOCKS`]).
const LOCAL_READ_ENV: [(&str, &str); 3] = [
    ("GIT_NO_LAZY_FETCH", "1"),
    ("GIT_ALLOW_PROTOCOL", ""),
    NO_OPTIONAL_LOCKS,
];

/// `status` refreshes the index as a side effect and takes `.git/index.lock` to do it, so a read
/// made while the person commits would make their commit fail with "index.lock exists" (git(1)).
/// `diff` does the same and does not obey (`crate::argv`), but the `status` it starts in each
/// submodule does.
const NO_OPTIONAL_LOCKS: (&str, &str) = ("GIT_OPTIONAL_LOCKS", "0");

/// For a question that reaches a remote: it keeps its transports and still writes no index.
pub(crate) fn without_optional_locks(environment: &mut Vec<(OsString, OsString)>) {
    environment.retain(|(name, _)| !is_listed(name, NO_OPTIONAL_LOCKS.0));
    environment.extend(owned(&[NO_OPTIONAL_LOCKS]));
}

/// For a question whose index is its own to write.
pub(crate) fn with_optional_locks(environment: &mut Vec<(OsString, OsString)>) {
    environment.retain(|(name, _)| !is_listed(name, NO_OPTIONAL_LOCKS.0));
}

/// No run may open a window or wait on a terminal nobody watches: a credential helper or
/// `SSH_ASKPASS` would, and so would an editor, which a repository asks a pull for with
/// `branch.<name>.mergeOptions=--edit` and names with `core.editor`. `:` is the editor `git` does
/// not start. `GIT_SSH_COMMAND` is left alone so the person's `core.sshCommand` applies.
const NO_PROMPT_ENV: [(&str, &str); 4] = [
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_ASKPASS", ""),
    ("SSH_ASKPASS", ""),
    ("GIT_EDITOR", ":"),
];

/// The name `git` gives itself for its traces, after the names of every `git` it was started by.
const NESTED_NAME_ENV: &str = "GIT_TRACE2_PARENT_SID";

/// One of the three places `git` traces to. It names itself only when there is one.
const TRACE_ENV: &str = "GIT_TRACE2_PERF";

/// Has `git` tell the programs it starts how deep it is nested ([`NESTED_NAME_ENV`]): `outer/inner`
/// in a `git` that a hook started, and one name in the run itself, which this process's own `git`,
/// if it was started by one, must not come before. The trace goes nowhere unless the person sends
/// it somewhere (git's documentation, "api-trace2"; since 2.22).
pub(crate) fn show_nesting(environment: &mut Vec<(OsString, OsString)>) {
    let is_off = |value: &OsStr| {
        ["", "0", "false"].contains(&value.to_string_lossy().to_ascii_lowercase().as_str())
    };
    environment.retain(|(name, value)| {
        let traces_nowhere = is_listed(name, TRACE_ENV) && is_off(value);
        !is_listed(name, NESTED_NAME_ENV) && !traces_nowhere
    });
    if !environment
        .iter()
        .any(|(name, _)| is_listed(name, TRACE_ENV))
    {
        environment.push((TRACE_ENV.into(), "/dev/null".into()));
    }
}

fn is_listed(name: &OsStr, listed: &str) -> bool {
    if cfg!(windows) {
        name.to_string_lossy().eq_ignore_ascii_case(listed)
    } else {
        name == OsStr::new(listed)
    }
}

fn is_removed(name: &OsStr) -> bool {
    CONFLICTING_PATHSPEC_ENV
        .iter()
        .chain(INHERITED_LOCATION_ENV.iter())
        .chain(NO_PROMPT_ENV.iter().map(|(listed, _)| listed))
        .any(|listed| is_listed(name, listed))
}

fn is_local_read_name(name: &OsStr) -> bool {
    LOCAL_READ_ENV
        .iter()
        .any(|(listed, _)| is_listed(name, listed))
}

fn owned(table: &[(&str, &str)]) -> Vec<(OsString, OsString)> {
    table
        .iter()
        .map(|(name, value)| (OsString::from(name), OsString::from(value)))
        .collect()
}

/// `env` without settings that conflict with literal paths or relocate the repository, and with no
/// prompt. A local read also cannot fetch or take an optional lock. `keeps_transports` is for the
/// runs that must reach a remote: a network verb the caller named as one, and a commit or a merge of
/// the person's, whose hooks are their own and may reach their remote.
pub fn git_env(
    env: impl IntoIterator<Item = (OsString, OsString)>,
    keeps_transports: bool,
) -> Vec<(OsString, OsString)> {
    let mut out: Vec<(OsString, OsString)> = env
        .into_iter()
        .filter(|(name, _)| !is_removed(name))
        .collect();
    out.extend(owned(&NO_PROMPT_ENV));
    if !keeps_transports {
        out.retain(|(name, _)| !is_local_read_name(name));
        out.extend(owned(&LOCAL_READ_ENV));
    }
    out
}

/// This process's environment with `PATH` replaced, so a program a launcher started with a minimal
/// `PATH` still finds the person's `git`. The hardening is applied on top by [`git_env`].
pub fn environment_with_search_path(path: OsString) -> Vec<(OsString, OsString)> {
    let mut environment = without_the_app_image(std::env::vars_os().collect());
    environment.retain(|(name, _)| !is_listed(name, "PATH"));
    environment.push((OsString::from("PATH"), path));
    environment
}

/// An AppImage names the libraries and modules it carries before the person's own, for Atlas alone: a
/// Python that a hook starts would not run with its `PYTHONHOME`. What names nothing else is left out.
fn without_the_app_image(environment: Vec<(OsString, OsString)>) -> Vec<(OsString, OsString)> {
    let mounted = environment.iter().find(|(name, _)| name == "APPDIR");
    let mounted = mounted.map(|(_, folder)| PathBuf::from(folder));
    let Some(mounted) = mounted.filter(|folder| folder.is_absolute()) else {
        return environment;
    };
    let outside = |(name, value): (OsString, OsString)| {
        let parts: Vec<PathBuf> = std::env::split_paths(&value).collect();
        if !parts.iter().any(|part| part.starts_with(&mounted)) {
            return Some((name, value));
        }
        let is_theirs =
            |part: &&PathBuf| !part.as_os_str().is_empty() && !part.starts_with(&mounted);
        let theirs = std::env::join_paths(parts.iter().filter(is_theirs)).ok()?;
        (!theirs.is_empty()).then_some((name, theirs))
    };
    environment.into_iter().filter_map(outside).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn what_an_app_image_carries_for_atlas_reaches_no_program_git_starts() {
        let inherited = pairs(&[
            ("APPDIR", "/tmp/.mount_Atlas1"),
            ("PYTHONHOME", "/tmp/.mount_Atlas1/usr/"),
            (
                "LD_LIBRARY_PATH",
                "/tmp/.mount_Atlas1/usr/lib:/opt/theirs/lib:",
            ),
            ("XDG_DATA_DIRS", "/usr/share:/usr/local/share"),
            ("NOTE", "a::b"),
        ]);
        assert_eq!(
            without_the_app_image(inherited.clone()),
            pairs(&[
                ("LD_LIBRARY_PATH", "/opt/theirs/lib"),
                ("XDG_DATA_DIRS", "/usr/share:/usr/local/share"),
                ("NOTE", "a::b"),
            ])
        );
        let outside_an_app_image = inherited[1..].to_vec();
        assert_eq!(
            without_the_app_image(outside_an_app_image.clone()),
            outside_an_app_image
        );
    }

    fn pairs(items: &[(&str, &str)]) -> Vec<(OsString, OsString)> {
        items
            .iter()
            .map(|(name, value)| (OsString::from(name), OsString::from(value)))
            .collect()
    }

    fn sorted(mut env: Vec<(OsString, OsString)>) -> Vec<(OsString, OsString)> {
        env.sort();
        env
    }

    const INHERITED: [(&str, &str); 12] = [
        ("PATH", "/usr/bin"),
        ("GIT_TRACE", "0"),
        ("GIT_GLOB_PATHSPECS", "1"),
        ("GIT_NOGLOB_PATHSPECS", "1"),
        ("GIT_ICASE_PATHSPECS", "1"),
        ("GIT_DIR", "/elsewhere/.git"),
        ("GIT_WORK_TREE", "/elsewhere"),
        ("GIT_COMMON_DIR", "/elsewhere/.git"),
        ("GIT_INDEX_FILE", "/elsewhere/.git/index"),
        ("GIT_CONFIG", "/elsewhere/config"),
        ("GIT_REDIRECT_STDOUT", "/elsewhere/out"),
        ("GIT_REDIRECT_STDERR", "/elsewhere/err"),
    ];

    const NO_PROMPT: [(&str, &str); 4] = [
        ("GIT_TERMINAL_PROMPT", "0"),
        ("GIT_ASKPASS", ""),
        ("SSH_ASKPASS", ""),
        ("GIT_EDITOR", ":"),
    ];

    #[test]
    fn nesting_is_counted_from_the_run_and_traced_nowhere_the_person_did_not_say() {
        let shown = |given: &[(&str, &str)]| {
            let mut environment = pairs(given);
            show_nesting(&mut environment);
            sorted(environment)
        };
        let nowhere = pairs(&[("GIT_TRACE2_PERF", "/dev/null")]);
        assert_eq!(shown(&[]), nowhere);
        assert_eq!(shown(&[("GIT_TRACE2_PARENT_SID", "outer")]), nowhere);
        assert_eq!(shown(&[("GIT_TRACE2_PERF", "0")]), nowhere);
        let somewhere = [("GIT_TRACE2_PERF", "/tmp/traces")];
        assert_eq!(shown(&somewhere), pairs(&somewhere));
    }

    #[test]
    fn a_local_read_drops_conflicting_and_relocating_settings_and_cannot_fetch() {
        let mut inherited = pairs(&INHERITED);
        inherited.extend(pairs(&[
            ("GIT_LITERAL_PATHSPECS", "1"),
            ("GIT_ASKPASS", "/planted/askpass"),
            ("GIT_EDITOR", "vi"),
        ]));
        let env = git_env(inherited, false);
        assert_eq!(
            sorted(env),
            sorted(pairs(&[
                ("PATH", "/usr/bin"),
                ("GIT_TRACE", "0"),
                ("GIT_TERMINAL_PROMPT", "0"),
                ("GIT_ASKPASS", ""),
                ("SSH_ASKPASS", ""),
                ("GIT_EDITOR", ":"),
                ("GIT_NO_LAZY_FETCH", "1"),
                ("GIT_ALLOW_PROTOCOL", ""),
                ("GIT_OPTIONAL_LOCKS", "0"),
            ]))
        );
    }

    #[test]
    fn the_snapshot_commit_keeps_transports_for_the_persons_own_hooks() {
        let env = git_env(pairs(&INHERITED), true);
        let mut expected = pairs(&[("PATH", "/usr/bin"), ("GIT_TRACE", "0")]);
        expected.extend(pairs(&NO_PROMPT));
        assert_eq!(sorted(env), sorted(expected));
    }

    #[test]
    fn an_inherited_transport_allowance_is_replaced_not_kept() {
        let env = git_env(
            pairs(&[
                ("GIT_ALLOW_PROTOCOL", "ext:file"),
                ("GIT_NO_LAZY_FETCH", "0"),
            ]),
            false,
        );
        let mut expected = pairs(&[
            ("GIT_NO_LAZY_FETCH", "1"),
            ("GIT_ALLOW_PROTOCOL", ""),
            ("GIT_OPTIONAL_LOCKS", "0"),
        ]);
        expected.extend(pairs(&NO_PROMPT));
        assert_eq!(sorted(env), sorted(expected));
    }

    #[test]
    fn an_injected_variable_with_a_similar_name_survives() {
        let env = git_env(pairs(&[("GIT_DIRECTORY", "x"), ("MY_GIT_DIR", "y")]), true);
        assert_eq!(env.len(), 2 + NO_PROMPT.len());
    }
}
