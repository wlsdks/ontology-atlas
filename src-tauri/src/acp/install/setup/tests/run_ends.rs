use super::*;

/// Acceptance 5: a tampered archive shows the hash error and leaves nothing; Try again with the
/// published archive installs.
#[cfg(unix)]
#[test]
fn a_tampered_node_archive_leaves_nothing_and_try_again_succeeds() {
    let computer = Computer::new();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let artifact = artifact_for(&sha);
    let plan = computer.plan("claude-acp", Some(artifact), false).unwrap();

    let mut tampered = archive.clone();
    tampered[20] ^= 0xff;
    let recorder = Recorder::new(tampered);
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::HashMismatch {
            server: Server::Nodejs
        }
        .into())
    );
    assert!(nothing_installed(&computer));

    *recorder.archive.borrow_mut() = archive;
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Ok(())
    );
    assert!(node::managed_node_present_for(
        &computer.app_data,
        &artifact
    ));
}

/// The new Node.js takes the place of Atlas's older one, and only once the whole run ended well.
#[cfg(unix)]
#[test]
fn an_older_node_copy_goes_when_an_install_ends_well() {
    let computer = Computer::new();
    let old = node::managed_node_root(&computer.app_data).join("v24.1.0");
    std::fs::create_dir_all(&old).unwrap();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let plan = computer
        .plan("claude-acp", Some(artifact_for(&sha)), false)
        .unwrap();
    let mut recorder = Recorder::new(archive);
    recorder.npm_fails = Some("npm error code ECONNRESET");
    run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet).unwrap_err();
    assert!(old.exists());

    recorder.npm_fails = None;
    run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet).unwrap();
    assert!(!old.exists());
}

/// Acceptance 5: a connection that drops, during the Node download or during npm's, shows the
/// network error and removes everything the run added, Node included.
#[cfg(unix)]
#[test]
fn a_dropped_connection_leaves_nothing() {
    let computer = Computer::new();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let plan = computer
        .plan("claude-acp", Some(artifact_for(&sha)), false)
        .unwrap();

    let mut recorder = Recorder::new(archive);
    recorder.drops = true;
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::Dropped {
            server: Server::Nodejs
        }
        .into())
    );
    assert!(nothing_installed(&computer));

    recorder.drops = false;
    recorder.npm_fails = Some("npm error code ECONNRESET");
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(InstallError::new(
            Reason::Dropped {
                server: Server::Npm
            },
            "npm error code ECONNRESET"
        ))
    );
    assert!(nothing_installed(&computer));

    recorder.npm_fails = Some("npm error code EACCES");
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(InstallError::new(
            Reason::NoPermission,
            "npm error code EACCES"
        ))
    );
    assert!(nothing_installed(&computer));
}

#[test]
fn a_disk_too_small_is_said_before_the_first_byte() {
    let computer = Computer::new();
    let plan = computer.claude_plan();
    let mut recorder = Recorder::new(Vec::new());
    recorder.free = Some(1_000);
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::NoRoom {
            need: plan.disk_bytes().unwrap(),
            free: 1_000,
            disk: Disk::App
        }
        .into())
    );
    assert!(recorder.ran.borrow().is_empty());
    assert!(nothing_installed(&computer));
}

/// npm's cache may be on another disk: each disk is asked for what lands on it, and one disk that
/// holds both is asked for the sum.
#[test]
fn each_disk_is_asked_for_what_lands_on_it() {
    let computer = Computer::with_node();
    let plan = computer.claude_plan();
    let connector = plan
        .disk_bytes_of(|kind| kind == StepKind::Connector)
        .unwrap();
    let rest = plan.disk_bytes().unwrap() - connector;
    let run = |free, cache_disk_free| {
        let mut recorder = Recorder::new(Vec::new());
        recorder.free = Some(free);
        recorder.cache_disk_free = cache_disk_free;
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet).map_err(|error| error.reason)
    };
    assert_eq!(
        run(rest, Some(connector - 1)),
        Err(Reason::NoRoom {
            need: connector,
            free: connector - 1,
            disk: Disk::NpmCache
        })
    );
    assert_eq!(
        run(rest - 1, Some(connector)),
        Err(Reason::NoRoom {
            need: rest,
            free: rest - 1,
            disk: Disk::App
        })
    );
    assert_eq!(
        run(rest, None),
        Err(Reason::NoRoom {
            need: rest + connector,
            free: rest,
            disk: Disk::App
        })
    );
    assert_eq!(run(rest, Some(connector)), Ok(()));
}

/// Installs share one npm folder. Another agent that arrived in it while this run went on stays,
/// whether this run fails or is stopped.
#[test]
fn a_failed_run_leaves_another_agent_s_files() {
    let computer = Computer::with_node();
    let prefix = cli::managed_cli_prefix(&computer.app_data);
    let modules = cli::System::HERE.modules_dir(&prefix);
    let plan = computer.claude_plan();
    let mut recorder = Recorder::new(Vec::new());
    recorder.neighbour = true;
    for (fails, stopped) in [(Some("npm error code ECONNRESET"), false), (None, true)] {
        recorder.npm_fails = fails;
        run_plan(&plan, &recorder, &AtomicBool::new(stopped), &quiet).unwrap_err();
        assert!(modules.join("@openai/codex").exists());
        assert!(
            cli::managed_cli_bin_dir(&computer.app_data)
                .join(exe_name("codex"))
                .exists()
        );
        assert!(!modules.join("@anthropic-ai").exists());
        assert!(
            !cli::managed_cli_bin_dir(&computer.app_data)
                .join(exe_name("claude"))
                .exists()
        );
    }
}

/// Claude Code's step and the connector's measure no bytes, so they send none and the card draws
/// its moving bar instead of a number that stands still.
#[test]
fn only_a_step_that_counts_its_bytes_sends_them() {
    let computer = Computer::with_node();
    let seen = RefCell::new(Vec::new());
    run_plan(
        &computer.claude_plan(),
        &Recorder::new(Vec::new()),
        &AtomicBool::new(false),
        &|progress| seen.borrow_mut().push((progress.kind, progress.done)),
    )
    .unwrap();
    for kind in [StepKind::Cli, StepKind::Connector] {
        assert!(seen.borrow().iter().any(|(step, _)| *step == kind));
    }
    assert!(
        seen.borrow().iter().all(|(_, done)| done.is_none()),
        "{:?}",
        seen.borrow()
    );
}

/// npm ended well and the program still does not start, as when npm is set to skip the package's
/// own install script: the run says so, and leaves nothing that would be missing on the next look.
#[test]
fn a_program_that_does_not_start_is_a_failed_install() {
    let computer = Computer::with_node();
    let mut recorder = Recorder::new(Vec::new());
    recorder.does_not_start = true;
    let failed = run_plan(
        &computer.claude_plan(),
        &recorder,
        &AtomicBool::new(false),
        &quiet,
    )
    .unwrap_err();
    assert_eq!(
        failed.reason,
        Reason::DoesNotStart {
            program: Program::Cli
        }
    );
    assert!(nothing_installed(&computer));
}
