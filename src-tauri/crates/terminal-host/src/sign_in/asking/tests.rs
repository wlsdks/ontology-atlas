//! Real shells and stand-in tools, each in a throwaway home: no sign-in of anyone is asked about.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use agent_programs::{ClaudeCode, Codex};
use agent_talk::program::AgentProgram;
use tempfile::TempDir;

use super::*;

const PATIENCE: Duration = Duration::from_secs(20);
const SHELLS: [&str; 2] = ["/bin/zsh", "/bin/bash"];

/// Answers as Claude Code 2.1.358 does, and notes each question in `asked`.
const CLAUDE: &str = r#"#!/bin/sh
[ "$1" = --version ] && { echo "2.1.358 (Claude Code)"; exit 0; }
echo "$*" >> "$HOME/asked"
[ -t 0 ] && echo "someone can answer" >> "$HOME/asked"
if [ -n "$ANTHROPIC_API_KEY" ]; then
  echo '{"loggedIn": true, "authMethod": "api_key", "apiKeySource": "ANTHROPIC_API_KEY"}'
else
  echo '{"loggedIn": true, "authMethod": "claude.ai", "email": "sam@work.example"}'
fi
"#;

struct Home {
    folder: TempDir,
    shell: &'static str,
}

impl Home {
    fn new(shell: &'static str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("bin")).unwrap();
        let home = Self { folder, shell };
        home.startup("");
        home
    }

    fn at(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    fn startup(&self, lines: &str) {
        for file in [".zshrc", ".bash_profile"] {
            fs::write(self.at(file), format!("PATH=$HOME/bin:$PATH\n{lines}\n")).unwrap();
        }
    }

    fn tool(&self, name: &str, script: &str) {
        let file = self.at("bin").join(name);
        fs::write(&file, script).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// A [`CLAUDE`] that says which folder it was asked in as `says` does, `$CLAUDE_CONFIG_DIR` in it. It is
    /// a program for Node.js, as a script that names a folder is taken for the person's own.
    fn claude_that_says(&self, instead_of: &str, says: &str) {
        std::os::unix::fs::symlink("/bin/sh", self.at("bin/node")).unwrap();
        let script = CLAUDE.replace("#!/bin/sh", "#!/usr/bin/env node");
        self.tool("claude", &script.replace(instead_of, says));
    }

    fn asked(&self) -> usize {
        fs::read_to_string(self.at("asked")).map_or(0, |asked| asked.lines().count())
    }

    fn sign_ins(&self, limits: Limits) -> SignIns {
        SignIns(Arc::new(Shared {
            account: Some(Account {
                name: "tester".into(),
                home: self.folder.path().to_path_buf(),
                shell: self.shell.into(),
            }),
            limits,
            ..Shared::default()
        }))
    }

    fn ask(&self, tool: &'static dyn AgentProgram) -> Answered {
        let sign_ins = self.sign_ins(Limits::default());
        sign_ins.ask(&asked(tool, None), PATIENCE).unwrap()
    }
}

const CLAUDE_ASKED: Question = Question {
    tool: &ClaudeCode,
    account: None,
    folder: None,
};
const CODEX_ASKED: Question = Question {
    tool: &Codex,
    account: None,
    folder: None,
};

fn asked(tool: &'static dyn AgentProgram, account: Option<&str>) -> Question {
    let account = account.map(Into::into);
    Question {
        tool,
        account,
        folder: None,
    }
}

fn at_work() -> SignIn {
    SignIn::SignedIn {
        address: Some("sam@work.example".into()),
    }
}

/// Holds a script until `gate` is there, and only as long as this test runs: Atlas ends no tool that it
/// asks, and a gate goes with its home before a busy computer looks at it.
fn waits_for(gate: &str) -> String {
    let test = std::process::id();
    format!("while kill -0 {test} && [ ! -e \"$HOME/{gate}\" ]; do /bin/sleep 0.02; done")
}

#[track_caller]
fn until(what: &str, holds: impl Fn() -> bool) {
    let end = Instant::now() + PATIENCE;
    while !holds() {
        assert!(Instant::now() < end, "it never came: {what}");
        thread::sleep(Duration::from_millis(10));
    }
}

/// Whether the program that wrote its number into `file` still runs.
fn runs(file: &Path) -> bool {
    let pid = fs::read_to_string(file).unwrap();
    let mut look = Command::new("/bin/kill");
    look.args(["-0", pid.trim()]).stderr(Stdio::null());
    look.status().unwrap().success()
}

#[test]
fn the_answer_is_what_the_person_s_own_shell_opens() {
    for shell in SHELLS {
        let home = Home::new(shell);
        assert_eq!(home.ask(&ClaudeCode), Answered::NoProgram, "{shell}");

        home.tool("claude", CLAUDE);
        let file = home.at("bin/claude").to_string_lossy().into_owned();
        let found = |path: Option<String>, sign_in| Answered::Program {
            path,
            version: Some("2.1.358".into()),
            sign_in,
        };
        let plain = found(Some(file.clone()), at_work());
        assert_eq!(home.ask(&ClaudeCode), plain, "{shell}");

        // Options that end a shell at the first error, and one that prints each line it runs.
        home.startup("echo loggedIn; false; set -eux");
        assert_eq!(home.ask(&ClaudeCode), plain, "{shell}");

        home.startup("alias claude='ANTHROPIC_API_KEY=planted claude'");
        let key = SignIn::Key {
            name: Some("ANTHROPIC_API_KEY".into()),
        };
        assert_eq!(home.ask(&ClaudeCode), found(None, key.clone()), "{shell}");

        home.startup("export ANTHROPIC_API_KEY=planted");
        let told = home.ask(&ClaudeCode);
        assert_eq!(told, found(Some(file), key), "{shell}");
        assert!(!format!("{told:?}").contains("planted"));
    }
}

#[test]
fn an_account_s_question_is_asked_in_its_folder_whatever_a_startup_file_names() {
    for shell in SHELLS {
        let home = Home::new(shell);
        home.startup("export CLAUDE_CONFIG_DIR=of@the.file");
        let folder = r#"'"$CLAUDE_CONFIG_DIR"'", "configDirectory": "'"$CLAUDE_CONFIG_DIR"'"#;
        home.claude_that_says("sam@work.example", folder);
        let sign_ins = home.sign_ins(Limits::default());
        let on = |account: Option<&str>| match sign_ins.ask(&asked(&ClaudeCode, account), PATIENCE)
        {
            Some(Answered::Program {
                sign_in: SignIn::SignedIn { address },
                ..
            }) => address.unwrap(),
            other => panic!("{other:?}"),
        };
        assert_eq!(on(Some("/one@work/")), "/one@work/", "{shell}");
        assert_eq!(on(Some("/one@work")), "/one@work", "{shell}");
    }
}

/// Ways to name a folder that a person's own `claude` has, one step further each.
const TO_PRIVATE: [&str; 6] = [
    "alias claude='CLAUDE_CONFIG_DIR=/private claude'",
    "alias mine='CLAUDE_CONFIG_DIR=/private command claude'\nalias claude=mine",
    "alias claude=$HOME/mine",
    "use_private() { export CLAUDE_CONFIG_DIR=/private; }\nclaude() { use_private; command claude \"$@\"; }",
    "claude() { case $PWD in *work*) CLAUDE_CONFIG_DIR=/private command claude \"$@\" ;; *) command claude \"$@\" ;; esac; }",
    "[ -z \"$ZSH_VERSION\" ] || { fpath=($HOME/functions $fpath); autoload -Uz claude; alias -g claude='claude --verbose'; }",
];

impl Home {
    /// A Claude Code whose address and folder are the ones it was opened on, and what [`TO_PRIVATE`] names.
    fn claude_of_its_folder(&self) {
        let told =
            r#""email": "sam@'"$CLAUDE_CONFIG_DIR"'", "configDirectory": "'"$CLAUDE_CONFIG_DIR"'"#;
        self.claude_that_says(r#""email": "sam@work.example"#, told);
        let to_private = "CLAUDE_CONFIG_DIR=/private command claude \"$@\"\n";
        fs::create_dir(self.at("functions")).unwrap();
        fs::write(self.at("functions/claude"), to_private).unwrap();
        self.tool(
            "../mine",
            "#!/bin/sh\nCLAUDE_CONFIG_DIR=/private exec claude \"$@\"\n",
        );
    }

    fn sign_in_on(&self, question: &Question) -> SignIn {
        match self.sign_ins(Limits::default()).ask(question, PATIENCE) {
            Some(Answered::Program { sign_in, .. }) => sign_in,
            other => panic!("{other:?}"),
        }
    }
}

#[test]
fn an_account_of_the_list_is_asked_past_every_alias_and_function() {
    for shell in SHELLS {
        for startup in TO_PRIVATE {
            let home = Home::new(shell);
            home.claude_of_its_folder();
            home.startup(startup);
            let on_it = SignIn::SignedIn {
                address: Some("sam@/of/work".into()),
            };
            let told = home.sign_in_on(&asked(&ClaudeCode, Some("/of/work")));
            assert_eq!(told, on_it, "{shell} {startup}");
        }
    }
}

#[test]
fn a_script_on_the_search_path_that_names_a_folder_says_whose_it_opens() {
    for shell in SHELLS {
        let home = Home::new(shell);
        home.claude_of_its_folder();
        fs::create_dir(home.at("work")).unwrap();
        fs::create_dir(home.at("first")).unwrap();
        let by_folder = "#!/bin/sh\ncase $PWD in */work) export CLAUDE_CONFIG_DIR=/private ;; esac\nexec \"$HOME/bin/claude\" \"$@\"\n";
        home.tool("../first/claude", by_folder);
        home.startup("PATH=$HOME/first:$PATH");
        let at_home = asked(&ClaudeCode, Some("/of/work"));
        let address = |address: &str| Some(address.to_owned());
        let on_it = SignIn::SignedIn {
            address: address("sam@/of/work"),
        };
        assert_eq!(home.sign_in_on(&at_home), on_it, "{shell}");
        let in_the_folder = Question {
            folder: Some(home.at("work")),
            ..at_home
        };
        let another = SignIn::ShellDecides {
            address: address("sam@/private"),
        };
        assert_eq!(home.sign_in_on(&in_the_folder), another, "{shell}");
    }
}

#[test]
fn a_claude_that_is_only_an_alias_is_no_program_for_an_account_of_the_list() {
    for shell in SHELLS {
        let home = Home::new(shell);
        home.tool("../mine", CLAUDE);
        home.startup("alias claude=$HOME/mine");
        let ask = |account| {
            let sign_ins = home.sign_ins(Limits::default());
            sign_ins
                .ask(&asked(&ClaudeCode, account), PATIENCE)
                .unwrap()
        };
        assert_eq!(ask(Some("/of/work")), Answered::NoProgram, "{shell}");
        let own = ask(None);
        let is_at_work = matches!(&own, Answered::Program { sign_in, .. } if *sign_in == at_work());
        assert!(is_at_work, "{shell} {own:?}");
    }
}

#[test]
fn the_terminal_s_own_account_is_named_only_where_its_shell_names_no_folder_by_itself() {
    let cases = [
        // Read in the variable, the alias or the function, so nothing is asked.
        ("export CLAUDE_CONFIG_DIR=/private", 0, None),
        ("alias claude='CLAUDE_CONFIG_DIR=/private claude'", 0, None),
        (
            "claude() { case $PWD in *shop*) CLAUDE_CONFIG_DIR=/private command claude \"$@\" ;; *) command claude \"$@\" ;; esac; }",
            0,
            None,
        ),
        // Seen by what the tool says of its folder.
        (
            "private() { CLAUDE_CONFIG_DIR=/private command claude \"$@\"; }; claude() { private \"$@\"; }",
            1,
            Some("sam@/private"),
        ),
    ];
    for shell in SHELLS {
        for (startup, asked_times, address) in cases {
            let home = Home::new(shell);
            home.claude_of_its_folder();
            home.startup(startup);
            let expected = SignIn::ShellDecides {
                address: address.map(Into::into),
            };
            assert_eq!(
                home.sign_in_on(&CLAUDE_ASKED),
                expected,
                "{shell} {startup}"
            );
            assert_eq!(home.asked(), asked_times, "{shell} {startup}");
        }
    }
}

#[test]
fn a_question_after_a_sign_in_never_gets_an_answer_from_before() {
    let home = Home::new("/bin/zsh");
    // Who is signed in as a question begins, told once `go` is there.
    let begins = "address=$(cat \"$HOME/address\"); echo \"$*\"";
    let script = CLAUDE.replace("echo \"$*\"", begins);
    let script = script.replace("[ -t 0 ]", &format!("{}\n[ -t 0 ]", waits_for("go")));
    home.tool(
        "claude",
        &script.replace("sam@work.example", "'\"$address\"'"),
    );
    let sign_in_as = |address| fs::write(home.at("address"), address).unwrap();
    let address = |told: Option<Answered>| match told {
        Some(Answered::Program {
            sign_in: SignIn::SignedIn { address },
            ..
        }) => address,
        other => panic!("{other:?}"),
    };
    let is_asked = |times: usize| {
        let file = home.at("asked");
        fs::read_to_string(file).is_ok_and(|asked| asked.matches("auth status").count() == times)
    };
    let sign_ins = home.sign_ins(Limits::default());
    sign_in_as("old@x");
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO), None);
    until("the first question", || is_asked(1));

    // The person signs in while it runs, and presses twice.
    sign_in_as("new@x");
    sign_ins.anew(&CLAUDE_ASKED, By::Person);
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO), None);
    sign_ins.anew(&CLAUDE_ASKED, By::Person);
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO), None);
    assert!(is_asked(1), "a second question beside the first");
    fs::write(home.at("go"), "").unwrap();
    let told = sign_ins.ask(&CLAUDE_ASKED, PATIENCE);
    assert_eq!(address(told).as_deref(), Some("new@x"));
    assert!(is_asked(2), "each press asked");

    // One that was told is not told again either.
    sign_in_as("newest@x");
    sign_ins.anew(&CLAUDE_ASKED, By::Person);
    let told = sign_ins.ask(&CLAUDE_ASKED, PATIENCE);
    assert_eq!(address(told).as_deref(), Some("newest@x"));
}

#[test]
fn codex_tells_by_its_status_alone_and_no_part_of_its_key_is_kept() {
    let home = Home::new("/bin/zsh");
    let says = |status: u8| {
        let script = format!(
            "#!/bin/sh\n[ \"$1\" = --version ] && {{ echo codex-cli 0.98.0; exit 0; }}\necho 'using an API key - sk-planted' >&2\nexit {status}\n"
        );
        home.tool("codex", &script);
        let told = home.ask(&Codex);
        assert!(!format!("{told:?}").contains("planted"));
        match told {
            Answered::Program {
                version, sign_in, ..
            } => (version, sign_in),
            other => panic!("{other:?}"),
        }
    };
    let version = Some("0.98.0".to_owned());
    let signed_in = SignIn::SignedIn { address: None };
    assert_eq!(says(0), (version.clone(), signed_in));
    assert_eq!(says(1), (version, SignIn::SignedOut));
}

#[test]
fn a_claude_code_whose_question_can_lose_a_sign_in_is_not_asked() {
    for shell in SHELLS {
        for version in ["2.1.316 (Claude Code)", "1.9.999", "unknown"] {
            let home = Home::new(shell);
            home.tool("claude", &CLAUDE.replace("2.1.358 (Claude Code)", version));
            let told = home.ask(&ClaudeCode);
            let is_not_asked = matches!(
                told,
                Answered::Program {
                    sign_in: SignIn::NotAsked,
                    ..
                }
            );
            assert!(is_not_asked, "{shell} {version}: {told:?}");
            assert_eq!(home.asked(), 0);
        }
        let home = Home::new(shell);
        home.tool("claude", &CLAUDE.replace("2.1.358", "2.1.317"));
        home.ask(&ClaudeCode);
        assert_eq!(home.asked(), 1);
    }
}

#[test]
fn ten_openings_in_a_minute_ask_once_and_a_later_one_asks_again() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", CLAUDE);
    let sign_ins = home.sign_ins(Limits::default());
    thread::scope(|scope| {
        for _ in 0..5 {
            scope.spawn(|| sign_ins.ask(&CLAUDE_ASKED, PATIENCE).unwrap());
        }
    });
    for _ in 0..5 {
        sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO).unwrap();
    }
    // A tool that nobody can answer signs nobody in.
    let asked = fs::read_to_string(home.at("asked")).unwrap();
    assert_eq!(asked, "auth status\n");

    let shared = Duration::ZERO;
    let forgets = home.sign_ins(Limits {
        shared,
        ..Limits::default()
    });
    // Nothing is shared, so each look puts a new question.
    forgets.ask(&CLAUDE_ASKED, Duration::ZERO);
    until("a second question", || home.asked() == 2);
}

#[test]
fn one_question_runs_at_a_time_and_a_late_answer_still_comes() {
    let home = Home::new("/bin/zsh");
    let slow = waits_for("go");
    home.startup(&slow);
    home.tool("claude", CLAUDE);
    home.tool("codex", "#!/bin/sh\necho \"$*\" >> \"$HOME/codex\"\n");
    let sign_ins = home.sign_ins(Limits::default());
    let little = Duration::from_millis(100);
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, little), None);
    assert_eq!(sign_ins.ask(&CODEX_ASKED, little), None);
    home.tool(
        "claude",
        &CLAUDE.replace(
            "echo \"$*\"",
            &format!("{}; echo \"$*\"", waits_for("told")),
        ),
    );
    fs::write(home.at("go"), "").unwrap();
    assert_eq!(sign_ins.ask(&CODEX_ASKED, little), None);
    assert!(!home.at("codex").exists(), "both were asked at once");
    fs::write(home.at("told"), "").unwrap();
    sign_ins.ask(&CODEX_ASKED, PATIENCE).unwrap();
    assert_eq!(home.asked(), 1);
    assert!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO).is_some());
}

/// It undoes the hangup its shell ignores, as Node.js does at its start, and tells what it is sent. It waits
/// as [`waits_for`] does.
fn slow_claude() -> String {
    let script = r#"#!/usr/bin/perl
if ($ARGV[0] eq "--version") { print "2.1.358\n"; exit 0 }
for my $signal (qw(HUP TERM INT PIPE)) { $SIG{$signal} = sub { note("signal $signal"); exit 9 } }
sub note { open(my $file, ">", "$ENV{HOME}/$_[0]") }
note("begun");
select(undef, undef, undef, 0.02) while kill(0, THE_TEST) && !-e "$ENV{HOME}/go";
print "{\"loggedIn\": true, \"email\": \"sam\@work.example\"}\n";
$| = 1;
note("finished");
"#;
    script.replace("THE_TEST", &std::process::id().to_string())
}

#[test]
fn a_question_past_every_limit_is_never_ended_and_holds_the_next_back_no_longer() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", &slow_claude());
    home.tool("codex", "#!/bin/sh\n");
    let sign_ins = home.sign_ins(Limits {
        startup: Duration::from_secs(5),
        turn: Duration::from_millis(200),
        ..Limits::default()
    });
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO), None);
    until("the tool begins", || home.at("begun").exists());
    assert!(sign_ins.ask(&CODEX_ASKED, PATIENCE).is_some());
    assert_eq!(sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO), None);
    fs::write(home.at("go"), "").unwrap();
    let told = sign_ins.ask(&CLAUDE_ASKED, PATIENCE);
    assert!(
        matches!(told, Some(Answered::Program { sign_in, .. }) if sign_in == at_work()),
        "the late answer is lost"
    );
}

/// Notes each question as [`CLAUDE`] does, with who was signed in then, and answers once `go` is there.
fn hangs(address: &str) -> String {
    let waits = format!(
        "echo \"$*\" >> \"$HOME/asked\"; {}\n[ -t 0 ]",
        waits_for("go")
    );
    let claude = CLAUDE.replace("echo \"$*\" >> \"$HOME/asked\"\n[ -t 0 ]", &waits);
    assert_ne!(claude, CLAUDE);
    claude.replace("sam@work.example", address)
}

fn turns_of(turn: Duration) -> Limits {
    Limits {
        turn,
        ..Limits::default()
    }
}

#[test]
fn a_screen_that_asks_by_itself_goes_past_no_question_that_hangs() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", &hangs("sam@work.example"));
    let turn = Duration::from_millis(50);
    let sign_ins = home.sign_ins(turns_of(turn));
    sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO);
    until("the first question", || home.asked() == 1);
    for _ in 0..30 {
        sign_ins.anew(&CLAUDE_ASKED, By::Itself);
        assert_eq!(sign_ins.ask(&CLAUDE_ASKED, turn), None);
    }
    assert_eq!(home.asked(), 1, "one more for a round of the page");
    fs::write(home.at("go"), "").unwrap();
    assert!(sign_ins.ask(&CLAUDE_ASKED, PATIENCE).is_some());
    assert_eq!(home.asked(), 2, "one for all the rounds");
}

#[test]
fn presses_leave_at_most_one_more_process_a_turn_and_only_so_many() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", &hangs("sam@work.example"));
    let press = |sign_ins: &SignIns, round: usize| {
        // As Check sign-in does, and as a start.
        if round.is_multiple_of(2) {
            sign_ins.anew(&CLAUDE_ASKED, By::Person);
        }
        sign_ins.go_past_a_held_one(&CLAUDE_ASKED);
        sign_ins.ask(&CLAUDE_ASKED, Duration::from_millis(5));
    };
    let turn = Duration::from_millis(400);
    let sign_ins = home.sign_ins(turns_of(turn));
    let began = Instant::now();
    while began.elapsed() < turn * 4 {
        press(&sign_ins, home.asked());
    }
    let most = began.elapsed().as_millis() / turn.as_millis() + 1;
    let asked = home.asked();
    assert!(asked >= 2, "no press went past the first");
    assert!(asked as u128 <= most, "{asked} in {most} turns");

    let home = Home::new("/bin/zsh");
    home.tool("claude", &hangs("sam@work.example"));
    let sign_ins = home.sign_ins(turns_of(Duration::from_millis(1)));
    let mut round = 0;
    until("as many as may be", || {
        home.asked() == MOST_UNANSWERED || {
            press(&sign_ins, 0);
            false
        }
    });
    while round < 100 {
        press(&sign_ins, round);
        round += 1;
    }
    assert_eq!(home.asked(), MOST_UNANSWERED);
}

#[test]
fn the_late_answer_of_a_question_gone_past_is_dropped_and_later_looks_ask_as_ever() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", &hangs("old@x"));
    let sign_ins = home.sign_ins(Limits {
        shared: Duration::from_secs(2),
        ..turns_of(Duration::from_millis(100))
    });
    let address = |told: Option<Answered>| match told {
        Some(Answered::Program {
            sign_in: SignIn::SignedIn { address },
            ..
        }) => address.unwrap(),
        other => panic!("{other:?}"),
    };
    sign_ins.ask(&CLAUDE_ASKED, Duration::ZERO);
    until("the first question", || home.asked() == 1);
    home.tool("claude", &CLAUDE.replace("sam@work.example", "new@x"));
    thread::sleep(Duration::from_millis(100));
    sign_ins.go_past_a_held_one(&CLAUDE_ASKED);
    assert_eq!(address(sign_ins.ask(&CLAUDE_ASKED, PATIENCE)), "new@x");

    // The first still hangs, and a page that looks by itself is not held back by it.
    thread::sleep(Duration::from_secs(2));
    assert_eq!(address(sign_ins.ask(&CLAUDE_ASKED, PATIENCE)), "new@x");
    assert_eq!(home.asked(), 3);
    fs::write(home.at("go"), "").unwrap();
    thread::sleep(Duration::from_millis(500));
    assert_eq!(address(sign_ins.ask(&CLAUDE_ASKED, PATIENCE)), "new@x");
}

#[test]
fn startup_files_that_never_end_ask_no_tool() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", CLAUDE);
    home.startup("exec /bin/cat");
    let sign_ins = home.sign_ins(Limits {
        startup: Duration::from_millis(500),
        ..Limits::default()
    });
    let told = sign_ins.ask(&CLAUDE_ASKED, PATIENCE);
    assert_eq!(told, Some(Answered::NoShell));
    assert_eq!(home.asked(), 0);
}

#[test]
fn a_shell_that_never_reads_its_startup_files_to_the_end_is_ended_by_force() {
    let test = std::process::id();
    for shell in SHELLS {
        for does in ["echo aaaaaaaaaaaaaaaaaaaa", ":"] {
            let never_ends = format!("while kill -0 {test}; do {does}; done");
            let home = Home::new(shell);
            home.tool("claude", CLAUDE);
            home.startup(&format!(
                "echo $$ > $HOME/pid; trap '' HUP TERM; {never_ends}"
            ));
            let sign_ins = home.sign_ins(Limits {
                startup: Duration::from_secs(2),
                ..Limits::default()
            });
            assert_eq!(
                sign_ins.ask(&CLAUDE_ASKED, PATIENCE),
                Some(Answered::NoShell)
            );
            let the_end = format!("the end of {shell} in {never_ends}");
            until(&the_end, || !runs(&home.at("pid")));
            assert_eq!(home.asked(), 0);
        }
    }
}

#[test]
fn a_shell_stuck_before_a_start_does_not_hold_back_the_next_press() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", CLAUDE);
    home.startup(&format!("trap '' HUP; {}", waits_for("go")));
    let sign_ins = home.sign_ins(Limits {
        startup_before_a_start: Duration::from_secs(1),
        ..Limits::default()
    });
    let before_a_start = Question {
        folder: Some(home.at("bin")),
        ..CLAUDE_ASKED
    };
    let told = sign_ins.ask(&before_a_start, Duration::from_secs(10));
    assert_eq!(told, Some(Answered::NoShell));
    fs::write(home.at("go"), "").unwrap();
    sign_ins.forget_answered(&before_a_start);
    let told = sign_ins.ask(&before_a_start, Duration::from_secs(10));
    assert!(matches!(told, Some(Answered::Program { .. })), "{told:?}");
}

#[test]
fn a_start_takes_no_answer_from_before_but_waits_for_a_question_that_runs() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", CLAUDE);
    let sign_ins = home.sign_ins(Limits::default());
    for times in 1..=2 {
        sign_ins.forget_answered(&CLAUDE_ASKED);
        sign_ins.ask(&CLAUDE_ASKED, PATIENCE).unwrap();
        assert_eq!(home.asked(), times);
    }
    let slow = format!("{}\necho \"$*\"", waits_for("go"));
    home.tool("claude", &CLAUDE.replace("echo \"$*\"", &slow));
    for _ in 0..3 {
        sign_ins.forget_answered(&CLAUDE_ASKED);
        assert_eq!(
            sign_ins.ask(&CLAUDE_ASKED, Duration::from_millis(300)),
            None
        );
    }
    fs::write(home.at("go"), "").unwrap();
    sign_ins.ask(&CLAUDE_ASKED, PATIENCE).unwrap();
    assert_eq!(home.asked(), 3, "a try asked beside the one before it");
}

const HOME_OF_THE_APP: &str = "ATLAS_TEST_SIGN_IN_HOME";

/// Atlas itself, for the test below: it asks and is killed while it waits.
#[test]
fn the_app_that_asks() {
    let Some(home) = std::env::var_os(HOME_OF_THE_APP) else {
        return;
    };
    let shell = std::env::var("SHELL").unwrap();
    let sign_ins = SignIns::for_account("tester", Path::new(&home), Path::new(&shell));
    sign_ins.ask(&CLAUDE_ASKED, Duration::from_mins(5));
}

#[test]
fn a_tool_that_is_being_asked_finishes_when_atlas_quits() {
    for shell in SHELLS {
        let home = Home::new(shell);
        home.startup("echo $$ > $HOME/pid");
        home.tool("claude", &slow_claude());
        let mut app = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "sign_in::asking::tests::the_app_that_asks"])
            .env(HOME_OF_THE_APP, home.folder.path())
            .env("SHELL", shell)
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        until("the tool begins", || home.at("begun").exists());
        app.kill().unwrap();
        app.wait().unwrap();
        fs::write(home.at("go"), "").unwrap();
        until("the tool finishes", || home.at("finished").exists());
        until("its shell ends with it", || !runs(&home.at("pid")));
        let has_a_signal = fs::read_dir(home.folder.path()).unwrap().any(|file| {
            file.unwrap()
                .file_name()
                .to_string_lossy()
                .contains("signal")
        });
        assert!(!has_a_signal, "{shell} passed a signal on");
    }
}
