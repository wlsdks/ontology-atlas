//! Real shells in real terminals, each in a throwaway home: no file of the person who runs the
//! tests is read.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

use machine_calls::processes::Processes;
use tempfile::TempDir;

use super::*;
use crate::ClaudeStart;
use crate::history::HELD;

const PATIENCE: Duration = Duration::from_secs(20);

/// The person's account and folder of a test, and their terminals, which end with it.
struct Desk {
    folder: TempDir,
    account: Account,
    terminals: Terminals,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.terminals.end_all();
    }
}

impl Desk {
    fn with(shell: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let home = folder.path().join("home");
        fs::create_dir_all(home.join("bin")).unwrap();
        fs::create_dir(folder.path().join("work")).unwrap();
        for file in [".zshrc", ".bash_profile"] {
            let settings = "PS1='ready> '; PROMPT='ready> '; unsetopt PROMPT_SP 2>/dev/null; PATH=$HOME/bin:$PATH\n";
            fs::write(home.join(file), settings).unwrap();
        }
        let account = Account {
            name: "tester".into(),
            home,
            shell: shell.into(),
        };
        Self {
            folder,
            account,
            terminals: Terminals::default(),
        }
    }

    fn work(&self) -> PathBuf {
        self.folder.path().join("work").canonicalize().unwrap()
    }

    /// A program on the person's `PATH`.
    fn program(&self, name: &str, script: &str) {
        let file = self.account.home.join("bin").join(name);
        fs::write(&file, script).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn open(&self, program: Program) -> String {
        self.try_open(program).unwrap()
    }

    fn try_open(&self, program: Program) -> Result<String, Refusal> {
        let opening = Opening {
            folder: self.work(),
            size: Size { cols: 80, rows: 24 },
            program,
        };
        self.terminals.open_as(&self.account, opening)
    }

    /// Opens a shell and waits for its prompt.
    fn shell(&self) -> (String, Screen) {
        let id = self.open(Program::Shell);
        let screen = self.watch(&id);
        screen.wait_for("ready> ");
        (id, screen)
    }

    fn watch(&self, id: &str) -> Screen {
        let screen = Screen::default();
        self.terminals
            .attach(id, screen.page(&self.terminals, id))
            .unwrap();
        screen
    }

    fn run(&self, id: &str, line: &str) {
        self.terminals.write(id, &format!("{line}\r")).unwrap();
    }

    fn state(&self, id: &str) -> State {
        let listed = self.terminals.list().unwrap();
        listed.iter().find(|one| one.id == id).unwrap().state
    }
}

/// A page that draws all it is sent, and counts how often it was told the end.
#[derive(Clone, Default)]
struct Screen(Arc<Mutex<(Vec<u8>, usize)>>);

impl Screen {
    fn page(&self, terminals: &Terminals, id: &str) -> Page {
        let (screen, terminals, id) = (self.clone(), terminals.clone(), id.to_string());
        Arc::new(move |bytes| {
            let mut seen = screen.0.lock().unwrap();
            if bytes.is_empty() {
                seen.1 += 1;
            }
            seen.0.extend_from_slice(&bytes);
            drop(seen);
            // A terminal that is ending is not listed any more.
            let _ = terminals.drawn(&id, bytes.len());
            true
        })
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap().0).into_owned()
    }

    fn ends(&self) -> usize {
        self.0.lock().unwrap().1
    }

    #[track_caller]
    fn wait_for(&self, text: &str) -> String {
        until(
            &format!("{text:?}"),
            || self.text().contains(text),
            || self.text(),
        );
        self.text()
    }

    #[track_caller]
    fn wait_for_the_end(&self) {
        until("the end", || self.ends() > 0, || self.text());
    }
}

#[track_caller]
fn until(what: &str, mut is_so: impl FnMut() -> bool, shown: impl Fn() -> String) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "no {what} in {:?}", shown());
        thread::sleep(Duration::from_millis(5));
    }
}

fn runs(pid: u32) -> bool {
    let rows = KernelProcesses.own().unwrap();
    rows.iter().any(|row| row.key.pid() == pid)
}

/// The number a line `<name>=<pid>` told, once it is drawn.
#[track_caller]
fn told_pid(screen: &Screen, name: &str) -> u32 {
    let told = || {
        let text = screen.text();
        let label = format!("{name}=");
        let mut after = text.split(&label).skip(1);
        after.find_map(|rest| rest.split_once('\r')?.0.trim().parse().ok())
    };
    until(name, || told().is_some(), || screen.text());
    told().unwrap()
}

#[test]
fn the_shell_is_a_login_shell_at_the_folder_with_only_the_account_s_environment() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    // The test itself runs with variables of Cargo, as Atlas might with anything.
    assert!(std::env::var_os("CARGO_MANIFEST_DIR").is_some());
    desk.run(
        &id,
        "[[ -o login && -o interactive ]] && echo log''in; pwd; tput cols; env | sort; echo do''ne",
    );
    let text = screen.wait_for("done");
    assert!(text.contains("login\r\n"), "{text}");
    assert!(
        text.contains(&format!("{}\r\n80\r\n", desk.work().display())),
        "{text}"
    );
    for variable in [
        "TERM=xterm-256color",
        "COLORTERM=truecolor",
        "TERM_PROGRAM=Ontology_Atlas",
        "SHELL=/bin/zsh",
        "USER=tester",
        "UTF-8\r\n",
    ] {
        assert!(text.contains(variable), "{variable} in {text}");
    }
    assert!(
        !text.contains("CARGO") && !text.contains("ATLAS_"),
        "{text}"
    );
}

#[test]
fn korean_typed_and_erased_on_a_line_the_terminal_edits_stays_whole() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    desk.run(&id, "cat > typed; od -An -tx1 typed; echo do''ne");
    thread::sleep(Duration::from_millis(300));
    desk.terminals.write(&id, "한글\u{7f}\n\u{4}").unwrap();
    let text = screen.wait_for("done");
    assert!(
        text.contains("ed  95  9c  0a") || text.contains("ed 95 9c 0a"),
        "{text}"
    );
}

#[test]
fn a_new_size_reaches_the_program_and_a_folded_pane_changes_none() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    let resize = |cols, rows| desk.terminals.resize(&id, Size { cols, rows }).unwrap();
    resize(101, 31);
    resize(0, 0);
    desk.run(&id, "stty size");
    screen.wait_for("31 101");
}

#[test]
fn an_end_is_told_once_to_each_page_and_typing_after_it_is_refused() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    desk.run(&id, "nohup sleep 30 >/dev/null 2>&1 &!; echo left=$!; exit");
    let left = told_pid(&screen, "left");
    screen.wait_for_the_end();
    thread::sleep(Duration::from_millis(200));
    assert_eq!(screen.ends(), 1);
    assert_eq!(desk.state(&id), State::Ended);
    assert!(matches!(
        desk.terminals.write(&id, "x"),
        Err(Refusal::Ended)
    ));
    let later = desk.watch(&id);
    later.wait_for_the_end();
    assert!(
        later.text().contains("exit"),
        "the last output is still there"
    );
    assert_eq!(later.ends(), 1);
    assert_eq!(desk.terminals.end(&id).unwrap(), 0, "it ended by itself");
    // What a person left running past their shell goes on, as in their own terminal.
    assert!(runs(left));
    let _ = std::process::Command::new("/bin/kill")
        .arg(left.to_string())
        .status();
}

#[test]
fn an_unseen_terminal_never_holds_its_program_and_shows_the_newest_of_it() {
    let desk = Desk::with("/bin/zsh");
    let id = desk.open(Program::Shell);
    desk.run(&id, "printf '\\e[?2004h'; seq 1 400000; touch finished");
    let finished = desk.work().join("finished");
    until("finished", || finished.exists(), String::new);
    let screen = desk.watch(&id);
    let text = screen.wait_for("400000\r\n");
    assert!(text.starts_with("\x1bc"), "{:?}", &text[..40]);
    assert!(text[..200].contains("\x1b[?2004h"), "{:?}", &text[..200]);
    assert!(!text.contains("\r\n300\r\n"), "the oldest is gone");
    assert!(text.len() < HELD + 4096);
}

#[test]
fn a_page_that_stops_listening_mid_flood_holds_nothing_up_and_cuts_no_newer_page() {
    let desk = Desk::with("/bin/zsh");
    let (id, _) = desk.shell();
    let sent = Arc::new(Mutex::new(0));
    let counted = Arc::clone(&sent);
    let page: Page = Arc::new(move |bytes| {
        *counted.lock().unwrap() += bytes.len();
        true
    });
    let first = desk.terminals.attach(&id, page).unwrap();
    desk.run(&id, "seq 1 400000; touch finished");
    until(
        "a full page",
        || *sent.lock().unwrap() >= 256 * 1024,
        String::new,
    );
    desk.terminals.detach(&id, first).unwrap();
    let finished = desk.work().join("finished");
    until("finished", || finished.exists(), String::new);
    let screen = desk.watch(&id);
    desk.terminals.detach(&id, first).unwrap();
    let text = screen.wait_for("400000\r\n");
    assert_eq!(text.matches("\n399999\r").count(), 1);
    desk.run(&id, "echo st''ill here");
    screen.wait_for("still here");
}

#[test]
fn a_page_that_draws_gets_every_line_in_order() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    desk.run(&id, "echo; seq 1 300000; echo do''ne");
    let text = screen.wait_for("done");
    // macOS itself repeats the return of a line now and then when a terminal's queue is full.
    let mut lines = text.split('\n').map(|line| line.trim_end_matches('\r'));
    assert!(lines.any(|line| line == "1"));
    for line in 2..=300_000 {
        assert_eq!(lines.next(), Some(line.to_string().as_str()));
    }
}

#[test]
fn ctrl_c_stops_a_flood_while_the_page_is_full() {
    let desk = Desk::with("/bin/zsh");
    let (id, _) = desk.shell();
    let sent = Arc::new(Mutex::new(0));
    let counted = Arc::clone(&sent);
    let page: Page = Arc::new(move |bytes| {
        *counted.lock().unwrap() += bytes.len();
        true
    });
    desk.terminals.attach(&id, page).unwrap();
    desk.run(&id, "yes");
    until(
        "a full page",
        || *sent.lock().unwrap() >= 256 * 1024,
        String::new,
    );
    assert_eq!(*sent.lock().unwrap(), 256 * 1024);
    desk.terminals.write(&id, "\u{3}").unwrap();
    desk.run(&id, "touch stopped");
    let stopped = desk.work().join("stopped");
    until("stopped", || stopped.exists(), String::new);
}

#[test]
fn a_large_paste_to_a_program_that_is_not_reading_arrives_whole_and_holds_nobody() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    desk.run(
        &id,
        "stty raw -echo; echo read''y; sleep 1; head -c 3000000 | shasum; stty sane",
    );
    screen.wait_for("ready\n");
    let pasted = "한글 paste ".repeat(3_000_000 / 13 + 1);
    let pasted = &pasted.as_bytes()[..3_000_000];
    let whole = String::from_utf8_lossy(pasted).into_owned();
    let asked = Instant::now();
    desk.terminals.write(&id, &whole).unwrap();
    assert!(
        asked.elapsed() < Duration::from_millis(500),
        "the caller waited"
    );
    let file = desk.work().join("same");
    fs::write(&file, &whole.as_bytes()[..3_000_000]).unwrap();
    let hash = std::process::Command::new("/usr/bin/shasum")
        .arg(&file)
        .output()
        .unwrap();
    let hash = String::from_utf8(hash.stdout).unwrap();
    screen.wait_for(&hash[..40]);
}

#[test]
fn an_end_takes_the_server_the_terminal_started_with_it() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    let (other, beside) = desk.shell();
    desk.run(&other, "sleep 60 &; echo beside=$!");
    let beside = told_pid(&beside, "beside");
    // One in the background, one whose parent has left, one in a session of its own under a
    // program that is still there, and one that hears no hang-up.
    desk.run(&id, "sleep 60 &; echo plain=$!");
    desk.run(&id, "(sleep 61 & echo orphan=$! )");
    desk.run(
        &id,
        "perl -MPOSIX -e 'if(!($p=fork)){POSIX::setsid();exec qw(sleep 62)} $|=1; print \"apart=$p\\n\"; sleep 60' &",
    );
    desk.run(&id, "nohup sleep 63 >/dev/null 2>&1 & echo deaf=$!");
    let started = ["plain", "orphan", "apart", "deaf"].map(|name| told_pid(&screen, name));
    assert!(started.iter().all(|pid| runs(*pid)));
    assert_eq!(desk.terminals.end(&id).unwrap(), 0);
    let left: Vec<u32> = started.into_iter().filter(|pid| runs(*pid)).collect();
    assert!(left.is_empty(), "{left:?} of {started:?} still run");
    screen.wait_for_the_end();
    assert_eq!(desk.state(&id), State::Ended);
    assert!(runs(beside), "another terminal's program ended too");
    assert_eq!(desk.terminals.end_all(), 0);
    assert!(!runs(beside));
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
}

#[test]
fn a_program_that_will_not_end_is_counted_and_never_killed() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    desk.run(
        &id,
        "perl -e '$SIG{TERM}=$SIG{HUP}=\"IGNORE\"; $|=1; print \"stays=$$\\n\"; sleep 60'",
    );
    let stays = told_pid(&screen, "stays");
    let asked = Instant::now();
    assert_eq!(desk.terminals.end(&id).unwrap(), 1);
    assert!(asked.elapsed() < Duration::from_secs(3));
    assert!(runs(stays));
    let _ = std::process::Command::new("/bin/kill")
        .args(["-9", &stays.to_string()])
        .status();
}

#[test]
fn twelve_run_at_once_and_an_ended_one_makes_room() {
    let desk = Desk::with("/bin/zsh");
    let ids: Vec<String> = (0..MOST_TERMINALS)
        .map(|_| desk.open(Program::Shell))
        .collect();
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
    desk.terminals.end(&ids[3]).unwrap();
    let another = desk.open(Program::Shell);
    let listed = desk.terminals.list().unwrap();
    assert_eq!(listed.len(), 13);
    assert_eq!(listed[3].state, State::Ended);
    assert_eq!(
        (listed[12].id.as_str(), listed[12].state),
        (another.as_str(), State::Running)
    );
}

#[test]
fn what_cannot_start_says_so_and_takes_no_place() {
    let mut desk = Desk::with("/bin/zsh");
    let opening = |folder: &str| Opening {
        folder: folder.into(),
        size: Size { cols: 80, rows: 24 },
        program: Program::Shell,
    };
    for folder in ["/no/such/folder", "/etc/hosts"] {
        let refused = desk.terminals.open_as(&desk.account, opening(folder));
        assert!(matches!(refused, Err(Refusal::NoFolder)));
    }
    desk.account.shell = "/no/such/shell".into();
    for _ in 0..MOST_TERMINALS {
        assert!(matches!(
            desk.try_open(Program::Shell),
            Err(Refusal::NotStarted(_))
        ));
    }
    desk.account.shell = "/bin/zsh".into();
    desk.shell();
    assert!(matches!(
        desk.terminals.write("no-such-id", ""),
        Err(Refusal::Unknown)
    ));
}

fn continued(session: Uuid, message: &str) -> ClaudeStart {
    let message = message.to_string();
    ClaudeStart::Continue { session, message }
}

/// Tells how it was started, then ends.
const STAND_IN: &str = "#!/bin/sh\nprintf 'started with %s:' \"$#\"\nfor a; do printf ' <%s>' \"$a\"; done\nprintf '\\nleft in the environment: <%s>\\n' \"$(env | grep -c ATLAS_FIRST)\"\n";

const HOSTILE: &str = "--help \"$HOME\" `id` $(id); 'q' \\ 한글\n둘째 줄 !! *";

#[test]
fn claude_code_gets_the_first_message_as_one_argument_and_the_person_keeps_a_shell() {
    for shell in ["/bin/zsh", "/bin/bash", "/bin/tcsh"] {
        let desk = Desk::with(shell);
        desk.program("claude", STAND_IN);
        let session = Uuid::new_v4();
        let message = HOSTILE.to_string();
        let id = desk.open(Program::Claude(ClaudeStart::First { session, message }));
        let screen = desk.watch(&id);
        let text = screen.wait_for("left in the environment: <0>");
        let told = format!("started with 4: <--session-id> <{session}> <--> <{HOSTILE}>");
        assert!(
            text.contains(&told.replace('\n', "\r\n")),
            "{shell}: {text}"
        );
        desk.run(
            &id,
            "echo my own $0 at $SHLVL; echo message=$ATLAS_FIRST$first.",
        );
        if shell == "/bin/tcsh" {
            screen.wait_for("ATLAS_FIRST: Undefined variable");
        } else {
            let text = screen.wait_for("message=.\r");
            assert!(
                text.contains(&format!("my own {shell} at 1")),
                "{shell}: {text}"
            );
        }
        desk.run(&id, "exit");
        screen.wait_for_the_end();
    }
}

#[test]
fn an_empty_message_and_a_continued_session_start_claude_code_without_one() {
    let desk = Desk::with("/bin/zsh");
    desk.program("claude", STAND_IN);
    let session = Uuid::new_v4();
    let message = String::new();
    let id = desk.open(Program::Claude(ClaudeStart::First { session, message }));
    let first = desk.watch(&id);
    first.wait_for(&format!("started with 2: <--session-id> <{session}>\r\n"));
    let id = desk.open(Program::Claude(continued(session, "")));
    let on = desk.watch(&id);
    on.wait_for(&format!("started with 2: <--resume> <{session}>\r\n"));
    assert_eq!(desk.terminals.list().unwrap()[1].kind, Kind::Claude);
}

#[test]
fn a_continued_session_that_never_began_begins_with_its_message_and_only_then() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        let told = STAND_IN.trim_start_matches("#!/bin/sh\n");
        let refuses = format!("#!/bin/sh\n{told}[ \"$1\" != --resume ] || [ -e begun ]\n");
        desk.program("claude", &refuses);
        let session = Uuid::new_v4();
        let id = desk.open(Program::Claude(continued(session, HOSTILE)));
        let screen = desk.watch(&id);
        desk.run(&id, "echo in''side");
        let text = screen.wait_for("inside");
        let anew = format!("started with 4: <--session-id> <{session}> <--> <{HOSTILE}>");
        assert_eq!(
            text.matches(&anew.replace('\n', "\r\n")).count(),
            1,
            "{text}"
        );
        fs::write(desk.work().join("begun"), "").unwrap();
        let id = desk.open(Program::Claude(continued(session, HOSTILE)));
        let screen = desk.watch(&id);
        desk.run(&id, "echo in''side");
        let text = screen.wait_for("inside");
        assert_eq!(text.matches("started with").count(), 1, "{text}");
        assert!(text.contains(&format!("<--resume> <{session}>")), "{text}");
    }
}

#[test]
fn a_paused_claude_code_comes_back_when_the_shell_beside_it_is_left() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program(
            "claude",
            "#!/bin/sh\necho at work\nkill -STOP $$\necho back again\n",
        );
        let session = Uuid::new_v4();
        let id = desk.open(Program::Claude(continued(session, "")));
        let screen = desk.watch(&id);
        screen.wait_for("Type exit to go back to it.");
        screen.wait_for("ready> ");
        assert!(!screen.text().contains("back again"));
        desk.run(&id, "exit");
        screen.wait_for("back again");
        desk.run(&id, "echo st''ill here");
        screen.wait_for("still here");
    }
}

#[test]
fn a_missing_claude_code_leaves_its_reason_and_a_shell() {
    let desk = Desk::with("/bin/zsh");
    fs::write(
        desk.account.home.join(".zshrc"),
        "PATH=/usr/bin:/bin; PROMPT='ready> '\n",
    )
    .unwrap();
    let session = Uuid::new_v4();
    let id = desk.open(Program::Claude(continued(session, "")));
    let screen = desk.watch(&id);
    screen.wait_for("command not found: claude");
    screen.wait_for("ready> ");
}

mod one_at_a_time_tests {
    use super::*;

    /// Descriptors and threads of this process, and its own memory in bytes.
    fn held_by_this_process() -> (usize, usize, u64) {
        let descriptors = fs::read_dir("/dev/fd").unwrap().count();
        let pid = std::process::id().to_string();
        let ps = |arguments: &[&str]| {
            let answer = std::process::Command::new("/bin/ps")
                .args(arguments)
                .output()
                .unwrap();
            String::from_utf8(answer.stdout).unwrap()
        };
        let threads = ps(&["-M", "-p", &pid]).lines().count() - 1;
        let resident: u64 = ps(&["-o", "rss=", "-p", &pid]).trim().parse().unwrap();
        (descriptors, threads, resident * 1024)
    }

    #[test]
    fn two_hundred_opens_and_ends_leave_nothing_behind() {
        let desk = Desk::with("/bin/sh");
        let open_and_end = |count: usize| {
            for _ in 0..count {
                let id = desk.open(Program::Shell);
                let screen = desk.watch(&id);
                until("a prompt", || !screen.text().is_empty(), String::new);
                assert_eq!(desk.terminals.end(&id).unwrap(), 0);
            }
        };
        open_and_end(20);
        let before = held_by_this_process();
        open_and_end(200);
        let after = held_by_this_process();
        println!("descriptors, threads, resident bytes: {before:?} then {after:?}");
        assert_eq!(after.0, before.0, "descriptors");
        assert_eq!(after.1, before.1, "threads");
        assert!(
            after.2 < before.2 + 8 * 1024 * 1024,
            "{before:?} then {after:?}"
        );
    }

    #[test]
    fn a_flood_in_one_terminal_does_not_slow_the_answers_of_another() {
        let desk = Desk::with("/bin/zsh");
        let (quiet, answers) = desk.shell();
        let (loud, flood) = desk.shell();
        desk.run(&quiet, "stty -echo; cat");
        thread::sleep(Duration::from_millis(300));
        let slowest = |name: &str| {
            let mut took: Vec<Duration> = (0..200)
                .map(|key| {
                    thread::sleep(Duration::from_millis(10));
                    let typed = format!("{name}{key}.");
                    let asked = Instant::now();
                    desk.terminals.write(&quiet, &format!("{typed}\n")).unwrap();
                    while !answers.text().ends_with(&format!("{typed}\r\n")) {
                        assert!(asked.elapsed() < PATIENCE);
                        thread::sleep(Duration::from_micros(100));
                    }
                    asked.elapsed()
                })
                .collect();
            took.sort();
            (took[100], took[190], took[199])
        };
        let alone = slowest("a");
        desk.run(&loud, "while :; do seq 1 300000; echo ro''und; done");
        flood.wait_for("1000\r\n");
        let begun = Instant::now();
        let beside = slowest("b");
        let took = begun.elapsed();
        let rounds = flood.text().matches("round").count();
        desk.terminals.write(&loud, "\u{3}").unwrap();
        println!(
            "an answer, median, 95th of 100 and longest: alone {alone:?}; beside {rounds} rounds of 300,000 lines in {took:?} {beside:?}"
        );
        assert!(beside.0 < Duration::from_millis(50), "{beside:?}");
    }

    #[test]
    fn twelve_quiet_terminals_cost_no_processor_time() {
        let desk = Desk::with("/bin/zsh");
        let before = held_by_this_process().2;
        let all: Vec<_> = (0..MOST_TERMINALS).map(|_| desk.shell()).collect();
        thread::sleep(Duration::from_secs(1));
        let quiet = held_by_this_process().2;
        let spent = || rustix::time::clock_gettime(rustix::time::ClockId::ProcessCPUTime);
        let begun = spent();
        thread::sleep(Duration::from_secs(5));
        let ended = spent();
        let nanos = (ended.tv_sec - begun.tv_sec) * 1_000_000_000 + ended.tv_nsec - begun.tv_nsec;
        for (id, _) in &all {
            desk.terminals.attach(id, Arc::new(|_| false)).unwrap();
            desk.run(id, "seq 1 300000; touch filled$$");
        }
        until(
            "twelve full terminals",
            || fs::read_dir(desk.work()).unwrap().count() == MOST_TERMINALS,
            String::new,
        );
        let full = held_by_this_process().2;
        println!(
            "12 quiet terminals: {} µs of processor time in 5 s; {} KiB each quiet, {} KiB each full",
            nanos / 1000,
            quiet.saturating_sub(before) / 12 / 1024,
            full.saturating_sub(before) / 12 / 1024
        );
        assert!(nanos < 5_000_000, "{nanos} ns");
    }
}
