use super::*;

#[test]
fn bounded_line_reader_splits_lines_and_tolerates_crlf() {
    let mut input = std::io::BufReader::new(&b"{\"a\":1}\n{\"b\":2}\r\n"[..]);
    assert_eq!(
        read_bounded_line(&mut input, 1024).unwrap().as_deref(),
        Some(&b"{\"a\":1}"[..])
    );
    assert_eq!(
        read_bounded_line(&mut input, 1024).unwrap().as_deref(),
        Some(&b"{\"b\":2}"[..])
    );
    assert_eq!(read_bounded_line(&mut input, 1024).unwrap(), None);
}

#[test]
fn bounded_line_reader_refuses_an_endless_line_instead_of_eating_memory() {
    let flood = vec![b'x'; 4096];
    let mut input = std::io::BufReader::new(&flood[..]);
    let err = read_bounded_line(&mut input, 64).unwrap_err();
    assert_eq!(err.kind(), std::io::ErrorKind::InvalidData);
}

#[test]
fn bounded_line_reader_drops_the_oversized_line_and_keeps_reading() {
    // A truncated line would feed half a JSON to the parser; drop only that line.
    let mut data = vec![b'x'; 200];
    data.push(b'\n');
    data.extend_from_slice(b"{\"ok\":true}\n");
    let mut input = std::io::BufReader::new(&data[..]);
    assert!(read_bounded_line(&mut input, 64).is_err());
    assert_eq!(
        read_bounded_line(&mut input, 64).unwrap().as_deref(),
        Some(&b"{\"ok\":true}"[..]),
        "one oversized line must not kill the session"
    );
}

#[test]
fn bounded_line_reader_drops_the_whole_oversized_line_across_buffer_refills() {
    let data = b"{\"a\":\"0123456789\"}\n{\"ok\":1}\n";
    let mut input = std::io::BufReader::with_capacity(8, &data[..]);
    assert!(read_bounded_line(&mut input, 10).is_err());
    assert_eq!(
        read_bounded_line(&mut input, 10).unwrap().as_deref(),
        Some(&b"{\"ok\":1}"[..]),
        "the tail of the dropped line must not come back as a line of its own"
    );
    assert_eq!(read_bounded_line(&mut input, 10).unwrap(), None);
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
    crate::child_process::signal::process_is_signallable(pid)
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
        .arg("/bin/sh -c 'trap \"\" TERM; echo $$; while :; do sleep 1; done' & wait")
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
        .signal_group(crate::child_process::signal::Signal::TERM)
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
        let _ = leader_key.signal_group(crate::child_process::signal::Signal::KILL);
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

/// The agent starts a program and exits; its End must still end that program, which `taskkill /T`
/// no longer finds once its parent is gone. The grandchild marks that it runs, then marks again
/// four seconds later unless it was ended.
#[cfg(windows)]
#[test]
fn on_windows_end_takes_the_grandchild_of_an_exited_agent() {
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

    let (mut child, key) = start(&mut command).expect("the agent starts");
    let exited = child.wait().expect("the agent exits");
    assert!(exited.success(), "the stand-in agent failed: {exited}");
    assert!(
        wait_for(&running, std::time::Duration::from_secs(20)),
        "the grandchild never ran, so the test proves nothing"
    );
    let ended_at = std::time::Instant::now();
    terminate_tree(key).expect("the agent's End succeeds");
    std::thread::sleep(std::time::Duration::from_secs(6).saturating_sub(ended_at.elapsed()));
    assert!(
        !late.exists(),
        "the grandchild of an exited agent outlived its End"
    );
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
