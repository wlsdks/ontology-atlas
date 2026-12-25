//! Real shells and stand-in tools, each in a throwaway home: no sign-in of anyone is asked about.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use tempfile::TempDir;

use super::*;
use crate::sign_in::Tool;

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

    fn ask(&self, tool: Tool) -> Answered {
        let sign_ins = self.sign_ins(Limits::default());
        let account = None;
        sign_ins.ask(&Question { tool, account }, PATIENCE).unwrap()
    }
}

const CLAUDE_ASKED: Question = Question {
    tool: Tool::Claude,
    account: None,
};
const CODEX_ASKED: Question = Question {
    tool: Tool::Codex,
    account: None,
};

fn at_work() -> SignIn {
    SignIn::SignedIn {
        address: Some("sam@work.example".into()),
    }
}

/// Holds a script until `gate` is there.
fn waits_for(gate: &str) -> String {
    format!("while [ ! -e \"$HOME/{gate}\" ]; do /bin/sleep 0.02; done")
}

#[track_caller]
fn until(what: &str, holds: impl Fn() -> bool) {
    let end = Instant::now() + PATIENCE;
    while !holds() {
        assert!(Instant::now() < end, "it never came: {what}");
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn the_answer_is_what_the_person_s_own_shell_opens() {
    for shell in SHELLS {
        let home = Home::new(shell);
        assert_eq!(home.ask(Tool::Claude), Answered::NoProgram, "{shell}");

        home.tool("claude", CLAUDE);
        let file = home.at("bin/claude").to_string_lossy().into_owned();
        let found = |path: Option<String>, sign_in| Answered::Program {
            path,
            version: Some("2.1.358".into()),
            sign_in,
        };
        let plain = found(Some(file.clone()), at_work());
        assert_eq!(home.ask(Tool::Claude), plain, "{shell}");

        // Options that end a shell at the first error, and one that prints each line it runs.
        home.startup("echo loggedIn; false; set -eux");
        assert_eq!(home.ask(Tool::Claude), plain, "{shell}");

        home.startup("alias claude='ANTHROPIC_API_KEY=planted claude'");
        let key = SignIn::Key {
            name: Some("ANTHROPIC_API_KEY".into()),
        };
        assert_eq!(home.ask(Tool::Claude), found(None, key.clone()), "{shell}");

        home.startup("export ANTHROPIC_API_KEY=planted");
        let told = home.ask(Tool::Claude);
        assert_eq!(told, found(Some(file), key), "{shell}");
        assert!(!format!("{told:?}").contains("planted"));
    }
}

#[test]
fn an_account_s_question_is_asked_in_its_folder_whatever_a_startup_file_names() {
    for shell in SHELLS {
        let home = Home::new(shell);
        home.startup("export CLAUDE_CONFIG_DIR=of@the.file");
        let names_its_folder = CLAUDE.replace("sam@work.example", "'\"$CLAUDE_CONFIG_DIR\"'");
        home.tool("claude", &names_its_folder);
        let sign_ins = home.sign_ins(Limits::default());
        let on = |account: Option<&str>| {
            let account = account.map(Into::into);
            let tool = Tool::Claude;
            match sign_ins.ask(&Question { tool, account }, PATIENCE) {
                Some(Answered::Program {
                    sign_in: SignIn::SignedIn { address },
                    ..
                }) => address.unwrap(),
                other => panic!("{other:?}"),
            }
        };
        assert_eq!(on(Some("/one@work/")), "/one@work/", "{shell}");
        assert_eq!(on(Some("/one@work")), "/one@work", "{shell}");
        assert_eq!(on(None), "of@the.file", "{shell}");
    }
}

#[test]
fn codex_tells_by_its_status_alone_and_no_part_of_its_key_is_kept() {
    let home = Home::new("/bin/zsh");
    let says = |status: u8| {
        let script = format!(
            "#!/bin/sh\n[ \"$1\" = --version ] && {{ echo codex-cli 0.98.0; exit 0; }}\necho 'using an API key - sk-planted' >&2\nexit {status}\n"
        );
        home.tool("codex", &script);
        let told = home.ask(Tool::Codex);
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
            let told = home.ask(Tool::Claude);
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
        home.ask(Tool::Claude);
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

/// It undoes the hangup its shell ignores, as Node.js does at its start, and tells what it is sent.
const SLOW_CLAUDE: &str = r#"#!/usr/bin/perl
if ($ARGV[0] eq "--version") { print "2.1.358\n"; exit 0 }
for my $signal (qw(HUP TERM INT PIPE)) { $SIG{$signal} = sub { note("signal $signal"); exit 9 } }
sub note { open(my $file, ">", "$ENV{HOME}/$_[0]") }
note("begun");
select(undef, undef, undef, 0.02) until -e "$ENV{HOME}/go";
print "{\"loggedIn\": true, \"email\": \"sam\@work.example\"}\n";
$| = 1;
note("finished");
"#;

#[test]
fn a_question_past_every_limit_is_never_ended_and_holds_the_next_back_no_longer() {
    let home = Home::new("/bin/zsh");
    home.tool("claude", SLOW_CLAUDE);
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
        home.tool("claude", SLOW_CLAUDE);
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
        let has_a_signal = fs::read_dir(home.folder.path()).unwrap().any(|file| {
            file.unwrap()
                .file_name()
                .to_string_lossy()
                .contains("signal")
        });
        assert!(!has_a_signal, "{shell} passed a signal on");
    }
}
