//! Which file a run starts as `git`.
//!
//! Given only a name and a search path of its own, the standard library copies this process with
//! `fork` to look the name up, which costs more than a tenth of a short run; a program named by its
//! path starts without. So the name is looked up here, on the same search path and by the same rule.

use std::ffi::OsString;

use crate::pre_read::Environment;

/// `git` by its path, or by its name where the system has to look for it. `runs_hooks` is for a run
/// whose hooks are the person's own and may expect what the launcher of [`launched`] gives them.
#[cfg(unix)]
pub(crate) fn git_program(environment: &Environment, runs_hooks: bool) -> OsString {
    let search_path = environment.iter().rfind(|(name, _)| name == "PATH");
    let found = search_path.and_then(|(_, folders)| first_in(folders));
    let Some(found) = found else {
        return "git".into();
    };
    #[cfg(target_os = "macos")]
    if !runs_hooks && found == std::path::Path::new(LAUNCHER) {
        return launched(environment).unwrap_or(found).into();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = runs_hooks;
    found.into()
}

/// Windows has its own rules for a name.
#[cfg(not(unix))]
pub(crate) fn git_program(_environment: &Environment, _runs_hooks: bool) -> OsString {
    "git".into()
}

/// The first `git` this process may start. `None` as well where only the system can tell: a folder
/// on the way that is not a whole path is one below wherever the run starts, and a file that some
/// may start and others may not is passed over for whoever may not.
#[cfg(unix)]
fn first_in(folders: &std::ffi::OsStr) -> Option<std::path::PathBuf> {
    std::env::split_paths(folders)
        .take_while(|folder| folder.is_absolute())
        .map(|folder| folder.join("git"))
        .find(|program| may_start(program))
        .filter(|program| modes(program) == 0o111)
}

#[cfg(unix)]
fn may_start(program: &std::path::Path) -> bool {
    modes(program) != 0
}

/// Who may start `program`: its owner, its group and everyone else, a bit each.
#[cfg(unix)]
fn modes(program: &std::path::Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(program)
        .ok()
        .filter(std::fs::Metadata::is_file)
        .map_or(0, |found| found.permissions().mode() & 0o111)
}

/// Apple's stand-in for the `git` of its developer tools: it finds out where they are, then starts
/// theirs, for about two thirds of what that one takes itself, every time.
#[cfg(target_os = "macos")]
const LAUNCHER: &str = "/usr/bin/git";

/// The `git` the launcher starts, asked of that one once. `None` where it does not say, and once
/// the tools are gone.
#[cfg(target_os = "macos")]
fn launched(environment: &Environment) -> Option<std::path::PathBuf> {
    use std::path::PathBuf;
    static LAUNCHED: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    let ask = || {
        let folder = crate::pre_read::printed_by(LAUNCHER, "--exec-path", environment)?;
        Some(folder.join("git"))
    };
    // One cut short says nothing of the next.
    let launched = match (LAUNCHED.get(), crate::last_moment()) {
        (None, Some(_)) => ask().inspect(|found| {
            let _ = LAUNCHED.set(Some(found.clone()));
        }),
        _ => LAUNCHED.get_or_init(ask).clone(),
    };
    launched.filter(|program| may_start(program))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;

    fn program(search_path: String) -> OsString {
        git_program(&[("PATH".into(), search_path.into())], true)
    }

    #[test]
    fn the_program_is_the_one_the_system_would_find_by_name() {
        let base = tempfile::tempdir().expect("folder");
        let folder = |name: &str, mode: Option<u32>| {
            let folder = base.path().join(name);
            std::fs::create_dir(&folder).expect("folder");
            if let Some(mode) = mode {
                let git = folder.join("git");
                std::fs::write(&git, format!("#!/bin/sh\necho {name}\n")).expect("program");
                let mode = std::fs::Permissions::from_mode(mode);
                std::fs::set_permissions(&git, mode).expect("mode");
            }
            folder.to_string_lossy().into_owned()
        };
        let (none, text) = (folder("none", None), folder("text", Some(0o644)));
        let (first, second) = (folder("first", Some(0o755)), folder("second", Some(0o755)));
        std::fs::create_dir(Path::new(&none).join("git")).expect("a folder of that name");
        for (search_path, expected) in [
            (format!("{none}:{text}:{first}:{second}"), "first"),
            (format!("{second}:{first}"), "second"),
        ] {
            let found = program(search_path.clone());
            assert_eq!(found, *base.path().join(expected).join("git"));
            let by_name = std::process::Command::new("git")
                .env("PATH", search_path)
                .output();
            let said = by_name.expect("git").stdout;
            assert_eq!(String::from_utf8_lossy(&said).trim(), expected);
        }
        // One that its owner may not start and others may: passed over for this owner.
        let others = folder("others", Some(0o655));
        let search_path = format!("{others}:{first}");
        assert_eq!(program(search_path.clone()), "git");
        let by_name = std::process::Command::new("git")
            .env("PATH", search_path)
            .output();
        assert_eq!(by_name.expect("git").stdout, b"first\n");
        // Left to the system: it knows the folder a run starts in, and says that there is none.
        assert_eq!(program(format!("here:{first}")), "git");
        assert_eq!(program(format!("{none}:{text}")), "git");
        assert_eq!(git_program(&[], true), "git");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn apples_launcher_is_passed_by_for_the_git_it_starts_but_not_where_hooks_run() {
        let environment = [(OsString::from("PATH"), OsString::from("/usr/bin"))];
        assert_eq!(git_program(&environment, true), LAUNCHER);
        let program = git_program(&environment, false);
        assert_ne!(program, LAUNCHER, "the developer tools are there");
        let version = |program: &std::ffi::OsStr| {
            let said = std::process::Command::new(program)
                .arg("--version")
                .output();
            String::from_utf8_lossy(&said.expect("git").stdout).into_owned()
        };
        assert_eq!(version(&program), version(LAUNCHER.as_ref()));
    }
}
