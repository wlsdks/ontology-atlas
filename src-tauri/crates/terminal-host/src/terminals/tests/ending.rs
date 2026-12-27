//! What an end leaves behind: nothing, whatever the shell of the terminal was starting or ignoring.

use std::process::{Command, Stdio};

use machine_calls::processes::ProcessRecord;
use machine_calls::signal::Signal;

use super::ruled::{Panel, run};
use super::*;

/// Says that it was started and takes its time to end: it leaves when the test lets it.
const LEAVES_LATE: &str = r#"#!/usr/bin/env node
use strict; $SIG{HUP} = $SIG{TERM} = "IGNORE"; $| = 1;
open(my $started, ">", "$ENV{HOME}/started"); print "up\r\n";
select(undef, undef, undef, 0.01) until -e "$ENV{HOME}/leave";
"#;

/// Leaves by itself, so the line goes on to the person's shell.
const LEAVES_AT_ONCE: &str = "#!/bin/sh\necho up\n";

const IGNORES_THE_END: &str = "trap '' HUP TERM";

/// The programs of a test, known by the folder they work in. None outlives the test.
struct WorkingIn(PathBuf);

impl WorkingIn {
    fn left(&self) -> Vec<ProcessRecord> {
        let works_here = |row: &ProcessRecord| {
            let folder = KernelProcesses.working_folder(row.key.pid());
            row.key.pid() != KernelProcesses.atlas()
                && folder.is_some_and(|folder| folder.starts_with(&self.0))
        };
        let running = KernelProcesses.own().unwrap().into_iter();
        running.filter(works_here).collect()
    }

    #[track_caller]
    fn is_nobody(&self, when: &str) {
        let left = self.left();
        assert!(left.is_empty(), "{when}: {left:?}");
    }
}

impl Drop for WorkingIn {
    fn drop(&mut self) {
        for row in self.left() {
            let _ = row.key.signal(Signal::KILL);
        }
    }
}

fn a_talk() -> Program {
    Program::Talk(&ClaudeCode, first_of("M"))
}

#[test]
fn an_agent_that_leaves_after_the_end_is_followed_by_no_shell() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let panel = Panel::new(shell);
        panel.desk.program("claude", LEAVES_LATE);
        panel.starts_with(IGNORES_THE_END);
        let here = WorkingIn(panel.desk.work());
        let id = panel.desk.open(a_talk());
        panel.desk.watch(&id).wait_for("up");
        assert_eq!(panel.desk.terminals.end(&id).unwrap(), Some(1), "{shell}");
        fs::write(panel.home().join("leave"), "").unwrap();
        let left = || format!("{shell}: {:?}", here.left());
        until("end of all", || here.left().is_empty(), left);
    }
}

/// Startup files that wait until the test lets them go on: one with no program running meanwhile, and one
/// that runs program after program.
const WAITS_BY_ITSELF: &str = "mkfifo goes-on; echo reading; read -r atlas_waited < goes-on";
const WAITS_BY_PROGRAMS: &str = "echo reading; until [ -e goes-on ]; do sleep 0.01; done";

/// The startup file goes on once the end is over, so no signal of it reaches what the line starts. On
/// Linux zsh may be at the line sooner: when a program ends it reads how the terminal is set, which fails
/// there on a closed one, and it leaves the rest of the file.
#[test]
fn a_terminal_closed_in_its_startup_files_starts_neither_an_agent_nor_a_shell() {
    let a_run = || Program::Ruled(Box::new(run("M")));
    let on_linux = cfg!(target_os = "linux");
    for (shell, program, waits, may_be_over) in [
        ("/bin/zsh", a_run(), WAITS_BY_ITSELF, false),
        ("/bin/zsh", a_run(), WAITS_BY_PROGRAMS, on_linux),
        ("/bin/bash", a_talk(), WAITS_BY_PROGRAMS, false),
    ] {
        let panel = Panel::new(shell);
        panel.desk.program("claude", LEAVES_LATE);
        let work = panel.desk.work();
        panel.starts_with(&format!("{IGNORES_THE_END}; {waits}"));
        let here = WorkingIn(work.clone());
        let id = panel.desk.open(program);
        panel.desk.watch(&id).wait_for("reading");
        let still_run = panel.desk.terminals.end(&id).unwrap();
        let case = format!("{shell}, {waits}");
        let is_over = may_be_over && still_run == Some(0);
        assert!(
            is_over || still_run > Some(0),
            "{case} did not outlive the end: {still_run:?}"
        );
        fs::write(work.join("goes-on"), "").unwrap();
        let left = || format!("{case}: {:?}", here.left());
        until("end of all", || here.left().is_empty(), left);
        assert!(!panel.home().join("started").exists(), "{case}");
    }
}

/// Between a fork and its exec a child still handles signals as its parent does.
#[test]
fn a_child_signalled_before_it_became_its_program_is_signalled_again_as_that_program() {
    let desk = Desk::with("/bin/zsh");
    let here = WorkingIn(desk.work());
    desk.program(
        "starts-slowly",
        r#"#!/usr/bin/perl
$| = 1; $SIG{HUP} = "IGNORE"; $SIG{TERM} = sub { $asked = 1 };
if (!($child = fork)) { select(undef, undef, undef, 0.01) until $asked; exec "/bin/sleep", "60" }
print "child=$child\r\n"; $SIG{TERM} = "DEFAULT"; sleep 60;
"#,
    );
    let (id, screen) = desk.shell();
    desk.run(&id, "starts-slowly");
    let child = told_pid(&screen, "child");
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    assert!(!runs(child));
    here.is_nobody("after the end");
}

#[test]
fn closes_at_any_moment_of_the_next_shell_s_start_leave_nothing() {
    const CLOSES: u64 = 24;
    for startup in ["", IGNORES_THE_END] {
        let desk = Desk::with("/bin/zsh");
        desk.program("claude", LEAVES_AT_ONCE);
        desk.starts_with(startup);
        let here = WorkingIn(desk.work());
        for count in 0..CLOSES / 2 {
            let id = desk.open(a_talk());
            desk.watch(&id).wait_for("up");
            // The shell after it is asked for, forked, started and reads its files in these.
            thread::sleep(Duration::from_micros(count * 700 % 12_000));
            let left = desk.terminals.end(&id).unwrap();
            assert_eq!(left, Some(0), "{startup:?}, close {count}");
            here.is_nobody(&format!("{startup:?}, close {count}"));
        }
    }
}

const TELLS_ITS_FOLDER_IN: &str = "ATLAS_TEST_TELLS_ITS_FOLDER_IN";
const STARTUP_LINE: &str = "ATLAS_TEST_STARTUP_LINE";

/// The Atlas that is killed: it holds a hidden run until then.
fn hold_a_run(tells_in: &Path) {
    let panel = Panel::new("/bin/zsh");
    panel.starts_with(&std::env::var(STARTUP_LINE).unwrap());
    panel.open(run("M"));
    panel.told("ready");
    let folder = panel.desk.folder.path().to_str().unwrap();
    fs::write(tells_in.with_extension("writing"), folder).unwrap();
    fs::rename(tells_in.with_extension("writing"), tells_in).unwrap();
    thread::sleep(PATIENCE);
}

/// The test starts itself once more as that Atlas.
#[test]
fn a_hidden_run_ends_with_an_atlas_that_was_killed() {
    if let Some(tells_in) = std::env::var_os(TELLS_ITS_FOLDER_IN) {
        return hold_a_run(Path::new(&tells_in));
    }
    let this_test = concat!(
        module_path!(),
        "::a_hidden_run_ends_with_an_atlas_that_was_killed"
    );
    let (_, this_test) = this_test.split_once("::").unwrap();
    for startup in ["", IGNORES_THE_END] {
        let kept = tempfile::tempdir().unwrap();
        let told = kept.path().join("folder");
        let mut atlas = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", this_test])
            .env(TELLS_ITS_FOLDER_IN, &told)
            .env(STARTUP_LINE, startup)
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        until("a run", || told.exists(), String::new);
        let folder = PathBuf::from(fs::read_to_string(told).unwrap());
        let here = WorkingIn(folder.canonicalize().unwrap());
        let ran = here.left();
        atlas.kill().unwrap();
        atlas.wait().unwrap();
        let left = || format!("{startup:?}: {:?}", here.left());
        until("end of the run", || here.left().is_empty(), left);
        fs::remove_dir_all(folder).unwrap();
        assert!(!ran.is_empty(), "nothing ran");
    }
}
