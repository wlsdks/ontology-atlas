use super::*;

fn managed_node_present(app_data_dir: &Path) -> bool {
    MANAGED_NODE.is_some_and(|artifact| managed_node_present_for(app_data_dir, &artifact))
}

#[test]
fn hash_check_accepts_the_real_thing_and_refuses_anything_else() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-node-hash");
    std::fs::create_dir_all(&dir).unwrap();
    let empty_file = dir.join("empty");
    let x_file = dir.join("x");
    std::fs::write(&empty_file, b"").unwrap();
    std::fs::write(&x_file, b"x").unwrap();
    // sha256 of empty input.
    let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    assert_eq!(file_sha256_matches(&empty_file, empty), Ok(true));
    assert_eq!(
        file_sha256_matches(&empty_file, &empty.to_uppercase()),
        Ok(true)
    );
    assert_eq!(file_sha256_matches(&x_file, empty), Ok(false));
    let mut tampered = empty.to_string();
    tampered.replace_range(0..1, "f");
    assert_eq!(file_sha256_matches(&empty_file, &tampered), Ok(false));
    assert!(file_sha256_matches(&dir.join("missing"), empty).is_err());
}

#[test]
fn artifact_filename_matches_the_pinned_version() {
    let Some(artifact) = MANAGED_NODE else {
        return;
    };
    assert!(
        artifact.filename.contains(MANAGED_NODE_VERSION),
        "file name differs from the pinned version: {} vs {MANAGED_NODE_VERSION}",
        artifact.filename
    );
    assert!(artifact.filename.contains(artifact.platform));
    assert_eq!(artifact.sha256.len(), 64, "sha256 is not 64 characters");
    assert!(artifact.sha256.chars().all(|c| c.is_ascii_hexdigit()));
}

/// CI cannot reach the network, so this checks the size is usable as progress;
/// a wrong value fails the hash first.
#[test]
fn artifact_bytes_can_serve_as_a_denominator() {
    let Some(artifact) = MANAGED_NODE else { return };
    assert!(artifact.bytes > 0, "size must be non-zero");
    assert!(
        (10_000_000..200_000_000).contains(&artifact.bytes),
        "size magnitude is implausible: {}",
        artifact.bytes
    );
}

#[test]
fn the_archive_download_is_bounded_by_its_pinned_size() {
    let archive = archive_request("https://nodejs.org/dist/node.tar.gz", 41_000_000);
    assert_eq!(
        archive.described(),
        "Get Environment FollowHttps(10) https_only=true max_body=41000000 headers=[] body=None"
    );
}

#[test]
fn download_url_is_the_official_https_dist() {
    let Some(artifact) = MANAGED_NODE else { return };
    let url = download_url(&artifact);
    assert!(url.starts_with("https://nodejs.org/dist/"), "{url}");
    assert!(url.ends_with(artifact.filename), "{url}");
}

#[test]
fn everything_lives_under_the_app_private_root() {
    let app_data = Path::new("/tmp/atlas-app-data");
    let root = managed_node_root(app_data);
    assert!(root.starts_with(app_data), "outside app data: {root:?}");
    if let Some(bin) = managed_node_bin_dir(app_data) {
        assert!(bin.starts_with(app_data), "outside app data: {bin:?}");
    }
}

#[test]
fn only_the_pinned_version_counts_as_installed() {
    let Some(artifact) = MANAGED_NODE else { return };
    let app_data_temp = tempfile::tempdir().expect("a temporary folder");
    let app_data = app_data_temp.path().join("atlas-node-pinned");
    let programs: [&str; 3] = if cfg!(windows) {
        ["node.exe", "npm.cmd", "npx.cmd"]
    } else {
        ["node", "npm", "npx"]
    };
    let place = |dir: PathBuf| {
        let bin = if cfg!(windows) { dir } else { dir.join("bin") };
        std::fs::create_dir_all(&bin).unwrap();
        for program in programs {
            std::fs::write(bin.join(program), b"").unwrap();
        }
    };
    let root = managed_node_root(&app_data);
    place(root.join(artifact.platform));
    place(root.join("v0.0.0").join(artifact.platform));
    assert!(
        !managed_node_present(&app_data),
        "an unpinned install was used"
    );
    place(root.join(MANAGED_NODE_VERSION).join(artifact.platform));
    assert!(managed_node_present(&app_data));
}

/// `tar` stopped by a full disk names no code; the room it left does.
#[test]
fn an_unpack_that_ran_out_of_room_says_the_disk_is_full() {
    let exited = || ChildFailure::Exited(vec!["tar: write error".to_string()]);
    let reason = |failure, free| unpack_error(failure, free).reason;
    assert_eq!(reason(exited(), Some(4_096)), Reason::DiskFull);
    assert_eq!(
        reason(exited(), Some(NODE_UNPACKED_BYTES * 4)),
        Reason::Failed
    );
    assert_eq!(reason(exited(), None), Reason::Failed);
    assert_eq!(reason(ChildFailure::Stopped, Some(0)), Reason::Stopped);
    assert_eq!(
        unpack_error(exited(), None).detail.as_deref(),
        Some("tar: write error")
    );
}

/// Each way the download can end has its own reason.
#[test]
fn a_download_that_ends_early_says_why() {
    use model_calls::http::Failure;
    let server = Server::Nodejs;
    for (failure, reason) in [
        (Failure::HostNotFound, Reason::Offline { server }),
        (Failure::ConnectionRefused, Reason::Offline { server }),
        (Failure::TimedOut, Reason::TimedOut { server }),
        (Failure::Deadline, Reason::TimedOut { server }),
        (Failure::Tls, Reason::Certificate { server }),
        (
            Failure::Broken("proxy-tunnel".into()),
            Reason::Proxy { server },
        ),
        (Failure::Broken("reset".into()), Reason::Dropped { server }),
        (Failure::TooLarge, Reason::HashMismatch { server }),
        (Failure::Cancelled, Reason::Stopped),
    ] {
        assert_eq!(download_error(failure).reason, reason);
    }
}

#[test]
fn a_server_that_refuses_the_archive_is_named_with_its_status() {
    use model_calls::http::{Flow, Receive};
    let folder = tempfile::tempdir().unwrap();
    let dest = folder.path().join("archive");
    let mut writer = ArchiveWriter {
        dest: &dest,
        file: std::fs::File::create(&dest).unwrap(),
        written: 0,
        total: 1,
        reported: std::time::Instant::now(),
        report: &|_, _, _| {},
        failure: None,
    };
    let flow = writer.head(403, &reqwest::header::HeaderMap::new());
    assert!(matches!(flow, Flow::Done));
    assert_eq!(
        writer.failure.unwrap().reason,
        Reason::Refused {
            server: Server::Nodejs,
            status: 403
        }
    );
}

const TEST_ARTIFACT: ManagedNodeArtifact = ManagedNodeArtifact {
    platform: "test-platform",
    filename: "node-test.tar.gz",
    // Of the empty file the test's download writes.
    sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    bytes: 1_000,
};

fn put_node(app_data: &Path) {
    let bin = managed_node_bin_dir_for(app_data, &TEST_ARTIFACT);
    std::fs::create_dir_all(&bin).unwrap();
    for program in if cfg!(windows) {
        ["node.exe", "npm.cmd", "npx.cmd"]
    } else {
        ["node", "npm", "npx"]
    } {
        std::fs::write(bin.join(program), b"").unwrap();
    }
}

fn empty_download(_: &str, to: &Path, _: &AtomicBool) -> Result<(), InstallError> {
    std::fs::write(to, b"").map_err(|err| InstallError::writing(to, &err))
}

fn install(
    app_data: &Path,
    stop: &AtomicBool,
    run: NodeRun<'_>,
) -> Result<NodeInstall, InstallError> {
    install_node(
        app_data,
        &TEST_ARTIFACT,
        &empty_download,
        run,
        stop,
        &|_, _, _| {},
    )
}

/// Setup and Check connection write one folder. While one unpacks, the other waits: Stop ends that
/// wait, and otherwise it finds what the first installed. What it found is then its own to rely
/// on, so the first may no longer take it away.
#[test]
fn a_second_install_waits_can_be_stopped_and_finds_the_first() {
    let folder = tempfile::tempdir().unwrap();
    let app_data = folder.path();
    let (unpacking, is_unpacking) = std::sync::mpsc::channel();
    let (go, wait_to_go) = std::sync::mpsc::channel::<()>();
    std::thread::scope(|scope| {
        // Dropped with this closure, so a failure below lets the first go on instead of waiting.
        let go = go;
        let first = scope.spawn(move || {
            install(app_data, &AtomicBool::new(false), &|_| {
                unpacking.send(()).unwrap();
                wait_to_go.recv().unwrap();
                put_node(app_data);
                Ok(())
            })
        });
        is_unpacking.recv().unwrap();
        let never = |_: Command| -> Result<(), ChildFailure> { panic!("installed twice") };
        assert_eq!(
            install(app_data, &AtomicBool::new(true), &never),
            Err(Reason::Stopped.into())
        );
        let second = scope.spawn(move || install(app_data, &AtomicBool::new(false), &never));
        std::thread::sleep(Duration::from_millis(50));
        assert!(!second.is_finished(), "the second did not wait");
        go.send(()).unwrap();
        assert_eq!(first.join().unwrap(), Ok(NodeInstall::Added));
        assert_eq!(second.join().unwrap(), Ok(NodeInstall::Found));
    });
    undo_node_install(app_data, &TEST_ARTIFACT);
    assert!(managed_node_present_for(app_data, &TEST_ARTIFACT));
}

#[test]
fn a_run_takes_away_the_node_it_added_unless_another_agent_uses_it() {
    for used in [false, true] {
        let folder = tempfile::tempdir().unwrap();
        let app_data = folder.path();
        let place = |_: Command| {
            put_node(app_data);
            Ok(())
        };
        let added = install(app_data, &AtomicBool::new(false), &place);
        assert_eq!(added, Ok(NodeInstall::Added));
        rely_on(app_data, Path::new("/usr/local/bin/npm"));
        if used {
            rely_on(
                app_data,
                &managed_node_bin_dir_for(app_data, &TEST_ARTIFACT).join("npm"),
            );
        }
        undo_node_install(app_data, &TEST_ARTIFACT);
        assert_eq!(managed_node_root(app_data).exists(), used);
    }
}

/// A panic half-way takes away what it wrote and lets the next one in; an older version stays.
#[test]
fn a_panic_ends_the_turn_and_leaves_no_half_node() {
    let folder = tempfile::tempdir().unwrap();
    let app_data = folder.path();
    let older = managed_node_root(app_data).join("v20.0.0");
    std::fs::create_dir_all(&older).unwrap();
    let broken = std::panic::catch_unwind(|| {
        install(app_data, &AtomicBool::new(false), &|_| {
            std::fs::create_dir_all(unpacked_dir(app_data, &TEST_ARTIFACT)).unwrap();
            panic!("simulated")
        })
    });
    assert!(broken.is_err());
    let left: Vec<_> = std::fs::read_dir(managed_node_root(app_data))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    assert_eq!(left, vec![older]);
    let place = |_: Command| {
        put_node(app_data);
        Ok(())
    };
    assert_eq!(
        install(app_data, &AtomicBool::new(false), &place),
        Ok(NodeInstall::Added)
    );
}

/// A Node folder holding `node` without npm or npx is not installed: Install runs again and
/// repairs it instead of answering "installed" from `node` alone.
#[test]
fn node_without_npm_or_npx_is_not_installed_and_install_runs_again() {
    let artifact = ManagedNodeArtifact {
        platform: "test-platform",
        filename: "node-test.tar.gz",
        sha256: "0000000000000000000000000000000000000000000000000000000000000000",
        bytes: 1_000,
    };
    let app_data_temp = tempfile::tempdir().expect("a temporary folder");
    let app_data = app_data_temp.path();
    let bin = managed_node_bin_dir_for(app_data, &artifact);
    std::fs::create_dir_all(&bin).unwrap();
    let node = if cfg!(windows) { "node.exe" } else { "node" };
    std::fs::write(bin.join(node), b"").unwrap();
    assert!(!managed_node_present_for(app_data, &artifact));

    let fetched = std::cell::Cell::new(false);
    let fetch = |_: &str, _: &Path, _: &AtomicBool| {
        fetched.set(true);
        Err(InstallError::failed("dropped"))
    };
    let run = |_: Command| Ok(());
    let outcome = install_node(
        app_data,
        &artifact,
        &fetch,
        &run,
        &AtomicBool::new(false),
        &|_, _, _| {},
    );
    assert_eq!(outcome, Err(InstallError::failed("dropped")));
    assert!(fetched.get(), "a half Node folder was taken as installed");
}

#[test]
fn plan_shows_where_it_comes_from_before_anyone_presses() {
    let Some(_) = MANAGED_NODE else { return };
    let plan = managed_node_plan().unwrap();
    assert!(plan.contains("https://nodejs.org/dist/"), "{plan}");
    assert!(plan.contains('('), "{plan}");
}
