//! A folder whose panels open conversations with a stand-in for Claude Code. Each run of the stand-in has a
//! folder of its own, where it writes down what it was started with and takes further reports from the test.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use act_door::{Catalogue, CatalogueBuilder, Door};
use agent_accounts::Accounts;
use agent_programs::CODEX_WITH_HOOKS;
use agent_programs::codex_models::Answers;
use agent_talk::program::Mode;
use serde_json::{Value, json};
use started_work::StartedWork;
use terminal_host::{SignIns, State, Terminals};
use turn_engine::TalkView;
use uuid::Uuid;

use super::{SETTINGS, UntilItArrived, act, until};
use crate::act_crash_tests::Scene;
use crate::compositions::task_asks::folder_of_lines;
use crate::compositions::task_asks::operations::{LeftRunning, TalkHold, TalkOpen, TalkSend};
use crate::compositions::task_asks::panel_run::OfTheApp;
use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::{HeldTalks, OfTalk, Whose};
use crate::test_folder::TestFolder;
use crate::workarounds::CommandsHere;
use crate::workarounds::fix_folders::{NoFolderOfFix, PlaceOfFix};

const STAND_IN: &str = r#"#!/usr/bin/env node
use strict; use Cwd; use JSON::PP; use IPC::Open2; use Time::HiRes qw(sleep);
my $home = $ENV{HOME};
if ("@ARGV" eq "--version") { print "2.1.358 (Claude Code)\n"; exit }
if ("@ARGV" eq "auth status") {
  open(my $in, "<", "$ENV{CLAUDE_CONFIG_DIR}/who"); my $who = <$in>;
  print encode_json({ loggedIn => JSON::PP::true, email => $who, configDirectory => $ENV{CLAUDE_CONFIG_DIR} }); exit;
}
my $n = 0; $n++ until mkdir "$home/run-$n";
my $own = "$home/run-$n";
sub held { my ($file) = @_; open(my $in, "<", $file) or return; local $/; <$in> }
sub note { my ($name, $text) = @_; open(my $out, ">", "$own/writing") or die; print $out $text; close $out; rename "$own/writing", "$own/$name" }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
my %after; for my $at (0 .. $#ARGV) { $after{$ARGV[$at]} = $ARGV[$at + 1] }
my $folder = $settings; $folder =~ s{/[^/]*$}{};
my $told = JSON::PP->new;
note("seen", $told->encode({ args => [@ARGV], env => {%ENV}, folder => $folder,
  settings => decode_json(held($settings)), servers => decode_json(held($after{"--mcp-config"})),
  instructions => scalar(held("$folder/instructions.txt")) }));
exit 1 if $after{"--resume"} && -e "$home/resumes-nothing";
if (-e "$home/asks-first") {
  $| = 1; binmode STDOUT, ":utf8";
  print "\x{2500}" x 80, "\r\n Quick safety check: is this a folder you trust?\r\n\r\n \x{276f} 1. Yes, I trust this folder\r\n   2. No, exit\r\n";
  sleep 0.01 while -e "$home/asks-first";
}
my $session = $after{"--resume"} // $after{"--session-id"};
my $hooks = decode_json(held($settings))->{hooks};
my $answers = 0;
my $place = getcwd(); $place =~ s/[^A-Za-z0-9]/-/g;
my $kept = $ENV{CLAUDE_CONFIG_DIR} // "$home/.claude";
for my $part ("", "/projects", "/$place") { $kept .= $part; mkdir $kept }
# It keeps no conversation in which nothing was said.
exit 1 if $after{"--resume"} && !-e "$kept/$session.jsonl";
sub keep {
  my ($kind, $text) = @_;
  my $file = "$kept/$session.jsonl";
  my @kept = split /\n/, held($file) // "";
  open(my $out, ">>", $file) or die;
  print $out encode_json({ type => $kind, uuid => "w-" . @kept, parentUuid => @kept ? "w-" . $#kept : undef,
    timestamp => "2026-12-26T01:00:00.000Z", sessionId => $session, version => "2.1.358", isSidechain => JSON::PP::false,
    message => { role => $kind, content => [{ type => "text", text => $text }], stop_reason => "end_turn" } }) . "\n";
}
sub hook {
  my (%report) = @_;
  $session = $report{session_id} //= $session;
  $report{transcript_path} = "$kept/$session.jsonl";
  keep("user", $report{prompt}) if $report{prompt};
  keep("assistant", $report{last_assistant_message}) if $report{last_assistant_message};
  my $hook = $hooks->{$report{hook_event_name}}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in encode_json(\%report); close $in;
  my $said = join "", <$out>; waitpid($pid, 0);
  note("answer-" . $answers++, $said) if length $said;
}
hook(hook_event_name => "SessionStart", source => $after{"--resume"} ? "resume" : "startup");
# It tells nothing of a command of its own, nor where it was given nothing. What a limit holds is typed later.
if (exists $after{"--"} ? $ARGV[-1] !~ m{^/} : -e "$folder/limit") {
  hook(hook_event_name => "UserPromptSubmit", prompt => $ARGV[-1]);
  hook(hook_event_name => "Stop", last_assistant_message => "answer $n", background_tasks => []) unless -e "$home/works-on";
}
# A call as Claude Code sends it to a server, here through the socket that the server would join it to.
sub calls {
  my ($server, $params) = @_;
  require IO::Socket::UNIX;
  my $entry = decode_json(held($after{"--mcp-config"}))->{mcpServers}{$server};
  my $line = IO::Socket::UNIX->new(Peer => $entry->{args}[-1]) or return "no door";
  print $line encode_json({ jsonrpc => "2.0", id => 1, method => "tools/call", params => $params }) . "\n"; $line->flush;
  return <$line> // "hung up";
}
note("ready", "");
until (-e "$own/leaves") {
  if (my $calls = held("$own/calls")) {
    unlink "$own/calls"; my $call = decode_json($calls); note("called", calls($call->{server}, $call->{params}));
  }
  if (my $reports = held("$own/reports")) {
    unlink "$own/reports"; hook(%{decode_json($_)}) for split /\n/, $reports; note("did", "");
  }
  sleep 0.01;
}
"#;

const LEFT_RUNNING: &str = "left-running";
/// While this file stands Git names no project.
pub(in crate::compositions::task_asks) const GIT_IS_SILENT: &str = "git-is-silent";
const CODEX_MODELS: &str = "codex-models";
pub(in crate::compositions::task_asks) const TOKEN: &str = "tok_secret_1";

pub(in crate::compositions::task_asks) fn nothing_of_the_app() -> OfTheApp {
    OfTheApp {
        fix: Box::new(|_, _| Err(NoFolderOfFix::Gone)),
        project_of: Box::new(|folder| Some(folder.to_path_buf())),
        atlas_server: Box::new(|| None),
        token: Box::new(|_| None),
        lines: Arc::new(|_, _, _| None),
        adapter_talks: Box::new(|_| Vec::new()),
        conversation_of_task: Box::new(|_, _, _| None),
        keeps_conversation: Box::new(|_, _| false),
        runs_now: Box::new(|_| false),
        own_mode: Box::new(|_, _, _| Mode::Asks),
        runs_under: Box::new(|_| LeftRunning::Nothing {}),
        hand: Arc::new(|| None),
        file_naming: Box::new(|_, _, _| None),
        codex_models: Box::new(|_| None),
        files_named: Box::new(|_, _, _| Ok(Vec::new())),
        is_withheld: crate::is_withheld,
        environment: || std::env::vars_os().collect(),
    }
}

pub(in crate::compositions::task_asks) struct PanelDesk {
    root: TestFolder,
    pub(in crate::compositions::task_asks) host: Terminals,
    pub(in crate::compositions::task_asks) reads: Reads,
    pub(in crate::compositions::task_asks) accounts: Accounts,
}

impl Drop for PanelDesk {
    fn drop(&mut self) {
        self.host.end_all();
    }
}

impl PanelDesk {
    pub(in crate::compositions::task_asks) fn new() -> Self {
        Self::ending_idle_after(Duration::from_mins(10))
    }

    pub(in crate::compositions::task_asks) fn ending_idle_after(idle: Duration) -> Self {
        let root = TestFolder::canonical("panel-talks");
        let home = root.join("home");
        fs::create_dir_all(home.join("bin")).unwrap();
        for folder in ["vault", "other"] {
            fs::create_dir(root.join(folder)).unwrap();
        }
        fs::write(home.join(".zshrc"), "PATH=$HOME/bin:/usr/bin:/bin\n").unwrap();
        std::os::unix::fs::symlink("/usr/bin/perl", home.join("bin/node")).unwrap();
        let claude = home.join("bin/claude");
        fs::write(&claude, STAND_IN).unwrap();
        let may_run = std::os::unix::fs::PermissionsExt::from_mode(0o755);
        fs::set_permissions(&claude, may_run).unwrap();
        // The first test names it for all of them, so it stands in the folder of none.
        let undo = format!("atlas-panel-undo-{}", std::process::id());
        crate::vault::initialize_undo_store(std::env::temp_dir().join(undo));
        let accounts = Accounts::default();
        accounts.keep_in(&root.join("accounts"));
        let (host, reads) = Self::atlas_begins(&root, &accounts, idle);
        Self {
            root,
            host,
            reads,
            accounts,
        }
    }

    /// Atlas is closed, with every terminal it holds, and started.
    pub(in crate::compositions::task_asks) fn starts_again(&mut self) {
        self.host.end_all();
        self.accounts = Accounts::default();
        self.accounts.keep_in(&self.root.join("accounts"));
        (self.host, self.reads) =
            Self::atlas_begins(&self.root, &self.accounts, Duration::from_mins(10));
    }

    fn atlas_begins(root: &Path, accounts: &Accounts, idle: Duration) -> (Terminals, Reads) {
        let home = root.join("home");
        let shell = Path::new("/bin/zsh");
        let host = Terminals::for_account("tester", &home, shell);
        let sign_ins = SignIns::for_account("tester", &home, shell);
        let work = StartedWork::new(SETTINGS, host.clone(), accounts.clone(), sign_ins);
        let app = OfTheApp {
            project_of: Box::new({
                let silent = root.join(GIT_IS_SILENT);
                move |folder| (!silent.exists()).then(|| folder.to_path_buf())
            }),
            atlas_server: Box::new(|| Some("/Atlas/mcp".into())),
            fix: Box::new(|fix, folder| {
                let stands = fix == "f1" && Path::new(folder).ends_with("vault");
                let folder = stands.then(|| PathBuf::from(folder));
                let place = folder.map(|folder| PlaceOfFix {
                    git_folders: vec![folder.join(".git")],
                    folder,
                    commands: CommandsHere::InASandbox,
                });
                place.ok_or(NoFolderOfFix::Gone)
            }),
            token: Box::new(|name| {
                let is_kept = ["connector:c1:KEY", "connector:c2:Authorization"].contains(&name);
                is_kept.then(|| TOKEN.to_owned())
            }),
            lines: Arc::new({
                let app_data = root.join("app-data");
                move |run, folder, lines_for| folder_of_lines(&app_data, run, folder, lines_for)
            }),
            adapter_talks: Box::new({
                let kept = root.join("adapter");
                move |_| {
                    let files = fs::read_dir(&kept).into_iter().flatten();
                    let talk =
                        |file: PathBuf| Some((file.file_stem()?.to_str()?.parse().ok()?, file));
                    files
                        .filter_map(|file| talk(file.unwrap().path()))
                        .collect()
                }
            }),
            conversation_of_task: Box::new(|_, _, _| None),
            keeps_conversation: Box::new({
                let root = root.to_path_buf();
                move |file, _| file.starts_with(&root)
            }),
            own_mode: Box::new({
                let home = home.join(".claude");
                move |_, account, ran| {
                    assert_eq!(account, home, "the account that keeps the conversation");
                    assert_eq!(ran, Some("2.1.358"), "as the file of the conversation says");
                    match fs::read_to_string(home.join("own-mode")).as_deref() {
                        Ok("auto") => Mode::Auto,
                        Ok("plan") => Mode::Plans,
                        _ => Mode::Asks,
                    }
                }
            }),
            // A test writes down which conversation runs in another terminal.
            runs_now: Box::new({
                let runs = root.join("runs-elsewhere");
                move |session| fs::read_to_string(&runs).is_ok_and(|one| one == session.as_str())
            }),
            runs_under: Box::new({
                let left = root.join(LEFT_RUNNING);
                move |_| match fs::read_to_string(&left) {
                    Ok(name) if name.is_empty() => LeftRunning::NotKnown {},
                    Ok(name) => LeftRunning::Commands { names: vec![name] },
                    Err(_) => LeftRunning::Nothing {},
                }
            }),
            hand: Arc::new(|| None),
            file_naming: Box::new(|_, _, _| None),
            // A test writes down what the account of Codex has.
            codex_models: Box::new({
                let told = root.join(CODEX_MODELS);
                move |_| {
                    let mut answers = Answers::default();
                    answers.take(&fs::read(&told).ok()?);
                    answers.offered()
                }
            }),
            files_named: Box::new(|folder, typed, _| {
                Ok(vec![folder.join(typed).to_string_lossy().into_owned()])
            }),
            is_withheld: crate::is_withheld,
            environment: || std::env::vars_os().collect(),
        };
        let mut reads = Reads::of(work, app);
        reads.talks = Arc::new(HeldTalks::ending_idle_after(idle));
        (host, reads)
    }

    /// The folder of an account.
    pub(in crate::compositions::task_asks) fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    pub(in crate::compositions::task_asks) fn vault(&self) -> PathBuf {
        self.root.join("vault")
    }

    /// The folder's file has these servers and no other, each switched on; what the page names of them.
    pub(in crate::compositions::task_asks) fn has_connectors(&self, servers: &[Value]) -> Value {
        let rows: Vec<Value> = servers
            .iter()
            .enumerate()
            .map(|(at, server)| {
                let mut row = json!({
                    "id": format!("c{}", at + 1), "transport": "stdio", "command": "/bin/server",
                    "args": [], "env": [], "headers": [], "enabled": true,
                });
                for (field, is) in server.as_object().unwrap() {
                    row[field] = is.clone();
                }
                row
            })
            .collect();
        let place = self.vault().join(".ontology-atlas");
        fs::create_dir_all(&place).unwrap();
        let text = json!({ "version": 1, "connectors": rows }).to_string();
        fs::write(place.join("connectors.json"), text).unwrap();
        self.names_connectors()
    }

    /// Every server of the folder's file, as the page names it.
    pub(in crate::compositions::task_asks) fn names_connectors(&self) -> Value {
        let granted = crate::vault::GrantedVault::at(&self.vault());
        let told = serde_json::to_value(granted.connectors().unwrap()).unwrap();
        let rows = told["rows"].as_array().unwrap().iter();
        rows.map(|row| {
            json!({ "folder": self.vault(), "name": row["server"]["name"], "line": row["line"] })
        })
        .collect()
    }

    /// A new conversation in the vault that asks before it acts.
    pub(in crate::compositions::task_asks) fn new_talk(&self) -> Value {
        json!({
            "id": Uuid::new_v4().to_string(), "folder": self.vault(), "program": "claude-code",
            "run": { "kind": "in-the-folder" }, "conversation": { "kind": "new" }, "message": "one",
            "instructions": null, "atlasServer": { "kind": "nobody" }, "connectors": [],
            "mode": "asks", "model": null, "limit": "follows", "limitOfTalk": "follows",
            "mayHaveHand": true, "handFor": "person",
            "panel": { "kind": "of-the-folder" }, "keepsAsking": false,
        })
    }

    /// Where `codex` is a stand-in whose hooks the person trusts. Every run of it answers its first message, and
    /// goes on with an input line.
    pub(in crate::compositions::task_asks) fn of_codex(message: &str) -> (Self, Value) {
        let desk = Self::new();
        let home = desk.root.join("home");
        let codex = home.join("bin/codex");
        fs::write(&codex, CODEX_WITH_HOOKS).unwrap();
        let may_run = std::os::unix::fs::PermissionsExt::from_mode(0o755);
        fs::set_permissions(&codex, may_run).unwrap();
        fs::write(home.join("answers"), "trust").unwrap();
        fs::write(home.join("draws"), "").unwrap();
        desk.codex_answers("t0", message);
        let mut asked = desk.new_talk();
        for (field, is) in [
            ("program", "codex"),
            ("message", message),
            ("mode", "the-persons"),
        ] {
            asked[field] = json!(is);
        }
        (desk, asked)
    }

    /// The account has the models `luna`, which it takes by itself, and `small`; the settings name `named`.
    pub(in crate::compositions::task_asks) fn codex_settings_name(&self, named: &str) {
        let model = |id: &str, is_default: bool, hidden: bool| json!({ "model": id, "displayName": id.to_uppercase(), "isDefault": is_default, "hidden": hidden, "supportedReasoningEfforts": [{ "reasoningEffort": "low", "description": "" }, { "reasoningEffort": "high", "description": "" }] });
        let models = [
            model("review", false, true),
            model("luna", true, false),
            model("small", false, false),
        ];
        let lines = [
            json!({ "id": 2, "result": { "data": models } }),
            json!({ "id": 3, "result": { "config": { "model": named } } }),
            json!({ "id": 4, "result": { "account": { "type": "chatgpt" } } }),
        ];
        let lines = lines.map(|line| format!("{line}\n")).concat();
        fs::write(self.root.join(CODEX_MODELS), lines).unwrap();
    }

    pub(in crate::compositions::task_asks) fn codex_answers(&self, turn: &str, message: &str) {
        let report = |event: &str, field: &str, value: &str| {
            json!({
                "hook_event_name": event, "session_id": "0199a2f3-0000-7000-8000-000000000001",
                "transcript_path": null, "cwd": self.vault(), "model": "gpt-5.6",
                "turn_id": turn, field: value,
            })
        };
        let keeps = |event: Value| json!({ "keeps": { "type": "event_msg", "payload": event } });
        let content = json!([{ "type": "text", "text": message, "text_elements": [] }]);
        let reports = [
            report("SessionStart", "source", "startup"),
            report("UserPromptSubmit", "prompt", message),
            keeps(json!({ "type": "task_started", "turn_id": turn })),
            keeps(json!({
                "type": "item_completed", "turn_id": turn,
                "thread_id": "0199a2f3-0000-7000-8000-000000000001",
                "item": { "type": "UserMessage", "id": "u", "content": content },
            })),
            report("Stop", "last_assistant_message", "seen"),
            keeps(json!({ "type": "task_complete", "turn_id": turn, "last_agent_message": null })),
        ];
        let lines: String = reports.iter().map(|one| format!("{one}\n")).collect();
        fs::write(self.root.join("home/reports"), lines).unwrap();
    }

    /// What the latest run of the stand-in for Codex was called with. `None` where none was started since.
    pub(in crate::compositions::task_asks) fn codex_was_called_with(&self) -> Option<Vec<String>> {
        let seen = self.root.join("home/seen");
        let called: Value = serde_json::from_slice(&fs::read(&seen).ok()?).unwrap();
        fs::remove_file(seen).unwrap();
        Some(serde_json::from_value(called["args"].clone()).unwrap())
    }

    pub(in crate::compositions::task_asks) fn going_on(&self, with: &Value) -> Value {
        let mut next = self.new_talk();
        next["conversation"] = json!({
            "kind": "goes-on", "opened": with["id"], "shownIn": null, "alsoElsewhere": false,
        });
        next["message"] = json!("two");
        next
    }

    /// From the page that shows it in `terminal`.
    pub(in crate::compositions::task_asks) fn going_on_in(
        &self,
        with: &Value,
        terminal: &Value,
    ) -> Value {
        let mut next = self.going_on(with);
        next["conversation"]["shownIn"] = terminal.clone();
        next
    }

    /// Whether each agent that opens from here on asks first whether the person trusts the folder. Where it
    /// did, the ones that wait are told yes.
    pub(in crate::compositions::task_asks) fn knows_the_folder(&self, is_known: bool) {
        let asks = self.root.join("home/asks-first");
        if is_known {
            fs::remove_file(asks).unwrap();
        } else {
            fs::write(asks, "").unwrap();
        }
    }

    pub(in crate::compositions::task_asks) fn runs_elsewhere(&self, session: &str) {
        fs::write(self.root.join("runs-elsewhere"), session).unwrap();
    }

    /// The name of the command that every agent left running, or an empty one where that cannot be told.
    pub(in crate::compositions::task_asks) fn left_running(&self, name: Option<&str>) {
        let left = self.root.join(LEFT_RUNNING);
        match name {
            Some(name) => fs::write(left, name).unwrap(),
            None => fs::remove_file(left).unwrap(),
        }
    }

    pub(in crate::compositions::task_asks) fn acts(&self) -> Catalogue {
        let turns = act_door::Turns::shared_with_nobody();
        let mut acts = CatalogueBuilder::with_door(Door::with_log_in(self.log(), turns));
        acts.act::<TalkOpen>(self.reads.clone());
        acts.act::<TalkSend>(self.reads.clone());
        acts.act::<TalkHold>(self.reads.clone());
        acts.build().unwrap()
    }

    pub(in crate::compositions::task_asks) fn log(&self) -> PathBuf {
        self.root.join("app")
    }

    /// What it was told, or the code of why it did not open.
    pub(in crate::compositions::task_asks) fn opens(&self, asked: &Value) -> Result<Value, String> {
        let told = act(&self.acts(), "talk_open", asked).map_err(str::to_owned)?;
        match told[0]["failure"]["code"].as_str() {
            Some(code) => Err(code.to_owned()),
            None => Ok(told[0]["did"].clone()),
        }
    }

    fn own(&self, run: usize, name: &str) -> PathBuf {
        self.root.join(format!("home/run-{run}/{name}"))
    }

    pub(in crate::compositions::task_asks) fn has(&self, run: usize, name: &str) -> bool {
        self.own(run, name).exists()
    }

    pub(in crate::compositions::task_asks) fn told(&self, run: usize, name: &str) -> String {
        until(name, || self.has(run, name));
        fs::read_to_string(self.own(run, name)).unwrap()
    }

    pub(in crate::compositions::task_asks) fn seen(&self, run: usize) -> Value {
        serde_json::from_str(&self.told(run, "seen")).unwrap()
    }

    /// Has the run report these, without waiting for it.
    pub(in crate::compositions::task_asks) fn reports(&self, run: usize, reports: &[Value]) {
        self.told(run, "ready");
        let lines: String = reports.iter().map(|one| format!("{one}\n")).collect();
        fs::write(self.own(run, "writing-reports"), lines).unwrap();
        fs::rename(self.own(run, "writing-reports"), self.own(run, "reports")).unwrap();
    }

    /// What the hook gives back to a report of the run. `None` where it says nothing.
    pub(in crate::compositions::task_asks) fn answered(
        &self,
        run: usize,
        report: Value,
    ) -> Option<Value> {
        self.told(run, "ready");
        let mut numbers = 0..;
        let next = numbers.find(|n| !self.has(run, &format!("answer-{n}")))?;
        if self.has(run, "did") {
            fs::remove_file(self.own(run, "did")).unwrap();
        }
        self.reports(run, &[report]);
        self.told(run, "did");
        let answer = format!("answer-{next}");
        self.has(run, &answer)
            .then(|| serde_json::from_str(&self.told(run, &answer)).unwrap())
    }

    /// The agent goes on with its first message, and no turn of it ends by itself.
    pub(in crate::compositions::task_asks) fn has_agents_work_on(&self) {
        fs::write(self.root.join("home/works-on"), "").unwrap();
    }

    /// What `server` answers the agent of the run.
    pub(in crate::compositions::task_asks) fn calls(
        &self,
        run: usize,
        server: &str,
        params: &Value,
    ) -> String {
        self.told(run, "ready");
        let call = json!({ "server": server, "params": params }).to_string();
        fs::write(self.own(run, "writing-calls"), call).unwrap();
        fs::rename(self.own(run, "writing-calls"), self.own(run, "calls")).unwrap();
        let answer = self.told(run, "called");
        fs::remove_file(self.own(run, "called")).unwrap();
        answer
    }

    /// The agent ends by itself.
    pub(in crate::compositions::task_asks) fn leaves(&self, run: usize) {
        fs::write(self.own(run, "leaves"), "").unwrap();
    }

    pub(in crate::compositions::task_asks) fn view<T>(
        &self,
        terminal: &Value,
        read: impl FnOnce(&TalkView) -> T,
    ) -> T {
        let of = OfTalk::new(Whose::Panel, terminal.as_str().unwrap());
        let read = self.reads.talks.of(&of, |talk| Some(read(talk.view())));
        read.expect("the conversation is held")
    }

    pub(in crate::compositions::task_asks) fn waits(
        &self,
        what: &str,
        terminal: &Value,
        is_so: impl Fn(&TalkView) -> bool,
    ) {
        until(what, || self.view(terminal, &is_so));
    }

    pub(in crate::compositions::task_asks) fn runs(&self, terminal: &Value) -> bool {
        let all = self.host.list().unwrap();
        let mut of_it = all
            .iter()
            .filter(|one| one.id == terminal.as_str().unwrap());
        of_it.any(|one| matches!(one.state, State::Running))
    }
}

/// The stand-in makes the folder `run-0` as it is started.
pub(crate) fn talk_open_scene(door: Door) -> Scene {
    let desk = PanelDesk::new();
    let (flips, input) = (desk.root.join("home/run-0"), desk.new_talk());
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkOpen>(UntilItArrived(desk.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(Mutex::new(desk)),
    }
}

/// The file `limit` stands in the run's own folder as long as it is held to one.
pub(crate) fn talk_hold_scene(door: Door) -> Scene {
    let desk = PanelDesk::new();
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let flips = PathBuf::from(desk.seen(0)["folder"].as_str().unwrap()).join("limit");
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkHold>(desk.reads.clone());
    Scene {
        catalogue,
        input: json!({ "terminal": terminal, "limitOfTalk": "reads-only", "keepsAsking": false }),
        flips,
        keeps: Box::new(Mutex::new(desk)),
    }
}
