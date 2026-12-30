use std::path::Path;
use std::time::Duration;

use act_door::Turn;
use atlas_contract::ByteSize;
use granted_vault::grant_made_project;
use hardened_git::as_own_run;

use super::{Address, CannotMake, NewProjectFailure, NewProjects};
use crate::classify::{classified_error_string, classify_git_error, git_error_text};
use crate::runner::{GitRun, StoppableRun, run_git_write, run_network_git_until};

/// A large repository over a slow line; the person can stop it before.
const LONGEST_CLONE: Duration = Duration::from_hours(2);
const FIRST_COMMIT: &str = "Start the project";

/// Clones into a folder that Atlas makes for it, and lets Atlas read it.
pub(crate) fn cloned(
    turn: &Turn,
    projects: &NewProjects,
    address: &Address,
    folder: &Path,
) -> Result<(), NewProjectFailure> {
    make_folder(folder)?;
    projects.begins(folder);
    // Into the folder it stands in, so that Git reads no settings of another one.
    let clone = ["clone", "--quiet", "--", address.whole(), "."];
    let stop = || projects.is_stopped();
    let ran = run_network_git_until(turn, folder, &clone, LONGEST_CLONE, &stop);
    let failed = match ran {
        Ok(StoppableRun::Finished(run)) if run.success => {
            projects.ends(None, None);
            grant_made_project(folder);
            return Ok(());
        }
        Ok(StoppableRun::Stopped) => (NewProjectFailure::Stopped, None),
        Ok(StoppableRun::Finished(run)) => why(&run, "clone"),
        Err(code) => not_run(&code),
    };
    Err(gave_up(projects, folder, failed))
}

/// Makes a folder, a repository in it and an empty first commit, and lets Atlas read it.
pub(crate) fn made(
    turn: &Turn,
    projects: &NewProjects,
    folder: &Path,
) -> Result<(), NewProjectFailure> {
    make_folder(folder)?;
    let commit = as_own_run(&["commit", "--quiet", "--allow-empty", "-m", FIRST_COMMIT]);
    for (args, verb) in [(vec!["init", "--quiet"], "init"), (commit, "commit")] {
        let failed = match run_git_write(turn, folder, &args) {
            Ok(run) if run.success => continue,
            Ok(run) => why(&run, verb),
            Err(code) => not_run(&code),
        };
        return Err(gave_up(projects, folder, failed));
    }
    projects.ends(None, None);
    grant_made_project(folder);
    Ok(())
}

/// Makes it, where nothing stands there: of two that make one name, one is refused.
fn make_folder(folder: &Path) -> Result<(), NewProjectFailure> {
    std::fs::create_dir(folder).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            return NewProjectFailure::Cannot(CannotMake::Taken);
        }
        log::warn!("no folder was made for a new project: {error}");
        NewProjectFailure::NotWritten
    })
}

/// Git takes back what it wrote as it fails or is ended. What it left stays, and is named.
fn gave_up(
    projects: &NewProjects,
    folder: &Path,
    (failure, said): (NewProjectFailure, Option<String>),
) -> NewProjectFailure {
    let is_gone = std::fs::remove_dir(folder).is_ok() || folder.symlink_metadata().is_err();
    projects.ends(said, (!is_gone).then(|| folder.to_path_buf()));
    failure
}

fn why(run: &GitRun, verb: &str) -> (NewProjectFailure, Option<String>) {
    let coded = classified_error_string(&classify_git_error(&git_error_text(run), verb));
    let (code, said) = coded.split_once(": ").unwrap_or((&coded, ""));
    let said = said.trim();
    let said = (!said.is_empty()).then(|| said.to_string());
    match code {
        "remote-auth" => (NewProjectFailure::SignInRefused, said),
        "remote-unreachable" => (NewProjectFailure::NotReached, said),
        _ => (NewProjectFailure::GitRefused, said),
    }
}

/// `code` is of a run that gave no output.
fn not_run(code: &str) -> (NewProjectFailure, Option<String>) {
    let (code, said) = code.split_once(':').unwrap_or((code, ""));
    match code {
        "git-network-timeout" => (NewProjectFailure::TooLong, None),
        "git-not-runnable" => (NewProjectFailure::NoGit, None),
        _ => {
            let said = said.trim();
            let said = (!said.is_empty()).then(|| said.to_string());
            (NewProjectFailure::GitRefused, said)
        }
    }
}

/// How much Git has downloaded into `folder`: the pack it is writing.
pub(super) fn received(folder: &Path) -> ByteSize {
    let packs = std::fs::read_dir(folder.join(".git/objects/pack"));
    let sizes = packs.into_iter().flatten().flatten().filter_map(|entry| {
        let file = entry.metadata().ok().filter(std::fs::Metadata::is_file)?;
        Some(file.len())
    });
    ByteSize::of(sizes.sum())
}
