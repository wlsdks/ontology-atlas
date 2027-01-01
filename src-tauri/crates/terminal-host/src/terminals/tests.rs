//! Real shells in real terminals, each in a throwaway home: no file of the person who runs the
//! tests is read.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

use agent_programs::ClaudeCode;
use agent_talk::program::ModelName;
use agent_talk::{Heard, ItemKey, Leave, RightToAnswer, Said, Wanted};
use machine_calls::processes::Processes;
use tempfile::TempDir;

use super::ends::find_what_runs_in;
use super::*;
use crate::end_rule::Ending;
use crate::history::HELD;
use crate::{Agent, HearsTalk, StatusLine, TalkStart, Usage};

const PATIENCE: Duration = Duration::from_secs(20);

/// The questions that wait, as a conversation would hold them.
#[derive(Default)]
struct Questions(Mutex<Vec<Question>>);

#[derive(Clone)]
struct Question {
    terminal: String,
    id: ItemKey,
    what: Arc<Wanted>,
}

impl HearsTalk for Questions {
    fn opened(&self, _: &str) {}

    fn hear(&self, terminal: &str, heard: Vec<Heard>, _: Instant) -> Option<Instant> {
        let mut held = self.0.lock().unwrap();
        for Heard { said, .. } in heard {
            match said {
                Said::Asks(ask) => held.push(Question {
                    terminal: terminal.to_owned(),
                    id: ask.answered.ask().clone(),
                    what: ask.what,
                }),
                Said::AskOver { ask, .. } => held.retain(|one| one.id != ask),
                Said::Gone => held.clear(),
                _ => {}
            }
        }
        None
    }

    fn forgotten(&self, _: &str) {}
}

impl Questions {
    fn told(self: &Arc<Self>) -> Arc<dyn HearsTalk> {
        Arc::<Self>::clone(self)
    }

    fn all(&self) -> Vec<Question> {
        self.0.lock().unwrap().clone()
    }
}

fn allow(ask: &ItemKey) -> Order<()> {
    Order::LetGo {
        right: RightToAnswer::of(ask.clone()),
        leave: Leave::Once,
        noted: (),
    }
}

/// The stand-in for the program beside the app. Cargo puts it in `target/debug/examples`, and this test
/// somewhere below `target/debug`.
pub(crate) fn relay() -> PathBuf {
    let test = std::env::current_exe().unwrap();
    let above = test
        .ancestors()
        .map(|folder| folder.join("examples/stand_in_agent"));
    let mut built = above.filter(|program| program.is_file());
    built.next().expect("the stand-in agent is built")
}

/// The person's account and folder of a test, and their terminals, which end with it.
struct Desk {
    folder: TempDir,
    account: Account,
    /// The folder of the account of Claude Code's that a terminal is opened on.
    chosen: Option<PathBuf>,
    status_line: Option<StatusLine>,
    talk: Option<Arc<dyn HearsTalk>>,
    model: Option<ModelName>,
    other_rules: Option<OtherRules>,
    terminals: Terminals,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.terminals.end_all();
    }
}

impl Desk {
    fn with(shell: &str) -> Self {
        Self::within(tempfile::tempdir().unwrap(), shell)
    }

    fn within(folder: tempfile::TempDir, shell: &str) -> Self {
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
            chosen: None,
            status_line: None,
            talk: None,
            model: None,
            other_rules: None,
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
            account: self.chosen.clone().map(|folder| crate::AccountFolder {
                of: &ClaudeCode,
                folder,
            }),
            status_line: self.status_line.clone(),
            talk: self.talk.clone(),
            model: self.model.clone(),
            other_rules: self.other_rules.clone(),
            judge: None,
        };
        self.terminals.open_as(&self.account, opening)
    }

    /// Opens a shell and waits for its prompt.
    /// One in which a line was entered.
    fn used_shell(&self) -> String {
        let id = self.open(Program::Shell);
        self.terminals.write(&id, "\r").unwrap();
        id
    }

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

    fn listed(&self, id: &str) -> Listed {
        let listed = self.terminals.list().unwrap();
        listed.into_iter().find(|one| one.id == id).unwrap()
    }

    fn state(&self, id: &str) -> State {
        self.listed(id).state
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
    let size = || desk.terminals.size(&id).unwrap();
    assert_ne!(
        size(),
        Size {
            cols: 101,
            rows: 31
        }
    );
    resize(101, 31);
    resize(0, 0);
    assert_eq!(
        size(),
        Size {
            cols: 101,
            rows: 31
        },
        "a page that comes draws at it"
    );
    desk.run(&id, "stty size");
    screen.wait_for("31 101");
}

#[test]
fn a_new_size_is_never_lost_to_the_output_that_comes_with_it() {
    let desk = Desk::with("/bin/zsh");
    let (id, screen) = desk.shell();
    for cols in 100..130 {
        // A page that comes says its size while it is sent what was held for it.
        let screen = desk.watch(&id);
        desk.terminals.resize(&id, Size { cols, rows: 31 }).unwrap();
        thread::sleep(Duration::from_millis(20));
        desk.run(&id, "stty size");
        screen.wait_for(&format!("31 {cols}\r\n"));
    }
    drop(screen);
    let screen = desk.watch(&id);
    desk.run(
        &id,
        "for i in {1..300}; do echo $i; sleep 0.005; done; stty size",
    );
    screen.wait_for("\n50\r\n");
    desk.terminals
        .resize(&id, Size { cols: 99, rows: 33 })
        .unwrap();
    screen.wait_for("\n300\r\n33 99\r\n");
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
    assert_eq!(
        desk.terminals.end(&id).unwrap(),
        Some(0),
        "it ended by itself"
    );
    // What a person left running past their shell goes on, as in their own terminal.
    assert!(runs(left));
    let _ = std::process::Command::new("/bin/kill")
        .arg(left.to_string())
        .status();
}

/// Linux keeps a terminal open for as long as anything has it open.
#[test]
fn a_shell_that_was_left_ends_its_terminal_whatever_goes_on_drawing_there() {
    let desk = Desk::with("/bin/bash");
    let (id, screen) = desk.shell();
    desk.run(&id, "sleep 30 & disown; echo left=$!");
    let left = told_pid(&screen, "left");
    desk.run(&id, "echo last; exit 3");
    screen.wait_for_the_end();
    assert_eq!(desk.state(&id), State::Ended);
    assert!(runs(left), "nothing held the terminal");
    assert!(screen.text().contains("last\r\n"), "{}", screen.text());
    assert_eq!(screen.ends(), 1);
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
fn a_program_beside_the_shell_is_told_wherever_it_runs_and_a_prompt_is_none() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        // A helper that the startup files leave running, and one that each prompt waits for.
        add_to_startup_files(
            &desk,
            "sleep 60 & precmd() { sleep 0.05; }; PROMPT_COMMAND='sleep 0.05'",
        );
        // Each says itself that it runs: before that a key goes to the shell, and what runs may be the
        // helper of the last prompt.
        desk.program("asks", "#!/bin/bash\necho it runs\nread -n 1\n");
        desk.program(
            "long",
            "#!/bin/sh\necho it runs > /dev/tty\nexec sleep 61\n",
        );
        let (id, screen) = desk.shell();
        let runs = || desk.terminals.runs_a_program(&id).unwrap();
        assert_eq!(runs(), Some(false), "{shell}, nothing typed yet");
        let said = || screen.text().matches("it runs").count();
        let run_until_begun = |line: &str| {
            let before = said();
            desk.run(&id, line);
            let says_so = line.contains("long") || line == "asks";
            until(
                &format!("word of {line} in {shell}"),
                || !says_so || said() > before,
                || screen.text(),
            );
            until(
                &format!("{line} in {shell}"),
                || runs() == Some(true),
                || format!("{:?} {}", runs(), screen.text()),
            );
        };
        let at_a_prompt = |after: &str| {
            until(
                &format!("prompt after {after}"),
                || runs() == Some(false),
                || format!("{:?} {}", runs(), screen.text()),
            );
            for _ in 0..5 {
                desk.run(&id, "");
                // A busy computer may take longer over the helper than the limit of a real close.
                let runs = desk.terminals.runs_a_program_for(&id, PATIENCE).unwrap();
                assert_eq!(runs, Some(false), "{shell}, a prompt after {after}");
            }
        };
        at_a_prompt("the start");
        for (line, stop) in [
            ("long", "\u{3}"),
            ("long &", "kill %%\r"),
            ("x=$(long)", "\u{3}"),
            ("while [ ! -e stop ]; do sleep 0.01; done", ""),
            ("asks", "k"),
            ("/bin/bash", "exit\r"),
        ] {
            // Here and not in the line: a slow removal there took the file of this turn with it.
            let _ = fs::remove_file(desk.work().join("stop"));
            run_until_begun(line);
            fs::write(desk.work().join("stop"), "").unwrap();
            desk.terminals.write(&id, stop).unwrap();
            at_a_prompt(line);
        }
        run_until_begun("long");
        desk.terminals.write(&id, "\u{1a}").unwrap();
        until(
            "word that it is paused",
            || {
                ["Stopped", "suspended"]
                    .iter()
                    .any(|word| screen.text().contains(word))
            },
            || screen.text(),
        );
        assert_eq!(runs(), Some(true), "{shell}, paused: {}", screen.text());
        desk.terminals.end(&id).unwrap();
        assert_eq!(runs(), Some(false), "{shell}, ended");
    }
}

#[test]
fn a_line_is_awaited_only_by_a_shell_that_edits_it() {
    for (shell, question) in [
        ("/bin/zsh", "read -r -k 1 'a?update? '"),
        ("/bin/zsh", "read -rs -k 1 'a?update? '"),
        ("/bin/zsh", "read -r 'a?update? '"),
        ("/bin/bash", "read -rsn 1 -p 'update? ' a"),
        ("/bin/bash", "/bin/bash -c 'read -rp \"update? \" a'"),
    ] {
        let desk = Desk::with(shell);
        add_to_startup_files(&desk, question);
        let id = desk.open(Program::Shell);
        let screen = desk.watch(&id);
        let awaits = || desk.terminals.awaits_a_line(&id).unwrap();
        screen.wait_for("update? ");
        assert_eq!(awaits(), Some(false), "{shell}, {question}");
        desk.run(&id, "n");
        until(question, || awaits() == Some(true), || screen.text());
        desk.run(&id, "sleep 60");
        until("sleep", || awaits() == Some(false), || screen.text());
        desk.terminals.end(&id).unwrap();
        assert_eq!(awaits(), Some(false), "{shell}, ended");
    }
}

#[test]
fn what_cannot_be_told_from_a_waiting_shell_is_not_called_a_no() {
    let desk = Desk::with("/bin/zsh");
    desk.program(
        "waits",
        "#!/bin/bash\nstty raw\necho wait''ing\nread -n 1\n",
    );
    for (line, shown) in [
        ("echo beg''un; while :; do :; done", "begun"),
        ("exec waits", "waiting"),
    ] {
        let (id, screen) = desk.shell();
        desk.run(&id, line);
        screen.wait_for(shown);
        assert_eq!(desk.terminals.runs_a_program(&id).unwrap(), None, "{line}");
        desk.terminals.end(&id).unwrap();
    }
    desk.program("claude", "#!/bin/bash\nexit 0\n");
    let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
    let runs = || desk.terminals.runs_a_program(&id).unwrap();
    until("the end of claude", || runs() == Some(false), String::new);
    desk.terminals.write(&id, "sleep 61\r").unwrap();
    assert_eq!(runs(), None, "a line was typed since Claude Code left");
    let unknown = desk.terminals.runs_a_program("none");
    assert!(matches!(unknown, Err(Refusal::Unknown)));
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
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    let left: Vec<u32> = started.into_iter().filter(|pid| runs(*pid)).collect();
    assert!(left.is_empty(), "{left:?} of {started:?} still run");
    screen.wait_for_the_end();
    assert_eq!(desk.state(&id), State::Ended);
    assert!(runs(beside), "another terminal's program ended too");
    assert_eq!(desk.terminals.end_all(), Some(0));
    assert!(!runs(beside));
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
}

/// Who would be signalled is written down and nobody is: a wrong answer would reach a terminal of
/// whoever runs the tests.
#[test]
fn a_closed_terminal_s_number_names_no_program_of_the_one_that_has_it_next() {
    let desk = Desk::with("/bin/zsh");
    let (id, _) = desk.shell();
    let ours = desk.terminals.find(&id).unwrap();
    let number = ours.side.upgrade().unwrap().device;
    // It runs on past the hang-up and lets go of its terminal, whose number is then free.
    desk.run(&id, "trap '' HUP; exec sleep 60 </dev/null >/dev/null 2>&1");
    let is_closed = || ours.carried.flow().life() == Life::Closed;
    until("closed terminal", is_closed, String::new);
    let theirs = Desk::with("/bin/zsh");
    let has_it = |other: &Arc<Terminal>| {
        let side = other.side.upgrade();
        side.is_some_and(|side| side.device == number)
    };
    for _ in 0..MOST_TERMINALS {
        theirs.shell();
        if theirs.terminals.held().terminals.iter().any(has_it) {
            break;
        }
    }
    let taken = theirs.terminals.held().terminals.iter().any(has_it);
    let mut signalled = Vec::new();
    let mut ending = Ending::default();
    find_what_runs_in(&KernelProcesses, &[&ours], &mut ending).unwrap();
    ending
        .signal(&KernelProcesses, |key| signalled.push(key.pid()))
        .unwrap();
    let root = ours.root.pid();
    let _ = std::process::Command::new("/bin/kill")
        .arg(root.to_string())
        .status();
    until("the end of ours", || ours.has_ended(), String::new);
    println!("the number was taken by the next terminal: {taken}");
    assert_eq!(signalled, [root]);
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
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(1));
    assert!(asked.elapsed() < Duration::from_secs(3));
    assert!(runs(stays));
    let _ = std::process::Command::new("/bin/kill")
        .args(["-9", &stays.to_string()])
        .status();
}

#[test]
fn a_shell_in_which_nobody_entered_a_line_takes_no_room_until_somebody_does() {
    let desk = Desk::with("/bin/zsh");
    let untouched: Vec<String> = (0..4).map(|_| desk.open(Program::Shell)).collect();
    for _ in 1..MOST_TERMINALS {
        desk.used_shell();
    }
    let last = desk.open(Program::Shell);
    // Letters that were not entered ran nothing.
    desk.terminals.write(&last, "half").unwrap();
    let another = desk.open(Program::Shell);
    desk.terminals.write(&untouched[0], "\r").unwrap();
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
    desk.terminals.end(&another).unwrap();
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
}

#[test]
fn untouched_shells_have_a_limit_too() {
    let desk = Desk::with("/bin/zsh");
    for _ in 0..MOST_WITH_UNTOUCHED {
        desk.open(Program::Shell);
    }
    assert_eq!(desk.terminals.limit_reached(), MOST_WITH_UNTOUCHED);
    assert!(matches!(
        desk.try_open(Program::Shell),
        Err(Refusal::TooMany)
    ));
}

#[test]
fn an_untouched_shell_beside_twelve_is_not_told_as_the_limit() {
    let desk = Desk::with("/bin/zsh");
    desk.open(Program::Shell);
    for _ in 0..MOST_TERMINALS {
        desk.used_shell();
    }
    assert!(desk.terminals.is_full());
    assert_eq!(desk.terminals.limit_reached(), MOST_TERMINALS);
}

#[test]
fn twelve_run_at_once_and_an_ended_one_makes_room() {
    let desk = Desk::with("/bin/zsh");
    let ids: Vec<String> = (0..MOST_TERMINALS).map(|_| desk.used_shell()).collect();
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
fn terminals_for_another_crate_s_tests_open_in_the_home_they_are_given() {
    let desk = Desk::with("/bin/zsh");
    let terminals = Terminals::for_account("sam", &desk.account.home, Path::new("/bin/zsh"));
    let folder = desk.work();
    let size = Size { cols: 80, rows: 24 };
    let program = Program::Shell;
    let id = terminals
        .open(Opening {
            folder,
            size,
            program,
            account: None,
            status_line: None,
            talk: None,
            model: None,
            other_rules: None,
            judge: None,
        })
        .unwrap();
    let screen = Screen::default();
    terminals.attach(&id, screen.page(&terminals, &id)).unwrap();
    screen.wait_for("ready> ");
    terminals.write(&id, "echo \"$USER at $HOME.\"\r").unwrap();
    screen.wait_for(&format!("sam at {}.\r", desk.account.home.display()));
    terminals.end_all();
}

#[test]
fn what_cannot_start_says_so_and_takes_no_place() {
    let mut desk = Desk::with("/bin/zsh");
    let opening = |folder: &str| Opening {
        folder: folder.into(),
        size: Size { cols: 80, rows: 24 },
        program: Program::Shell,
        account: None,
        status_line: None,
        talk: None,
        model: None,
        other_rules: None,
        judge: None,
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

fn first_of(message: &str) -> TalkStart {
    let (session, message) = (Uuid::nil(), message.to_string());
    TalkStart::First { session, message }
}

fn spare_of_none() -> TalkStart {
    let (session, spare) = (Uuid::from_u128(1), Uuid::from_u128(2));
    TalkStart::ContinueOrSpare { session, spare }
}

fn continued(session: Uuid, message: &str) -> TalkStart {
    let message = message.to_string();
    TalkStart::Continue { session, message }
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
        let id = desk.open(Program::Talk(
            &ClaudeCode,
            TalkStart::First { session, message },
        ));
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
fn claude_code_opens_on_the_chosen_account_and_so_do_the_shells_of_the_task() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let mut desk = Desk::with(shell);
        desk.program(
            "claude",
            "#!/bin/sh\necho \"on <$CLAUDE_CONFIG_DIR> left <$ATLAS_ACCOUNT>\"\n",
        );
        // Letter for letter, as another spelling is another sign-in.
        let chosen = "/no such/it's \"$HOME\"//";
        desk.chosen = Some(chosen.into());
        let first = || TalkStart::First {
            session: Uuid::new_v4(),
            message: String::new(),
        };
        let agent = desk.open(Program::Talk(&ClaudeCode, first()));
        let screen = desk.watch(&agent);
        desk.run(&agent, "claude; echo do''ne");
        let text = screen.wait_for("done");
        let named = format!("on <{chosen}> left <>");
        assert_eq!(text.matches(&named).count(), 2, "{shell}: {text}");
        let (plain, screen) = desk.shell();
        desk.run(&plain, "claude");
        screen.wait_for(&named);

        for file in [".zshrc", ".bash_profile"] {
            let file = desk.account.home.join(file);
            let own = fs::read_to_string(&file).unwrap();
            let own = format!("{own}export CLAUDE_CONFIG_DIR=/of/the/file\n");
            fs::write(file, own).unwrap();
        }
        let agent = desk.open(Program::Talk(&ClaudeCode, first()));
        desk.watch(&agent).wait_for(&named);
        desk.chosen = None;
        let agent = desk.open(Program::Talk(&ClaudeCode, first()));
        desk.watch(&agent).wait_for("on </of/the/file> left <>");
    }
}

#[test]
fn a_chosen_account_opens_past_every_alias_and_function_and_the_terminal_s_own_through_them() {
    let ways = [
        (
            "alias claude='CLAUDE_CONFIG_DIR=/private claude --mine'",
            true,
        ),
        (
            "alias mine='CLAUDE_CONFIG_DIR=/private command claude --mine'\nalias claude=mine",
            true,
        ),
        ("alias claude='$HOME/bin/mine'", true),
        (
            "use_private() { export CLAUDE_CONFIG_DIR=/private; }\nclaude() { use_private; command claude --mine \"$@\"; }",
            true,
        ),
        ("fpath=($HOME/functions $fpath); autoload -Uz claude", false),
        (
            "alias -g claude='claude --mine'; export CLAUDE_CONFIG_DIR=/private",
            false,
        ),
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (way, is_for_both) in ways {
            if !is_for_both && shell != "/bin/zsh" {
                continue;
            }
            let mut desk = Desk::with(shell);
            desk.program(
                "claude",
                "#!/bin/sh\necho \"on <$CLAUDE_CONFIG_DIR> with <$1>\"\n",
            );
            desk.program(
                "mine",
                "#!/bin/sh\nCLAUDE_CONFIG_DIR=/private exec claude --mine \"$@\"\n",
            );
            let functions = desk.account.home.join("functions");
            fs::create_dir(&functions).unwrap();
            let function = "CLAUDE_CONFIG_DIR=/private command claude --mine \"$@\"\n";
            fs::write(functions.join("claude"), function).unwrap();
            desk.starts_with(way);
            let own = desk.open(Program::Talk(&ClaudeCode, a_start()));
            desk.watch(&own).wait_for("on </private> with <--mine>");
            desk.chosen = Some("/of/work".into());
            let session = Uuid::new_v4();
            for (start, option) in [
                (a_start(), "--session-id"),
                (continued(session, ""), "--resume"),
                (spare_of_none(), "--resume"),
            ] {
                let id = desk.open(Program::Talk(&ClaudeCode, start));
                let text = desk.watch(&id).wait_for("ready> ");
                let on_it = format!("on </of/work> with <{option}>");
                assert!(text.contains(&on_it), "{shell} {way}: {text}");
                assert!(!text.contains("on </private>"), "{shell} {way}: {text}");
            }
        }
    }
}

#[test]
fn a_chosen_account_whose_claude_is_only_an_alias_leaves_with_127() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let mut desk = Desk::with(shell);
        desk.starts_with("alias claude='echo mine'");
        desk.chosen = Some("/of/work".into());
        let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
        let left = || desk.listed(&id).agent == Some(Agent::Left(127));
        until("its status", left, || format!("{:?}", desk.listed(&id)));
    }
}

#[test]
fn an_empty_message_and_a_continued_session_start_claude_code_without_one() {
    let desk = Desk::with("/bin/zsh");
    desk.program("claude", STAND_IN);
    let session = Uuid::new_v4();
    let message = String::new();
    let id = desk.open(Program::Talk(
        &ClaudeCode,
        TalkStart::First { session, message },
    ));
    let first = desk.watch(&id);
    first.wait_for(&format!("started with 2: <--session-id> <{session}>\r\n"));
    let id = desk.open(Program::Talk(&ClaudeCode, continued(session, "")));
    let on = desk.watch(&id);
    on.wait_for(&format!("started with 2: <--resume> <{session}>\r\n"));
    assert_eq!(desk.terminals.list().unwrap()[1].kind, Kind::Agent);
}

#[test]
fn a_continued_session_that_never_began_begins_with_its_message_and_only_then() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        let told = STAND_IN.trim_start_matches("#!/bin/sh\n");
        let refuses = format!("#!/bin/sh\n{told}[ \"$1\" != --resume ] || [ -e begun ]\n");
        desk.program("claude", &refuses);
        let session = Uuid::new_v4();
        let id = desk.open(Program::Talk(&ClaudeCode, continued(session, HOSTILE)));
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
        let id = desk.open(Program::Talk(&ClaudeCode, continued(session, HOSTILE)));
        let screen = desk.watch(&id);
        desk.run(&id, "echo in''side");
        let text = screen.wait_for("inside");
        assert_eq!(text.matches("started with").count(), 1, "{text}");
        assert!(text.contains(&format!("<--resume> <{session}>")), "{text}");
    }
}

#[test]
fn a_new_beginning_is_told_while_it_runs_and_ever_after() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (start, refuses, status) in [
            (continued(Uuid::nil(), "M"), true, 0),
            (continued(Uuid::nil(), ""), true, 1),
            (continued(Uuid::nil(), ""), false, 0),
            (first_of("M"), true, 1),
        ] {
            let desk = Desk::with(shell);
            let is_first = matches!(start, TalkStart::First { .. });
            let anew = refuses && !is_first;
            let test = std::process::id();
            let refusal = if refuses {
                format!("while kill -0 {test} && [ ! -e refuse ]; do sleep 0.02; done; exit 1")
            } else {
                ":".into()
            };
            desk.program(
                "claude",
                &format!("#!/bin/bash\n[ \"$1\" = --resume ] && {{ echo resum''ing; {refusal}; }}\necho at work\ntrap 'echo back' CONT\nwhile kill -0 {test} && [ ! -e leave ]; do sleep 0.02; done\nexit {status}\n"),
            );
            let id = desk.open(Program::Talk(&ClaudeCode, start));
            let screen = desk.watch(&id);
            let how = || {
                let listed = desk.listed(&id);
                (listed.agent.unwrap(), listed.began_anew)
            };
            let what = format!("{shell}, first {is_first}, refuses {refuses}, {status}");
            if anew {
                screen.wait_for("resuming");
                assert_eq!(how(), (Agent::Running, false), "{what}: resuming");
                fs::write(desk.work().join("refuse"), "").unwrap();
            }
            screen.wait_for("at work");
            assert_eq!(how(), (Agent::Running, anew), "{what}");
            thread::sleep(Duration::from_millis(200));
            desk.terminals.write(&id, "\u{1a}").unwrap();
            screen.wait_for("ready> ");
            assert_eq!(how(), (Agent::Paused, anew), "{what}");
            desk.run(&id, "exit");
            screen.wait_for("back\r\n");
            assert_eq!(how(), (Agent::Running, anew), "{what}");
            fs::write(desk.work().join("leave"), "").unwrap();
            until(
                "its end",
                || how().0 == Agent::Left(status),
                || screen.text(),
            );
            assert_eq!(how().1, anew, "{what}: left");
            assert!(!screen.text().contains("7337"), "{}", screen.text());
            desk.terminals.end(&id).unwrap();
            assert_eq!(how().1, anew, "{what}: ended");
        }
        let desk = Desk::with(shell);
        let (id, _) = desk.shell();
        assert!(!desk.listed(&id).began_anew);
    }
}

/// Starts of the stand-in, one line each with its arguments.
fn starts(desk: &Desk) -> Vec<String> {
    let written = fs::read_to_string(desk.work().join("starts")).unwrap_or_default();
    written.lines().map(String::from).collect()
}

/// `known` holds the conversations there are, and each is refused as often as its file says.
const KNOWS_ITS_CONVERSATIONS: &str = r#"#!/bin/bash
echo "$1 $2 $#" >> starts
if [ "$1" = --resume ]; then
  [ -e "known-$2" ] && [ ! -e "refused-$2" ] || exit 1
else
  [ ! -e "known-$2" ] || exit 1
  touch "known-$2"
fi
echo "at $2"
read -r typed
exit "${typed:-0}"
"#;

#[test]
fn a_spare_begins_only_where_the_conversation_is_refused_early_and_never_before_it() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program("claude", KNOWS_ITS_CONVERSATIONS);
        let (session, spare) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let refused = desk.work().join(format!("refused-{session}"));
        fs::write(desk.work().join(format!("known-{session}")), "").unwrap();
        fs::write(&refused, "").unwrap();
        let goes_on = |at: Uuid, began_anew: bool, leaves: &str, starts_of: &[(&str, Uuid)]| {
            let _ = fs::remove_file(desk.work().join("starts"));
            let start = TalkStart::ContinueOrSpare { session, spare };
            let id = desk.open(Program::Talk(&ClaudeCode, start));
            let screen = desk.watch(&id);
            screen.wait_for(&format!("at {at}"));
            desk.terminals.write(&id, "\u{1a}").unwrap();
            screen.wait_for("ready> ");
            desk.run(&id, "exit");
            until(
                "it to run on",
                || desk.listed(&id).agent == Some(Agent::Running),
                || screen.text(),
            );
            desk.run(&id, leaves);
            let status = leaves.parse().unwrap();
            until(
                "its end",
                || desk.listed(&id).agent == Some(Agent::Left(status)),
                || screen.text(),
            );
            let listed = desk.listed(&id);
            let told = (listed.is_spare, listed.began_anew);
            assert_eq!(told, (at == spare, began_anew), "{shell}");
            let expected: Vec<String> = starts_of
                .iter()
                .map(|(how, id)| format!("{how} {id} 2"))
                .collect();
            assert_eq!(starts(&desk), expected, "{shell}");
            desk.terminals.end(&id).unwrap();
        };
        let (on, begin) = ("--resume", "--session-id");
        goes_on(
            spare,
            true,
            "0",
            &[(on, session), (on, spare), (begin, spare)],
        );
        goes_on(spare, false, "0", &[(on, session), (on, spare)]);
        fs::remove_file(&refused).unwrap();
        goes_on(session, false, "3", &[(on, session)]);
    }
}

/// `SECONDS` is the shell's own count, so the person's function can say how long it ran.
#[test]
fn a_person_s_own_claude_that_leaves_with_one_after_a_minute_begins_nothing() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (ran, starts_of) in [(50, 3), (61, 1)] {
            let desk = Desk::with(shell);
            let own = format!(
                "claude() {{ echo \"$1\" >> starts; SECONDS=$((SECONDS + {ran})); return 1; }}\n"
            );
            add_to_startup_files(&desk, &own);
            let id = desk.open(Program::Talk(&ClaudeCode, spare_of_none()));
            let screen = desk.watch(&id);
            until(
                "its end",
                || desk.listed(&id).agent == Some(Agent::Left(1)),
                || screen.text(),
            );
            assert_eq!(starts(&desk).len(), starts_of, "{shell}, {ran} s");
            assert_eq!(desk.listed(&id).is_spare, starts_of > 1);
        }
    }
}

#[test]
fn only_a_shell_that_knows_no_claude_leaves_with_127() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (own, status) in [("", 127), ("claude() { return 127; }\n", 126)] {
            let desk = Desk::with(shell);
            add_to_startup_files(&desk, &format!("PATH=/usr/bin:/bin\n{own}"));
            let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
            let screen = desk.watch(&id);
            until(
                "its end",
                || matches!(desk.listed(&id).agent, Some(Agent::Left(_))),
                || screen.text(),
            );
            assert_eq!(desk.listed(&id).agent, Some(Agent::Left(status)), "{shell}");
        }
    }
}

#[test]
fn a_claude_that_ran_and_left_with_127_is_not_told_as_missing_after_a_pause_either() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program("claude", KNOWS_ITS_CONVERSATIONS);
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("")));
        let screen = desk.watch(&id);
        screen.wait_for("at 0");
        desk.terminals.write(&id, "\u{1a}").unwrap();
        screen.wait_for("ready> ");
        desk.run(&id, "exit");
        let agent = || desk.listed(&id).agent;
        until(
            "it to run on",
            || agent() == Some(Agent::Running),
            || screen.text(),
        );
        desk.run(&id, "127");
        until(
            "its end",
            || matches!(agent(), Some(Agent::Left(_))),
            || screen.text(),
        );
        assert_eq!(agent(), Some(Agent::Left(126)), "{shell}");
    }
}

/// zsh lets the person count `SECONDS` in fractions.
#[test]
fn the_spare_is_reached_where_seconds_have_fractions() {
    let desk = Desk::with("/bin/zsh");
    add_to_startup_files(&desk, "typeset -F SECONDS\n");
    desk.program("claude", KNOWS_ITS_CONVERSATIONS);
    let (session, spare) = (Uuid::from_u128(1), Uuid::from_u128(2));
    let id = desk.open(Program::Talk(
        &ClaudeCode,
        TalkStart::ContinueOrSpare { session, spare },
    ));
    let screen = desk.watch(&id);
    until(
        "the spare, or its end",
        || {
            screen.text().contains(&format!("at {spare}"))
                || matches!(desk.listed(&id).agent, Some(Agent::Left(_)))
        },
        || screen.text(),
    );
    assert!(desk.listed(&id).is_spare, "{}", screen.text());
}

#[test]
fn a_claude_that_removes_itself_and_leaves_with_127_is_not_told_as_missing() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program(
            "claude",
            "#!/bin/bash\necho x >> starts\nrm \"$0\"\nexit 127\n",
        );
        // Neither shell keeps where it found a program, as after an update of it.
        add_to_startup_files(&desk, "unsetopt HASH_CMDS 2>/dev/null; set +h 2>/dev/null");
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
        let screen = desk.watch(&id);
        let agent = || desk.listed(&id).agent;
        until(
            "its end",
            || matches!(agent(), Some(Agent::Left(_))),
            || screen.text(),
        );
        assert_eq!(
            (starts(&desk).len(), agent()),
            (1, Some(Agent::Left(126))),
            "{shell}"
        );
    }
}

/// A page that draws nothing holds the program's output up, and with it the mark of the start.
#[test]
fn a_claude_that_started_behind_unread_output_is_not_told_as_never_started() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program("claude", "#!/bin/bash\necho x >> starts\nsleep 60\n");
        add_to_startup_files(&desk, "head -c 655360 /dev/zero | tr '\\0' x");
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
        desk.terminals.attach(&id, Arc::new(|_| true)).unwrap();
        until("a start", || starts(&desk).len() == 1, String::new);
        desk.terminals.end(&id).unwrap();
        assert_ne!(desk.listed(&id).agent, Some(Agent::Starting), "{shell}");
    }
}

/// End is pressed while the startup files flood the terminal, before any Claude Code.
#[test]
fn an_end_in_a_flood_of_a_startup_file_comes_in_time() {
    let desk = Desk::with("/bin/zsh");
    add_to_startup_files(&desk, "yes");
    let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
    desk.terminals.attach(&id, Arc::new(|_| true)).unwrap();
    thread::sleep(Duration::from_millis(500));
    assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
    assert_eq!(desk.state(&id), State::Ended);
}

#[test]
fn only_claude_code_s_own_refusal_begins_a_continued_session_anew() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (leaves, count) in [
            ("exit 1", 2),
            ("exit 0", 1),
            ("exit 130", 1),
            ("exit 143", 1),
            ("kill -INT $$", 1),
            ("kill -TERM $$", 1),
            ("kill -KILL $$", 1),
        ] {
            let desk = Desk::with(shell);
            let script = format!(
                "#!/bin/sh\necho \"$1\" >> starts\n[ \"$1\" = --resume ] && {{ {leaves}; }}\nexit 0\n"
            );
            desk.program("claude", &script);
            let id = desk.open(Program::Talk(&ClaudeCode, continued(Uuid::nil(), "M")));
            let screen = desk.watch(&id);
            screen.wait_for("ready> ");
            assert_eq!(starts(&desk).len(), count, "{shell} {leaves}");
            assert_eq!(desk.state(&id), State::Running);
        }
    }
}

#[test]
fn an_end_begins_no_session_anew() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for leaves in ["exit 1", "sleep 0.3; exit 1"] {
            let desk = Desk::with(shell);
            let script = format!(
                "#!/bin/bash\necho \"$1\" >> starts\ntrap '{leaves}' TERM HUP\necho up\nwhile kill -0 {}; do sleep 0.05; done\n",
                std::process::id()
            );
            desk.program("claude", &script);
            let id = desk.open(Program::Talk(&ClaudeCode, continued(Uuid::nil(), "M")));
            desk.watch(&id).wait_for("up");
            desk.terminals.end(&id).unwrap();
            thread::sleep(Duration::from_millis(500));
            assert_eq!(starts(&desk), ["--resume"], "{shell} {leaves}");
        }
    }
}

#[test]
fn ctrl_c_while_claude_code_loads_leaves_the_person_in_their_shell() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for start in [first_of("M"), continued(Uuid::nil(), "M")] {
            let desk = Desk::with(shell);
            desk.program(
                "claude",
                "#!/bin/sh\necho \"$1\" >> starts\necho loading\nsleep 5\n",
            );
            let id = desk.open(Program::Talk(&ClaudeCode, start));
            let screen = desk.watch(&id);
            screen.wait_for("loading");
            desk.terminals.write(&id, "\u{3}").unwrap();
            screen.wait_for("ready> ");
            desk.run(&id, "echo st''ill here");
            screen.wait_for("still here");
            assert_eq!(starts(&desk).len(), 1, "{shell}");
        }
    }
}

#[test]
fn what_a_startup_file_sets_neither_ends_the_terminal_nor_shows_the_message_around() {
    for (shell, setting) in [
        ("/bin/zsh", "setopt all_export"),
        ("/bin/bash", "set -a"),
        ("/bin/zsh", "setopt err_exit"),
        ("/bin/bash", "set -e"),
        ("/bin/zsh", "setopt err_return"),
        ("/bin/zsh", "set -u"),
        ("/bin/bash", "set -u"),
        ("/bin/zsh", "typeset -r first=x"),
        ("/bin/bash", "readonly first=x"),
        ("/bin/zsh", "trap '' HUP TERM"),
        ("/bin/zsh", "claude() { command claude \"$@\"; }"),
    ] {
        let desk = Desk::with(shell);
        desk.program(
            "claude",
            "#!/bin/sh\necho \"told: $4\"\nenv | grep -q WORDS && echo sho''wn\nexit 1\n",
        );
        add_to_startup_files(&desk, setting);
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("WORDS")));
        let screen = desk.watch(&id);
        let is_settled = || screen.text().contains("ready> ") || screen.ends() > 0;
        until("a settled terminal", is_settled, || screen.text());
        assert_eq!(screen.ends(), 0, "{setting} ended the terminal");
        let text = screen.text();
        assert!(
            text.contains("told: WORDS") && !text.contains("shown"),
            "{setting}: {text}"
        );
        thread::sleep(Duration::from_millis(100));
        assert_eq!(desk.state(&id), State::Running, "{setting}");
    }
}

/// Adds `line` to what the person's shell reads as it starts.
fn add_to_startup_files(desk: &Desk, line: &str) {
    for file in [".zshrc", ".bash_profile"] {
        let path = desk.account.home.join(file);
        let text = fs::read_to_string(&path).unwrap() + line + "\n";
        fs::write(&path, text).unwrap();
    }
}

#[test]
fn a_line_that_a_startup_file_kept_from_running_is_told_from_one_that_ran() {
    let hands_over = "PS1='other> ' exec /bin/bash --norc";
    for (shell, setting, prompt, agent) in [
        ("/bin/zsh", hands_over, "other> ", Agent::Starting),
        ("/bin/bash", hands_over, "other> ", Agent::Starting),
        ("/bin/zsh", "", "ready> ", Agent::Left(0)),
    ] {
        let desk = Desk::with(shell);
        desk.program("claude", STAND_IN);
        add_to_startup_files(&desk, setting);
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
        let screen = desk.watch(&id);
        screen.wait_for(prompt);
        assert_eq!(desk.listed(&id).agent, Some(agent), "{shell} {setting}");
        let forged = Uuid::nil();
        desk.run(
            &id,
            &format!("printf '\\033]7337;{forged};runs\\007dr''awn'"),
        );
        screen.wait_for("drawn");
        assert_eq!(desk.listed(&id).agent, Some(agent), "another's mark");
    }
    let desk = Desk::with("/bin/zsh");
    let (id, _) = desk.shell();
    assert_eq!(desk.listed(&id).agent, None);
}

#[test]
fn ctrl_c_in_a_slow_startup_file_is_told_from_a_line_that_ran() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        desk.program("claude", STAND_IN);
        add_to_startup_files(&desk, "echo slow; sleep 2");
        let id = desk.open(Program::Talk(&ClaudeCode, first_of("M")));
        let screen = desk.watch(&id);
        screen.wait_for("slow");
        let is_starting = || desk.listed(&id).agent == Some(Agent::Starting);
        assert!(is_starting(), "{shell}");
        desk.terminals.write(&id, "\u{3}").unwrap();
        let is_settled = || screen.ends() > 0 || !is_starting();
        until("a settled line", is_settled, || screen.text());
        thread::sleep(Duration::from_millis(300));
        let has_run = || screen.text().contains("started with");
        // On a busy computer the program is running well before its first word.
        let agrees = || is_starting() || has_run();
        until("the word of a line that ran", agrees, || screen.text());
        let has_run = has_run();
        println!("{shell}: Ctrl+C in a startup file, and the line ran: {has_run}");
        assert_eq!(is_starting(), !has_run, "{}", screen.text());
    }
}

#[test]
fn a_paused_claude_code_comes_back_when_the_shell_beside_it_is_left() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for stops in ["STOP", "TSTP"] {
            let desk = Desk::with(shell);
            let script = format!(
                "#!/bin/sh\necho at work\nkill -{stops} $$\necho back again\nsleep 1\nexit 7\n"
            );
            desk.program("claude", &script);
            let id = desk.open(Program::Talk(&ClaudeCode, continued(Uuid::nil(), "")));
            let screen = desk.watch(&id);
            let agent = || desk.listed(&id).agent.unwrap();
            screen.wait_for("at work");
            screen.wait_for("Type exit to go back to it: fg does not reach it from here.");
            screen.wait_for("ready> ");
            assert_eq!(agent(), Agent::Paused, "{shell}");
            assert!(!screen.text().contains("back again"));
            desk.run(&id, "exit");
            screen.wait_for("back again");
            assert_eq!(agent(), Agent::Running, "{shell}");
            until("its end", || agent() == Agent::Left(7), || screen.text());
            desk.run(&id, "echo st''ill here");
            screen.wait_for("still here");
            assert!(!screen.text().contains("7337"), "a mark reached the page");
        }
    }
}

/// Presses Ctrl+Z as a person does, again and again, wherever in the line Claude Code runs.
#[test]
fn claude_code_can_be_paused_each_time_whichever_way_it_was_started() {
    let mut wrong = Vec::new();
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (way, start) in [
            ("first", first_of("M")),
            ("resumed", continued(Uuid::nil(), "M")),
            ("begun anew", continued(Uuid::nil(), "M")),
            ("a spare begun", spare_of_none()),
        ] {
            let desk = Desk::with(shell);
            let refuses = if way.contains("begun") { "exit 1" } else { ":" };
            desk.program(
                "claude",
                &format!("#!/bin/bash\n[ \"$1\" = --resume ] && {refuses}\necho \"$1\" >> starts\nn=0\ntrap 'n=$((n+1)); echo back $n' CONT\necho at work\nwhile [ ! -e finished ]; do sleep 0.05; done\nexit 7\n"),
            );
            let id = desk.open(Program::Talk(&ClaudeCode, start));
            let screen = desk.watch(&id);
            screen.wait_for("at work");
            for time in 1..=3 {
                thread::sleep(Duration::from_millis(200));
                desk.terminals.write(&id, "\u{1a}").unwrap();
                let agent = || desk.listed(&id).agent;
                let limit = Instant::now() + Duration::from_secs(3);
                while agent() != Some(Agent::Paused) && Instant::now() < limit {
                    thread::sleep(Duration::from_millis(5));
                }
                if agent() != Some(Agent::Paused) {
                    let state = desk.state(&id);
                    wrong.push(format!(
                        "{shell} {way}, pause {time}: {:?} {state:?}",
                        agent()
                    ));
                    break;
                }
                until(
                    "a prompt",
                    || screen.text().matches("ready> ").count() >= time,
                    || screen.text(),
                );
                desk.run(&id, "exit");
                screen.wait_for(&format!("back {time}\r\n"));
                if time == 3 {
                    fs::write(desk.work().join("finished"), "").unwrap();
                    until(
                        "its end",
                        || agent() == Some(Agent::Left(7)),
                        || screen.text(),
                    );
                }
            }
            assert_eq!(starts(&desk).len(), 1, "{shell} {way}");
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn a_missing_claude_code_leaves_its_reason_and_a_shell() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let desk = Desk::with(shell);
        add_to_startup_files(&desk, "PATH=/usr/bin:/bin");
        let id = desk.open(Program::Talk(&ClaudeCode, continued(Uuid::nil(), "M")));
        let screen = desk.watch(&id);
        screen.wait_for("command not found");
        screen.wait_for("ready> ");
        assert_eq!(desk.listed(&id).agent, Some(Agent::Left(127)), "{shell}");
    }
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
                assert_eq!(desk.terminals.end(&id).unwrap(), Some(0));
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

    fn processor_time() -> Duration {
        let spent = rustix::time::clock_gettime(rustix::time::ClockId::ProcessCPUTime);
        Duration::new(
            spent.tv_sec.cast_unsigned(),
            u32::try_from(spent.tv_nsec).unwrap(),
        )
    }

    #[test]
    fn what_nobody_takes_is_waited_for_without_work() {
        for (what, line) in [
            (
                "a page that is full, and typed text nobody reads",
                "stty raw -echo; yes",
            ),
            (
                "the same, and the program has gone",
                "stty raw -echo; (sleep 1; kill -9 $$) & yes",
            ),
        ] {
            let desk = Desk::with("/bin/zsh");
            let (id, _) = desk.shell();
            let sent = Arc::new(Mutex::new(0));
            let counted = Arc::clone(&sent);
            let page: Page = Arc::new(move |bytes| {
                *counted.lock().unwrap() += bytes.len();
                true
            });
            desk.terminals.attach(&id, page).unwrap();
            desk.run(&id, line);
            until(
                "a full page",
                || *sent.lock().unwrap() >= 256 * 1024,
                String::new,
            );
            desk.terminals.write(&id, &"y".repeat(100_000)).unwrap();
            thread::sleep(Duration::from_millis(1100));
            let before = processor_time();
            thread::sleep(Duration::from_millis(500));
            let worked = processor_time().saturating_sub(before);
            println!("{what}: {worked:?} of processor time in 0.5 s");
            assert!(worked < Duration::from_millis(20), "{what}: {worked:?}");
        }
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

/// Claude Code as far as its status line goes: it runs the one of the settings it was handed. Its first line
/// is that of the package for Node.js, as another script would be taken for the person's own.
const DRAWS_A_LINE: &str = r#"#!/usr/bin/env node
use strict;
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
print "atlas=", join(",", grep { /^ATLAS/ } keys %ENV), "\r\n";
print "options=", scalar(@ARGV), " last=$ARGV[-1]\r\n";
if (!defined $settings) { print "not handed over\r\n"; exit 0 }
open(my $file, "<", $settings) or die;
my $text = join "", <$file>;
my ($line) = $text =~ /"command":"((?:[^"\\]|\\.)*)"/s;
$line =~ s/\\(.)/$1 eq "n" ? "\n" : $1/ge;
my $talk = ($ENV{CLAUDE_CONFIG_DIR} || "$ENV{HOME}/.claude") . "/projects/-work/a.jsonl";
open(my $shell, "|-", "/bin/sh", "-c", $line);
print $shell '{"transcript_path":"' . $talk . '","cost":{"total_api_duration_ms":4,"x":0},"rate_limits":{"five_hour":{"used_percentage":43,"resets_at":1798172547}}}';
close $shell;
print "at=$settings=\r\n";
"#;

impl Desk {
    /// Puts [`DRAWS_A_LINE`] on the person's `PATH` as `name`.
    fn draws_as(&self, name: &str) {
        let node = self.account.home.join("bin/node");
        if !node.exists() {
            std::os::unix::fs::symlink("/usr/bin/perl", node).unwrap();
        }
        self.program(name, DRAWS_A_LINE);
    }

    /// Adds `lines` to what the person's shells read as they start.
    fn starts_with(&self, lines: &str) {
        for file in [".zshrc", ".bash_profile"] {
            let file = self.account.home.join(file);
            let text = fs::read_to_string(&file).unwrap();
            fs::write(&file, format!("{text}{lines}\n")).unwrap();
        }
    }
}

/// Opens Claude Code with a status line of the person's, and returns what it drew and what was told.
fn draws(desk: &mut Desk, start: TalkStart) -> (String, Vec<Usage>) {
    let told = Arc::new(Mutex::new(Vec::new()));
    let hears = Arc::clone(&told);
    desk.status_line = Some(StatusLine {
        own: Some("/usr/bin/wc -c | /usr/bin/tr -d ' '; echo \"it's\" mine".into()),
        tell: Arc::new(move |usage| hears.lock().unwrap().push(usage)),
    });
    let id = desk.open(Program::Talk(&ClaudeCode, start));
    let screen = desk.watch(&id);
    screen.wait_for("ready> ");
    desk.terminals.hear_usage();
    let before = told.lock().unwrap().len();
    desk.terminals.end(&id).unwrap();
    let text = screen.text();
    let told = told.lock().unwrap().clone();
    assert_eq!(told.len(), before * 2, "{told:?} {text}");
    (text, told)
}

fn a_start() -> TalkStart {
    TalkStart::First {
        session: Uuid::new_v4(),
        message: "hello".into(),
    }
}

#[test]
fn claude_code_is_handed_a_line_that_tells_the_figures_and_runs_the_person_s_own() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let mut desk = Desk::with(shell);
        desk.draws_as("claude");
        let session = Uuid::new_v4();
        let spare = Uuid::new_v4();
        for (start, options, last) in [
            (a_start(), 5, "hello".to_owned()),
            (
                TalkStart::ContinueOrSpare { session, spare },
                3,
                "--settings=".into(),
            ),
        ] {
            let (text, told) = draws(&mut desk, start);
            let end = format!("options={options} last={last}");
            assert!(text.contains(&end), "{shell}: {text}");
            assert!(text.contains("atlas=\r"), "{shell}: {text}");
            assert!(text.contains("it's mine"), "{shell}: {text}");
            let [Usage::Figures { five_hour, .. }, _] = told[..] else {
                panic!("{shell}: {told:?} {text}")
            };
            assert_eq!(five_hour.unwrap().percent.to_bits(), 43_f64.to_bits());
            let file = text.split("at=").nth(1).unwrap().split('=').next().unwrap();
            let folder = Path::new(file.strip_suffix("/settings.json").unwrap());
            assert!(folder.is_absolute() && !folder.exists(), "{file}");
        }
    }
}

#[test]
fn a_claude_that_is_more_than_claude_code_or_opens_another_folder_is_handed_nothing() {
    let cases = [
        ("alias claude='claude --settings /mine.json'", false),
        ("claude() { $HOME/bin/real \"$@\"; }", false),
        ("export CLAUDE_CONFIG_DIR=$HOME/another", false),
        ("alias claude='claude --verbose'", true),
        ("claude() { command claude --verbose \"$@\"; }", true),
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (startup, is_handed) in cases {
            let mut desk = Desk::with(shell);
            desk.draws_as("real");
            desk.draws_as("claude");
            desk.starts_with(startup);
            let (text, told) = draws(&mut desk, a_start());
            let is_as_said = text.contains("not handed over") != is_handed;
            assert!(is_as_said, "{shell} {startup}: {text}");
            assert_eq!(told.is_empty(), !is_handed, "{shell} {startup}");
        }
    }
}

#[test]
fn a_chosen_account_is_handed_the_line_whatever_a_startup_file_says_and_a_script_is_not() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for startup in [
            "export CLAUDE_CONFIG_DIR=/other",
            "alias claude='claude --settings /mine.json'",
        ] {
            let mut desk = Desk::with(shell);
            desk.draws_as("claude");
            desk.chosen = Some(desk.account.home.join("of work"));
            desk.starts_with(startup);
            let (text, told) = draws(&mut desk, a_start());
            assert!(!told.is_empty(), "{shell} {startup}: {text}");
            desk.draws_as("real");
            desk.program("claude", "#!/bin/sh\nexec real \"$@\"\n");
            let (text, told) = draws(&mut desk, a_start());
            assert!(told.is_empty(), "{shell} {startup}: {text}");
        }
    }
}

#[test]
fn a_quit_tells_the_last_figures_and_leaves_no_folder_even_of_a_claude_that_will_not_end() {
    let mut desk = Desk::with("/bin/zsh");
    desk.draws_as("claude");
    let stays = format!(
        "{DRAWS_A_LINE}$SIG{{HUP}} = $SIG{{TERM}} = 'IGNORE';\nprint \"pid=$$=\\r\\n\";\nsleep 60;\n"
    );
    desk.program("claude", &stays);
    desk.starts_with("trap '' HUP TERM");
    let told = Arc::new(Mutex::new(0));
    let hears = Arc::clone(&told);
    desk.status_line = Some(StatusLine {
        own: None,
        tell: Arc::new(move |_| *hears.lock().unwrap() += 1),
    });
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    let value = |name: &str| {
        let text = screen.text();
        let value = text
            .split(name)
            .nth(1)
            .and_then(|rest| rest.split_once('='));
        value.map(|(value, _)| value.to_owned())
    };
    until("it runs", || value("pid=").is_some(), || screen.text());
    let file = value("at=").unwrap();
    let folder = Path::new(file.strip_suffix("/settings.json").unwrap());
    assert!(folder.exists());
    let still_run = desk.terminals.end_all();
    let is_left = folder.exists();
    std::process::Command::new("/bin/kill")
        .args(["-9", &value("pid=").unwrap()])
        .status()
        .unwrap();
    assert!(still_run.is_some_and(|count| count > 0), "it ended");
    assert!(!is_left);
    assert!(*told.lock().unwrap() > 0);
}

/// Claude Code as far as a request for leave goes: it runs the hook of the settings it was handed beside its
/// question, and takes what is typed or the hook's answer, whichever comes first.
const ASKS_FOR_LEAVE: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2; use IO::Select;
$| = 1;
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
if (!defined $settings) { print "not handed over\r\n"; exit 0 }
open(my $file, "<", $settings) or die;
my $hook = decode_json(join "", <$file>)->{hooks}{PermissionRequest}[0]{hooks}[0];
for my $command ("one", "two") {
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in encode_json({ hook_event_name => "PermissionRequest", tool_name => "Bash", tool_input => { command => $command } });
  close $in;
  print "claude=$$\r\nhook=$pid\r\nleave for $command?\r\n";
  my $looks = IO::Select->new($out, \*STDIN);
  my $said;
  while (!defined $said) {
    for my $from ($looks->can_read) {
      sysread($from, my $bytes, 4096);
      if ($from != $out) { $said = "typed" } elsif (length $bytes) { $said = "hook " . decode_json($bytes)->{hookSpecificOutput}{decision}{behavior} } else { print "the hook left\r\n"; $looks->remove($out) }
    }
  }
  print "$command: $said\r\n";
}
"#;

#[test]
fn a_question_of_claude_code_is_answered_here_or_in_the_terminal_once() {
    let mut desk = Desk::with("/bin/zsh");
    desk.draws_as("claude");
    desk.program("claude", ASKS_FOR_LEAVE);
    let questions = Arc::new(Questions::default());
    desk.talk = Some(questions.told());
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    let ask = |command: &str| {
        screen.wait_for(&format!("leave for {command}?"));
        until("an ask", || questions.all().len() == 1, || screen.text());
        let asked = questions.all().remove(0);
        assert_eq!(asked.terminal, id);
        assert!(matches!(&*asked.what, Wanted::Command { command: asked, .. } if asked == command));
        asked.id
    };
    let first = ask("one");
    // The terminal came to the front, and the person moved over the choices: it still waits here.
    desk.terminals.write(&id, "\x1b[I").unwrap();
    assert_eq!(desk.terminals.answer(allow(&first)), Arrived::Sent);
    screen.wait_for("one: hook allow");
    until("no ask", || questions.all().is_empty(), || screen.text());
    let second = ask("two");
    desk.terminals.write(&id, "1\r").unwrap();
    assert_eq!(desk.terminals.answer(allow(&second)), Arrived::NotTaken);
    screen.wait_for("two: typed");
    until("no ask", || questions.all().is_empty(), || screen.text());
}

/// The hook of the only terminal of `desk`, which runs until its question is over.
fn hook_of(questions: &Questions, screen: &Screen) -> (ItemKey, u32) {
    let shown = || screen.text();
    until("an ask", || !questions.all().is_empty(), shown);
    (questions.all().remove(0).id, told_pid(screen, "hook"))
}

#[test]
fn a_question_asked_as_the_terminal_ends_leaves_nothing_behind() {
    let mut desk = Desk::with("/bin/bash");
    desk.draws_as("claude");
    desk.program("claude", ASKS_FOR_LEAVE);
    let questions = Arc::new(Questions::default());
    desk.talk = Some(questions.told());
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    let (ask, hook) = hook_of(&questions, &screen);
    desk.terminals.end(&id).unwrap();
    until("no hook", || !runs(hook), || screen.text());
    until("no ask", || questions.all().is_empty(), String::new);
    assert_eq!(desk.terminals.answer(allow(&ask)), Arrived::NotTaken);
}

#[test]
fn the_question_of_a_claude_code_that_was_killed_goes_with_it() {
    let mut desk = Desk::with("/bin/zsh");
    desk.draws_as("claude");
    desk.program("claude", ASKS_FOR_LEAVE);
    let questions = Arc::new(Questions::default());
    desk.talk = Some(questions.told());
    let id = desk.open(Program::Talk(&ClaudeCode, a_start()));
    let screen = desk.watch(&id);
    let (ask, hook) = hook_of(&questions, &screen);
    let claude = told_pid(&screen, "claude").to_string();
    std::process::Command::new("/bin/kill")
        .args(["-9", &claude])
        .status()
        .unwrap();
    until("no ask", || questions.all().is_empty(), || screen.text());
    until("no hook", || !runs(hook), || screen.text());
    assert_eq!(desk.terminals.answer(allow(&ask)), Arrived::NotTaken);
}

#[test]
fn a_plain_shell_and_a_claude_that_nobody_listens_to_are_handed_nothing() {
    let desk = Desk::with("/bin/zsh");
    desk.draws_as("claude");
    desk.program("claude", ASKS_FOR_LEAVE);
    let screen = desk.watch(&desk.open(Program::Talk(&ClaudeCode, a_start())));
    screen.wait_for("not handed over");
    let (id, screen) = desk.shell();
    desk.run(&id, "echo \"[${ATLAS_SETTINGS-none}]\"");
    screen.wait_for("[none]");
}

mod codex;
mod codex_talk;
mod codex_typing;
mod ending;
mod other_rules;
mod real_claude_code;
mod ruled;
mod typing;
