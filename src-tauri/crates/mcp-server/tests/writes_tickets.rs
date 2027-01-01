//! `start_ticket` and `update_ticket` as an agent calls them, in a repository with two worktrees.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start the program, make a repository and read the tickets it leaves"
)]

mod support;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde_json::{Value, json};
use support::{INITIALIZED, Live, call, request};
use work_tickets::{AskedIs, NewTicket, Plan, Taker, TicketStore, WrittenBy};

const WAIT: Duration = Duration::from_secs(20);
const GOES_ON: &str = "Nothing was written; go on with the work.";

/// A repository `shop` on `main` with the worktrees `menu-bar` and `heat`, each on a branch of its name.
struct Shop {
    root: tempfile::TempDir,
}

impl Shop {
    fn new() -> Self {
        let root = tempfile::tempdir().expect("a folder");
        let shop = Self { root };
        test_git_settings::repository(&shop.at("shop"), &test_git_settings::TESTER);
        shop.commit("shop", "a.md");
        for name in ["menu-bar", "heat"] {
            let place = shop.at(name);
            let place = place.to_str().expect("text");
            shop.git("shop", &["worktree", "add", "-q", "-b", name, place]);
        }
        shop
    }

    fn at(&self, name: &str) -> PathBuf {
        self.root.path().join(name)
    }

    fn git(&self, worktree: &str, args: &[&str]) {
        let status = Command::new("git")
            .args(args)
            .current_dir(self.at(worktree))
            .status();
        assert!(status.expect("git starts").success(), "git {args:?}");
    }

    fn write(&self, worktree: &str, file: &str) {
        let path = self.at(worktree).join(file);
        std::fs::create_dir_all(path.parent().expect("a folder")).expect("folders");
        std::fs::write(path, "text\n").expect("the file");
    }

    fn commit(&self, worktree: &str, file: &str) {
        self.write(worktree, file);
        self.git(worktree, &["add", "-A"]);
        self.git(worktree, &["commit", "-qm", file]);
    }

    fn tickets(&self) -> PathBuf {
        self.at("shop/.git/ontology-atlas/tickets")
    }

    fn ticket(&self, number: u32) -> String {
        std::fs::read_to_string(self.tickets().join(format!("T-{number}.md"))).expect("a ticket")
    }

    fn agent_in(&self, worktree: &str) -> Agent {
        Agent::start(&self.at(worktree), &[])
    }
}

/// An agent whose program started the server in the folder it works in, as its vault too.
struct Agent {
    live: Live,
    last: u32,
}

struct Answer {
    body: Value,
    is_error: bool,
}

impl Agent {
    fn start(folder: &Path, environment: &[(&str, &str)]) -> Self {
        Self::start_as("claude-code", folder, environment)
    }

    fn start_as(name: &str, folder: &Path, environment: &[(&str, &str)]) -> Self {
        let folder_text = folder.to_str().expect("text");
        let mut variables = vec![("OATLAS_VAULT", folder_text)];
        variables.extend_from_slice(environment);
        let mut live = Live::start_in(folder, &variables);
        let hello = json!({
            "protocolVersion": "2025-06-18",
            "capabilities": { "elicitation": {} },
            "clientInfo": { "name": name, "version": "1" },
        });
        live.send(&request(1, "initialize", &hello.to_string()));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        Self { live, last: 1 }
    }

    fn answer(&mut self) -> Value {
        let line = self.live.next_line(WAIT).expect("an answer");
        serde_json::from_str(&line).expect("json")
    }

    fn call(&mut self, tool: &str, arguments: &Value) -> Answer {
        self.last += 1;
        self.live
            .send(&call(self.last, tool, &arguments.to_string()));
        let message = self.answer();
        Answer {
            is_error: message.pointer("/result/isError") == Some(&json!(true)),
            body: message["result"]["structuredContent"].clone(),
        }
    }

    #[track_caller]
    fn gets(&mut self, tool: &str, arguments: &Value) -> Value {
        let answer = self.call(tool, arguments);
        assert!(!answer.is_error, "{tool}: {}", answer.body);
        answer.body
    }

    #[track_caller]
    fn is_refused(&mut self, tool: &str, arguments: &Value, code: &str) -> String {
        let answer = self.call(tool, arguments);
        assert!(answer.is_error, "{tool}: {}", answer.body);
        assert_eq!(answer.body["errorCode"], code, "{}", answer.body);
        let words = answer.body["error"].as_str().expect("words").to_string();
        assert!(words.ends_with(GOES_ON), "{words}");
        words
    }

    fn tools(&mut self) -> Vec<String> {
        self.last += 1;
        self.live.send(&request(self.last, "tools/list", "{}"));
        let message = self.answer();
        let tools = message["result"]["tools"].as_array().expect("tools").iter();
        tools
            .map(|tool| tool["name"].as_str().expect("a name").to_string())
            .collect()
    }
}

fn heat() -> Value {
    json!({
        "asked": "show what this Mac spends",
        "asked_is": "their_words",
        "title": "Show Mac heat in the menu bar",
        "may_change": ["src/menu-bar/"],
        "must_not_change": ["src/contract.ts"],
        "must_not": ["no warning sound"],
        "done_when": ["heat is shown", "right on a Mac with no fan"],
    })
}

fn with(mut arguments: Value, name: &str, value: Value) -> Value {
    arguments[name] = value;
    arguments
}

fn close(done_when: &Value) -> Value {
    json!({ "done_when": done_when, "decided": [], "left_out": [], "not_checked": [] })
}

#[test]
fn a_ticket_goes_from_its_start_to_its_close_and_the_next_agent_is_told_of_it() {
    let shop = Shop::new();
    let mut first = shop.agent_in("menu-bar");
    let begun = first.gets("start_ticket", &heat());
    assert_eq!(begun["ticket"], "T-1");
    assert_eq!(begun["branch"], "menu-bar");
    assert_eq!(begun["already_open"], false);
    assert_eq!(begun["may_change_the_same"], json!([]));
    assert_eq!(begun["done_when"], heat()["done_when"]);

    // Told before the first commit, to an agent of another worktree with a server of its own.
    let mut second = shop.agent_in("heat");
    let place = "src/menu-bar/panel.tsx";
    let other = with(heat(), "may_change", json!([place, "docs/"]));
    let told = second.gets("start_ticket", &other);
    assert_eq!(told["ticket"], "T-2");
    assert_eq!(
        told["may_change_the_same"],
        json!([{ "ticket": "T-1", "branch": "menu-bar", "title": heat()["title"], "same": [place] }])
    );

    shop.commit("menu-bar", place);
    shop.commit("menu-bar", "src/contract.ts");
    shop.write("menu-bar", "src/shared/meter.tsx");
    let found = first.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "found": ["the sampler answers nothing without a fan"] }),
    );
    assert_eq!(found["closed"], false);
    let sorted = |list: &Value| {
        let mut names: Vec<String> = serde_json::from_value(list.clone()).expect("names");
        names.sort();
        names
    };
    assert_eq!(
        sorted(&found["outside_scope"]),
        ["src/contract.ts", "src/shared/meter.tsx"]
    );
    assert_eq!(found["in_must_not_change"], json!(["src/contract.ts"]));

    let closed = first.gets(
        "update_ticket",
        &json!({
            "ticket": "T-1",
            "widen": { "may_change": ["src/shared/meter.tsx"], "why": "the panel needs the meter" },
            "close": {
                "done_when": [{ "met": "met" }, { "met": "not_checked", "how": "no such Mac here" }],
                "decided": ["no warning sound"],
                "left_out": [{ "text": "no room at 320 px", "about": "fan speed", "settled_by": "agent" }],
                "not_checked": [{ "text": "not tried in the installed app", "about": "installed app" }],
            },
        }),
    );
    assert_eq!(closed["closed"], true);
    assert_eq!(closed["added"], json!(["widen", "close"]));
    assert_eq!(closed["met_without_how"], json!(["heat is shown"]));
    assert_eq!(closed["outside_scope"], json!(["src/contract.ts"]));
    assert_eq!(closed["in_must_not_change"], json!(["src/contract.ts"]));
    let widened = first.gets(
        "update_ticket",
        &json!({
            "ticket": "T-1",
            "widen": { "may_change": ["src/contract.ts"], "why": "the panel needs a new answer" },
        }),
    );
    assert_eq!(widened["in_must_not_change"], json!([]));

    let text = shop.ticket(1);
    for line in [
        "agent: claude-code",
        "- [x] heat is shown",
        "- [?] right on a Mac with no fan",
        "- L1 (fan speed; agent): no room at 320 px",
        "- L2 (installed app): not tried in the installed app",
    ] {
        assert!(
            text.lines().any(|it| it == line),
            "{line} is not in\n{text}"
        );
    }
    assert!(text.lines().any(|it| it.starts_with("commit: ")), "{text}");
    let next = shop.agent_in("shop").gets("start_ticket", &heat());
    assert_eq!(next["labels_in_use"], json!([]), "one ticket is no habit");
    let mut report = close(&json!([{ "met": "met" }, { "met": "met" }]));
    report["left_out"] = json!([{ "text": "not now", "about": "fan speed" }]);
    second.gets(
        "update_ticket",
        &json!({ "ticket": "T-2", "close": report }),
    );
    let next = shop.agent_in("shop").gets("start_ticket", &heat());
    assert_eq!(next["labels_in_use"], json!(["fan speed"]));
}

#[test]
fn an_open_ticket_of_the_branch_is_answered_and_nothing_is_written() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("heat");
    agent.gets("start_ticket", &heat());
    let before = shop.ticket(1);
    // From another worktree that names this one, too.
    let named = with(heat(), "folder", json!(shop.at("heat")));
    for (agent, arguments) in [(&mut agent, heat()), (&mut shop.agent_in("shop"), named)] {
        let again = agent.gets("start_ticket", &with(arguments, "asked", json!("else")));
        assert_eq!(
            (&again["ticket"], &again["already_open"]),
            (&json!("T-1"), &json!(true))
        );
        assert_eq!(again["asked"], "show what this Mac spends");
        assert_eq!(
            (&again["written_by"], &again["agent"]),
            (&json!("agent"), &json!("claude-code"))
        );
    }
    assert_eq!(shop.ticket(1), before);
    assert!(!shop.tickets().join("T-2.md").exists());
}

/// As Atlas writes it when a person starts a task.
fn started_in(folder: &Path, asked: &str) {
    let store = TicketStore::of(folder).expect("a store");
    let new = NewTicket {
        written_by: WrittenBy::Start,
        asked: asked.into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan::default(),
        taker: Some(Taker {
            began: None,
            agent: Some("claude".into()),
            place: store.place_of(folder).expect("a worktree"),
        }),
    };
    store.begin(&new).expect("written");
}

#[test]
fn the_ticket_of_a_started_task_takes_the_plan_of_its_agent_and_keeps_the_persons_words() {
    let shop = Shop::new();
    started_in(&shop.at("heat"), "is this Mac too hot?");
    let mut agent = shop.agent_in("heat");
    let read = agent.gets("start_ticket", &json!({ "take": "T-1" }));
    let next = read["next"].as_str().expect("what is next");
    assert!(next.contains("waits for your plan"), "{next}");
    let planned = agent.gets("start_ticket", &heat());
    assert_eq!(
        (&planned["ticket"], &planned["already_open"]),
        (&json!("T-1"), &json!(false))
    );
    assert_eq!(
        (&planned["written_by"], &planned["asked"]),
        (
            &json!("start"),
            &json!("is this Mac too hot? show what this Mac spends")
        )
    );
    assert_eq!(planned["done_when"], heat()["done_when"]);
    let again = agent.gets("start_ticket", &heat());
    assert_eq!(again["already_open"], true);
    assert!(!shop.tickets().join("T-2.md").exists());
}

#[test]
fn every_refusal_names_its_cause_and_lets_the_agent_go_on() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("heat");
    let update = |ticket: &str| json!({ "ticket": ticket, "found": ["a"] });
    agent.is_refused("update_ticket", &update("T-7"), "no_such_ticket");
    agent.gets("start_ticket", &heat());
    let ours = shop.ticket(1);

    let elsewhere = tempfile::tempdir().expect("a folder");
    test_git_settings::repository(&elsewhere.path().join("other"), &test_git_settings::TESTER);
    for folder in [
        elsewhere.path().join("other"),
        elsewhere.path().to_path_buf(),
    ] {
        let named = with(heat(), "folder", json!(folder));
        agent.is_refused("start_ticket", &named, "not_this_repository");
    }
    let mut without_git = Agent::start(elsewhere.path(), &[]);
    without_git.is_refused("start_ticket", &heat(), "no_repository");

    let newer = ours
        .replace("ticket/v1", "ticket/v2")
        .replace("number: 1", "number: 2");
    std::fs::write(shop.tickets().join("T-2.md"), &newer).expect("planted");
    std::fs::write(shop.tickets().join("T-3.md"), "a note\n").expect("planted");
    agent.is_refused("update_ticket", &update("T-2"), "written_by_newer");
    agent.is_refused("update_ticket", &update("T-3"), "damaged");
    assert_eq!(
        (shop.ticket(2), shop.ticket(3)),
        (newer, "a note\n".to_string())
    );

    let long = "a".repeat(301);
    for (tool, arguments, words) in [
        (
            "start_ticket",
            with(heat(), "asked", json!(long)),
            "asked has 301 characters and may have 300.",
        ),
        (
            "start_ticket",
            with(heat(), "may_change", json!(["../other"])),
            "names no place of this repository",
        ),
        (
            "start_ticket",
            with(heat(), "must_not_change", json!(["src/api/*.ts"])),
            "names no place of this repository",
        ),
        (
            "start_ticket",
            with(heat(), "done_when", json!(["a", "b", "c", "d", "e", "f"])),
            "done_when has 6 entries and may have 5.",
        ),
        (
            "start_ticket",
            with(heat(), "may_change", json!([])),
            "may_change must name at least one.",
        ),
        (
            "start_ticket",
            json!({ "may_change": ["src/"], "done_when": ["a"] }),
            "asked is missing",
        ),
        (
            "start_ticket",
            with(heat(), "folder", json!("heat")),
            "must be an absolute path",
        ),
        (
            "update_ticket",
            json!({ "ticket": "T-1" }),
            "Nothing to add",
        ),
        (
            "update_ticket",
            json!({ "ticket": "1", "found": ["a"] }),
            "as T-214",
        ),
        (
            "update_ticket",
            json!({ "ticket": "T-1", "close": close(&json!([{ "met": "met" }])) }),
            "close.done_when must have 2 entries",
        ),
    ] {
        let said = agent.is_refused(tool, &arguments, "invalid_arguments");
        assert!(said.contains(words), "{said}");
    }
    agent.is_refused(
        "start_ticket",
        &with(heat(), "state", json!("done")),
        "unknown_argument",
    );

    let held = confined_files::lock_in_turn(&shop.tickets().join(".lock"), WAIT).expect("held");
    agent.is_refused("update_ticket", &update("T-1"), "busy");
    drop(held);
    assert_eq!(shop.ticket(1), ours);
}

#[test]
fn a_server_that_only_reads_shows_neither_tool_and_writes_no_ticket() {
    let shop = Shop::new();
    let is_ticket_tool = |name: &String| name.ends_with("_ticket");
    let mut agent = Agent::start(&shop.at("heat"), &[("OATLAS_READ_ONLY", "1")]);
    assert!(!agent.tools().iter().any(is_ticket_tool));
    agent.is_refused("start_ticket", &heat(), "read_only");
    agent.is_refused(
        "update_ticket",
        &json!({ "ticket": "T-1", "found": ["a"] }),
        "read_only",
    );
    assert!(!shop.tickets().exists());
    let shown = shop.agent_in("heat").tools();
    assert_eq!(shown.iter().filter(|name| is_ticket_tool(name)).count(), 2);
}

/// With a client that could put a question to a person, and the vault set to ask for each write.
#[test]
fn a_ticket_is_written_without_a_question_and_leaves_no_line_in_the_vault() {
    let shop = Shop::new();
    let mut agent = Agent::start(&shop.at("heat"), &[("OATLAS_WRITE_CONSENT", "1")]);
    agent.gets("start_ticket", &heat());
    agent.gets("update_ticket", &json!({ "ticket": "T-1", "found": ["a"] }));
    let mut left: Vec<_> = std::fs::read_dir(shop.at("heat"))
        .expect("listed")
        .map(|entry| entry.expect("an entry").file_name())
        .collect();
    left.sort();
    assert_eq!(left, [".git", "a.md"]);
}

#[test]
fn an_agent_takes_the_ticket_a_person_wrote_once() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("heat");
    agent.gets("start_ticket", &heat());
    let by_a_person = "---\nformat: ontology-atlas-ticket/v1\nnumber: 2\nid: a\nwritten_by: person\nbegan: 2026-12-28T09:12:44Z\nasked_is: their_words\n---\n\n# Say when it is hot\n\n## Asked\n\nsay when it is hot\n\n## Must not\n\n- no sound\n\n## Done when\n\n- [ ] it says so in Korean too\n";
    std::fs::write(shop.tickets().join("T-2.md"), by_a_person).expect("planted");
    let untaken = json!({ "ticket": "T-2", "folder": shop.at("menu-bar") });
    let said = agent.is_refused("update_ticket", &untaken, "invalid_arguments");
    assert!(said.contains("take"), "{said}");
    let mut other = shop.agent_in("menu-bar");
    let read = other.gets("start_ticket", &json!({ "take": "T-2" }));
    assert_eq!(read["taken"], false);
    assert_eq!(read["asked"], "say when it is hot");
    assert_eq!(read["done_when"], json!(["it says so in Korean too"]));
    assert_eq!(read["must_not"], json!(["no sound"]));
    assert_eq!(
        (&read["folder"], &read["branch"], &read["agent"]),
        (&Value::Null, &Value::Null, &Value::Null)
    );
    let next = read["next"].as_str().expect("what to call next");
    assert!(
        next.contains("take \"T-2\", may_change and done_when"),
        "{next}"
    );
    assert_eq!(shop.ticket(2), by_a_person, "only read");
    let half = json!({ "take": "T-2", "may_change": ["docs/"] });
    let said = other.is_refused("start_ticket", &half, "invalid_arguments");
    assert!(said.contains("done_when must name at least one"), "{said}");
    other.is_refused("start_ticket", &json!({ "take": "T-9" }), "no_such_ticket");
    let take = json!({
        "take": "T-2",
        "may_change": [shop.at("menu-bar").join("src/hot.ts"), "docs/"],
        "done_when": ["it says so"],
    });
    let taken = other.gets("start_ticket", &take);
    assert_eq!(
        (&taken["ticket"], &taken["already_open"]),
        (&json!("T-2"), &json!(false))
    );
    assert_eq!(taken["taken"], true);
    let next = taken["next"].as_str().expect("what to do next");
    assert!(
        next.contains("call update_ticket with ticket \"T-2\" and checked"),
        "{next}"
    );
    assert_eq!(
        taken["done_when"],
        json!(["it says so in Korean too", "it says so"])
    );
    assert_eq!(taken["may_change"], json!(["src/hot.ts", "docs/"]));
    assert_eq!(taken["asked"], "say when it is hot");
    // The person's words, though the second point is the agent's.
    assert_eq!(
        (&taken["written_by"], &taken["agent"]),
        (&json!("person"), &json!("claude-code"))
    );
    assert_eq!(taken["branch"], "menu-bar");
    assert!(
        shop.ticket(2).contains("  - src/hot.ts\n  - docs/\n"),
        "{}",
        shop.ticket(2)
    );
    // One that stands open here is not left behind for another; and a path of there is in no other worktree.
    agent.is_refused("start_ticket", &take, "invalid_arguments");
    let take = with(take, "may_change", json!(["docs/"]));
    let late = shop.agent_in("shop").gets("start_ticket", &take);
    assert_eq!(
        (&late["branch"], &late["already_open"]),
        (&json!("menu-bar"), &json!(true))
    );
}

#[test]
fn a_ticket_begun_before_its_branch_goes_along_to_it() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("shop");
    assert_eq!(agent.gets("start_ticket", &heat())["branch"], "main");
    shop.git("shop", &["switch", "-q", "-c", "feat/heat"]);
    shop.commit("shop", "src/menu-bar/panel.ts");
    let report = close(&json!([{ "met": "met" }, { "met": "met" }]));
    let closed = agent.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "close": report }),
    );
    assert_eq!(closed["branch"], "feat/heat");
    assert_eq!(closed["added"], json!(["branch", "close"]));
    assert_eq!(closed["outside_scope"], json!([]));
    let text = shop.ticket(1);
    assert!(text.contains("branch: feat/heat\n"), "{text}");
    assert!(text.lines().any(|it| it.starts_with("commit: ")), "{text}");
}

#[test]
fn a_ticket_of_a_task_with_eight_points_is_closed_and_a_line_of_another_agent_is_signed() {
    let shop = Shop::new();
    let points: String = (1..=8).map(|at| format!("- [ ] point {at}\n")).collect();
    let task = format!(
        "---\nformat: ontology-atlas-ticket/v1\nnumber: 1\nid: a\nwritten_by: start\nwritten: 2026-12-28T09:12:44Z\nbegan: 2026-12-28T09:12:44Z\nagent: claude-code\nbranch: heat\nfolder: {}\nasked_is: their_words\n---\n\n# Eight\n\n## Asked\n\neight things\n\n## Done when\n\n{points}",
        shop.at("heat").display()
    );
    std::fs::create_dir_all(shop.tickets()).expect("the folder");
    std::fs::write(shop.tickets().join("T-1.md"), task).expect("planted");
    let mut codex = Agent::start_as("codex", &shop.at("heat"), &[]);
    let report = |points: usize| close(&json!(vec![json!({ "met": "met" }); points]));
    let update =
        json!({ "ticket": "T-1", "found": ["(by claude-code) it is done"], "close": report(8) });
    assert_eq!(codex.gets("update_ticket", &update)["closed"], true);
    let text = shop.ticket(1);
    assert!(
        text.contains("(by codex) \\(by claude-code) it is done"),
        "{text}"
    );
    let many = json!({ "ticket": "T-1", "close": report(21) });
    let said = codex.is_refused("update_ticket", &many, "invalid_arguments");
    assert!(said.contains("may have 20"), "{said}");
}

#[test]
fn a_point_is_marked_while_the_work_goes_on_and_the_answer_says_which_are_open() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("menu-bar");
    agent.gets("start_ticket", &heat());
    let mark = |met: &str, how: &str| {
        let point = json!({ "point": 2, "met": met, "how": how });
        json!({ "ticket": "T-1", "checked": [point] })
    };
    let told = agent.gets("update_ticket", &mark("met", "seen on a fanless Mac"));
    assert_eq!(told["added"], json!(["checked"]));
    assert_eq!(told["closed"], false);
    assert_eq!(told["met_without_how"], json!([]));
    assert_eq!(
        told["done_when"],
        json!([
            { "point": 1, "text": "heat is shown", "met": "open" },
            { "point": 2, "text": "right on a Mac with no fan", "met": "met" },
        ])
    );
    let text = shop.ticket(1);
    assert!(text.contains("- [ ] heat is shown"), "{text}");
    assert!(text.contains("- [x] right on a Mac with no fan"), "{text}");
    assert!(text.contains("Z seen on a fanless Mac"), "{text}");
    let told = agent.gets(
        "update_ticket",
        &mark("not_met", "the last change broke it"),
    );
    assert_eq!(told["done_when"][1]["met"], "not_met");

    let ours = shop.ticket(1);
    let point = |point: u32| json!({ "point": point, "met": "met", "how": "seen" });
    let checked = |points: Value| json!({ "ticket": "T-1", "checked": points });
    let report = close(&json!([{ "met": "met" }, { "met": "met" }]));
    for (arguments, words) in [
        (checked(json!([point(3)])), "it has 2, and the first is 1"),
        (checked(json!([point(0)])), "it has 2, and the first is 1"),
        (checked(json!([point(1), point(1)])), "names point 1 twice"),
        (mark("met", " "), "checked[0].how must not be empty"),
        (
            with(checked(json!([point(1)])), "close", report),
            "Give checked or close, not both",
        ),
    ] {
        let said = agent.is_refused("update_ticket", &arguments, "invalid_arguments");
        assert!(said.contains(words), "{said}");
    }
    assert_eq!(shop.ticket(1), ours);
}

/// A map in the worktree: `menu-bar` with a file of its own and one of an element it lists, and `sound`.
fn with_a_map(shop: &Shop, worktree: &str) {
    for (note, text) in [
        (
            "shop.md",
            "kind: project\ntitle: Shop\ndomains:\n  - domains/desk",
        ),
        (
            "domains/desk.md",
            "kind: domain\ntitle: Desk\ncapabilities:\n  - capabilities/menu-bar\n  - capabilities/sound",
        ),
        (
            "capabilities/menu-bar.md",
            "kind: capability\ntitle: Menu bar\ndomain: domains/desk\npath: src/menu-bar/panel.ts\nelements:\n  - elements/meter",
        ),
        (
            "capabilities/sound.md",
            "kind: capability\ntitle: Sound\ndomain: domains/desk\npath: src/sound/play.ts",
        ),
        (
            "elements/meter.md",
            "kind: element\ntitle: Meter\npath: lib/gauge/read.ts",
        ),
    ] {
        shop.write(worktree, note);
        std::fs::write(shop.at(worktree).join(note), format!("---\n{text}\n---\n"))
            .expect("the note");
    }
    shop.git(worktree, &["add", "-A"]);
    shop.git(worktree, &["commit", "-qm", "the map"]);
}

fn found(ticket: &str) -> Value {
    json!({ "ticket": ticket, "found": ["a"] })
}

#[test]
fn an_agent_that_takes_a_ticket_reads_the_lines_it_was_made_of() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("heat");
    agent.gets("start_ticket", &heat());
    let left: Vec<Value> = (1..=10)
        .map(|at| json!({ "text": format!("left {at}"), "about": "fan speed" }))
        .collect();
    let mut report = close(&json!([{ "met": "met" }, { "met": "met" }]));
    report["left_out"] = json!(left);
    agent.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "close": report }),
    );
    agent.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "close": report }),
    );
    let from: String = (1..=22)
        .map(|line| format!("  - T-{} L{line}\n", if line == 1 { 9 } else { 1 }))
        .collect();
    let by_a_person = format!(
        "---\nformat: ontology-atlas-ticket/v1\nnumber: 2\nid: a\nwritten_by: person\nbegan: 2026-12-28T09:12:44Z\nasked_is: their_words\nfrom:\n{from}---\n\n# Fans\n\n## Asked\n\nsettle the fans\n"
    );
    std::fs::write(shop.tickets().join("T-2.md"), by_a_person).expect("planted");
    let take = json!({ "take": "T-2", "may_change": ["src/"], "done_when": ["it says so"] });
    let taken = shop.agent_in("menu-bar").gets("start_ticket", &take);
    let quoted = taken["from"].as_array().expect("lines");
    assert_eq!((quoted.len(), &taken["from_not_shown"]), (20, &json!(2)));
    assert_eq!(
        quoted[0],
        json!({ "line": "T-9 L1", "about": "", "text": null })
    );
    assert_eq!(
        quoted[1],
        json!({ "line": "T-1 L2", "about": "fan speed", "text": "left 2" })
    );
}

#[test]
fn an_agent_that_takes_a_ticket_reads_which_two_places_it_is_to_settle() {
    let shop = Shop::new();
    std::fs::create_dir_all(shop.tickets()).expect("the folder");
    let by_a_person = |number: usize, mends: &str| {
        let text = format!(
            "---\nformat: ontology-atlas-ticket/v1\nnumber: {number}\nid: a{number}\nwritten_by: person\nbegan: 2026-12-28T09:12:44Z\nasked_is: their_words\n{mends}---\n\n# Fans\n\n## Asked\n\nsettle it\n"
        );
        std::fs::write(shop.tickets().join(format!("T-{number}.md")), text).expect("planted");
    };
    let mut agent = shop.agent_in("heat");
    by_a_person(
        1,
        "mends:\n  - capabilities/heat\n  - src/menu/\nseen_in:\n  - T-9\n",
    );
    by_a_person(2, "");
    let line = json!({ "scope": "capabilities/heat", "also_changed": "src/menu/" });
    let take = json!({ "take": "T-1", "may_change": ["src/"], "done_when": ["it says so"] });
    let plain = agent.gets("start_ticket", &json!({ "take": "T-2" }));
    assert_eq!(plain["settles"], Value::Null);
    let says_the_past = |answer: &Value| {
        let next = answer["next"].as_str().expect("what is next");
        next.contains("`settles` tells the past") && next.contains("no permission")
    };
    assert!(!says_the_past(&plain), "{plain}");
    for arguments in [json!({ "take": "T-1" }), take] {
        let told = agent.gets("start_ticket", &arguments);
        assert_eq!(told["settles"], line);
        assert!(says_the_past(&told), "{told}");
    }
}

#[test]
fn the_files_of_a_concept_are_the_ones_the_map_gives_it() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    let mut agent = shop.agent_in("heat");
    let arguments = with(heat(), "may_change", json!(["capabilities/menu-bar"]));
    let arguments = with(arguments, "must_not_change", json!(["capabilities/sound"]));
    let begun = agent.gets("start_ticket", &arguments);
    assert_eq!(begun["concepts_not_known"], json!([]));
    for file in ["src/menu-bar/panel.ts", "lib/gauge/read.ts", "src/other.ts"] {
        shop.write("heat", file);
    }
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["outside_scope"], json!(["src/other.ts"]));
    assert_eq!(answer["in_must_not_change"], json!([]));
    shop.write("heat", "src/sound/play.ts");
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["in_must_not_change"], json!(["src/sound/play.ts"]));
    assert_eq!(answer["concepts_not_known"], json!([]));
}

#[test]
fn a_file_an_earlier_ticket_of_the_branch_changed_is_not_held_against_the_next() {
    let shop = Shop::new();
    let mut agent = shop.agent_in("heat");
    agent.gets("start_ticket", &heat());
    shop.commit("heat", "src/other.ts");
    let report = close(&json!([{ "met": "met" }, { "met": "met" }]));
    let closed = agent.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "close": report }),
    );
    assert_eq!(closed["outside_scope"], json!(["src/other.ts"]));
    assert_eq!(agent.gets("start_ticket", &heat())["ticket"], "T-2");
    shop.write("heat", "src/more.ts");
    let answer = agent.gets("update_ticket", &found("T-2"));
    assert_eq!(answer["outside_scope"], json!(["src/more.ts"]));
}

#[test]
fn a_domain_reaches_the_files_of_all_it_contains() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    let mut agent = shop.agent_in("heat");
    agent.gets(
        "start_ticket",
        &with(heat(), "may_change", json!(["domains/desk"])),
    );
    shop.write("heat", "src/sound/play.ts");
    shop.write("heat", "src/other.ts");
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["outside_scope"], json!(["src/other.ts"]));
}

#[test]
fn a_concept_and_a_path_of_another_worktree_meet_in_the_concepts_file() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    let place = "src/menu-bar/panel.ts";
    let paths = with(heat(), "may_change", json!([place]));
    shop.agent_in("menu-bar").gets("start_ticket", &paths);
    let concept = with(heat(), "may_change", json!(["capabilities/menu-bar"]));
    let told = shop.agent_in("heat").gets("start_ticket", &concept);
    assert_eq!(told["may_change_the_same"][0]["ticket"], "T-1");
    assert_eq!(told["may_change_the_same"][0]["same"], json!([place]));
}

#[test]
fn a_concept_the_vault_does_not_have_is_named_and_never_read_as_nothing_outside() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    let mut agent = shop.agent_in("heat");
    let gone = "capabilities/gone";
    let arguments = with(heat(), "may_change", json!([gone]));
    let arguments = with(arguments, "must_not_change", json!(["elements/lost"]));
    let begun = agent.gets("start_ticket", &arguments);
    assert_eq!(begun["concepts_not_known"], json!([gone]));
    shop.write("heat", "src/sound/play.ts");
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["outside_scope"], json!(["src/sound/play.ts"]));
    assert_eq!(answer["in_must_not_change"], Value::Null);
    assert_eq!(answer["concepts_not_known"], json!([gone, "elements/lost"]));

    // The other ticket's concept, which this one's vault does not have.
    let told = shop.agent_in("menu-bar").gets("start_ticket", &heat());
    assert_eq!(told["may_change_the_same"], json!([]));
    assert_eq!(told["concepts_not_known"], json!([gone]));
}

/// The calls of a real Codex, which introduced itself as `codex-mcp-client`.
#[test]
fn a_sentence_is_no_place_and_the_refusal_shows_how_one_is_named() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    shop.commit("heat", "src/cart.js");
    shop.commit("heat", "docs/Release notes/2026 spring.md");
    shop.commit("heat", "capabilities/gift card.md");
    let mut agent = shop.agent_in("heat");
    for words in [
        "cart, checkout, or coupon total calculation and its relevant tests",
        "src/cart.js and its tests",
        "src/cart.js, src/order.js",
        "src/cart, src/order",
        "src/ and test/",
        "tests of the cart",
        "tests/of the cart",
        "capabilities/cart and coupon",
    ] {
        for field in ["may_change", "must_not_change"] {
            let arguments = with(heat(), field, json!([words]));
            let said = agent.is_refused("start_ticket", &arguments, "invalid_arguments");
            assert!(
                said.contains("is words and leads to nothing here"),
                "{said}"
            );
            assert!(said.contains("`src/cart.js`"), "{said}");
        }
    }
    assert!(!shop.tickets().exists());
    let places = json!([
        "docs/Release notes/",
        "docs/Release notes/2026 spring.md",
        "docs/Release notes/2026 summer.md",
        "src/new file.js",
        "capabilities/gift card",
        "not/there/yet.js",
    ]);
    let begun = agent.gets("start_ticket", &with(heat(), "may_change", places.clone()));
    assert_eq!(begun["may_change"], places);
    let widen = json!({
        "ticket": "T-1",
        "widen": { "may_change": ["the cart and its tests"], "why": "it is there" },
    });
    let said = agent.is_refused("update_ticket", &widen, "invalid_arguments");
    assert!(said.contains("widen.may_change"), "{said}");
}

#[test]
fn an_agent_that_closes_again_to_widen_leaves_each_line_once() {
    let shop = Shop::new();
    let mut codex = Agent::start_as("codex-mcp-client", &shop.at("heat"), &[]);
    let begun = codex.gets(
        "start_ticket",
        &with(heat(), "may_change", json!(["docs/"])),
    );
    assert_eq!(begun["agent"], "codex");
    shop.commit("heat", "src/coupon.js");
    let report = json!({
        "decided": ["Coupon-applied cart totals are clamped to a minimum of 0 in withCoupon."],
        "did": ["Changed src/coupon.js.", "Committed as ffb38ca (Prevent coupon totals from going below zero)."],
        "done_when": [
            { "met": "met", "how": "Reviewed src/coupon.js and confirmed the result uses Math.max(0, total(items) - coupon.amount)." },
            { "met": "not_checked", "how": "The test suite was not run." },
        ],
        "left_out": [{ "about": "Regression test", "text": "No additional regression test was added." }],
        "not_checked": [{ "about": "Automated tests", "text": "Automated test execution was not checked." }],
    });
    let first = codex.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "close": report }),
    );
    assert_eq!(first["outside_scope"], json!(["src/coupon.js"]));
    let before = shop.ticket(1);
    let why = "The inspected coupon calculation in this source file is the direct cause.";
    let again = codex.gets(
        "update_ticket",
        &json!({
            "ticket": "T-1",
            "widen": { "may_change": ["src/coupon.js"], "why": why },
            "close": report,
        }),
    );
    assert_eq!(again["outside_scope"], json!([]));
    let after = shop.ticket(1);
    let is_new =
        |line: &&str| !before.lines().any(|it| it == *line) && !line.starts_with("closed:");
    let new: Vec<&str> = after.lines().filter(is_new).collect();
    assert_eq!(new.len(), 2, "the heading and its line: {new:?}");
    assert_eq!(after.matches("- L").count(), 2, "{after}");
}

const MENU_BAR: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
const SOUND: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";

/// [`with_a_map`] in the worktree `heat`, where the two capabilities have uids.
fn with_uids(shop: &Shop) {
    with_a_map(shop, "heat");
    for (slug, uid) in [("menu-bar", MENU_BAR), ("sound", SOUND)] {
        let note = shop.at("heat").join(format!("capabilities/{slug}.md"));
        let text = std::fs::read_to_string(&note).expect("the note");
        let text = text.replacen("---\n", &format!("---\nuid: {uid}\n"), 1);
        std::fs::write(note, text).expect("the note");
    }
    shop.git("heat", &["commit", "-qam", "uids"]);
}

/// A ticket as an Atlas before the uids wrote it.
fn older_ticket(shop: &Shop, may_change: &[&str]) {
    let folder = shop.at("menu-bar");
    let store = TicketStore::of(&folder).expect("a store");
    let places = may_change.iter();
    let places = places.map(|place| work_tickets::Scope::of(place).expect("a place"));
    let new = NewTicket {
        written_by: WrittenBy::Agent,
        asked: "an older one".into(),
        asked_is: AskedIs::MySummary,
        title: None,
        plan: Plan {
            may_change: places.collect(),
            ..Plan::default()
        },
        taker: Some(Taker {
            began: None,
            agent: None,
            place: store.place_of(&folder).expect("a worktree"),
        }),
    };
    store.begin(&new).expect("written");
}

fn rename(old: &str, new: &str) -> Value {
    json!({ "oldSlug": old, "newSlug": new, "confirm": true })
}

/// The files of the code in a list of the answer, by name: a rename changes notes of the map too. The
/// answer begins with the newest, and two written in one millisecond have no newest.
fn code_in<'a>(answer: &'a Value, list: &str) -> Vec<&'a str> {
    let files = answer[list].as_array().expect("files").iter();
    let files = files.map(|file| file.as_str().expect("a file"));
    let mut files: Vec<_> = files.filter(|file| file.starts_with("src/")).collect();
    files.sort_unstable();
    files
}

/// Merges two notes, by the revision of the one that goes.
#[track_caller]
fn merged(agent: &mut Agent, from: &str, into: &str) -> Value {
    let mut asked = json!({ "fromSlug": from, "intoSlug": into });
    let seen = agent.gets("merge_concepts", &asked);
    asked["confirm"] = json!(true);
    asked["expected_revision"] = seen["fromRevision"].clone();
    agent.gets("merge_concepts", &asked)
}

#[test]
fn a_ticket_follows_its_concept_through_a_rename_another_kind_and_a_merge() {
    let shop = Shop::new();
    with_uids(&shop);
    let mut agent = shop.agent_in("heat");
    let arguments = with(heat(), "may_change", json!(["capabilities/menu-bar"]));
    let arguments = with(arguments, "must_not_change", json!(["capabilities/sound"]));
    agent.gets("start_ticket", &arguments);
    let uids = format!(
        "concept_uids:\n  - capabilities/menu-bar {MENU_BAR}\n  - capabilities/sound {SOUND}\n"
    );
    assert!(shop.ticket(1).contains(&uids), "{}", shop.ticket(1));
    for file in ["src/menu-bar/panel.ts", "src/sound/play.ts"] {
        shop.write("heat", file);
    }

    let take = json!({ "take": "T-1" });
    let holds = |agent: &mut Agent, [may, must_not]: [&str; 2], outside: &[&str], kept: &[&str]| {
        let read = agent.gets("start_ticket", &take);
        assert_eq!(read["may_change"], json!([may]));
        assert_eq!(read["must_not_change"], json!([must_not]));
        let answer = agent.gets("update_ticket", &found("T-1"));
        assert_eq!(answer["concepts_not_known"], json!([]), "{may}");
        assert_eq!(code_in(&answer, "outside_scope"), outside);
        // Two files written in one moment come in the order of their names.
        let mut in_kept = code_in(&answer, "in_must_not_change");
        in_kept.sort_unstable();
        assert_eq!(in_kept, kept);
    };
    let sound = ["src/sound/play.ts"];
    let words = |text: &str| text.split("## Found").next().map(str::to_string);
    let written = words(&shop.ticket(1));

    let renamed = agent.gets(
        "rename_concept",
        &rename("capabilities/menu-bar", "capabilities/top-bar"),
    );
    assert_eq!(renamed["warnings"], Value::Null, "{renamed}");
    holds(
        &mut agent,
        ["capabilities/top-bar", "capabilities/sound"],
        &sound,
        &sound,
    );
    let kind = json!({
        "oldSlug": "capabilities/sound", "newSlug": "elements/sound", "newKind": "element",
        "domain": "domains/desk", "confirm": true,
    });
    agent.gets("rename_concept", &kind);
    holds(
        &mut agent,
        ["capabilities/top-bar", "elements/sound"],
        &sound,
        &sound,
    );
    // Another agent is told of the same place by the name both have now.
    let vault = shop.at("heat");
    let vault = [("OATLAS_VAULT", vault.to_str().expect("text"))];
    let mut other = Agent::start(&shop.at("menu-bar"), &vault);
    let same = with(heat(), "may_change", json!(["capabilities/top-bar"]));
    let told = other.gets("start_ticket", &same);
    assert_eq!(told["may_change_the_same"][0]["ticket"], "T-1");
    assert_eq!(
        told["may_change_the_same"][0]["same"],
        json!(["capabilities/top-bar"])
    );

    // One concept now, which both lists name: it stands for its own code and, by the line in its
    // body, for that of the one that went.
    merged(&mut agent, "capabilities/top-bar", "elements/sound");
    let both = ["src/menu-bar/panel.ts", "src/sound/play.ts"];
    holds(&mut agent, ["elements/sound", "elements/sound"], &[], &both);
    assert_eq!(words(&shop.ticket(1)), written, "its words stay");
}

#[test]
fn a_new_concept_under_the_old_name_is_not_taken_for_the_one_a_ticket_meant() {
    let shop = Shop::new();
    with_uids(&shop);
    let mut agent = shop.agent_in("heat");
    let name = "capabilities/menu-bar";
    agent.gets("start_ticket", &with(heat(), "may_change", json!([name])));
    agent.gets("rename_concept", &rename(name, "capabilities/top-bar"));
    agent.gets("rename_concept", &rename("capabilities/sound", name));
    shop.write("heat", "src/menu-bar/panel.ts");
    shop.write("heat", "src/sound/play.ts");
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(code_in(&answer, "outside_scope"), ["src/sound/play.ts"]);
    // Named again by the same ticket, it is the one that has the name now.
    let widen = json!({ "may_change": [name], "why": "the sound too" });
    let answer = agent.gets("update_ticket", &json!({ "ticket": "T-1", "widen": widen }));
    assert!(code_in(&answer, "outside_scope").is_empty(), "{answer}");
    let read = agent.gets("start_ticket", &json!({ "take": "T-1" }));
    assert_eq!(read["may_change"], json!(["capabilities/top-bar", name]));
}

#[test]
fn an_older_ticket_follows_a_rename_and_a_merge_of_today_and_a_preview_writes_nothing() {
    let shop = Shop::new();
    with_uids(&shop);
    older_ticket(&shop, &["capabilities/menu-bar"]);
    let before = shop.ticket(1);
    let mut agent = shop.agent_in("heat");
    let preview = json!({ "oldSlug": "capabilities/menu-bar", "newSlug": "capabilities/top-bar" });
    agent.gets("rename_concept", &preview);
    let preview = json!({ "fromSlug": "capabilities/menu-bar", "intoSlug": "capabilities/sound" });
    agent.gets("merge_concepts", &preview);
    let take = json!({ "take": "T-1" });
    agent.gets("start_ticket", &take);
    assert_eq!(shop.ticket(1), before, "nothing was asked to be written");

    merged(&mut agent, "capabilities/menu-bar", "capabilities/sound");
    let read = agent.gets("start_ticket", &take);
    assert_eq!(read["may_change"], json!(["capabilities/sound"]));
    assert_eq!(read["concepts_not_known"], json!([]));
    let line = format!("concept_uids:\n  - capabilities/menu-bar {MENU_BAR}\n");
    assert_eq!(shop.ticket(1).replace(&line, ""), before);
}

#[test]
fn a_ticket_from_before_gets_no_uid_from_the_next_word_of_its_agent() {
    let shop = Shop::new();
    with_uids(&shop);
    older_ticket(&shop, &["capabilities/sound"]);
    let mut agent = shop.agent_in("heat");
    let name = "capabilities/menu-bar";
    let widen = json!({ "may_change": [name], "why": "it is there" });
    agent.gets(
        "update_ticket",
        &json!({ "ticket": "T-1", "widen": widen, "found": ["a cause"] }),
    );
    let text = shop.ticket(1);
    assert!(
        !text.contains(SOUND),
        "who had the name then is not known: {text}"
    );
    assert!(
        text.contains(&format!("  - {name} {MENU_BAR} 20")),
        "{text}"
    );
}

#[test]
fn a_slug_named_again_without_a_uid_is_the_concept_that_has_it_now() {
    let shop = Shop::new();
    with_uids(&shop);
    let mut agent = shop.agent_in("heat");
    let name = "capabilities/menu-bar";
    agent.gets("start_ticket", &with(heat(), "may_change", json!([name])));
    agent.gets("rename_concept", &rename(name, "capabilities/top-bar"));
    agent.gets("rename_concept", &rename("capabilities/sound", name));
    // No uid can be told of the note while the agent names it.
    let note = shop.at("heat").join(format!("{name}.md"));
    let text = std::fs::read_to_string(&note).expect("the note");
    std::fs::write(&note, text.replace(SOUND, "sound-1")).expect("the note");
    let widen = json!({ "may_change": [name], "why": "the sound too" });
    agent.gets("update_ticket", &json!({ "ticket": "T-1", "widen": widen }));
    std::fs::write(&note, text).expect("the note");
    let read = agent.gets("start_ticket", &json!({ "take": "T-1" }));
    assert_eq!(read["may_change"], json!(["capabilities/top-bar", name]));
}

#[test]
fn the_same_widening_after_the_name_went_to_another_concept_means_that_one() {
    let shop = Shop::new();
    with_uids(&shop);
    let mut agent = shop.agent_in("heat");
    agent.gets(
        "start_ticket",
        &with(heat(), "may_change", json!(["src/heat/"])),
    );
    let name = "capabilities/menu-bar";
    let widen = json!({ "may_change": [name], "why": "it is there" });
    let widen = json!({ "ticket": "T-1", "widen": widen });
    agent.gets("update_ticket", &widen);
    // A widening is told from another by its second.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    agent.gets("rename_concept", &rename(name, "capabilities/top-bar"));
    agent.gets("rename_concept", &rename("capabilities/sound", name));
    agent.gets("update_ticket", &widen);
    let read = agent.gets("start_ticket", &json!({ "take": "T-1" }));
    let places = json!(["src/heat/", "capabilities/top-bar", name]);
    assert_eq!(read["may_change"], places);
}

#[test]
fn a_concept_that_is_gone_is_not_the_one_that_has_its_name_now() {
    let shop = Shop::new();
    with_uids(&shop);
    let mut agent = shop.agent_in("heat");
    let name = "capabilities/menu-bar";
    agent.gets("start_ticket", &with(heat(), "may_change", json!([name])));
    std::fs::remove_file(shop.at("heat").join(format!("{name}.md"))).expect("gone");
    agent.gets("rename_concept", &rename("capabilities/sound", name));
    shop.write("heat", "src/sound/play.ts");
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["concepts_not_known"], json!([name]));
    assert_eq!(code_in(&answer, "outside_scope"), ["src/sound/play.ts"]);
    let vault = shop.at("heat");
    let vault = [("OATLAS_VAULT", vault.to_str().expect("text"))];
    let mut other = Agent::start(&shop.at("menu-bar"), &vault);
    let told = other.gets("start_ticket", &with(heat(), "may_change", json!([name])));
    assert_eq!(told["may_change_the_same"], json!([]));
}

/// A ticket a person had written for a line of Relations, which names no other place.
fn ticket_for_a_line(shop: &Shop, from: &str, to: &str, uids: &[(&str, &str)]) {
    std::fs::create_dir_all(shop.tickets()).expect("the folder");
    let uids = uids.iter();
    let uids: String = uids
        .map(|(slug, uid)| format!("  - {slug} {uid} mends\n"))
        .collect();
    let text = format!(
        "---\nformat: ontology-atlas-ticket/v1\nnumber: 1\nid: a1\nwritten_by: person\nbegan: 2026-12-28T09:12:44Z\nasked_is: their_words\nconcept_uids:\n{uids}mends:\n  - {from}\n  - {to}\n---\n\n# Bars\n\n## Asked\n\nsettle it\n"
    );
    std::fs::write(shop.tickets().join("T-1.md"), text).expect("planted");
}

#[test]
fn the_two_places_to_settle_have_the_names_of_now_where_no_scope_names_a_concept() {
    let shop = Shop::new();
    with_uids(&shop);
    let bar = "capabilities/menu-bar";
    let mut agent = shop.agent_in("heat");
    agent.gets("rename_concept", &rename(bar, "capabilities/top-bar"));
    let take = json!({ "take": "T-1" });
    ticket_for_a_line(&shop, bar, "src/x/", &[(bar, MENU_BAR)]);
    let read = agent.gets("start_ticket", &take);
    assert_eq!(
        read["settles"],
        json!({ "scope": "capabilities/top-bar", "also_changed": "src/x/" })
    );
    ticket_for_a_line(&shop, "src/x/", bar, &[(bar, MENU_BAR)]);
    let read = agent.gets("start_ticket", &take);
    assert_eq!(
        read["settles"],
        json!({ "scope": "src/x/", "also_changed": "capabilities/top-bar" })
    );
    assert_eq!(read["concepts_not_known"], json!([]));
}

#[test]
fn a_place_to_settle_that_is_gone_is_not_the_concept_that_has_its_name_now() {
    let shop = Shop::new();
    with_uids(&shop);
    let bar = "capabilities/menu-bar";
    let mut agent = shop.agent_in("heat");
    std::fs::remove_file(shop.at("heat").join(format!("{bar}.md"))).expect("gone");
    agent.gets("rename_concept", &rename("capabilities/sound", bar));
    ticket_for_a_line(&shop, bar, "src/x/", &[(bar, MENU_BAR)]);
    let plan = json!({ "take": "T-1", "may_change": ["src/"], "done_when": ["it says so"] });
    for arguments in [json!({ "take": "T-1" }), plan] {
        let told = agent.gets("start_ticket", &arguments);
        assert_eq!(
            told["settles"],
            json!({ "scope": null, "also_changed": "src/x/" }),
            "the sound has the name of the bar now"
        );
        assert_eq!(told["concepts_not_known"], json!([bar]));
    }
}

#[test]
fn a_ticket_without_a_uid_whose_concept_was_renamed_by_hand_stays_as_it_was() {
    let shop = Shop::new();
    with_a_map(&shop, "heat");
    let mut agent = shop.agent_in("heat");
    let name = "capabilities/menu-bar";
    agent.gets("start_ticket", &with(heat(), "may_change", json!([name])));
    assert!(
        !shop.ticket(1).contains("concept_uids"),
        "the note has none"
    );
    agent.gets("rename_concept", &rename(name, "capabilities/top-bar"));
    let answer = agent.gets("update_ticket", &found("T-1"));
    assert_eq!(answer["concepts_not_known"], json!([name]));
}

#[cfg(unix)]
#[test]
fn a_rename_stands_where_an_older_ticket_cannot_be_written_and_says_so() {
    use std::os::unix::fs::PermissionsExt as _;
    let may = |mode| std::fs::Permissions::from_mode(mode);
    let shop = Shop::new();
    with_uids(&shop);
    older_ticket(&shop, &["capabilities/menu-bar"]);
    let mut agent = shop.agent_in("heat");
    std::fs::set_permissions(shop.tickets(), may(0o500)).expect("closed");
    let new = "capabilities/top-bar";
    let renamed = agent.gets("rename_concept", &rename("capabilities/menu-bar", new));
    std::fs::set_permissions(shop.tickets(), may(0o700)).expect("open");
    assert_eq!(renamed["moved"], true);
    let warnings = renamed["warnings"].to_string();
    let says = "older tickets that name \\\"capabilities/menu-bar\\\" may not follow it: ";
    assert!(warnings.contains(says), "{warnings}");
    assert!(shop.at("heat").join(format!("{new}.md")).exists());
}

#[test]
fn a_rename_leaves_an_older_ticket_as_it_is_where_it_may_mean_another_concept() {
    let shop = Shop::new();
    with_uids(&shop);
    let like = [
        "capabilities/menu-bar-2",
        "capabilities/menu",
        "elements/menu-bar",
        "sound",
    ];
    older_ticket(&shop, &like);
    let before = shop.ticket(1);
    let mut agent = shop.agent_in("heat");
    agent.gets(
        "rename_concept",
        &rename("capabilities/menu-bar", "capabilities/top-bar"),
    );
    assert_eq!(
        shop.ticket(1),
        before,
        "names like the one that was renamed"
    );

    let shop = Shop::new();
    with_uids(&shop);
    older_ticket(&shop, &["capabilities/menu-bar"]);
    let before = shop.ticket(1);
    let note = shop.at("heat").join("capabilities/menu-bar.md");
    std::fs::copy(&note, note.with_file_name("menu-bar-copy.md")).expect("a copy");
    let mut agent = shop.agent_in("heat");
    agent.gets(
        "rename_concept",
        &rename("capabilities/menu-bar", "capabilities/top-bar"),
    );
    assert_eq!(shop.ticket(1), before, "the copy has the same uid");
}

#[test]
fn a_rename_answers_before_many_tickets_are_told_and_they_follow_all_the_same() {
    let shop = Shop::new();
    with_uids(&shop);
    older_ticket(&shop, &["capabilities/menu-bar"]);
    let text = shop.ticket(1);
    for number in 2..=100 {
        let other = text.replacen("number: 1\n", &format!("number: {number}\n"), 1);
        std::fs::write(shop.tickets().join(format!("T-{number}.md")), other).expect("a ticket");
    }
    let mut agent = shop.agent_in("heat");
    let held = confined_files::lock_in_turn(&shop.tickets().join(".lock"), WAIT).expect("held");
    let renamed = agent.gets(
        "rename_concept",
        &rename("capabilities/menu-bar", "capabilities/top-bar"),
    );
    assert!(!shop.ticket(1).contains("concept_uids"), "it did not wait");
    drop(held);
    let warnings = renamed["warnings"].to_string();
    assert!(warnings.contains("are still being told"), "{warnings}");
    let ends = std::time::Instant::now() + std::time::Duration::from_secs(20);
    while (1..=100).any(|number| !shop.ticket(number).contains(MENU_BAR)) {
        assert!(std::time::Instant::now() < ends, "one was not told");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}
