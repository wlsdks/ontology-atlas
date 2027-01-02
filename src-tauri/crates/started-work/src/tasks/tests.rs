//! Real repositories, real hooks and real terminals in a throwaway home, with a stand-in for Claude
//! Code that writes down how it was started.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the tests plant repositories and programs"
)]

use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::process::Command;
use std::thread;

use act_door::Claim;
use agent_accounts::AccountId;
use agent_accounts::Refusal as AccountRefusal;
#[cfg(target_os = "macos")]
use confined_files::is_same_folder;
use tempfile::TempDir;
use terminal_host::Question;

use super::*;
use crate::answers::{Agent, Left, SetUpEnd, StartingPoint};

mod another_agent;
mod coming_back;
mod cut_off;
mod ends;
mod folders;
mod going_on;
mod new_tasks;
mod on_an_account;
mod other_agents;
mod project_folder;
mod rules;
mod tickets;
mod tidying;

const PATIENCE: Duration = Duration::from_secs(30);
const SIZE: Size = Size { cols: 80, rows: 24 };

/// `--resume` knows the sessions that began. A file `refuse` stands for a No to "Trust this folder?",
/// a file `asks` for that question left open, a file
/// `refused-<session>` for a conversation out of reach, and Enter ends it. It keeps its sessions where
/// `CLAUDE_CONFIG_DIR` says. Its first line is that of the package for Node.js: another script would be taken
/// for the person's own.
const STAND_IN: &str = r#"#!/usr/bin/env node
. "$HOME/bin/says-who"
cd "$HOME/said" || exit 9
echo "$OLDPWD" >> folders
kept="${CLAUDE_CONFIG_DIR:-.}"
case "$1" in
auth)
  echo "$3 on ${CLAUDE_CONFIG_DIR:-the terminal account}" >> accounts
  exit 0 ;;
--resume)
  echo "resume $2" >> calls
  [ -e "$kept/began-$2" ] && [ ! -e "refused-$2" ] || exit 1
  if [ "$3" = -- ]; then printf '%s' "$4" > "next-$2"; fi ;;
--session-id)
  echo "begin $2" >> calls
  [ ! -e refuse ] && [ ! -e "$kept/began-$2" ] || exit 1
  if [ -e asks ]; then read -r typed; exit 0; fi
  if [ "$3" = -- ]; then printf '%s' "$4" > "message-$2"; fi
  touch "$kept/began-$2" ;;
esac
read -r typed
exit 0
"#;

/// What each stand-in says when it is asked who is signed in: the address in the file `who` of the
/// account's folder. It notes the folder it was asked in.
const SAYS_WHO: &str = r#"
[ "$1" = --version ] && { echo "2.1.358 (Claude Code)"; exit 0; }
if [ "$1 $2 $3" = "auth status " ]; then
  echo "$PWD" >> "$HOME/said/asked"
  if who=$(cat "$CLAUDE_CONFIG_DIR/who"); then is=true; else is=false; fi
  echo '{"loggedIn": '"$is"', "email": "'"$who"'", "configDirectory": "'"$CLAUDE_CONFIG_DIR"'"}'
  "$is"; exit
fi
"#;

fn base_line(read: &dyn Fn(&[&str]) -> Option<String>) -> Option<crate::git::BaseLine> {
    ["refs/remotes/origin/main", "refs/heads/main"]
        .into_iter()
        .find(|reference| read(&["rev-parse", "--verify", "--quiet", reference]).is_some())
        .map(|reference| crate::git::BaseLine {
            branch: "main".into(),
            reference: reference.into(),
        })
}

const SETTINGS: Settings = Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex, &agent_programs::MadeUp],
    other_agents: &agent_programs::PLAIN_AGENTS,
    is_granted: |_| true,
    environment: || std::env::vars_os().collect(),
    base_line,
    have_begun: |_, _| Vec::new(),
    holds_conversation: |folder, _, conversations| {
        let mut began = conversations.iter().map(|one| format!("began-{one}"));
        began.any(|one| folder.join(one).exists())
    },
    own_status_line: |_, _| OwnStatusLine::Unknown,
    denied_reads: |folder, _| match std::fs::read_to_string(folder.join(".claude/denied")) {
        Ok(text) if text.starts_with('?') => Err(".claude/denied".into()),
        Ok(text) => Ok(text.lines().map(str::to_owned).collect()),
        Err(_) => Ok(Vec::new()),
    },
};
fn sign_ins(home: &Path) -> SignIns {
    SignIns::for_account("tester", home, Path::new("/bin/zsh"))
}

const TOKEN: &str = "ghp_0123456789abcdefghijABCDEFGHIJ012345";

/// A repository `shop` with one commit, a home with the stand-in, and the work started in it.
struct Desk {
    _folder: TempDir,
    root: PathBuf,
    work: StartedWork,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.work.host.end_all();
    }
}

impl Desk {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let home = root.join("home");
        fs::create_dir_all(home.join("bin")).unwrap();
        std::os::unix::fs::symlink("/bin/sh", home.join("bin/node")).unwrap();
        fs::create_dir(home.join("said")).unwrap();
        fs::write(home.join(".zshrc"), "PATH=$HOME/bin:/usr/bin:/bin\n").unwrap();
        let host = Terminals::for_account("tester", &home, Path::new("/bin/zsh"));
        let accounts = Accounts::default();
        accounts.keep_in(&root.join("home/accounts"));
        let desk = Self {
            _folder: folder,
            root,
            work: StartedWork::new(SETTINGS, host, accounts, sign_ins(&home)),
        };
        desk.work.keep_in(&desk.at("home/kept"));
        desk.work.keep_settings_in(&desk.at("home/settings"));
        desk.work.keep_rules_in(&desk.at("home/settings"));
        fs::write(desk.at("home/bin/says-who"), SAYS_WHO).unwrap();
        desk.write_program("home/bin/claude", STAND_IN);
        desk.repository("shop");
        desk
    }

    fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    /// Another run of Atlas over what the last one left on the disk, whose terminals are gone.
    fn restart(&mut self) {
        self.work.stop();
        self.work.host.end_all();
        self.work = self.another_atlas();
    }

    fn another_atlas(&self) -> StartedWork {
        let home = self.at("home");
        let host = Terminals::for_account("tester", &home, Path::new("/bin/zsh"));
        let accounts = Accounts::default();
        accounts.keep_in(&self.at("home/accounts"));
        let work = StartedWork::new(self.work.settings, host, accounts, sign_ins(&home));
        work.keep_in(&self.at("home/kept"));
        work.keep_settings_in(&self.at("home/settings"));
        work.keep_rules_in(&self.at("home/settings"));
        work
    }

    fn kept(&self) -> Vec<PathBuf> {
        let entries = fs::read_dir(self.at("home/kept")).into_iter().flatten();
        entries.map(|entry| entry.unwrap().path()).collect()
    }

    fn write_program(&self, name: &str, script: &str) {
        let file = self.at(name);
        fs::write(&file, script).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn repository(&self, name: &str) {
        let folder = self.at(name);
        test_git_settings::repository(&folder, &test_git_settings::TESTER);
        fs::write(folder.join("note.md"), "one\n").unwrap();
        git(&folder, &["add", "-A"]);
        git(&folder, &["commit", "-qm", "one"]);
    }

    fn hook(&self, body: &str) {
        fs::create_dir_all(self.at("shop/.git/hooks")).unwrap();
        self.write_program(
            "shop/.git/hooks/post-checkout",
            &format!("#!/bin/sh\n{body}\n"),
        );
    }

    /// What the person's own checkout ignores, in no file of the project's.
    fn ignore_here(&self, patterns: &str) {
        let info = self.at("shop/.git/info");
        fs::create_dir_all(&info).unwrap();
        fs::write(info.join("exclude"), patterns).unwrap();
    }

    /// Every checkout of the repository passes its files through `body`.
    fn filter(&self, body: &str) {
        let shop = self.at("shop");
        fs::write(shop.join(".gitattributes"), "*.md filter=own\n").unwrap();
        git(&shop, &["add", "-A"]);
        git(&shop, &["commit", "-qm", "filtered"]);
        self.write_program("filter.sh", &format!("#!/bin/sh\n{body}\ncat\n"));
        let program = self.at("filter.sh");
        git(
            &shop,
            &["config", "filter.own.smudge", program.to_str().unwrap()],
        );
    }

    fn ask(&self, message: &str) -> Ask {
        Ask {
            id: Uuid::new_v4(),
            repository: self.at("shop"),
            message: message.into(),
            branch: None,
            own: ForThisTask::default(),
            conversation: None,
            report: ReportAsked::No,
            ticket: None,
            account: AccountId::Terminal.into(),
            size: SIZE,
        }
    }

    fn start(&self, message: &str) -> StartAnswer {
        self.work.start(&Turns::of_the_app(), &self.ask(message))
    }

    #[track_caller]
    fn started(&self, message: &str) -> StartedTask {
        match self.start(message) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        }
    }

    #[track_caller]
    fn start_in(&self, repository: &Path, message: &str) -> StartedTask {
        let ask = Ask {
            repository: repository.into(),
            ..self.ask(message)
        };
        match self.work.start(&Turns::of_the_app(), &ask) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        }
    }

    fn start_as(&self, branch: &str) -> StartAnswer {
        self.work.start(
            &Turns::of_the_app(),
            &Ask {
                branch: Some(branch.into()),
                ..self.ask("work")
            },
        )
    }

    /// The page asks about the terminal's own account, as it does before anyone presses Start.
    fn asks_for_claude(&self) {
        let question = Question {
            tool: SETTINGS.program,
            account: None,
            folder: None,
        };
        self.work.sign_ins.ask(&question, PATIENCE).unwrap();
        let _ = fs::remove_file(self.at("home/said/asked"));
    }

    fn row(&self, id: Uuid) -> StartedTask {
        self.work.row(id).unwrap()
    }

    fn agent(&self, id: Uuid) -> Option<Agent> {
        let row = self.row(id);
        let claude = row.terminals.iter().rev();
        let mut claude = claude.filter(|one| one.kind == TerminalKind::Agent);
        claude.next()?.agent
    }

    #[track_caller]
    fn wait_for_agent(&self, id: Uuid, agent: Agent) {
        until(
            || self.agent(id) == Some(agent),
            || format!("{agent:?} and not {:?}", self.agent(id)),
        );
    }

    /// Enter in the newest terminal of the task, which ends the stand-in.
    fn press_enter(&self, id: Uuid) {
        let terminal = self.row(id).terminals.pop().unwrap();
        self.work.host.write(&terminal.id, "\r").unwrap();
    }

    fn said(&self, name: &str) -> Option<String> {
        fs::read_to_string(self.at("home/said").join(name)).ok()
    }

    #[track_caller]
    fn wait_for_begin(&self, id: Uuid) {
        let name = format!("began-{}", self.row(id).session);
        until(|| self.said(&name).is_some(), || name.clone());
    }

    /// What the task's Claude Code was given to begin with.
    fn message_of(&self, id: Uuid) -> Option<String> {
        self.said(&format!("message-{}", self.row(id).session))
    }

    /// A start in another thread that has come as far as the hook or the filter that touches `began`.
    fn start_as_far_as_began(&self, message: &str) -> thread::JoinHandle<StartAnswer> {
        let (work, ask) = (self.work.clone(), self.ask(message));
        let start = thread::spawn(move || work.start(&Turns::of_the_app(), &ask));
        until(|| self.at("began").exists(), || "it began".into());
        start
    }

    /// What a hook or filter does to say that it began, and then waits until a test says go.
    /// Only as long as this test runs: Git goes on after a test that is killed, and so would this.
    fn waits(&self) -> String {
        format!(
            "touch '{}'; while kill -0 {} && [ ! -e '{}' ]; do sleep 0.05; done",
            self.at("began").display(),
            std::process::id(),
            self.at("go").display()
        )
    }

    fn running(&self) -> usize {
        let all = terminals::all(&self.work.host).unwrap();
        all.iter().filter(|terminal| terminal.is_running).count()
    }

    fn calls(&self) -> Vec<String> {
        let calls = self.said("calls").unwrap_or_default();
        calls
            .lines()
            .map(|line| line.split(' ').next().unwrap().to_string())
            .collect()
    }

    /// All a start may change: the branches, the worktrees and the names beside the project.
    fn all_there_is(&self) -> (String, String, BTreeSet<String>) {
        let shop = self.at("shop");
        let names = fs::read_dir(&self.root).unwrap();
        (
            git(&shop, &["for-each-ref"]),
            git(&shop, &["worktree", "list", "--porcelain"]),
            names
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect(),
        )
    }

    /// The person's own checkout: each file with its text, and what Git says of it.
    fn own_checkout(&self) -> (String, Vec<(String, String)>) {
        let shop = self.at("shop");
        let mut files: Vec<_> = fs::read_dir(&shop)
            .unwrap()
            .map(|entry| entry.unwrap())
            .filter(|entry| entry.file_type().unwrap().is_file())
            .map(|entry| {
                (
                    entry.file_name().into_string().unwrap(),
                    fs::read_to_string(entry.path()).unwrap(),
                )
            })
            .collect();
        files.sort();
        (git(&shop, &["status", "--porcelain", "--branch"]), files)
    }
}

const OVER: EndAnswer = EndAnswer::Over { still_run: Some(0) };

#[track_caller]
fn failed(answer: StartAnswer) -> (StartedTask, SetUpEnd, Vec<String>, Left) {
    let StartAnswer::Failed { task } = answer else {
        panic!("{answer:?}")
    };
    let Phase::Failed { ended, said, left } = task.phase.clone() else {
        panic!("{task:?}")
    };
    (task, ended, said, left)
}

#[track_caller]
fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(["-c", "protocol.file.allow=always"])
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    let text = |bytes| String::from_utf8_lossy(bytes).trim_end().to_string();
    assert!(
        output.status.success(),
        "{args:?}: {}",
        text(&output.stderr)
    );
    text(&output.stdout)
}

#[track_caller]
fn until(is_so: impl Fn() -> bool, told: impl Fn() -> String) {
    let started = Instant::now();
    while !is_so() {
        assert!(started.elapsed() < PATIENCE, "never: {}", told());
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_sentence_becomes_a_folder_beside_the_project_with_an_agent_that_received_it() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    let fetched = git(&shop, &["rev-parse", "HEAD"]);
    git(&shop, &["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(&shop, &["config", "remote.origin.url", "nowhere"]);
    fs::write(shop.join("later.md"), "two\n").unwrap();
    git(&shop, &["add", "-A"]);
    git(&shop, &["commit", "-qm", "not fetched"]);
    fs::write(shop.join("note.md"), "half written\n").unwrap();
    fs::write(shop.join("new.md"), "new\n").unwrap();
    let before = desk.own_checkout();

    let message = "결제 화면 \"고쳐\" 줘. $(id) `id` '\\n' $HOME\n둘째 줄\t끝 ";
    let task = desk.started(message);
    assert_eq!(task.branch, "fix-payment-screen");
    assert_eq!(task.folder, desk.at("shop-worktrees/fix-payment-screen"));
    assert_eq!((task.set_up, task.phase), (None, Phase::Ready));
    assert_eq!(task.title, "결제 화면 \"고쳐\" 줘");
    assert_eq!(task.commit.as_ref(), Some(&fetched));

    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id).unwrap(), message);
    assert_eq!(
        desk.said("folders").unwrap().trim_end(),
        task.folder.to_str().unwrap()
    );
    assert_eq!(git(&task.folder, &["rev-parse", "HEAD"]), fetched);
    assert_eq!(
        git(&task.folder, &["branch", "--show-current"]),
        task.branch
    );
    assert_eq!(git(&task.folder, &["status", "--porcelain"]), "");
    let follows = git(
        &shop,
        &["for-each-ref", "--format=%(upstream)", "refs/heads"],
    );
    assert_eq!(follows.trim(), "");
    assert_eq!(desk.own_checkout(), before);
}

#[test]
fn any_message_arrives_byte_for_byte_or_nothing_is_made() {
    let desk = Desk::new();
    let most = 100_000.min(terminal_host::LONGEST_FIRST_MESSAGE / "가".len());
    let long = "가".repeat(most);
    let mails = "a b\n".repeat(1_250);
    for (message, branch) in [
        ("--help", "help"),
        ("-p x", "p-x"),
        ("/clear now", "clear-now"),
        (long.as_str(), "work-1"),
        (mails.as_str(), "a-b"),
        ("nul\0 here", "nul-here"),
    ] {
        let task = desk.started(message);
        assert_eq!(task.branch, branch);
        desk.wait_for_begin(task.id);
        let said = desk.message_of(task.id).unwrap();
        assert!(said == message.replace('\0', ""), "{branch}");
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    }
    let task = desk.started(" ");
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id), None);

    let before = desk.all_there_is();
    let why = Refusal::TooLong {
        most,
        count: most + 1,
    };
    let answer = desk.start(&format!("{long}가"));
    assert_eq!(answer, StartAnswer::Refused { why });
    assert_eq!(desk.all_there_is(), before);
}

#[test]
fn a_name_in_use_gets_a_number_and_a_typed_one_is_refused_with_a_free_one() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    git(&shop, &["branch", "Fix-Login"]);
    git(
        &shop,
        &["update-ref", "refs/remotes/origin/on-remote", "HEAD"],
    );
    git(&shop, &["branch", "feat/a"]);
    let apart = confined_files::decomposed_name("검은 고양이").replace(' ', "-");
    git(&shop, &["branch", &apart]);
    fs::create_dir_all(desk.at("shop-worktrees/only-a-folder")).unwrap();
    git(&shop, &["tag", "v1.0"]);
    git(&shop, &["tag", "release/1.0"]);
    let tips = git(&shop, &["for-each-ref"]);

    for (message, branch) in [
        ("fix login", "fix-login-2"),
        ("on remote", "on-remote-2"),
        ("feat", "feat-2"),
        ("검은 고양이", "검은-고양이-2"),
        ("only a folder", "only-a-folder-2"),
        ("v1.0", "v1.0-2"),
        ("release", "release"),
        ("fix login", "fix-login-3"),
    ] {
        assert_eq!(desk.started(message).branch, branch);
    }
    for (typed, free) in [
        ("FIX-LOGIN", "FIX-LOGIN-4"),
        ("검은 고양이", "검은-고양이-3"),
        ("feat/a/b", "feat-a-b"),
        ("only-a-folder", "only-a-folder-3"),
        ("V1.0", "V1.0-3"),
        ("origin/on-remote", "origin/on-remote-2"),
    ] {
        let why = Refusal::NameTaken { free: free.into() };
        assert_eq!(desk.start_as(typed), StartAnswer::Refused { why });
    }
    let why = Refusal::NameInvalid;
    assert_eq!(desk.start_as("a..b"), StartAnswer::Refused { why });

    let StartAnswer::Started { task } = desk.start_as("feat/own name") else {
        panic!("the person's own name is made")
    };
    assert_eq!(task.branch, "feat/own-name");
    assert_eq!(task.folder, desk.at("shop-worktrees/feat-own-name"));
    let now = git(&shop, &["for-each-ref"]);
    for tip in tips.lines() {
        assert!(now.lines().any(|line| line == tip), "{tip} moved");
    }
}

#[test]
fn hangul_stays_one_composed_name_in_git_and_on_the_disk() {
    let desk = Desk::new();
    let task = desk.started(&confined_files::decomposed_name("검은 고양이"));
    assert_eq!(task.branch, "검은-고양이");
    let branches = git(
        &desk.at("shop"),
        &[
            "-c",
            "core.quotePath=false",
            "branch",
            "--format=%(refname:short)",
        ],
    );
    assert!(branches.lines().any(|branch| branch == "검은-고양이"));
    let names = fs::read_dir(desk.at("shop-worktrees")).unwrap();
    let names: Vec<_> = names.map(|entry| entry.unwrap().file_name()).collect();
    assert_eq!(names, ["검은-고양이"]);
    // A disk of Linux holds two names there.
    #[cfg(target_os = "macos")]
    assert!(is_same_folder(
        &desk
            .at("shop-worktrees")
            .join(confined_files::decomposed_name("검은-고양이").as_ref()),
        &task.folder
    ));
}

#[test]
fn a_parent_nobody_may_write_in_leaves_branches_and_disk_as_they_were() {
    let desk = Desk::new();
    let before = desk.all_there_is();
    let allow = |mode| fs::set_permissions(&desk.root, fs::Permissions::from_mode(mode)).unwrap();
    allow(0o555);
    let answer = desk.start("결제 고쳐");
    allow(0o755);
    let (task, ended, said, left) = failed(answer);
    assert!(
        said.iter().any(|line| line.contains("Permission denied")),
        "{said:?}"
    );
    assert!(ended == SetUpEnd::Failed && left.is_nothing());
    assert_eq!(desk.all_there_is(), before);

    // Nothing is on the disk, and still the person finds what they typed.
    assert_eq!(desk.work.list().unwrap(), std::slice::from_ref(&task));
    assert_eq!(task.unsent.as_deref(), Some("결제 고쳐"));
    assert!(!task.can_continue);
    let again = Ask {
        id: task.id,
        ..desk.ask(&task.unsent.unwrap())
    };
    let refused = desk.work.start(
        &Turns::of_the_app(),
        &Ask {
            branch: Some("a..b".into()),
            ..again.clone()
        },
    );
    let why = Refusal::NameInvalid;
    assert_eq!(refused, StartAnswer::Refused { why });
    assert!(desk.row(task.id).unsent.is_some());
    let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &again) else {
        panic!("the same box tries again")
    };
    assert_eq!((task.id, task.branch.as_str()), (again.id, "fix-payment"));
    assert_eq!((task.unsent, task.phase), (None, Phase::Ready));
    assert_eq!(desk.work.list().unwrap().len(), 1);
}

/// The repository's own filter takes away the right to clear, once Git has begun.
#[test]
fn what_cannot_be_cleared_is_named_and_nothing_is_forced() {
    let desk = Desk::new();
    let beside = desk.at("shop-worktrees");
    let heads = desk.at("shop/.git/refs/heads");
    desk.filter(&format!(
        "chmod 555 '{}' '{}'; echo broken >&2; exit 1",
        beside.display(),
        heads.display()
    ));
    git(&desk.at("shop"), &["config", "filter.own.required", "true"]);
    let answer = desk.start("clear me");
    for folder in [&beside, &heads] {
        fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).unwrap();
    }
    let (task, _, said, left) = failed(answer);
    assert_eq!(task.left_before, []);
    assert!(said.iter().any(|line| line == "broken"), "{said:?}");
    assert_eq!(left.folder, Some(beside.join("clear-me")));
    assert_eq!(left.branch.as_deref(), Some("clear-me"));
    assert_eq!(desk.work.list().unwrap(), std::slice::from_ref(&task));
    desk.work.take_off(task.id).unwrap();
    assert_eq!(desk.work.list().unwrap(), []);
    assert!(
        beside.join("clear-me").is_dir(),
        "Atlas removes it on no press"
    );
}

#[test]
fn another_try_keeps_naming_what_the_failed_ones_left() {
    let desk = Desk::new();
    let beside = desk.at("shop-worktrees");
    desk.filter(&format!("chmod 555 '{}'; exit 1", beside.display()));
    git(&desk.at("shop"), &["config", "filter.own.required", "true"]);
    let ask = desk.ask("clear me");
    let again = || {
        let answer = desk.work.start(&Turns::of_the_app(), &ask);
        fs::set_permissions(&beside, fs::Permissions::from_mode(0o755)).unwrap();
        answer
    };
    let (first, .., left) = failed(again());
    assert_eq!(left.folder, Some(beside.join("clear-me")));
    let (second, .., left_next) = failed(again());
    assert_ne!(second.folder, first.folder);
    assert_eq!(second.left_before, std::slice::from_ref(&left));

    git(
        &desk.at("shop"),
        &["config", "filter.own.required", "false"],
    );
    let StartAnswer::Started { task } = again() else {
        panic!("a filter that is not required holds nothing up")
    };
    assert_eq!(task.left_before, [left, left_next]);
    assert_eq!(desk.row(task.id).left_before, task.left_before);
}

#[test]
fn a_set_up_that_fails_floods_or_hangs_leaves_a_folder_the_agent_starts_in() {
    let mut desk = Desk::new();
    desk.hook("printf '\\033[31mno package\\033[0m\\n' >&2; exit 3");
    let task = desk.started("it fails");
    let set_up = task.set_up.unwrap();
    assert_eq!(
        (set_up.ended, set_up.said),
        (SetUpEnd::Failed, vec!["no package".into()])
    );
    desk.wait_for_begin(task.id);

    desk.hook("yes 0123456789 2>/dev/null | head -c 20000000; echo; echo last; exit 1");
    let said = desk.started("it floods").set_up.unwrap().said;
    assert_eq!((said.len(), said.last().unwrap().as_str()), (20, "last"));

    desk.hook(&format!("echo waiting; {}", desk.waits()));
    desk.work.most_time = Duration::from_secs(5);
    let task = desk.started("it hangs");
    let set_up = task.set_up.unwrap();
    assert_eq!(
        (set_up.ended, set_up.said),
        (SetUpEnd::TimedOut, vec!["waiting".into()])
    );
    desk.wait_for_begin(task.id);
}

#[test]
fn a_repository_of_any_shape_gets_its_folder_beside_the_main_checkout() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    let commit = git(&shop, &["rev-parse", "HEAD"]);
    git(
        &shop,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "elsewhere",
            desk.at("linked").to_str().unwrap(),
        ],
    );
    let task = desk.start_in(&desk.at("linked"), "from a worktree");
    assert_eq!(task.folder, desk.at("shop-worktrees/from-a-worktree"));
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    fs::create_dir(shop.join("below")).unwrap();
    let task = desk.start_in(&shop.join("below"), "from below");
    assert_eq!(
        (task.folder, task.repository),
        (desk.at("shop-worktrees/from-below"), shop.clone())
    );
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    desk.repository("part");
    git(
        &shop,
        &[
            "submodule",
            "add",
            "-q",
            desk.at("part").to_str().unwrap(),
            "part",
        ],
    );
    let part = shop.join("part");
    git(
        &part,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "other",
            desk.at("part-linked").to_str().unwrap(),
        ],
    );
    let task = desk.start_in(&desk.at("part-linked"), "beside the submodule");
    assert!(
        !task.folder.starts_with(shop.join(".git")),
        "{:?}",
        task.folder
    );
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    git(&shop, &["checkout", "-q", "--detach"]);
    git(&shop, &["branch", "-D", "main"]);
    let Preview::Would { from, .. } =
        desk.work
            .preview(&shop, "x", None, &ForThisTask::default(), ReportAsked::No)
    else {
        panic!("a detached HEAD is a place to begin")
    };
    assert!(
        commit.starts_with(&from.name) && !from.is_remote,
        "{from:?}"
    );
    assert_eq!(desk.start_in(&shop, "detached").commit, Some(commit));
}

#[test]
fn a_worktree_of_a_bare_repository_gets_the_folder_beside_itself() {
    let desk = Desk::new();
    git(&desk.root, &["clone", "-q", "--bare", "shop", "bare.git"]);
    git(
        &desk.at("bare.git"),
        &[
            "worktree",
            "add",
            "-q",
            desk.at("of-bare").to_str().unwrap(),
            "main",
        ],
    );
    let task = desk.start_in(&desk.at("of-bare"), "of a bare one");
    assert_eq!(task.folder, desk.at("of-bare-worktrees/of-a-bare-one"));
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    // The bare repository and its worktrees in one folder.
    fs::create_dir(desk.at("together")).unwrap();
    git(
        &desk.root,
        &["clone", "-q", "--bare", "shop", "together/.bare"],
    );
    fs::write(desk.at("together/.git"), "gitdir: ./.bare\n").unwrap();
    git(
        &desk.at("together"),
        &["worktree", "add", "-q", "one", "main"],
    );
    let task = desk.start_in(&desk.at("together/one"), "in one folder");
    assert_eq!(task.folder, desk.at("together/one-worktrees/in-one-folder"));
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
}

#[test]
fn a_repository_atlas_cannot_begin_in_is_refused_before_anything_is_made() {
    let desk = Desk::new();
    test_git_settings::repository(&desk.at("empty"), &[]);
    fs::create_dir(desk.at("plain")).unwrap();
    let asked = |name: &str| {
        let ask = Ask {
            repository: desk.at(name),
            ..desk.ask("work")
        };
        let StartAnswer::Refused { why } = desk.work.start(&Turns::of_the_app(), &ask) else {
            panic!("{name}")
        };
        let preview = desk.work.preview(
            &desk.at(name),
            "work",
            None,
            &ForThisTask::default(),
            ReportAsked::No,
        );
        assert_eq!(preview, Preview::Refused { why: why.clone() });
        why
    };
    assert_eq!(asked("empty"), Refusal::NoCommit);
    assert_eq!(asked("plain"), Refusal::NoRepository);
    assert_eq!(asked("nowhere"), Refusal::NoRepository);
    assert!(!desk.at("empty-worktrees").exists());

    let settings = Settings {
        is_granted: |folder| !folder.ends_with("shop"),
        ..SETTINGS
    };
    let work = StartedWork::new(
        settings,
        desk.work.host.clone(),
        Accounts::default(),
        SignIns::default(),
    );
    fs::create_dir(desk.at("shop/below")).unwrap();
    for folder in ["shop", "shop/below"] {
        let ask = Ask {
            repository: desk.at(folder),
            ..desk.ask("work")
        };
        let why = Refusal::NotGranted;
        assert_eq!(
            work.start(&Turns::of_the_app(), &ask),
            StartAnswer::Refused { why },
            "{folder}"
        );
    }
}

#[test]
fn where_the_shell_has_no_claude_code_a_start_makes_nothing_until_it_is_there() {
    let desk = Desk::new();
    fs::remove_file(desk.at("home/bin/claude")).unwrap();
    let before = desk.all_there_is();
    let ask = desk.ask("fix login");
    let start = || desk.work.start(&Turns::of_the_app(), &ask);
    let why = Refusal::Account {
        why: AccountRefusal::NoProgram,
    };
    assert_eq!(start(), StartAnswer::Refused { why });
    assert_eq!(desk.all_there_is(), before);
    assert_eq!(desk.work.list().unwrap(), []);
    assert_eq!(desk.kept(), Vec::<PathBuf>::new());

    // The same box, a moment after it was installed.
    desk.write_program("home/bin/claude", STAND_IN);
    let StartAnswer::Started { task } = start() else {
        panic!("it is there now")
    };
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id).unwrap(), "fix login");
}

#[test]
fn a_start_goes_on_where_only_the_shell_knows_claude_code_or_it_says_nothing_in_time() {
    let mut desk = Desk::new();
    fs::rename(desk.at("home/bin/claude"), desk.at("home/mine")).unwrap();
    let startup = |lines: &str| {
        let text = format!("PATH=$HOME/bin:/usr/bin:/bin\n{lines}\n");
        fs::write(desk.at("home/.zshrc"), text).unwrap();
    };
    startup("alias claude=$HOME/mine");
    let task = desk.started("by its alias");
    desk.wait_for_begin(task.id);

    fs::rename(desk.at("home/mine"), desk.at("home/bin/claude")).unwrap();
    startup("until [ -e $HOME/go ]; do /bin/sleep 0.01; done");
    desk.work.sign_ins = sign_ins(&desk.at("home"));
    desk.work.longest_look = Duration::from_millis(200);
    let task = desk.started("in a slow shell");
    fs::write(desk.at("home/go"), "").unwrap();
    desk.wait_for_begin(task.id);
}

#[test]
fn a_start_asks_nobody_where_the_program_was_found_before_and_is_still_there() {
    let desk = Desk::new();
    desk.asks_for_claude();
    desk.started("one");
    assert_eq!(desk.said("asked"), None);

    fs::remove_file(desk.at("home/bin/claude")).unwrap();
    let why = Refusal::Account {
        why: AccountRefusal::NoProgram,
    };
    assert_eq!(desk.start("two"), StartAnswer::Refused { why });
}

#[test]
fn the_box_says_that_claude_code_is_missing_once_the_shell_said_so() {
    let desk = Desk::new();
    let is_missing = || {
        let own = ForThisTask::default();
        let shop = desk.at("shop");
        match desk
            .work
            .preview(&shop, "work", None, &own, ReportAsked::No)
        {
            Preview::Would {
                agent_missing,
                problem: None,
                ..
            } => agent_missing,
            other => panic!("{other:?}"),
        }
    };
    fs::remove_file(desk.at("home/bin/claude")).unwrap();
    assert!(!is_missing(), "nobody asked yet");
    desk.asks_for_claude();
    assert!(is_missing());

    desk.write_program("home/bin/claude", STAND_IN);
    desk.started("it was set up meanwhile");
    assert!(!is_missing());
}

#[test]
fn a_claude_code_that_went_after_the_press_leaves_the_folder_and_continue_starts_it_later() {
    let desk = Desk::new();
    desk.hook(&format!("rm '{}'", desk.at("home/bin/claude").display()));
    let task = desk.started("no agent here");
    desk.wait_for_agent(task.id, Agent::NotFound);
    assert!(task.folder.join("note.md").is_file());
    let row = desk.row(task.id);
    assert!(row.can_continue && row.holds_message);

    desk.write_program("home/bin/claude", STAND_IN);
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id).unwrap(), "no agent here");
}

#[test]
fn after_a_refusal_continue_offers_the_message_and_starts_no_second_agent() {
    let mut desk = Desk::new();
    fs::write(desk.at("home/said/refuse"), "").unwrap();
    let task = desk.started("the message");
    desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
    assert_eq!(desk.message_of(task.id), None);
    let row = desk.row(task.id);
    assert!(!row.holds_message && !row.conversation_not_found);
    assert_eq!(row.unsent.as_deref(), Some("the message"));

    fs::remove_file(desk.at("home/said/refuse")).unwrap();
    let go_on = |desk: &Desk| desk.work.continue_with(task.id, "", SIZE);
    go_on(&desk).unwrap();
    assert_eq!(go_on(&desk), Err(Refusal::AgentRuns));
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id), None);
    let row = desk.row(task.id);
    assert_eq!(row.unsent.as_deref(), Some("the message"));
    assert!(row.conversation_not_found && !row.can_continue);

    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    assert!(!desk.work.list().unwrap()[0].holds_message);
    // Known to have begun: even a Claude Code that forgot the session is told nothing any more.
    desk.work.settings.have_begun = |_, waiting| waiting.to_vec();
    fs::remove_file(desk.at(&format!("home/said/began-{}", task.session))).unwrap();
    go_on(&desk).unwrap();
    assert_eq!(desk.row(task.id).unsent, None);
    until(|| desk.calls().len() == 5, || format!("{:?}", desk.calls()));
    assert_eq!(
        desk.calls(),
        ["begin", "resume", "begin", "resume", "begin"]
    );
    assert_eq!(desk.message_of(task.id), None);
}

#[test]
fn a_second_press_makes_nothing_and_another_sentence_gets_a_name_of_its_own() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let start = |message: &'static str| {
        let (work, ask) = (desk.work.clone(), desk.ask(message));
        thread::spawn(move || work.start(&Turns::of_the_app(), &ask))
    };
    let first = start("fix login");
    until(|| desk.at("began").exists(), || "the hook".into());
    let rows = desk.work.list().unwrap();
    assert_eq!((rows.len(), &rows[0].phase), (1, &Phase::Making));
    assert!(!rows[0].can_continue);
    let id = rows[0].id;
    assert_eq!(desk.work.take_off(id), Err(Refusal::Busy));
    let busy = Err(Refusal::Busy);
    assert_eq!(desk.work.open_terminal(id, SIZE), busy);

    let why = Refusal::AlreadyStarting;
    assert_eq!(desk.start("fix login"), StartAnswer::Refused { why });
    let other = start("fix login!");
    until(
        || desk.work.list().unwrap().len() == 2,
        || "the second row".into(),
    );
    let Preview::Would { branch, .. } = desk.work.preview(
        &desk.at("shop"),
        "fix login",
        None,
        &ForThisTask::default(),
        ReportAsked::No,
    ) else {
        panic!("it would")
    };
    assert_eq!(branch, "fix-login-3");
    fs::write(desk.at("go"), "").unwrap();
    for (start, name) in [(first, "fix-login"), (other, "fix-login-2")] {
        let StartAnswer::Started { task } = start.join().unwrap() else {
            panic!("{name}")
        };
        assert_eq!(task.branch, name);
    }
}

#[test]
fn a_start_waits_for_whoever_changes_the_repository_and_end_takes_it_out_of_the_line() {
    let desk = Desk::new();
    let before = desk.all_there_is();
    let turns = Turns::shared_with_nobody();
    let shop = desk.at("shop");
    let commit = turns.wait([Claim::repository(&shop)]).unwrap();
    let start = |message: &str| {
        let (work, turns, ask) = (desk.work.clone(), turns.clone(), desk.ask(message));
        let id = ask.id;
        (id, thread::spawn(move || work.start(&turns, &ask)))
    };
    let (id, ended) = start("not now");
    let is_made = |id| desk.work.row(id).is_some();
    until(|| is_made(id), || "its row".into());
    thread::sleep(Duration::from_millis(300));
    assert_eq!(
        desk.all_there_is(),
        before,
        "it changed something meanwhile"
    );
    assert_eq!(desk.work.end(&turns, id), Ok(OVER));
    let (_, how, said, left) = failed(ended.join().unwrap());
    assert_eq!((how, said.len()), (SetUpEnd::Stopped, 0));
    assert!(left.is_nothing());
    assert_eq!(desk.all_there_is(), before);

    let (id, waits) = start("after that");
    until(|| is_made(id), || "its row".into());
    drop(commit);
    assert!(matches!(waits.join().unwrap(), StartAnswer::Started { .. }));
}

#[test]
fn a_start_that_never_gets_its_turn_changes_nothing_and_says_why() {
    let desk = Desk::new();
    let before = desk.all_there_is();
    let turns = Turns::waiting_at_most(Duration::from_millis(50));
    let _commit = turns.wait([Claim::repository(&desk.at("shop"))]).unwrap();
    let ask = desk.ask("too late");
    let answer = thread::scope(|scope| {
        let start = scope.spawn(|| desk.work.start(&turns, &ask));
        start.join().unwrap()
    });
    let (_, ended, said, left) = failed(answer);
    assert_eq!((ended, said), (SetUpEnd::Busy, Vec::new()));
    assert!(left.is_nothing());
    assert_eq!(desk.all_there_is(), before);
}

/// The hook of a project can install its packages, which takes minutes.
#[test]
fn others_change_the_repository_while_a_hook_runs_and_cleanup_waits_for_its_folder() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let turns = Turns::shared_with_nobody();
    let start = {
        let (work, turns, ask) = (desk.work.clone(), turns.clone(), desk.ask("long"));
        thread::spawn(move || work.start(&turns, &ask))
    };
    until(|| desk.at("began").exists(), || "the hook".into());
    assert!(turns.now([Claim::repository(&desk.at("shop"))]).is_ok());
    // As a removal by Cleanup claims it. A commit in the new worktree claims the repository alone.
    let folder = [Claim::file(&desk.at("shop-worktrees/long"))];
    assert_eq!(turns.now(folder).err(), Some(DoorCode::Busy));
    fs::write(desk.at("go"), "").unwrap();
    assert!(matches!(start.join().unwrap(), StartAnswer::Started { .. }));
}

#[test]
fn an_end_of_atlas_in_the_middle_leaves_nothing_half_made() {
    let desk = Desk::new();
    desk.filter(&desk.waits());
    let before = desk.all_there_is();
    let start = desk.start_as_far_as_began("cut short");
    desk.work.stop();
    let (_, ended, _, left) = failed(start.join().unwrap());
    assert!(left.is_nothing() && ended == SetUpEnd::Stopped);
    fs::remove_file(desk.at("began")).unwrap();
    assert_eq!(desk.all_there_is(), before);
    let why = Refusal::Quitting;
    assert_eq!(desk.start("one more"), StartAnswer::Refused { why });
}

#[test]
fn an_end_of_atlas_while_the_set_up_runs_leaves_a_folder_git_lists() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let start = desk.start_as_far_as_began("cut short");
    desk.work.stop();
    let why = Refusal::Quitting;
    assert_eq!(start.join().unwrap(), StartAnswer::Refused { why });
    let folder = desk.at("shop-worktrees/cut-short");
    assert_eq!(
        git(&folder, &["status", "--porcelain", "--branch"]),
        "## cut-short"
    );
    assert_eq!(desk.calls(), Vec::<String>::new());
}

#[test]
fn a_task_has_more_terminals_and_ends_with_its_folder_and_branch_kept() {
    let desk = Desk::new();
    let task = desk.started("two terminals");
    desk.wait_for_begin(task.id);
    let Ok(terminal) = desk.work.open_terminal(task.id, SIZE) else {
        panic!("a shell opens")
    };
    desk.work
        .host
        .write(&terminal, "pwd > \"$HOME/said/pwd\"\r")
        .unwrap();
    until(
        || desk.said("pwd").is_some_and(|pwd| !pwd.is_empty()),
        || "the shell's folder".into(),
    );
    assert_eq!(
        desk.said("pwd").unwrap().trim_end(),
        task.folder.to_str().unwrap()
    );
    let kinds: Vec<_> = desk
        .row(task.id)
        .terminals
        .iter()
        .map(|one| one.kind)
        .collect();
    assert_eq!(kinds, [TerminalKind::Agent, TerminalKind::Shell]);
    assert_eq!(desk.work.take_off(task.id), Err(Refusal::TerminalsRun));
    assert_eq!(desk.work.set_aside(task.id), Err(Refusal::TerminalsRun));

    assert_eq!(desk.work.end(&Turns::of_the_app(), task.id), Ok(OVER));
    let row = desk.row(task.id);
    let left: Vec<_> = row
        .terminals
        .iter()
        .map(|one| (one.kind, one.is_running))
        .collect();
    assert_eq!(left, [(TerminalKind::Agent, false)]);
    assert!(row.can_continue && !row.holds_message && task.folder.is_dir());

    git(
        &desk.at("shop"),
        &[
            "worktree",
            "remove",
            "--force",
            task.folder.to_str().unwrap(),
        ],
    );
    let gone = Err(Refusal::FolderGone);
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), gone);
    assert_eq!(desk.work.open_terminal(task.id, SIZE), gone);
    desk.work.take_off(task.id).unwrap();
    assert_eq!(
        desk.work.end(&Turns::of_the_app(), task.id),
        Err(Refusal::Unknown)
    );
}

#[test]
fn a_full_house_refuses_a_start_and_one_that_fills_meanwhile_keeps_the_folder() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let start = desk.start_as_far_as_began("late");
    let most = terminal_host::MOST_TERMINALS;
    let others: Vec<String> = (0..most)
        .map(|_| {
            let folder = &desk.root;
            let account = None;
            let shell = terminals::open_shell(
                &agent_programs::ClaudeCode,
                &desk.work.host,
                At { folder, account },
                SIZE,
            )
            .unwrap();
            desk.work.host.write(&shell, "\r").unwrap();
            shell
        })
        .collect();
    let before = desk.all_there_is();
    let why = Refusal::TooManyTerminals { most };
    assert_eq!(desk.start("one more"), StartAnswer::Refused { why });
    fs::write(desk.at("go"), "").unwrap();
    let StartAnswer::WithoutAgent { task, why } = start.join().unwrap() else {
        panic!("there is no room for its agent")
    };
    assert_eq!(why, UnopenedAgent::TooManyTerminals { most });
    assert!(task.can_continue && task.holds_message);
    assert_eq!(git(&desk.at("shop"), &["for-each-ref"]), before.0);

    desk.work.host.end(&others[0]).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id).unwrap(), "late");
}

#[test]
fn a_preview_says_what_start_does_and_writes_nothing() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    git(
        &shop,
        &[
            "clone",
            "-q",
            "--bare",
            ".",
            desk.at("remote.git").to_str().unwrap(),
        ],
    );
    git(
        &shop,
        &[
            "remote",
            "add",
            "origin",
            desk.at("remote.git").to_str().unwrap(),
        ],
    );
    let before = desk.all_there_is();
    let preview = |work: &StartedWork, message: &str, branch: Option<&str>| match work.preview(
        &shop,
        message,
        branch,
        &ForThisTask::default(),
        ReportAsked::No,
    ) {
        Preview::Would {
            branch,
            folder,
            from,
            left_out,
            problem,
            ..
        } => (branch, folder, from, left_out, problem),
        Preview::Refused { why } => panic!("{why:?}"),
    };
    let (branch, folder, from, left_out, problem) = preview(&desk.work, "fix login", None);
    assert_eq!((branch.as_str(), problem), ("fix-login", None));
    assert_eq!(folder, desk.at("shop-worktrees/fix-login"));
    assert_eq!(left_out, LeftOut::Nothing);
    let commit = git(&shop, &["rev-parse", "HEAD"]);
    let committed_at = git(&shop, &["log", "-1", "--format=%ct"])
        .parse::<i64>()
        .unwrap()
        * 1_000;
    let local = StartingPoint {
        name: "main".into(),
        is_remote: false,
        commit,
        committed_at,
        fetched_at: None,
    };
    assert_eq!(*from, local);
    let free = "main-2".to_string();
    let (branch, .., problem) = preview(&desk.work, "fix login", Some("Main"));
    assert_eq!(branch, "Main");
    assert_eq!(
        problem,
        Some(Refusal::NameTaken {
            free: free.replace('m', "M")
        })
    );
    let (.., problem) = preview(&desk.work, "fix login", Some("a b?"));
    assert_eq!(problem, Some(Refusal::NameInvalid));
    assert_eq!(desk.all_there_is(), before);

    git(
        &shop,
        &[
            "worktree",
            "add",
            "-q",
            desk.at("linked").to_str().unwrap(),
            "-b",
            "linked",
        ],
    );
    git(&desk.at("linked"), &["fetch", "-q", "origin"]);
    desk.ignore_here(".env\n");
    fs::write(shop.join(".env"), "x").unwrap();
    let fetched = fs::metadata(shop.join(".git/worktrees/linked/FETCH_HEAD")).unwrap();
    let now = StartedWork::new(
        SETTINGS,
        desk.work.host.clone(),
        Accounts::default(),
        SignIns::default(),
    );
    let (_, _, from, left_out, _) = preview(&now, "fix login", None);
    assert_eq!((from.name.as_str(), from.is_remote), ("origin/main", true));
    assert_eq!(
        from.fetched_at,
        Some(epoch_milliseconds(fetched.modified().unwrap()))
    );
    assert_eq!(left_out, LeftOut::IgnoredFiles);
}

/// End, and the answer of the start it breaks off.
#[track_caller]
fn end_what_began(desk: &Desk, message: &str) -> (EndAnswer, StartAnswer) {
    let start = desk.start_as_far_as_began(message);
    let id = desk.work.list().unwrap()[0].id;
    let ended = desk.work.end(&Turns::of_the_app(), id).unwrap();
    let answer = start.join().unwrap();
    fs::remove_file(desk.at("began")).unwrap();
    (ended, answer)
}

#[test]
fn an_end_during_the_checkout_clears_it_and_keeps_the_message() {
    let desk = Desk::new();
    desk.filter(&desk.waits());
    let before = desk.all_there_is();
    let (over, answer) = end_what_began(&desk, "delete the old table");
    assert_eq!(over, OVER);
    let (task, ended, _, left) = failed(answer);
    assert!(ended == SetUpEnd::Stopped && left.is_nothing());
    assert_eq!(task.unsent.as_deref(), Some("delete the old table"));
    assert_eq!(desk.all_there_is(), before);
    assert_eq!((desk.running(), desk.calls().len()), (0, 0));
    assert_eq!(desk.work.end(&Turns::of_the_app(), task.id), Ok(OVER));
}

#[test]
fn an_end_during_the_set_up_keeps_the_folder_and_opens_no_agent_until_continue() {
    let desk = Desk::new();
    desk.hook(&desk.waits());
    let (over, answer) = end_what_began(&desk, "delete the old table");
    assert_eq!(over, OVER);
    let StartAnswer::WithoutAgent { task, why } = answer else {
        panic!("{answer:?}")
    };
    assert_eq!((why, &task.terminals), (UnopenedAgent::Ended, &Vec::new()));
    assert_eq!(task.set_up.unwrap().ended, SetUpEnd::Stopped);
    assert!(task.folder.join("note.md").is_file());
    assert_eq!((desk.running(), desk.calls().len()), (0, 0));

    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_begin(task.id);
    assert_eq!(
        desk.message_of(task.id).as_deref(),
        Some("delete the old table")
    );
}

#[test]
fn an_end_that_cannot_stop_a_start_at_once_says_that_it_is_stopping() {
    let desk = Desk::new();
    desk.hook(&format!("trap '' TERM INT HUP; {}", desk.waits()));
    let (over, answer) = end_what_began(&desk, "a deaf hook");
    assert_eq!(over, EndAnswer::Stopping);
    assert!(
        matches!(&answer, StartAnswer::WithoutAgent { why, .. } if *why == UnopenedAgent::Ended),
        "{answer:?}"
    );
    assert_eq!((desk.running(), desk.calls().len()), (0, 0));
}

#[test]
fn an_agent_on_its_way_is_ended_by_end_and_not_forgotten_by_take_off() {
    let desk = Desk::new();
    let task = desk.started("on its way");
    desk.wait_for_begin(task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    desk.work.claim_agent(task.id).unwrap();
    assert_eq!(desk.work.take_off(task.id), Err(Refusal::Busy));
    assert_eq!(
        desk.work.end(&Turns::of_the_app(), task.id),
        Ok(EndAnswer::Stopping)
    );
    let opened = desk.work.open_agent(task.id, None, SIZE);
    assert_eq!(opened, Err(UnopenedAgent::Ended));
    assert_eq!((desk.running(), desk.calls().len()), (0, 1));

    // Whenever End comes, no agent outlives both answers.
    for _ in 0..12 {
        let (work, id) = (desk.work.clone(), task.id);
        let going_on = thread::spawn(move || work.continue_with(id, "", SIZE));
        until(
            || desk.work.held().find(id).unwrap().is_opening || going_on.is_finished(),
            || "it goes on".into(),
        );
        desk.work.end(&Turns::of_the_app(), id).unwrap();
        let _ = going_on.join().unwrap();
        assert_eq!(desk.running(), 0);
    }
    desk.work.take_off(task.id).unwrap();
}

#[test]
fn one_box_starts_one_task_however_often_it_is_sent() {
    let desk = Desk::new();
    let ask = desk.ask("drop the table");
    let presses: Vec<_> = (0..4)
        .map(|_| {
            let (work, ask) = (desk.work.clone(), ask.clone());
            thread::spawn(move || work.start(&Turns::of_the_app(), &ask))
        })
        .collect();
    let mut made = 0;
    for press in presses {
        match press.join().unwrap() {
            StartAnswer::Started { .. } => made += 1,
            StartAnswer::AlreadyStarted { task } => assert_eq!(task.id, ask.id),
            other => panic!("{other:?}"),
        }
    }
    assert_eq!(made, 1);
    desk.wait_for_begin(ask.id);
    let StartAnswer::AlreadyStarted { task } = desk.work.start(&Turns::of_the_app(), &ask) else {
        panic!("it was started")
    };
    assert_eq!(task.phase, Phase::Ready);
    assert_eq!((desk.running(), desk.calls().len()), (1, 1));

    desk.work.end(&Turns::of_the_app(), ask.id).unwrap();
    desk.work.take_off(ask.id).unwrap();
    let why = Refusal::Unknown;
    assert_eq!(
        desk.work.start(&Turns::of_the_app(), &ask),
        StartAnswer::Refused { why }
    );
}

#[test]
fn a_folder_that_only_names_a_repository_starts_nothing_in_it() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    desk.hook(&format!("touch '{}'", desk.at("ran").display()));
    let shared = shop.join(".git");
    let linked = desk.at("linked");
    git(&shop, &["worktree", "add", "-q", linked.to_str().unwrap()]);
    fs::remove_file(desk.at("ran")).unwrap();
    let bait = |name: &str| {
        let folder = desk.at(name);
        fs::create_dir_all(&folder).unwrap();
        folder.join(".git")
    };
    // A record of a worktree as Git writes one, in a folder that is not the repository's.
    let own_record = |record: &Path, checkout: &Path| {
        fs::create_dir_all(record).unwrap();
        fs::write(record.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(record.join("commondir"), format!("{}\n", shared.display())).unwrap();
        fs::write(
            record.join("gitdir"),
            format!("{}/.git\n", checkout.display()),
        )
        .unwrap();
    };
    let names = |repository: &Path| format!("gitdir: {}\n", repository.display());
    fs::write(bait("bait/absolute"), names(&shared)).unwrap();
    fs::write(bait("bait/relative"), "gitdir: ../../shop/.git\n").unwrap();
    std::os::unix::fs::symlink(&shared, bait("bait/link")).unwrap();
    fs::write(
        bait("bait/of-another"),
        names(&shared.join("worktrees/linked")),
    )
    .unwrap();
    fs::write(bait("bait/record"), "gitdir: g\n").unwrap();
    own_record(&desk.at("bait/record/g"), &desk.at("bait/record"));
    own_record(&bait("bait/within"), &desk.at("bait/within"));

    let settings = Settings {
        is_granted: |folder| folder.to_string_lossy().contains("/bait"),
        ..SETTINGS
    };
    let work = StartedWork::new(
        settings,
        desk.work.host.clone(),
        Accounts::default(),
        SignIns::default(),
    );
    let before = desk.all_there_is();
    let mut told = Vec::new();
    for name in [
        "absolute",
        "relative",
        "link",
        "of-another",
        "record",
        "within",
    ] {
        let repository = desk.at("bait").join(name);
        let ask = Ask {
            repository: repository.clone(),
            ..desk.ask("from a bait")
        };
        let answer = work.start(&Turns::of_the_app(), &ask);
        let StartAnswer::Refused { why } = answer else {
            panic!("{name}: {answer:?}")
        };
        let preview = work.preview(
            &repository,
            "from a bait",
            None,
            &ForThisTask::default(),
            ReportAsked::No,
        );
        assert_eq!(preview, Preview::Refused { why: why.clone() }, "{name}");
        told.push((name, why));
    }
    assert!(
        told.iter().all(|(_, why)| *why == Refusal::NotItsCheckout),
        "{told:?}"
    );
    assert_eq!(desk.all_there_is(), before);
    assert!(!desk.at("ran").exists());
}

#[test]
fn a_place_inside_another_checkout_is_refused_unless_it_is_ignored_there() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    desk.repository("part");
    let part = desk.at("part");
    git(
        &shop,
        &["submodule", "add", "-q", part.to_str().unwrap(), "part"],
    );
    git(&shop, &["commit", "-qam", "a submodule"]);
    desk.repository("shop/deep/tools");
    let ask = |name: &str| Ask {
        repository: shop.join(name),
        ..desk.ask("work inside")
    };
    let before = desk.own_checkout();
    for name in ["part", "deep/tools"] {
        let why = Refusal::InsideAnother {
            repository: shop.clone(),
        };
        let preview = desk.work.preview(
            &shop.join(name),
            "work inside",
            None,
            &ForThisTask::default(),
            ReportAsked::No,
        );
        assert_eq!(preview, Preview::Refused { why: why.clone() }, "{name}");
        let answer = desk.work.start(&Turns::of_the_app(), &ask(name));
        assert_eq!(answer, StartAnswer::Refused { why }, "{name}");
    }
    assert_eq!(desk.own_checkout(), before);

    desk.ignore_here("/deep/*\n");
    let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &ask("deep/tools"))
    else {
        panic!("a home folder kept in Git ignores what it does not name")
    };
    assert_eq!(task.folder, shop.join("deep/tools-worktrees/work-inside"));
}

#[test]
fn a_place_inside_a_repository_git_cannot_read_is_refused() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    desk.repository("shop/deep/tools");
    fs::write(shop.join(".git/config"), "[broken\n").unwrap();
    let ask = Ask {
        repository: shop.join("deep/tools"),
        ..desk.ask("work inside")
    };
    let why = Refusal::InsideAnother { repository: shop };
    assert_eq!(
        desk.work.start(&Turns::of_the_app(), &ask),
        StartAnswer::Refused { why }
    );
    assert!(!desk.at("shop/deep/tools-worktrees").exists());
}

#[test]
fn a_repository_whose_names_or_objects_are_another_one_s_is_refused() {
    for part in ["refs", "objects"] {
        let desk = Desk::new();
        desk.repository("bait");
        let own = desk.at("bait/.git").join(part);
        fs::remove_dir_all(&own).unwrap();
        std::os::unix::fs::symlink(desk.at("shop/.git").join(part), &own).unwrap();
        let before = desk.all_there_is();
        let ask = Ask {
            repository: desk.at("bait"),
            ..desk.ask("from a bait")
        };
        let why = Refusal::NotItsCheckout;
        assert_eq!(
            desk.work.start(&Turns::of_the_app(), &ask),
            StartAnswer::Refused { why },
            "{part}"
        );
        assert_eq!(desk.all_there_is(), before, "{part}");
    }
}

/// The filter leaves a repository Git cannot read, so nothing says whether the branch is there.
#[test]
fn a_branch_nobody_can_ask_about_is_named_as_left() {
    let desk = Desk::new();
    let head = desk.at("shop/.git/HEAD");
    desk.filter(&format!("echo broken > '{}'; exit 1", head.display()));
    git(&desk.at("shop"), &["config", "filter.own.required", "true"]);
    let readable = fs::read(&head).unwrap();
    let answer = desk.start("ask me");
    fs::write(&head, readable).unwrap();
    let (.., left) = failed(answer);
    assert_eq!(left.branch.as_deref(), Some("ask-me"));
    git(&desk.at("shop"), &["rev-parse", "refs/heads/ask-me"]);
}

/// What Continue meets where Claude Code refuses a conversation that exists: a broken settings file,
/// or one cut off in its first turn.
#[test]
fn a_conversation_out_of_reach_gets_a_spare_beside_it_and_is_found_again() {
    let mut desk = Desk::new();
    let task = desk.started("the message");
    desk.wait_for_begin(task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    let out_of_reach = desk.at(&format!("home/said/refused-{}", task.session));
    fs::write(&out_of_reach, "").unwrap();
    let go_on = |desk: &Desk| {
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
        fs::remove_file(desk.at("home/said/calls")).unwrap();
        desk.work.continue_with(task.id, "", SIZE).unwrap();
    };

    go_on(&desk);
    desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
    let row = desk.row(task.id);
    assert_eq!(row.session, task.session);
    assert_eq!(row.unsent.as_deref(), Some("the message"));

    go_on(&desk);
    until(
        || desk.calls() == ["resume", "resume", "begin"],
        || format!("{:?}", desk.calls()),
    );
    let spare = desk.row(task.id);
    assert_ne!(spare.session, task.session);
    desk.wait_for_begin(task.id);
    assert_eq!(desk.message_of(task.id), None);
    assert!(spare.conversation_not_found && !spare.holds_message);
    assert_eq!(spare.unsent.as_deref(), Some("the message"));

    go_on(&desk);
    until(
        || desk.calls() == ["resume", "resume"],
        || format!("{:?}", desk.calls()),
    );
    let row = desk.row(task.id);
    assert_eq!(row.session, spare.session);
    assert!(row.conversation_not_found);
    assert_eq!(row.unsent, spare.unsent);

    fs::remove_file(&out_of_reach).unwrap();
    go_on(&desk);
    until(
        || desk.calls() == ["resume"],
        || format!("{:?}", desk.calls()),
    );
    let row = desk.row(task.id);
    assert_eq!((row.session, row.unsent), (task.session, None));
    assert!(!row.conversation_not_found);

    // The spare is asked about too.
    fs::write(&out_of_reach, "").unwrap();
    desk.work.settings.have_begun = |_, waiting| waiting[1..].to_vec();
    go_on(&desk);
    until(
        || desk.calls() == ["resume", "resume"],
        || format!("{:?}", desk.calls()),
    );
    assert_eq!(desk.row(task.id).session, spare.session);
    assert_eq!(desk.row(task.id).unsent, None);
}

/// `SECONDS` is the shell's own count, so 20 of them pass at once.
#[test]
fn a_person_who_takes_their_time_over_a_broken_settings_file_gets_the_old_conversation_back() {
    let desk = Desk::new();
    let slow = "PATH=$HOME/bin:/usr/bin:/bin\nclaude() { command claude \"$@\"; local left=$?; SECONDS=$((SECONDS + 20)); return $left; }\n";
    fs::write(desk.at("home/.zshrc"), slow).unwrap();
    let task = desk.started("the message");
    desk.wait_for_begin(task.id);
    let broken = desk.at(&format!("home/said/refused-{}", task.session));
    fs::write(&broken, "").unwrap();
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    until(
        || desk.row(task.id).session != task.session,
        || "the spare opens".into(),
    );
    desk.wait_for_begin(task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    fs::remove_file(&broken).unwrap();
    fs::remove_file(desk.at("home/said/calls")).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    until(|| !desk.calls().is_empty(), || "it goes on".into());
    let row = desk.row(task.id);
    assert_eq!(row.session, task.session);
    assert!(!row.conversation_not_found);
    assert_eq!(
        desk.said("calls").unwrap(),
        format!("resume {}\n", task.session)
    );
}

#[test]
fn a_no_at_every_trust_question_changes_neither_the_first_id_nor_the_offered_words() {
    let desk = Desk::new();
    fs::write(desk.at("home/said/refuse"), "").unwrap();
    let task = desk.started("the message");
    desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
    let mut spares = BTreeSet::new();
    for round in 0..4 {
        fs::remove_file(desk.at("home/said/calls")).unwrap();
        desk.work.continue_with(task.id, "", SIZE).unwrap();
        desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
        let calls = desk.said("calls").unwrap();
        let first = calls.lines().next().unwrap();
        assert_eq!(first, format!("resume {}", task.session), "{round}");
        let row = desk.row(task.id);
        assert_eq!(row.unsent.as_deref(), Some("the message"), "{round}");
        assert!(row.can_continue && !row.holds_message, "{round}");
        spares.insert(row.session);
    }
    spares.remove(&task.session);
    assert_eq!(spares.len(), 1, "one spare is kept");
}

#[test]
fn a_conversation_known_to_have_begun_gets_no_spare() {
    let mut desk = Desk::new();
    desk.work.settings.have_begun = |_, waiting| waiting.to_vec();
    let task = desk.started("the message");
    desk.wait_for_begin(task.id);
    fs::write(desk.at(&format!("home/said/refused-{}", task.session)), "").unwrap();
    for _ in 0..2 {
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
        desk.work.continue_with(task.id, "", SIZE).unwrap();
        desk.wait_for_agent(task.id, Agent::Ended { status: 1 });
        assert_eq!(desk.row(task.id).session, task.session);
    }
}

/// The person's own function answers for Claude Code and leaves with 1 after a good conversation.
#[test]
fn a_conversation_that_ended_with_one_is_gone_on_with_and_told_nothing_again() {
    let desk = Desk::new();
    let settings = "PATH=$HOME/bin:/usr/bin:/bin\nclaude() { command claude \"$@\"; return 1; }\n";
    fs::write(desk.at("home/.zshrc"), settings).unwrap();
    let task = desk.started("the message");
    desk.wait_for_begin(task.id);
    fs::remove_file(desk.at(&format!("home/said/message-{}", task.session))).unwrap();
    for _ in 0..2 {
        desk.press_enter(task.id);
        until(|| desk.row(task.id).can_continue, || "it ended".into());
        assert!(!desk.row(task.id).holds_message);
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
        fs::remove_file(desk.at("home/said/calls")).unwrap();
        desk.work.continue_with(task.id, "", SIZE).unwrap();
        until(|| !desk.calls().is_empty(), || "it goes on".into());
        assert_eq!(desk.row(task.id).session, task.session);
        assert_eq!(desk.message_of(task.id), None);
    }
}

/// The person's shell names another `CLAUDE_CONFIG_DIR` than the one the conversation began in.
#[test]
fn a_message_that_may_have_been_sent_is_never_sent_again() {
    let mut desk = Desk::new();
    let task = desk.started("drop the table");
    desk.wait_for_begin(task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    until(|| desk.calls().len() == 2, || "it goes on".into());
    assert!(!desk.row(task.id).conversation_not_found);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    let sent = desk.at(&format!("home/said/message-{}", task.session));
    fs::remove_file(&sent).unwrap();
    fs::create_dir(desk.at("home/other")).unwrap();
    let elsewhere = "PATH=$HOME/bin:/usr/bin:/bin\nexport CLAUDE_CONFIG_DIR=$HOME/other\n";
    fs::write(desk.at("home/.zshrc"), elsewhere).unwrap();
    let begun_elsewhere = desk.at(&format!("home/other/began-{}", task.session));
    for unsent in [Some("drop the table"), None] {
        desk.work.continue_with(task.id, "", SIZE).unwrap();
        until(|| begun_elsewhere.exists(), || "it begins anew".into());
        let row = desk.row(task.id);
        assert!(row.conversation_not_found && !row.holds_message);
        assert_eq!(row.unsent.as_deref(), unsent);
        assert!(!sent.exists());
        desk.work.end(&Turns::of_the_app(), task.id).unwrap();
        fs::remove_file(&begun_elsewhere).unwrap();
        desk.work.settings.have_begun = |_, waiting| waiting.to_vec();
    }
}
