use super::*;

/// [`super::wait_tree`] on a thread of the test, for a program whose output nobody reads.
fn wait_tree(child: Child, key: ProcessKey) -> std::io::Result<ExitStatus> {
    tauri::async_runtime::block_on(super::wait_tree(child, key))
}

/// Reaping is asynchronous.
#[cfg(unix)]
fn wait_until_gone(pid: u32, within: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + within;
    while std::time::Instant::now() < deadline {
        if !alive(pid) {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    !alive(pid)
}

/// Only observes: a grandchild the test did not spawn is never signalled by its number.
#[cfg(unix)]
fn alive(pid: u32) -> bool {
    machine_calls::signal::process_is_signallable(pid)
}

#[cfg(unix)]
fn printed(line: &str) -> u32 {
    line.trim().parse().expect("failed to read the printed pid")
}

#[cfg(unix)]
#[test]
fn terminate_tree_reaps_grandchildren_that_a_naive_kill_would_orphan() {
    use std::io::{BufRead, BufReader};
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    // sh backgrounds a sleep, reports its pid, then sleeps itself.
    let spawn_tree = || {
        let mut child = Command::new("/bin/sh")
            .arg("-c")
            .arg("sleep 30 & echo $!; sleep 30")
            .stdout(Stdio::piped())
            .process_group(0)
            .spawn()
            .expect("failed to spawn sh");
        let leader = ProcessKey::of_child(&child).unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        out.read_line(&mut line).unwrap();
        (child, leader, printed(&line))
    };

    {
        let (mut child, leader, grandchild) = spawn_tree();
        assert!(alive(grandchild));
        child.kill().unwrap();
        let _ = child.wait();
        assert!(
            alive(grandchild),
            "precondition broken: a plain kill also killed the grandchild, \
             so this platform needs no tree cleanup"
        );
        let _ = terminate_tree(leader);
    }

    let (mut child, leader, grandchild) = spawn_tree();
    assert!(alive(grandchild));
    // A separate thread reaps the leader as in the app; reaping afterwards tests an
    // EPERM state the app never has.
    let reaper = std::thread::spawn(move || child.wait());
    terminate_tree(leader).expect("failed to terminate the tree");
    let _ = reaper.join();
    assert!(
        wait_until_gone(grandchild, std::time::Duration::from_secs(3)),
        "grandchild {grandchild} survived and would outlive the app"
    );
}

/// The app's wait thread can reap the leader right after SIGTERM, so a
/// TERM-ignoring grandchild must still escalate to a kill.
#[cfg(unix)]
#[test]
fn terminate_tree_escalates_after_the_group_leader_is_reaped() {
    use std::io::{BufRead, BufReader};
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let mut leader = Command::new("/bin/sh")
        .arg("-c")
        // The outer sh keeps default TERM, so a group TERM ends only the leader first.
        .arg(format!(
            "/bin/sh -c 'trap \"\" TERM; echo $$; while kill -0 {}; do sleep 1; done' & wait",
            std::process::id()
        ))
        .stdout(Stdio::piped())
        .process_group(0)
        .spawn()
        .expect("failed to spawn the test process group");
    let leader_pid = leader.id();
    let leader_key = ProcessKey::of_child(&leader).unwrap();
    let mut out = BufReader::new(leader.stdout.take().unwrap());
    let mut line = String::new();
    out.read_line(&mut line).unwrap();
    let grandchild = printed(&line);
    assert_eq!(
        rustix::process::getpgid(rustix::process::Pid::from_raw(grandchild.cast_signed()))
            .ok()
            .map(|pid| pid.as_raw_nonzero().get()),
        Some(leader_pid.cast_signed()),
        "the grandchild must stay in the leader process group"
    );

    leader_key
        .signal_group(machine_calls::signal::Signal::TERM)
        .unwrap();
    let _ = leader.wait();
    assert!(
        alive(grandchild),
        "the grandchild did not ignore TERM, so the early-return case was not set up"
    );

    let result = terminate_tree(leader_key);
    let gone_before_cleanup = wait_until_gone(grandchild, std::time::Duration::from_millis(250));
    // Clean up the whole group before failing, so a red run leaves no processes.
    if !gone_before_cleanup {
        let _ = leader_key.signal_group(machine_calls::signal::Signal::KILL);
        let _ = wait_until_gone(grandchild, std::time::Duration::from_secs(3));
    }

    result.expect("failed to terminate the remaining process group");
    assert!(
        gone_before_cleanup,
        "returned when the leader exited and left TERM-ignoring grandchild {grandchild}"
    );
}

/// Otherwise app shutdown would show errors for nothing the user did.
#[cfg(unix)]
#[test]
fn terminating_an_already_dead_process_is_not_an_error() {
    use std::process::{Command, Stdio};
    let mut child = Command::new("/bin/sh")
        .arg("-c")
        .arg("exit 0")
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    // Exited but not yet waited for, as an adapter that fails at once is when its key is read.
    std::thread::sleep(std::time::Duration::from_millis(200));
    let key = ProcessKey::of_child(&child).expect("an unwaited child's start is readable");
    let _ = child.wait();
    assert!(terminate_tree(key).is_ok());
}

/// A stand-in agent running `script`, started as the app starts one, with the pids it printed.
#[cfg(unix)]
fn stand_in_agent(script: &str, pids: usize) -> (std::process::Child, ProcessKey, Vec<u32>) {
    use std::io::{BufRead, BufReader};
    let mut command = std::process::Command::new("/bin/sh");
    command
        .args(["-c", script])
        .stdout(std::process::Stdio::piped());
    let (mut agent, key) = start(&mut command).expect("the stand-in agent starts");
    let lines = BufReader::new(agent.stdout.take().expect("piped")).lines();
    let printed = lines
        .take(pids)
        .map(|line| printed(&line.expect("a printed pid")))
        .collect();
    (agent, key, printed)
}

/// Two programs the agent starts, each printing its pid: one that ends when told to, and one that
/// does not listen, for as long as this test runs.
#[cfg(unix)]
fn two_programs() -> String {
    format!(
        "sleep 60 & echo $!; \
         /bin/sh -c 'trap \"\" TERM; echo $$; while kill -0 {}; do sleep 0.1; done' &",
        std::process::id()
    )
}

/// Ends the stand-in's group before a failure is reported, so a red run leaves no process. Called
/// while a member lives, so the group's number is still its own.
#[cfg(unix)]
fn all_gone(key: ProcessKey, pids: &[u32]) -> bool {
    let gone = pids
        .iter()
        .all(|pid| wait_until_gone(*pid, std::time::Duration::from_secs(5)));
    if !gone {
        let _ = key.signal_group(machine_calls::signal::Signal::KILL);
    }
    gone
}

/// The agent program crashes in the middle of a turn: nothing it started works on in the folder
/// with no screen showing it.
#[cfg(unix)]
#[test]
fn an_agent_that_is_killed_leaves_nothing_it_started_running() {
    let (agent, key, started) = stand_in_agent(&format!("{} wait", two_programs()), 2);
    let watcher = std::thread::spawn(move || wait_tree(agent, key));
    assert!(started.iter().all(|pid| alive(*pid)), "{started:?}");

    key.signal(machine_calls::signal::Signal::KILL)
        .expect("the agent is killed");

    let exit = watcher.join().expect("the watcher ends").expect("waited");
    assert!(all_gone(key, &started), "a program outlived its agent");
    assert_eq!(exit.code(), None, "a killed agent has no exit code");
}

#[cfg(unix)]
#[test]
fn an_agent_that_leaves_by_itself_takes_what_it_started_and_keeps_its_exit_code() {
    let (agent, key, started) = stand_in_agent(&format!("{} sleep 0.2; exit 3", two_programs()), 2);

    let exit = wait_tree(agent, key).expect("waited");

    assert!(all_gone(key, &started), "a program outlived its agent");
    assert_eq!(exit.code(), Some(3));
}

/// Stop and the thread that waits for the exit end the same tree at once: Stop's answer stays
/// true, also with a program that has to be killed.
#[cfg(unix)]
#[test]
fn a_stop_of_a_watched_agent_succeeds_and_leaves_nothing_running() {
    let (agent, key, started) = stand_in_agent(&format!("{} wait", two_programs()), 2);
    let watcher = std::thread::spawn(move || wait_tree(agent, key));

    let stopped = terminate_tree(key);

    let _ = watcher.join();
    assert!(all_gone(key, &started), "a program outlived its agent");
    assert_eq!(stopped, Ok(()));
}

/// The agent closes its output first and ends within the second a Stop gives it, but not at once.
#[cfg(unix)]
#[test]
fn a_stop_of_a_watched_agent_that_is_slow_to_exit_succeeds() {
    for pause in ["0.6", "0.7", "0.85"] {
        let script = format!("trap 'exec >&-; sleep {pause}; exit' TERM; sleep 30 & echo $!; wait");
        let (agent, key, started) = stand_in_agent(&script, 1);
        let watcher = std::thread::spawn(move || wait_tree(agent, key));

        let stopped = terminate_tree(key);

        let _ = watcher.join();
        assert!(all_gone(key, &started), "a program outlived its agent");
        assert_eq!(stopped, Ok(()), "after {pause} s");
    }
}

/// A program that listens for one `TERM`, as `process.once('SIGTERM')` does: it saves for 200 ms into
/// the file it is given and ends. A second one before that ends it unsaved.
#[cfg(unix)]
const SAVES_ONCE: &str = r#"
    my $asked;
    $SIG{TERM} = sub { $asked = 1; $SIG{TERM} = "DEFAULT" };
    $| = 1;
    print "$$\n";
    select(undef, undef, undef, 0.05) until $asked;
    select(undef, undef, undef, 0.2);
    open(my $saved, ">", $ARGV[0]);
"#;

/// Whether that program got to save when `end` ended the tree of the agent that started it. The
/// agent takes 50 ms to exit.
#[cfg(unix)]
fn saved_when(end: impl FnOnce(Child, ProcessKey)) -> bool {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let saved = folder.path().join("saved");
    let agent = format!(
        "trap 'sleep 0.05; exit' TERM; perl -e '{SAVES_ONCE}' '{}' & wait",
        saved.display()
    );
    let (agent, key, started) = stand_in_agent(&agent, 1);
    end(agent, key);
    assert!(all_gone(key, &started), "a program outlived its agent");
    saved.exists()
}

#[cfg(unix)]
#[test]
fn a_stop_asks_what_the_agent_started_to_end_only_once() {
    assert!(saved_when(|agent, key| {
        let watcher = std::thread::spawn(move || wait_tree(agent, key));
        assert_eq!(terminate_tree(key), Ok(()));
        let _ = watcher.join();
    }));
}

#[cfg(unix)]
#[test]
fn a_crash_asks_what_the_agent_left_to_end() {
    assert!(saved_when(|agent, key| {
        key.signal(machine_calls::signal::Signal::KILL)
            .expect("the agent is killed");
        let _ = wait_tree(agent, key);
    }));
}

/// The person presses Stop while what a crashed agent left still ends.
#[cfg(unix)]
#[test]
fn a_stop_after_a_crash_does_not_ask_again() {
    assert!(saved_when(|agent, key| {
        key.signal(machine_calls::signal::Signal::KILL)
            .expect("the agent is killed");
        let watcher = std::thread::spawn(move || wait_tree(agent, key));
        std::thread::sleep(std::time::Duration::from_millis(50));
        let _ = terminate_tree(key);
        let _ = watcher.join();
    }));
}

/// Waits until `path` exists, so a stand-in is known to have started before it is ended.
#[cfg(windows)]
fn wait_for(path: &std::path::Path, within: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + within;
    while std::time::Instant::now() < deadline {
        if path.exists() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    path.exists()
}

/// Starts an agent that starts a program and exits, hands it to `end` once that program runs, and
/// answers whether the program still ran four seconds later. It marks that it runs, then marks again.
#[cfg(windows)]
fn outlives_its_agent(end: impl FnOnce(std::process::Child, ProcessKey)) -> bool {
    use std::process::{Command, Stdio};

    let folder = tempfile::tempdir().expect("a temporary folder");
    let running = folder.path().join("running");
    let late = folder.path().join("late");
    let grandchild = format!(
        "Set-Content -LiteralPath ''{}'' -Value up; Start-Sleep -Seconds 4; \
         Set-Content -LiteralPath ''{}'' -Value late",
        running.display(),
        late.display()
    );
    let agent = format!(
        "Start-Process -WindowStyle Hidden -FilePath powershell \
         -ArgumentList '-NoProfile','-NonInteractive','-Command','{grandchild}'"
    );
    let mut command = Command::new("powershell");
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", &agent])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let (child, key) = start(&mut command).expect("the agent starts");
    assert!(
        wait_for(&running, std::time::Duration::from_secs(20)),
        "the grandchild never ran, so the test proves nothing"
    );
    let ended_at = std::time::Instant::now();
    end(child, key);
    std::thread::sleep(std::time::Duration::from_secs(6).saturating_sub(ended_at.elapsed()));
    late.exists()
}

/// `taskkill /T` no longer finds the program once its parent is gone; the agent's End does.
#[cfg(windows)]
#[test]
fn on_windows_end_takes_the_grandchild_of_an_exited_agent() {
    let outlived = outlives_its_agent(|mut child, key| {
        let exited = child.wait().expect("the agent exits");
        assert!(exited.success(), "the stand-in agent failed: {exited}");
        terminate_tree(key).expect("the agent's End succeeds");
    });
    assert!(
        !outlived,
        "the grandchild of an exited agent outlived its End"
    );
}

#[cfg(windows)]
#[test]
fn on_windows_an_agent_that_leaves_by_itself_takes_what_it_started() {
    let outlived = outlives_its_agent(|child, key| {
        let exit = wait_tree(child, key).expect("the agent exits");
        assert_eq!(exit.code(), Some(0));
    });
    assert!(!outlived, "a program outlived its agent");
}

/// A removal ends the chats and deletes the programs they ran on in the same press. Windows deletes
/// no program that runs, so an End that returns too early leaves the folder behind.
#[cfg(windows)]
#[test]
fn on_windows_the_program_of_an_ended_agent_can_be_deleted_at_once() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let system = std::env::var_os("SystemRoot").expect("the Windows folder");
    let program = folder.path().join("agent.exe");
    std::fs::copy(
        std::path::Path::new(&system)
            .join("System32")
            .join("cmd.exe"),
        &program,
    )
    .expect("a program that runs for a while");
    let mut command = std::process::Command::new(&program);
    command
        .args(["/C", "ping -n 60 127.0.0.1"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null());
    let (mut child, key) = start(&mut command).expect("the agent starts");
    assert!(child.try_wait().expect("its state").is_none(), "it ended");
    terminate_tree(key).expect("the agent's End succeeds");
    crate::acp::isolation::remove_tree(folder.path()).expect("the program's folder goes");
    let _ = child.wait();
}

#[cfg(unix)]
#[test]
fn an_agent_that_does_not_listen_runs_on_until_it_is_ended_by_force() {
    let does_not_listen = "trap '' TERM; echo $$; while :; do sleep 0.05; done";
    let (child, key, pids) = stand_in_agent(does_not_listen, 1);
    let watched = std::thread::spawn(move || wait_tree(child, key));
    let asked = std::time::Instant::now();
    assert_eq!(super::ask_tree(key), Ok(super::Tree::StillRuns));
    assert!(asked.elapsed() >= super::ASKED_EXIT_WAIT);
    assert!(
        alive(pids[0]),
        "[R-LIFE-8] `agent_end` sent KILL after Q22 with a person present: answer `Unsettled` and offer \
         `agent_end` again"
    );
    super::kill_tree(key).unwrap();
    assert!(all_gone(key, &pids));
    watched.join().unwrap().unwrap();
}

/// Longer than [`ASKED_EXIT_WAIT`] and [`OWNED_TREE_WAIT`] one after the other.
#[cfg(unix)]
#[test]
fn what_an_agent_that_left_when_asked_still_runs_is_ended_by_force_only_when_somebody_says_so() {
    for by_force in [super::kill_tree, super::terminate_tree] {
        let leaves_one = "/bin/sh -c 'trap \"\" TERM; echo $$; while :; do sleep 0.05; done' & \
                          trap 'exit 0' TERM; echo $$; while :; do sleep 0.05; done";
        let (child, key, pids) = stand_in_agent(leaves_one, 2);
        let saves = pids.iter().copied().find(|pid| *pid != key.pid()).unwrap();
        let watched = std::thread::spawn(move || wait_tree(child, key));
        assert_eq!(super::ask_tree(key), Ok(super::Tree::StillRuns));
        std::thread::sleep(super::OWNED_TREE_WAIT + Duration::from_millis(500));
        assert!(
            alive(saves),
            "[R-LIFE-8] what the agent left running was ended by force, and nobody had asked again"
        );
        by_force(key).unwrap();
        assert!(wait_until_gone(saves, Duration::from_secs(5)));
        watched.join().unwrap().unwrap();
    }
}

#[cfg(unix)]
#[test]
fn agents_that_do_not_listen_end_together_and_hold_the_app_no_longer_than_one() {
    let does_not_listen = "trap '' TERM; echo $$; while :; do sleep 0.05; done";
    let mut agents: Vec<_> = (0..4).map(|_| stand_in_agent(does_not_listen, 1)).collect();
    let keys: Vec<_> = agents.iter().map(|(_, key, _)| *key).collect();
    let begun = std::time::Instant::now();
    terminate_trees(&keys);
    let took = begun.elapsed();
    for (agent, key, started) in &mut agents {
        let _ = agent.wait();
        assert!(all_gone(*key, started), "an agent outlived the app");
    }
    assert!(took < GRACEFUL_EXIT_WAIT * 2, "four agents took {took:?}");
}
