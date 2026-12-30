use std::path::Path;
use std::time::Duration;

use act_door::Turn;
use atlas_contract::ByteSize;
use git_calls::own_commit::has_identity;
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

/// Makes a folder, a repository in it and an empty first commit, and lets Atlas read it. The commit is
/// Atlas's own: it carries the person's name and starts no hook.
pub(crate) fn made(
    turn: &Turn,
    projects: &NewProjects,
    folder: &Path,
) -> Result<(), NewProjectFailure> {
    make_folder(folder)?;
    if let Err(failed) = filled(turn, folder) {
        // Made a moment ago by the `git init` above, and by nobody else.
        let _ = std::fs::remove_dir_all(folder.join(".git"));
        return Err(gave_up(projects, folder, failed));
    }
    projects.ends(None, None);
    grant_made_project(folder);
    Ok(())
}

fn filled(turn: &Turn, folder: &Path) -> Result<(), (NewProjectFailure, Option<String>)> {
    let run = |args: &[&str], verb: &str| match run_git_write(turn, folder, args) {
        Ok(run) if run.success => Ok(()),
        Ok(run) => Err(why(&run, verb)),
        Err(code) => Err(not_run(&code)),
    };
    run(&["init", "--quiet"], "init")?;
    // Asked in the repository, as the person's settings may name them by its place.
    if !has_identity(folder, &[]).map_err(|code| not_run(&code))? {
        return Err((NewProjectFailure::NoIdentity, None));
    }
    let commit = ["commit", "--quiet", "--allow-empty", "-m", FIRST_COMMIT];
    run(&as_own_run(&commit), "commit")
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
        _ if said.as_deref().is_some_and(is_cut_off) => (NewProjectFailure::NotReached, said),
        _ => (NewProjectFailure::GitRefused, said),
    }
}

/// Whether Git says over `https` that no way leads to the host, as on a computer that is offline.
fn is_cut_off(said: &str) -> bool {
    said.contains("Could not resolve host") || said.contains("Failed to connect to")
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
