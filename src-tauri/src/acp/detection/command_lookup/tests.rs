use super::*;
#[cfg(not(windows))]
use crate::acp::detection::detect_runtimes;
#[cfg(not(windows))]
use crate::acp::test_support::{empty_dirs, probe_with};
#[cfg(not(windows))]
use std::collections::HashSet;

/// nvm directories hold stale global CLIs the user's shell never runs.
#[cfg(not(windows))]
#[test]
fn a_stale_copy_in_an_old_nvm_version_does_not_beat_the_real_one() {
    let files: HashSet<PathBuf> = [
        "/home/me/.local/bin/claude",                      // the real one
        "/home/me/.nvm/versions/node/v22.15.0/bin/claude", // the stale copy
        "/home/me/.nvm/versions/node/v24.16.0/bin/npx",
    ]
    .iter()
    .map(PathBuf::from)
    .collect();
    let mut dirs = empty_dirs();
    dirs.insert(
        PathBuf::from("/home/me/.nvm/versions/node"),
        vec!["v22.15.0".into(), "v24.16.0".into()],
    );
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(Some(Path::new("/home/me")), None, &probe, None, None);
    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(
        claude.cli_path.as_deref(),
        Some("/home/me/.local/bin/claude"),
        "picked a stale nvm copy, not the binary the user shell runs"
    );
}

/// The same person with an old Node.js in front. A newer one leads the search path, but never by
/// bringing the stale copy with it: the next folder that has only a Node.js moves instead, and with
/// none left nothing moves.
#[cfg(not(windows))]
#[test]
fn a_usable_node_never_brings_a_stale_agent_in_front_of_the_real_one() {
    let nvm = |version: &str| PathBuf::from("/home/me/.nvm/versions/node").join(version);
    let atlas = Path::new("/app/node/bin");
    let mut files: HashSet<PathBuf> = [
        PathBuf::from("/home/me/.local/bin/claude"),
        nvm("v22.15.0/bin/claude"),
        nvm("v22.15.0/bin/node"),
    ]
    .into();
    let mut dirs = empty_dirs();
    dirs.insert(nvm(""), vec!["v22.15.0".into()]);
    // Listed and not executable: the Node.js 20 here does not count.
    dirs.insert(PathBuf::from("/usr/local/bin"), vec!["node".into()]);
    let searched = |files: &HashSet<PathBuf>| {
        let (is_exec, list, read) = probe_with(files, &dirs);
        let probe = FsProbe {
            is_executable: &is_exec,
            list_dir: &list,
            read_text: &read,
            login_ok: &|_, _, _, _| None,
        };
        let home = Some(Path::new("/home/me"));
        let dirs = candidate_bin_dirs(home, None, &probe, None, Some(atlas));
        let found = |name: &str| resolve_command(name, &dirs, &probe);
        (dirs.clone(), found("claude"))
    };
    let real = Some(PathBuf::from("/home/me/.local/bin/claude"));
    let before = |dirs: &[PathBuf], first: &Path| {
        let at = |dir: &Path| dirs.iter().position(|entry| entry == dir);
        at(first) < at(Path::new("/usr/local/bin"))
    };

    let (dirs_now, claude) = searched(&files);
    assert_eq!(claude, real, "the stale copy answers");
    assert!(!before(&dirs_now, &nvm("v22.15.0/bin")));

    files.insert(atlas.join("node"));
    let (dirs_now, claude) = searched(&files);
    assert_eq!(claude, real);
    assert!(
        before(&dirs_now, atlas),
        "Atlas's own Node.js does not lead"
    );

    // A folder whose agent nobody else has hides nothing, so it leads.
    files.remove(&nvm("v22.15.0/bin/claude"));
    files.insert(nvm("v22.15.0/bin/codex"));
    let (dirs_now, claude) = searched(&files);
    assert_eq!(claude, real);
    assert!(before(&dirs_now, &nvm("v22.15.0/bin")));
}

#[test]
fn managed_bin_dir_is_last_so_the_users_own_tool_wins() {
    let probe = FsProbe {
        is_executable: &|_: &Path| true,
        list_dir: &|_: &Path| Vec::new(),
        read_text: &|_: &Path| None,
        login_ok: &|_: &str, _: &Path, _: &[&str], _: &str| None,
    };
    let managed = PathBuf::from("/app-data/managed-node/bin");
    let path = std::env::join_paths([Path::new("/usr/local/bin")]).unwrap();
    let dirs = candidate_bin_dirs(None, Some(&path), &probe, Some(&managed), None);

    assert_eq!(
        dirs.last(),
        Some(&managed),
        "the app-managed directory is not last"
    );
    assert!(dirs.len() > 1);
}

/// npx runs the first `node` it finds. One that does not count gives its place to the first that
/// does; with a usable one in front, the person's order stays as it is.
#[cfg(not(windows))]
#[test]
fn a_node_that_does_not_count_gives_its_place_to_one_that_does() {
    let own = Path::new("/app/node/bin");
    let path = std::env::join_paths(["/mine/tools", "/mine/node", "/mine/later"]).unwrap();
    let first = |usable: &[&str]| {
        let files: HashSet<PathBuf> = usable
            .iter()
            .map(|dir| Path::new(dir).join("node"))
            .collect();
        let mut dirs = empty_dirs();
        for dir in ["/mine/node", "/mine/later"] {
            dirs.insert(PathBuf::from(dir), vec!["node".into()]);
        }
        let (is_exec, list, read) = probe_with(&files, &dirs);
        let probe = FsProbe {
            is_executable: &is_exec,
            list_dir: &list,
            read_text: &read,
            login_ok: &|_, _, _, _| None,
        };
        let found = candidate_bin_dirs(None, Some(&path), &probe, None, Some(own));
        found.into_iter().take(3).collect::<Vec<_>>()
    };
    let paths = |dirs: [&str; 3]| dirs.map(PathBuf::from).to_vec();
    assert_eq!(
        first(&["/mine/node", "/app/node/bin"]),
        paths(["/mine/tools", "/mine/node", "/mine/later"])
    );
    assert_eq!(
        first(&["/app/node/bin"]),
        paths(["/mine/tools", "/app/node/bin", "/mine/node"])
    );
    assert_eq!(
        first(&["/mine/later", "/app/node/bin"]),
        paths(["/mine/tools", "/mine/later", "/mine/node"])
    );
    assert_eq!(
        first(&[]),
        paths(["/mine/tools", "/mine/node", "/mine/later"])
    );
}
