use super::*;
use crate::git::status::git_status;
use crate::git::test_support::Scratch;
use crate::git::test_support::presses::git_init;
use std::fs;
use std::path::PathBuf;

#[test]
fn host_platform_is_this_computers() {
    assert_eq!(host_platform(), std::env::consts::OS);
}

#[test]
fn git_probe_reports_this_machine_truthfully() {
    let probe = git_probe().unwrap();
    assert!(probe.installed);
    assert!(probe.version.as_deref().unwrap_or("").contains("git"));
}

/// Every file below `folder` with its bytes, and every folder.
fn everything_in(folder: &Path) -> Vec<(PathBuf, Option<Vec<u8>>)> {
    let mut found = Vec::new();
    let mut left = vec![folder.to_path_buf()];
    while let Some(next) = left.pop() {
        for entry in fs::read_dir(&next).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                left.push(path.clone());
                found.push((path, None));
            } else {
                let bytes = fs::read(&path).unwrap();
                found.push((path, Some(bytes)));
            }
        }
    }
    found.sort();
    found
}

/// What everybody who has `repository` as their remote reaches.
fn listed_by_a_remote(scratch: &Scratch, repository: &Path) -> String {
    scratch.git(&["ls-remote", &repository.to_string_lossy()])
}

fn tells_the_page(folder: &Path) -> bool {
    let status = git_status(folder.to_string_lossy().into_owned()).unwrap();
    let status = serde_json::to_value(status).unwrap();
    assert_eq!(status["initialized"], false);
    status["holdsGitData"] == true
}

#[test]
fn no_repository_is_started_in_git_s_own_data() {
    let scratch = Scratch::new("init-in-git-data");
    let beside = scratch.work.parent().unwrap().to_path_buf();
    let bare = beside.join("store.git");
    scratch.git(&["clone", "-q", "--bare", ".", "../store.git"]);
    let hidden = beside.join("hidden");
    fs::create_dir(&hidden).unwrap();
    scratch.git(&["clone", "-q", "--bare", ".", "../hidden/.bare"]);
    fs::write(hidden.join(".git"), "gitdir: ./.bare\n").unwrap();
    let kept = scratch.work.join(".git");

    for (folder, repository, case) in [
        (&bare, &bare, "a bare repository"),
        (&bare.join("refs"), &bare, "a folder inside a bare one"),
        (&kept, &kept, "a .git folder"),
        (&kept.join("refs"), &kept, "a folder inside a .git folder"),
        (&hidden, &hidden, "a folder whose .git names a bare one"),
    ] {
        let before = everything_in(repository);
        let listed = listed_by_a_remote(&scratch, repository);
        assert!(listed.contains("refs/heads/main"), "{case}: {listed}");
        assert!(tells_the_page(folder), "{case}: the page would offer one");

        let refused = git_init(folder.to_string_lossy().into_owned());

        assert_eq!(
            listed_by_a_remote(&scratch, repository),
            listed,
            "{case}: a remote reaches something else"
        );
        assert!(
            everything_in(repository) == before,
            "{case}: something was written"
        );
        let refused = refused.expect_err(case);
        assert!(
            refused.starts_with("git-holds-its-data"),
            "{case}: {refused}"
        );
    }
}

#[test]
fn a_folder_outside_any_repository_still_becomes_one() {
    let folder = crate::test_folder::TestFolder::new("init-plain-folder");
    assert!(!tells_the_page(&folder));
    let started = git_init(folder.to_string_lossy().into_owned()).unwrap();
    assert!(started.initialized);
    assert!(folder.join(".git").is_dir());
}
