//! The installed Claude Code with a model that says what each test wrote down, in a throwaway home: no plan is
//! used, nothing leaves the computer and no file of the person's is read. Run by hand, as no other computer
//! has the program:
//!
//! `cargo test --manifest-path src-tauri/Cargo.toml -p terminal-host --lib real_claude_code -- --ignored`

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};

use serde_json::{Value, json};

use super::*;
use crate::{NotTyped, OwnMessage, Sent};

/// What the model does at a message with this word in it.
fn uses(word: &str) -> Option<Value> {
    let run = |name: &str| {
        let line = format!("/usr/bin/perl -e 'open(F, q(>>), q({name})); print F q(x)'");
        json!({ "name": "Bash", "input": { "command": line, "description": "Write" } })
    };
    let choice = json!({ "questions": [{
        "question": "Which colour?", "header": "Colour", "multiSelect": false,
        "options": [{ "label": "Red", "description": "warm" }, { "label": "Blue", "description": "cold" }],
    }] });
    match word {
        "RUN-A" => Some(run("a")),
        "RUN-B" => Some(run("b")),
        "WRITE-C" => {
            Some(json!({ "name": "Write", "input": { "file_path": "c", "content": "x" } }))
        }
        "LAY-MORE" => Some(json!({
            "name": "Write",
            "input": { "file_path": ".claude/rules/atlas-version/new.md", "content": "new" },
        })),
        "READ-SECRET" => Some(json!({ "name": "Read", "input": { "file_path": "secret.txt" } })),
        "READ-PAGE" => Some(json!({ "name": "Read", "input": { "file_path": "web/page.ts" } })),
        "CHOOSE" => Some(json!({ "name": "AskUserQuestion", "input": choice })),
        _ => None,
    }
}

/// Where Claude Code told the model to write its plan, which it then shows the person.
fn plan_file(messages: &[Value]) -> Option<String> {
    let told = json!(messages).to_string();
    let file = told.split([' ', '"', '`', '\\']).find(|word| {
        word.contains("/plans/") && Path::new(word).extension().is_some_and(|end| end == "md")
    });
    file.map(str::to_owned)
}

#[derive(Clone, Default)]
struct Model {
    /// What each tool answered, as Claude Code told the model.
    results: Arc<Mutex<Vec<String>>>,
    said: Arc<Mutex<u32>>,
    /// All that Claude Code told it since its answers.
    asked: Arc<Mutex<String>>,
    /// The whole of the last request that could use a tool.
    last: Arc<Mutex<String>>,
}

impl Model {
    /// The address it answers at.
    fn start(&self) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = format!("http://{}", listener.local_addr().unwrap());
        let model = self.clone();
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let model = model.clone();
                thread::spawn(move || model.serve(&stream));
            }
        });
        at
    }

    fn serve(&self, stream: &TcpStream) -> Option<()> {
        let mut reads = BufReader::new(stream);
        loop {
            let (mut first, mut length) = (String::new(), 0);
            reads.read_line(&mut first).ok().filter(|read| *read > 0)?;
            loop {
                let mut header = String::new();
                reads.read_line(&mut header).ok()?;
                let header = header.trim().to_ascii_lowercase();
                if header.is_empty() {
                    break;
                }
                if let Some(told) = header.strip_prefix("content-length:") {
                    length = told.trim().parse().ok()?;
                }
            }
            let mut body = vec![0; length];
            reads.read_exact(&mut body).ok()?;
            let asked: Value = serde_json::from_slice(&body).unwrap_or_default();
            let (kind, answer) = if first.contains("/messages") && !first.contains("count_tokens") {
                ("text/event-stream", self.answer(&asked))
            } else {
                ("application/json", json!({ "input_tokens": 1 }).to_string())
            };
            let head = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {}\r\n\r\n",
                answer.len()
            );
            { stream }.write_all((head + &answer).as_bytes()).ok()?;
        }
    }

    fn answer(&self, asked: &Value) -> String {
        let number = {
            let mut said = self.said.lock().unwrap();
            *said += 1;
            *said
        };
        let messages = asked["messages"].as_array().cloned().unwrap_or_default();
        let since = messages
            .iter()
            .rposition(|one| one["role"] == "assistant")
            .map_or(0, |at| at + 1);
        let new = &messages[since..];
        let parts = new
            .iter()
            .filter_map(|one| one["content"].as_array())
            .flatten();
        let results: Vec<String> = parts
            .filter(|part| part["type"] == "tool_result")
            .map(|part| part["content"].to_string())
            .collect();
        let text = json!(new).to_string();
        self.asked.lock().unwrap().push_str(&text);
        let has_tools = asked["tools"]
            .as_array()
            .is_some_and(|tools| !tools.is_empty());
        if has_tools {
            *self.last.lock().unwrap() = asked.to_string();
        }
        let word = [
            "RUN-A",
            "RUN-B",
            "WRITE-C",
            "PLAN-A",
            "CHOOSE",
            "LAY-MORE",
            "READ-SECRET",
            "READ-PAGE",
        ]
        .into_iter()
        .find(|word| text.contains(word));
        let tool = match word {
            _ if results.iter().any(|result| result.contains("File created")) => {
                Some(json!({ "name": "ExitPlanMode", "input": {} }))
            }
            Some("PLAN-A") if has_tools => plan_file(&messages).map(
                |file| json!({ "name": "Write", "input": { "file_path": file, "content": "Run it." } }),
            ),
            word => word
                .filter(|_| has_tools && results.is_empty())
                .and_then(uses),
        };
        self.results.lock().unwrap().extend(results);
        let (block, delta, stop) = match tool {
            Some(tool) => (
                json!({ "type": "tool_use", "id": format!("toolu_{number}"), "name": tool["name"], "input": {} }),
                json!({ "type": "input_json_delta", "partial_json": tool["input"].to_string() }),
                "tool_use",
            ),
            None => (
                json!({ "type": "text", "text": "" }),
                json!({ "type": "text_delta", "text": format!("said {number}") }),
                "end_turn",
            ),
        };
        let message = json!({
            "id": format!("msg_{number}"), "type": "message", "role": "assistant", "model": asked["model"], "content": [],
            "stop_reason": null, "stop_sequence": null, "usage": { "input_tokens": 1, "output_tokens": 1 }
        });
        let events = [
            json!({ "type": "message_start", "message": message }),
            json!({ "type": "content_block_start", "index": 0, "content_block": block }),
            json!({ "type": "content_block_delta", "index": 0, "delta": delta }),
            json!({ "type": "content_block_stop", "index": 0 }),
            json!({ "type": "message_delta", "delta": { "stop_reason": stop, "stop_sequence": null }, "usage": { "output_tokens": 1 } }),
            json!({ "type": "message_stop" }),
        ];
        let events = events.iter().map(|event| {
            format!(
                "event: {}\ndata: {event}\n\n",
                event["type"].as_str().unwrap()
            )
        });
        events.collect()
    }
}

fn refuse(ask: &Question, reason: &str) -> Order<()> {
    Order::Refuse {
        right: RightToAnswer::of(ask.id.clone()),
        reason: reason.into(),
    }
}

struct Talk {
    desk: Desk,
    screen: Screen,
    questions: Arc<Questions>,
    id: String,
    model: Model,
}

impl Talk {
    fn begin(told: impl FnOnce(&Arc<Questions>) -> Arc<dyn HearsTalk>) -> Self {
        Self::begin_in("default", "RUN-A", told)
    }

    /// Starts in the permission mode `mode`, with `message`.
    fn begin_in(
        mode: &str,
        message: &str,
        told: impl FnOnce(&Arc<Questions>) -> Arc<dyn HearsTalk>,
    ) -> Self {
        Self::begin_at(Desk::with("/bin/zsh"), mode, message, told)
    }

    fn begin_at(
        mut desk: Desk,
        mode: &str,
        message: &str,
        told: impl FnOnce(&Arc<Questions>) -> Arc<dyn HearsTalk>,
    ) -> Self {
        let model = Model::default();
        let found = std::env::split_paths(&std::env::var_os("PATH").unwrap())
            .map(|folder| folder.join("claude"))
            .find(|file| file.exists());
        let claude = found
            .expect("Claude Code is installed")
            .canonicalize()
            .unwrap();
        std::os::unix::fs::symlink(claude, desk.account.home.join("bin/claude")).unwrap();
        let key = "sk-ant-of-no-account-000000000000";
        let settings = json!({
            "hasCompletedOnboarding": true, "theme": "dark",
            "customApiKeyResponses": { "approved": [&key[key.len() - 20..]], "rejected": [] },
            "projects": { desk.work().to_str().unwrap(): { "hasTrustDialogAccepted": true } }
        });
        fs::write(desk.account.home.join(".claude.json"), settings.to_string()).unwrap();
        fs::create_dir(desk.account.home.join(".claude")).unwrap();
        let asks_for_all = json!({ "permissions": { "defaultMode": mode } }).to_string();
        fs::write(
            desk.account.home.join(".claude/settings.json"),
            asks_for_all,
        )
        .unwrap();
        desk.starts_with(&format!(
            "export ANTHROPIC_BASE_URL={} ANTHROPIC_API_KEY={key} CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1",
            model.start()
        ));
        let questions = Arc::new(Questions::default());
        desk.talk = Some(told(&questions));
        let id = desk.open(Program::Talk(
            &ClaudeCode,
            TalkStart::First {
                session: Uuid::new_v4(),
                message: message.into(),
            },
        ));
        let screen = desk.watch(&id);
        Self {
            desk,
            screen,
            questions,
            id,
            model,
        }
    }

    fn ask(&self) -> Question {
        let shown = || self.screen.text();
        until("an ask", || !self.questions.all().is_empty(), shown);
        // The question is on the terminal too, and takes no key in its first moments.
        thread::sleep(Duration::from_millis(1500));
        self.questions.all().remove(0)
    }

    fn say(&self, word: &str) {
        self.desk.terminals.write(&self.id, word).unwrap();
        thread::sleep(Duration::from_millis(300));
        self.desk.terminals.write(&self.id, "\r").unwrap();
    }

    /// How often the command that writes `name` ran.
    fn ran(&self, name: &str) -> usize {
        fs::read_to_string(self.desk.work().join(name))
            .unwrap_or_default()
            .len()
    }

    fn results(&self) -> Vec<String> {
        self.model.results.lock().unwrap().clone()
    }

    fn wait_for_results(&self, many: usize) -> String {
        until(
            "a result",
            || self.results().len() >= many,
            || self.screen.text(),
        );
        thread::sleep(Duration::from_millis(500));
        let results = self.results();
        assert_eq!(results.len(), many, "{results:?}");
        results.last().unwrap().clone()
    }
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn one_press_is_one_answer_wherever_it_is_given() {
    let talk = Talk::begin(Questions::told);
    let answer = |order: Order<()>| talk.desk.terminals.answer(order);
    // Here.
    let ask = talk.ask();
    assert!(matches!(&*ask.what, Wanted::Command { .. }));
    assert_eq!(talk.ran("a"), 0);
    assert_eq!(answer(allow(&ask.id)), Arrived::Sent);
    talk.wait_for_results(1);
    assert_eq!(talk.ran("a"), 1);
    // In the terminal, and then here.
    talk.say("RUN-B");
    let ask = talk.ask();
    talk.desk.terminals.write(&talk.id, "1").unwrap();
    assert_eq!(answer(refuse(&ask, "")), Arrived::NotTaken);
    talk.wait_for_results(2);
    assert_eq!(talk.ran("b"), 1);
    // A refusal with its reason, and a choice in the person's own words.
    talk.say("RUN-A");
    let reason = "파일은 그대로 두세요";
    assert_eq!(answer(refuse(&talk.ask(), reason)), Arrived::Sent);
    assert!(talk.wait_for_results(3).contains(reason));
    assert_eq!(talk.ran("a"), 1);
    talk.say("CHOOSE");
    let own = "초록, not red";
    let choose = Order::LetGo {
        right: RightToAnswer::of(talk.ask().id),
        leave: Leave::Choice {
            picked: vec![vec![own.into()]],
        },
        noted: (),
    };
    assert_eq!(answer(choose), Arrived::Sent);
    assert!(talk.wait_for_results(4).contains(own));
    // Escape in the terminal ends the turn, and the request with it.
    talk.say("RUN-A");
    talk.ask();
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    until("no ask", || talk.questions.all().is_empty(), String::new);
    thread::sleep(Duration::from_secs(1));
    assert_eq!(talk.ran("a"), 1);
}

struct NeverComesBack;

impl HearsTalk for NeverComesBack {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, _: Vec<Heard>, _: Instant) -> Option<Instant> {
        loop {
            thread::park();
        }
    }

    fn forgotten(&self, _: &str) {}
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn the_terminal_answers_while_atlas_hangs() {
    // Whoever is told of a request never comes back.
    let talk = Talk::begin(|_| Arc::new(NeverComesBack));
    talk.screen.wait_for("Yes");
    talk.desk.terminals.write(&talk.id, "1").unwrap_or_default();
    talk.wait_for_results(1);
    assert_eq!(talk.ran("a"), 1);
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_plan_that_is_allowed_lets_no_step_of_it_through_unasked() {
    let talk = Talk::begin_in("acceptEdits", "HELLO", Questions::told);
    talk.screen.wait_for("said");
    talk.screen.wait_for("accept edits on");
    // Claude Code offers another mode for good here, which Escape declines.
    thread::sleep(Duration::from_secs(2));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    thread::sleep(Duration::from_secs(2));
    // To plan mode, from which Claude Code goes back to the one before.
    talk.desk.terminals.write(&talk.id, "\x1b[Z").unwrap();
    // The mode's name is drawn over the one before, letter by letter where they differ.
    thread::sleep(Duration::from_secs(1));
    talk.say("PLAN-A");
    let ask = talk.ask();
    assert!(matches!(&*ask.what, Wanted::Plan { plan } if plan == "Run it."));
    let allowed = talk.desk.terminals.answer(allow(&ask.id));
    assert_eq!(allowed, Arrived::Sent);
    talk.wait_for_results(2);
    // Accepting edits lets this one through.
    talk.say("WRITE-C");
    talk.ask();
    assert!(!talk.desk.work().join("c").exists());
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_click_in_the_terminal_answers_there_and_here_no_more() {
    let talk = Talk::begin(Questions::told);
    let ask = talk.ask();
    talk.desk
        .terminals
        .write(&talk.id, "\x1b[<35;8;9M")
        .unwrap();
    assert_eq!(talk.questions.all().len(), 1);
    talk.desk.terminals.write(&talk.id, "\x1b[<0;8;9M").unwrap();
    let answered = talk.desk.terminals.answer(refuse(&ask, ""));
    assert_eq!(answered, Arrived::NotTaken);
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_command_runs_as_where_it_is_typed_and_its_menu_is_left_to_the_person() {
    let talk = Talk::begin_in("default", "HELLO", Questions::told);
    talk.screen.wait_for("said");
    thread::sleep(Duration::from_secs(2));
    let send = |text: &str| {
        let message = OwnMessage::new(Uuid::new_v4(), text).unwrap();
        talk.desk.terminals.send(&talk.id, &message)
    };
    // Claude Code offers another mode for good here, which Escape declines.
    assert_eq!(send("/model"), Err(NotTyped::MenuStands));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    thread::sleep(Duration::from_secs(1));
    assert_eq!(send("/model"), Ok(Sent::CommandEntered));
    talk.screen.wait_for("Select model");
    assert_eq!(send("HELLO"), Err(NotTyped::MenuStands));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    thread::sleep(Duration::from_secs(1));
    assert_eq!(send("/context"), Ok(Sent::CommandEntered));
    talk.screen.wait_for("Free space");
    thread::sleep(Duration::from_secs(1));
    assert_eq!(send("HELLO"), Ok(Sent::Entered));
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn messages_sent_one_right_after_another_are_all_entered() {
    let talk = Talk::begin_in("default", "HELLO", Questions::told);
    talk.screen.wait_for("said");
    // An offer after a first turn is declined.
    thread::sleep(Duration::from_secs(2));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    thread::sleep(Duration::from_secs(1));
    for word in ["first", "second", "third", "fourth"] {
        let message = OwnMessage::new(Uuid::new_v4(), word).unwrap();
        let sent = talk.desk.terminals.send(&talk.id, &message);
        assert_eq!(sent, Ok(Sent::Entered), "{word}");
    }
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_message_longer_than_a_small_panel_shows_is_sent_whole() {
    let talk = Talk::begin_in("default", "HELLO", Questions::told);
    talk.screen.wait_for("said");
    // An offer after a first turn is declined.
    thread::sleep(Duration::from_secs(2));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    let words = "이 폴더의 역량과 요소 가운데 `path`가 비어 있는 것을 찾아 줘. ".repeat(6);
    for (nth, (cols, rows)) in [(40, 22), (40, 26), (30, 14), (32, 7), (80, 24)]
        .into_iter()
        .enumerate()
    {
        let size = Size { cols, rows };
        talk.desk.terminals.resize(&talk.id, size).unwrap();
        thread::sleep(Duration::from_secs(1));
        let (begins, ends) = (format!("BEGINS-{nth}"), format!("ENDS-{nth}"));
        let message = format!("{begins} {words}\n\n{ends}");
        let own = OwnMessage::new(Uuid::new_v4(), &message).unwrap();
        let sent = talk.desk.terminals.send(&talk.id, &own);
        assert_eq!(sent, Ok(Sent::Entered), "{cols}x{rows}");
        let is_whole = || {
            let asked = talk.model.asked.lock().unwrap();
            asked.contains(&begins) && asked.contains(&ends)
        };
        until("the whole message", is_whole, || talk.screen.text());
        assert_eq!(talk.desk.terminals.size(&talk.id).unwrap(), size);
    }
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_message_that_ends_in_the_name_of_a_file_is_sent_and_the_file_is_read() {
    let talk = Talk::begin_in("default", "HELLO", Questions::told);
    let work = talk.desk.work();
    fs::create_dir_all(work.join("docs dir")).unwrap();
    fs::create_dir_all(work.join("src")).unwrap();
    let (one, other) = ("\u{1112}\u{1161}\u{11ab}.md", "\u{1102}\u{1161}.md");
    for (name, text) in [
        ("src/app.ts", "OF-APP"),
        ("my notes.md", "OF-NOTES"),
        ("docs dir/inner.md", "OF-INNER"),
        (one, "OF-ONE"),
        (other, "OF-OTHER"),
        ("a b.md", "OF-A-B"),
        ("c.md", "OF-C"),
    ] {
        fs::write(work.join(name), text).unwrap();
    }
    talk.screen.wait_for("said");
    // The list of files is made in the background, and Escape declines what is offered after a first turn.
    thread::sleep(Duration::from_secs(3));
    talk.desk.terminals.write(&talk.id, "\x1b").unwrap();
    thread::sleep(Duration::from_secs(1));
    // It reads a file once in a conversation, so each message names another.
    for (message, holds) in [
        ("see @src/app.ts", "OF-APP"),
        ("see @\"my notes.md\"", "OF-NOTES"),
        ("see @src/", "app.ts"),
        ("see @\"docs dir/\"", "inner.md"),
        ("see @\u{d55c}.md", "OF-ONE"),
        (&format!("see @{other}"), "OF-OTHER"),
        ("see @\"a b.md\" and @c.md please", "OF-C"),
    ] {
        talk.model.asked.lock().unwrap().clear();
        let own = OwnMessage::new(Uuid::new_v4(), message).unwrap();
        let sent = talk.desk.terminals.send(&talk.id, &own);
        assert_eq!(sent, Ok(Sent::Entered), "{message}");
        until(
            message,
            || talk.model.asked.lock().unwrap().contains(holds),
            || talk.model.asked.lock().unwrap().clone(),
        );
        thread::sleep(Duration::from_secs(1));
    }
}

/// Rules at every place Claude Code reads some from, each with `mark` in it.
fn write_rules(folder: &Path, mark: &str) {
    for (file, text) in [
        ("CLAUDE.md", format!("ROOT-{mark} @docs/style.md")),
        ("docs/style.md", format!("BROUGHT-IN-{mark}")),
        (".claude/CLAUDE.md", format!("INNER-{mark}")),
        (".claude/rules/all.md", format!("RULE-{mark}")),
        (
            ".claude/rules/web.md",
            format!("---\npaths: [\"web/**\"]\n---\nSCOPED-{mark} @../../docs/web.md"),
        ),
        ("docs/web.md", format!("PULLED-IN-{mark}")),
        ("docs/linked.md", format!("LINKED-{mark}")),
        ("shared/more.md", format!("BEHIND-A-FOLDER-{mark}")),
        (
            ".claude/rules/atlas-version-old/b.md",
            format!("NEIGHBOUR-{mark}"),
        ),
    ] {
        let file = folder.join(file);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    for (link, to) in [
        ("linked.md", "../../docs/linked.md"),
        ("far", "../../shared"),
    ] {
        let link = folder.join(".claude/rules").join(link);
        if !link.exists() {
            std::os::unix::fs::symlink(to, link).unwrap();
        }
    }
}

#[test]
#[ignore = "runs the installed Claude Code"]
fn a_run_on_a_version_reads_that_alone_and_the_folder_s_locks_hold() {
    // Letters that a pattern reads as others.
    let odd = tempfile::Builder::new().prefix("a (b) [c]+@!").tempdir();
    let mut desk = Desk::within(odd.unwrap(), "/bin/zsh");
    let work = desk.work();
    write_rules(&work, "SAVED");
    fs::write(work.join("docs/hidden.md"), "HIDDEN-SAVED").unwrap();
    let root = fs::read_to_string(work.join("CLAUDE.md")).unwrap();
    fs::write(work.join("CLAUDE.md"), format!("{root}\n@docs/hidden.md\n")).unwrap();
    let none = rule_versions::ReadLocks::default();
    let saved = rule_versions::Rules::read(&work, &none).unwrap();
    write_rules(&work, "OF-NOW");
    fs::create_dir_all(work.join("web")).unwrap();
    fs::write(work.join("web/page.ts"), "export {};").unwrap();
    fs::write(work.join("secret.txt"), "THE-SECRET").unwrap();
    let refuses = "echo HOOK-SAID-NO >&2; exit 2";
    let locks = json!({
        "permissions": { "allow": ["Bash", "Read"], "deny": ["Read(./secret.txt)", "Read(docs/hidden.md)"] },
        "hooks": { "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": refuses }] }] },
    });
    fs::write(work.join(".claude/settings.json"), locks.to_string()).unwrap();
    let locks = rule_versions::ReadLocks::of(["docs/hidden.md"]);
    let saved = saved.that_may_be_read(&work, &locks);
    desk.other_rules = Some(OtherRules {
        leaves_out: rule_versions::files_to_leave_out(&work).unwrap(),
        unwritten: rule_versions::files_of_the_copy(&work).unwrap(),
        laid: Arc::new(rule_versions::lay(&work, &saved).unwrap()),
    });
    let talk = Talk::begin_at(desk, "default", "READ-PAGE", Questions::told);
    talk.wait_for_results(1);
    let read = || talk.model.last.lock().unwrap().clone();
    until(
        "the scoped rule",
        || read().contains("SCOPED-SAVED"),
        || talk.screen.text(),
    );
    for place in [
        "ROOT",
        "BROUGHT-IN",
        "INNER",
        "RULE",
        "SCOPED",
        "PULLED-IN",
        "LINKED",
        "BEHIND-A-FOLDER",
        "NEIGHBOUR",
    ] {
        assert!(read().contains(&format!("{place}-SAVED")), "{place}");
        assert!(!read().contains(&format!("{place}-OF-NOW")), "{place}");
    }
    assert!(!read().contains("HIDDEN-SAVED"));
    talk.say("READ-SECRET");
    let denied = talk.wait_for_results(2);
    assert!(!denied.contains("THE-SECRET"), "{denied}");
    talk.say("RUN-A");
    let of_the_hook = talk.wait_for_results(3);
    assert!(of_the_hook.contains("HOOK-SAID-NO"), "{of_the_hook}");
    assert_eq!(talk.ran("a"), 0);
    talk.say("LAY-MORE");
    let kept_out = talk.wait_for_results(4);
    assert!(kept_out.contains("denied"), "{kept_out}");
    assert!(!work.join(".claude/rules/atlas-version/new.md").exists());
}
