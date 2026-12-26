use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Failure};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};

use crate::acp::operations::register;
use crate::acp::session::AcpSessions;
#[cfg(unix)]
use crate::acp::session::fix_scope::fixture::FixFixture;
use crate::acp::session::hosted_agents::{
    AgentsOfTheApp, AskedInTalk, AsksOfTalks, HostedAgents, PlaceOfTalk,
};
use crate::acp::test_support::MINT;
use crate::test_folder::TestFolder;
use granted_vault::{EnforcedScope, initialize_undo_store};
use workarounds::fix_worktree::FixStarts;

const ASKED: &str = "agent_request_verdict";
const IN_THE_VAULT: &str = "in-the-vault";
#[cfg(unix)]
const IN_THE_FIX: &str = "in-the-fix";

#[derive(Default)]
struct Running {
    sessions: AcpSessions,
    starts: FixStarts,
}

impl AgentsOfTheApp for Running {
    fn sessions(&self) -> &AcpSessions {
        &self.sessions
    }

    fn starts(&self) -> &FixStarts {
        &self.starts
    }

    fn end_orphans(&self) {}
}

/// The catalogue over a pool whose threads hold the grant of one vault.
struct Page {
    catalogue: Catalogue,
    pool: Runtime,
}

impl Page {
    fn granting_to(register: impl FnOnce(&mut CatalogueBuilder), vault: &Path) -> Self {
        let vault = vault.to_path_buf();
        let mut catalogue = CatalogueBuilder::default();
        register(&mut catalogue);
        Self {
            catalogue: catalogue.build().expect("no name twice"),
            pool: Builder::new_multi_thread()
                .enable_time()
                .on_thread_start(move || {
                    std::mem::forget(EnforcedScope::granting(std::slice::from_ref(&vault)));
                })
                .build()
                .expect("a pool"),
        }
    }

    fn reply_to(&self, fetch: &str, input: &Value) -> Result<Value, Failure> {
        let asked = self.catalogue.dispatch(&MINT.caller(), fetch, input)?;
        let Dispatched::Pending(fetch) = asked else {
            panic!("the vault is read on the thread that asks");
        };
        let answer = self.pool.block_on(fetch.run())?;
        Ok(serde_json::from_str(&answer.into_string()).expect("JSON"))
    }
}

fn vault(label: &str) -> TestFolder {
    initialize_undo_store(
        std::env::temp_dir().join(format!("atlas-agent-write-undo-{}", std::process::id())),
    );
    TestFolder::canonical(&format!("agent-write-{label}"))
}

/// The app with one conversation in `vault`, which the person opened.
fn page(vault: &Path) -> Page {
    let app = Running::default();
    app.sessions.run_in(IN_THE_VAULT, vault, None);
    page_of(app, vault)
}

fn page_of(app: Running, opened: &Path) -> Page {
    let agents = HostedAgents::through(app, Arc::new(Waiting::default()));
    Page::granting_to(|catalogue| register(catalogue, &agents), opened)
}

/// The request to change `file` of `vault` by the agent's own tool, with `changed` laid over it.
fn edit(vault: &Path, file: &str, changed: &Value) -> Value {
    let mut request = json!({
        "sessionId": IN_THE_VAULT,
        "tool": "Edit",
        "nameIs": "stated",
        "toolKind": "edit",
        "review": "permission",
        "listed": [],
        "arguments": json!({ "file_path": vault.join(file) }).to_string(),
        "atlasServer": "atlas-vault",
    });
    let mut asked = json!({
        "vaultPath": vault,
        "organizationFits": null,
        "removals": { "kind": "counted", "soFar": 0 },
    });
    for (field, value) in changed.as_object().unwrap() {
        let of_all = asked.as_object_mut().unwrap();
        let place = if of_all.contains_key(field) {
            of_all
        } else {
            request.as_object_mut().unwrap()
        };
        place.insert(field.clone(), value.clone());
    }
    asked["request"] = json!({ "kind": "in-session", "request": request });
    asked
}

fn removal(vault: &Path, removals: &Value) -> Value {
    let named = json!({
        "tool": "mcp__atlas-vault__delete_concept",
        "toolKind": "other",
        "review": "ontology-write",
        "arguments": r#"{"slug":"capabilities/old","confirm":true}"#,
        "removals": removals,
    });
    edit(vault, "a.md", &named)
}

fn answer(vault: &Path, asked: &Value) -> Value {
    page(vault).reply_to(ASKED, asked).unwrap()
}

#[test]
fn a_read_is_placed_by_the_session_and_goes_only_inside_its_folder() {
    let vault = vault("read");
    let reads = json!({ "tool": "Read", "toolKind": "read" });
    let inside = edit(&vault, "a.md", &reads);
    let goes = json!({ "kind": "reads", "place": "open-folder" });
    assert_eq!(answer(&vault, &inside), goes);
    assert_eq!(
        answer(&vault, &edit(&vault, "../a.md", &reads)),
        json!({ "kind": "asks" })
    );
    let mut of_no_session = inside;
    of_no_session["request"]["request"]["sessionId"] = json!("made-up");
    assert_eq!(answer(&vault, &of_no_session), json!({ "kind": "asks" }));
}

#[test]
fn a_command_goes_when_it_only_reads_the_folder() {
    let vault = vault("command");
    let run = |command: &str| {
        let arguments = json!({ "command": command }).to_string();
        let shell = json!({ "tool": "Bash", "toolKind": "execute", "arguments": arguments });
        answer(&vault, &edit(&vault, "a.md", &shell))
    };
    assert_eq!(run("rm a.md"), json!({ "kind": "asks" }));
    if cfg!(unix) {
        assert_eq!(
            run("ls"),
            json!({ "kind": "reads", "place": "code-folder" })
        );
    }
}

#[cfg(unix)]
#[test]
fn an_edit_in_a_fix_goes_though_nobody_opened_its_folder() {
    let fix = FixFixture::new();
    let vault = vault("fix");
    let app = Running::default();
    app.sessions
        .run_in(IN_THE_FIX, &fix.worktree, Some(fix.session()));
    let app = Running {
        starts: fix.starts,
        ..app
    };
    let page = page_of(app, &vault);
    let of_the_fix = json!({ "sessionId": IN_THE_FIX });
    let ask = |folder: &Path| {
        page.reply_to(ASKED, &edit(folder, "app.ts", &of_the_fix))
            .ok()
    };
    assert_eq!(
        ask(&fix.worktree),
        Some(json!({ "kind": "edits-fix", "target": "app.ts" }))
    );
    assert_eq!(
        ask(&fix.checkout),
        None,
        "the person's own copy is not opened"
    );
}

#[cfg(unix)]
#[test]
fn an_edit_of_a_note_applies_and_what_no_undo_copies_asks() {
    let vault = vault("edit");
    std::fs::write(vault.join("a.md"), "# A\n").unwrap();
    assert_eq!(
        answer(&vault, &edit(&vault, "a.md", &json!({}))),
        json!({ "kind": "applies", "target": "a.md", "removes": null })
    );
    for file in ["Makefile", ".git/a.md", "node_modules/a.md", "../a.md"] {
        assert_eq!(
            answer(&vault, &edit(&vault, file, &json!({}))),
            json!({ "kind": "asks" }),
            "{file}"
        );
    }
}

#[test]
fn the_sixth_removal_says_which_one_it_is() {
    let vault = vault("removal");
    let counted = |so_far: u32| json!({ "kind": "counted", "soFar": so_far });
    let kind = |removals| answer(&vault, &removal(&vault, &removals))["kind"].clone();
    assert_eq!(kind(counted(4)), "applies");
    assert_eq!(kind(json!({ "kind": "rest-allowed" })), "applies");
    assert_eq!(
        answer(&vault, &removal(&vault, &counted(5))),
        json!({
            "kind": "asks-over-budget",
            "target": "delete_concept",
            "removes": "capabilities/old",
        })
    );
}

#[test]
fn arguments_that_are_no_object_ask() {
    let vault = vault("arguments");
    for arguments in ["", "[]", "null", "{\"slug\":"] {
        let mut asked = removal(&vault, &json!({ "kind": "counted", "soFar": 0 }));
        asked["request"]["request"]["arguments"] = json!(arguments);
        assert_eq!(
            answer(&vault, &asked),
            json!({ "kind": "asks" }),
            "{arguments}"
        );
    }
}

#[test]
fn a_field_that_is_missing_or_unknown_is_refused() {
    let vault = vault("shape");
    let page = page(&vault);
    let whole = edit(&vault, "a.md", &json!({}));
    for field in [
        "sessionId",
        "nameIs",
        "review",
        "listed",
        "arguments",
        "removals",
    ] {
        let mut asked = whole.clone();
        let whole = asked.as_object_mut().unwrap();
        if whole.remove(field).is_none() {
            let request = whole["request"]["request"].as_object_mut();
            request.unwrap().remove(field);
        }
        assert!(page.reply_to(ASKED, &asked).is_err(), "without {field}");
        let unknown = edit(&vault, "a.md", &json!({ field: "future" }));
        if !["arguments", "sessionId"].contains(&field) {
            assert!(page.reply_to(ASKED, &unknown).is_err(), "unknown {field}");
        }
    }
}

#[test]
fn a_write_judged_by_another_folder_than_the_sessions_asks() {
    let outer = vault("outer");
    let vault = outer.join("atlas");
    std::fs::create_dir(&vault).unwrap();
    std::fs::write(vault.join("a.md"), "# A\n").unwrap();
    let app = Running::default();
    app.sessions.run_in(IN_THE_VAULT, &vault, None);
    let page = page_of(app, &outer);
    let edited = edit(&outer, "atlas/a.md", &json!({}));
    let removed = removal(&outer, &json!({ "kind": "rest-allowed" }));
    for asked in [edited, removed] {
        assert_eq!(
            page.reply_to(ASKED, &asked).unwrap(),
            json!({ "kind": "asks" })
        );
    }
}

#[test]
fn a_folder_no_longer_listed_gets_no_verdict() {
    let vault = vault("off-the-list");
    let another = self::vault("still-listed");
    let app = Running::default();
    app.sessions.run_in(IN_THE_VAULT, &vault, None);
    let page = page_of(app, &another);
    let refused = page
        .reply_to(ASKED, &edit(&vault, "a.md", &json!({})))
        .expect_err("a folder nobody lists");
    let told = serde_json::to_value(refused.told()).unwrap();
    assert_eq!(told["code"], "vault-root-not-granted");
}

/// The questions of one panel's agent, by their ids.
#[derive(Default)]
struct Waiting {
    place: Option<Arc<PlaceOfTalk>>,
    asks: BTreeMap<&'static str, (String, Option<Value>)>,
}

const ATLAS: &str = "atlas-vault-0f3a";

impl AsksOfTalks for Waiting {
    fn asked(&self, terminal: &str, ask: &str) -> Option<AskedInTalk> {
        let (tool, arguments) = self.asks.get(ask).filter(|_| terminal == "one")?;
        Some(AskedInTalk {
            place: Arc::clone(self.place.as_ref()?),
            atlas_server: Some(ATLAS.to_owned()),
            tool: tool.clone(),
            arguments: arguments
                .as_ref()
                .map(|all| all.as_object().unwrap().clone()),
        })
    }
}

#[cfg(unix)]
fn verdicts_in_talk(
    opened: &Path,
    app: Running,
    place: PlaceOfTalk,
    asks: impl IntoIterator<Item = (&'static str, String, Option<Value>)>,
) -> impl Fn(&str, &str) -> Value {
    let asks = asks.into_iter();
    let talks = Waiting {
        place: Some(Arc::new(place)),
        asks: asks
            .map(|(ask, tool, given)| (ask, (tool, given)))
            .collect(),
    };
    let agents = HostedAgents::through(app, Arc::new(talks));
    let page = Page::granting_to(|catalogue| register(catalogue, &agents), opened);
    let opened = opened.to_path_buf();
    move |terminal, ask| {
        let asked = json!({
            "vaultPath": opened,
            "request": { "kind": "in-talk", "terminal": terminal, "ask": ask },
            "organizationFits": null,
            "removals": { "kind": "counted", "soFar": 0 },
        });
        page.reply_to(ASKED, &asked).unwrap()["kind"].clone()
    }
}

#[cfg(unix)]
#[test]
fn a_question_in_a_terminal_is_judged_by_where_its_agent_was_started() {
    let vault = vault("talk");
    std::fs::write(vault.join("a.md"), "# A\n").unwrap();
    let edit = |file: &str| Some(json!({ "file_path": vault.join(file), "old_string": "A" }));
    let adds = |server: &str| format!("mcp__{server}__delete_concept");
    let slug = || Some(json!({ "slug": "capabilities/old", "confirm": true }));
    let verdict = verdicts_in_talk(
        &vault,
        Running::default(),
        PlaceOfTalk::vault(vault.to_path_buf()),
        [
            ("note", "Edit".into(), edit("a.md")),
            ("outside", "Edit".into(), edit("../a.md")),
            ("cut", "Edit".into(), None),
            (
                "command",
                "Bash".into(),
                Some(json!({ "command": "rm a.md" })),
            ),
            ("ours", adds(ATLAS), slug()),
            ("of a file", adds("atlas-vault"), slug()),
        ],
    );
    assert_eq!(verdict("one", "note"), "applies");
    assert_eq!(verdict("one", "ours"), "applies");
    for asks in ["outside", "cut", "command", "of a file", "unknown"] {
        assert_eq!(verdict("one", asks), "asks", "{asks}");
    }
    assert_eq!(verdict("another", "note"), "asks");
}

#[cfg(unix)]
#[test]
fn a_question_of_a_fix_in_a_terminal_goes_in_its_own_worktree_alone() {
    let fix = FixFixture::new();
    let vault = vault("talk-of-a-fix");
    let edit = |file: std::path::PathBuf| Some(json!({ "file_path": file }));
    let place = PlaceOfTalk {
        folder: fix.worktree.clone(),
        fix: Some(fix.session()),
    };
    let inside = edit(fix.worktree.join("app.ts"));
    let own_copy = edit(fix.checkout.join("app.ts"));
    let app = Running {
        starts: fix.starts,
        ..Running::default()
    };
    let verdict = verdicts_in_talk(
        &vault,
        app,
        place,
        [
            ("inside", "Edit".into(), inside),
            ("own copy", "Edit".into(), own_copy),
        ],
    );
    assert_eq!(verdict("one", "inside"), "edits-fix");
    assert_eq!(verdict("one", "own copy"), "asks");
}
