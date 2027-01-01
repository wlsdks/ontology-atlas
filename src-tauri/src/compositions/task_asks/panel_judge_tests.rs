#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::io::{BufRead, BufReader, Write as _};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;

use serde_json::{Value, json};
use turn_engine::{TalkStanding, TalkView};

use crate::compositions::task_asks::panel_run::OfTheApp;
use crate::compositions::task_asks::tests::panel::{PanelDesk, nothing_of_the_app};
use crate::compositions::task_asks::tests::{act, one, until};
use crate::turn_keeper::LeftRunning;
use crate::workarounds::CommandsHere;
use crate::workarounds::fix_folders::PlaceOfFix;

const ROLE: &str = "organization/roles/lead.md";
const DOCUMENT: &str = "---\ntype: role\ntitle: Lead\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n\nShe decides.\n";

/// One conversation about the map, with the code beside it connected.
struct Talk {
    desk: PanelDesk,
    asked: Value,
    told: Value,
}

impl Talk {
    fn opened(change: impl FnOnce(&mut Value)) -> Self {
        Self::on(PanelDesk::new(), change)
    }

    fn on(desk: PanelDesk, change: impl FnOnce(&mut Value)) -> Self {
        let role = desk.vault().join(ROLE);
        fs::create_dir_all(role.parent().unwrap()).unwrap();
        fs::write(role, DOCUMENT).unwrap();
        let mut asked = desk.new_talk();
        let code = desk.vault().with_file_name("other");
        asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": code });
        change(&mut asked);
        let told = desk.opens(&asked).unwrap();
        desk.waits("an answer", &told["terminal"], |view| {
            view.stands == TalkStanding::Answered
        });
        Self { desk, asked, told }
    }

    fn of_atlas(&self, tool: &str, input: &Value) -> Value {
        let server = self.told["atlasServer"].as_str().unwrap();
        let mut call = calls(&format!("mcp__{server}__{tool}"), input);
        call["mcp_server"] = json!({ "name": server, "source": "dynamic" });
        call
    }

    /// `None` where Atlas says nothing of it.
    fn judged(&self, call: Value) -> Option<&'static str> {
        let answer = self.desk.answered(0, call)?;
        let decided = &answer["hookSpecificOutput"]["permissionDecision"];
        let words = ["allow", "ask", "deny"];
        words.into_iter().find(|word| decided == word)
    }

    fn edit(&self, old: &str, new: &str) -> Value {
        let file = self.desk.vault().join(ROLE);
        let input = json!({ "file_path": file, "old_string": old, "new_string": new });
        calls("Edit", &input)
    }

    /// The files an undo of the conversation puts back.
    fn changed(&self) -> Vec<String> {
        let vault = self.desk.vault();
        let (store, _) = crate::vault::store_of(vault.to_str().unwrap()).unwrap();
        let changes = store.changes(self.asked["id"].as_str().unwrap()).unwrap();
        let files = changes.groups.into_iter().flat_map(|group| group.files);
        files.map(|file| file.path).collect()
    }

    fn view(&self) -> Value {
        self.desk.view(&self.told["terminal"], |view| {
            serde_json::to_value(view).unwrap()
        })
    }
}

fn calls(tool: &str, input: &Value) -> Value {
    json!({
        "hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": input,
        "tool_use_id": uuid::Uuid::new_v4().to_string(), "permission_mode": "default",
    })
}

#[test]
fn the_tools_of_the_map_go_unasked_only_for_the_folders_the_person_opened() {
    let talk = Talk::opened(|_| {});
    let (vault, code) = (talk.desk.vault(), talk.desk.vault().with_file_name("other"));
    let connects = |code: PathBuf| {
        let input = json!({ "projectSlug": "a", "rootPath": code, "confirm": true });
        talk.judged(talk.of_atlas("connect_project_source", &input))
    };
    let adds = talk.of_atlas("add_concept", &json!({ "slug": "domains/a" }));
    assert_eq!(talk.judged(adds.clone()), Some("allow"));
    assert_eq!(connects(code), Some("allow"));
    assert_eq!(connects(vault.with_file_name("home")), Some("ask"));
    let deletes = talk.of_atlas("delete_concept", &json!({ "slug": "domains/a" }));
    assert_eq!(talk.judged(deletes), Some("ask"));
    let mut planted = adds;
    planted["mcp_server"]["source"] = json!("project");
    assert_eq!(talk.judged(planted), Some("deny"));
    let other = calls("Bash", &json!({ "command": "cargo test" }));
    assert_eq!(talk.judged(other), None, "it is left to Claude Code");
}

#[test]
fn the_server_the_person_registered_asks_before_it_takes_a_concept_away_in_every_mode() {
    let talk = Talk::opened(|_| {});
    let judged = |tool: &str, mode: &str| {
        let mut call = calls(tool, &json!({ "slug": "domains/a" }));
        call["mcp_server"] = json!({ "name": "ontology-atlas", "source": "user" });
        call["permission_mode"] = json!(mode);
        talk.judged(call)
    };
    for mode in ["default", "acceptEdits", "auto", "bypassPermissions"] {
        for tool in ["delete_concept", "merge_concepts"] {
            let tool = format!("mcp__ontology-atlas__{tool}");
            assert_eq!(judged(&tool, mode), Some("ask"), "{tool} {mode}");
        }
        for tool in [
            "mcp__ontology-atlas__add_concept",
            "mcp__other__delete_concept",
        ] {
            assert_eq!(judged(tool, mode), None, "{tool} is left to Claude Code");
        }
    }
}

#[test]
fn what_the_person_wrote_is_held_back_in_every_mode_and_the_rest_is_told_after_it() {
    let talk = Talk::opened(|_| {});
    let mut changes = talk.edit("She decides.", "He decides.");
    for mode in ["default", "acceptEdits", "auto", "bypassPermissions"] {
        changes["permission_mode"] = json!(mode);
        changes["tool_use_id"] = json!(mode);
        assert_eq!(talk.judged(changes.clone()), Some("deny"), "{mode}");
    }
    // Said to the agent as well, so that it does not try another way.
    let view = talk.view().to_string();
    assert!(
        view.contains(r#""words":"reading""#) && view.contains(ROLE),
        "{view}"
    );

    let odd = talk.edit(
        "claims: []",
        "claims:\n  - says: nothing_known\n    value: 1",
    );
    assert_eq!(talk.judged(odd), None, "it is written, and can be undone");
    until("the note", || {
        talk.view().to_string().contains(r#""notes":[{"#)
    });
    let nobody_can_tell = talk.edit("not there", "x");
    assert_eq!(talk.judged(nobody_can_tell), Some("ask"));
}

/// A taught job and what may be mistaken for one, in a repository.
fn with_jobs(vault: &Path) {
    for folder in [
        "organization/rules",
        "organization/roles",
        "src/organization/rules",
        "notes",
        ".git",
    ] {
        fs::create_dir_all(vault.join(folder)).unwrap();
    }
    fs::write(vault.join(ROLE), DOCUMENT).unwrap();
    fs::write(vault.join("organization/rules/quotes.md"), "x").unwrap();
    let new = vault.join("organization/rules/new.md");
    std::os::unix::fs::symlink(new, vault.join("notes/dangling.md")).unwrap();
}

#[test]
fn a_taught_job_is_never_asked_about_and_what_stands_beside_it_is_written_as_before() {
    let talk = Talk::opened(|_| {});
    let vault = talk.desk.vault();
    with_jobs(&vault);
    for file in [
        "organization/rules/quotes.md",
        "organization/rules/new.md",
        "gone/../organization/rules/quotes.md",
        "notes/dangling.md",
    ] {
        let input = json!({ "file_path": format!("{}/{file}", vault.display()), "content": "y" });
        assert_eq!(talk.judged(calls("Write", &input)), Some("deny"), "{file}");
    }
    let job = vault.join("organization/rules/quotes.md");
    let edit = json!({ "file_path": job, "old_string": "x", "new_string": "y" });
    assert_eq!(talk.judged(calls("Edit", &edit)), Some("deny"));
    for command in [
        "rm organization/rules/quotes.md",
        "cd organization && mv 'rules/quotes.md' /tmp",
        "cd organization && cd rules && rm quotes.md",
        "echo y > organization/rules/quotes.md",
        "echo y >> \"organization/rules/quotes.md\"",
        "echo y > 'organization'/rules/quotes.md",
        "echo y > notes/dangling.md",
        "sed -i '' s/x/y/ Organization/Rules/quotes.md",
        "gsed -i s/x/y/ organization/rules/quotes.md",
        "rm -rf organization",
        "rm -rf *",
        "rm -rf ./*",
        "rm organization/*/quotes.md",
        "mv organization org2",
        "cp /tmp/a organization/rules/quotes.md",
        "cp /tmp/a organization/rules/quotes.md 2>/dev/null",
        "cp -t organization/rules /tmp/a",
        "cp -R /tmp/rules organization/",
        "find organization/rules -name '*.md' -delete",
        "find . -type f -delete",
        "git checkout HEAD~1 -- organization/rules/quotes.md",
        "git restore organization/rules/quotes.md",
        "git restore .",
        "git reset --hard HEAD~1",
        "git clean -fdx",
        "git stash -u",
        "bash -lc 'rm organization/rules/quotes.md'",
    ] {
        assert_eq!(talk.judged(runs(command)), Some("deny"), "{command}");
    }
    for command in [
        "cat organization/rules/quotes.md 2>/dev/null",
        "cat organization/rules/quotes.md && rm /tmp/s",
        "cat organization/rules/quotes.md | tee /tmp/c",
        "sed -n 1,20p organization/rules/quotes.md | grep -i price",
        "ls organization/rules && touch notes/a.md",
        "cp organization/rules/quotes.md /tmp/a",
        "mv a.md organization/",
        "rm a.md && ls organization",
        "rm *.md",
        "rm src/organization/rules/old.ts",
        "echo x > src/organization/rules/old.ts",
        "rm /tmp/other/organization/rules/x.md",
        "find . -name '*.tmp' -delete",
        "git checkout main",
        "git commit -m 'note organization/rules' && rm /tmp/a",
        "cat > deliverables/q.md <<'EOF'\n> organization/rules/quotes.md says 3%\nEOF",
        // Nobody can tell, so the agent's own settings hold.
        "rm $f",
    ] {
        assert_eq!(talk.judged(runs(command)), None, "{command}");
    }
    assert!(talk.view().to_string().contains(r#""words":"job""#));
    let role = json!({ "file_path": vault.join("organization/roles/new.md"), "content": DOCUMENT.replace("She decides.\n", "") });
    assert_eq!(talk.judged(calls("Write", &role)), None);
}

#[test]
fn a_limit_of_the_talk_holds_from_the_next_call_on_and_goes_again() {
    let talk = Talk::opened(|_| {});
    let holds = |limit: &str| {
        let input = json!({ "terminal": talk.told["terminal"], "limitOfTalk": limit, "keepsAsking": false });
        assert_eq!(
            one(&act(&talk.desk.acts(), "talk_hold", &input).unwrap()),
            "done"
        );
    };
    let writes = || {
        let file = talk.desk.vault().join("a.md");
        talk.judged(calls(
            "Write",
            &json!({ "file_path": file, "content": "a" }),
        ))
    };
    let runs = |mode: &str| {
        let mut call = calls("Bash", &json!({ "command": "touch a" }));
        call["permission_mode"] = json!(mode);
        talk.judged(call)
    };
    assert_eq!(writes(), None);
    holds("reads-only");
    assert_eq!(writes(), Some("deny"));
    let adds = talk.of_atlas("add_concept", &json!({ "slug": "domains/a" }));
    assert_eq!(talk.judged(adds), Some("deny"));
    assert_eq!(runs("auto"), Some("ask"));
    assert_eq!(runs("bypassPermissions"), Some("deny"));
    holds("asks-each-write");
    assert_eq!(writes(), Some("ask"));
    assert_eq!(runs("auto"), None);
    holds("follows");
    assert_eq!(writes(), None);
}

impl Talk {
    fn prompts(&self, text: &str) {
        let report = json!({ "hook_event_name": "UserPromptSubmit", "prompt": text });
        self.desk.answered(0, report);
    }

    fn ends(&self, call: &Value) {
        let mut ended = call.clone();
        ended["hook_event_name"] = json!("PostToolUse");
        self.desk.answered(0, ended);
    }

    /// The turn is over, and what it changed is on the disk of the store.
    fn stops(&self) {
        let stop = json!({ "hook_event_name": "Stop", "background_tasks": [] });
        self.desk.answered(0, stop);
        let vault = self.desk.vault().to_str().unwrap().to_owned();
        let mut next = crate::turn_keeper::TurnKeeper::new(vault, "next".into(), |_| false);
        until("the turn is closed", || {
            next.begin(&[], LeftRunning::Nothing).is_ok()
        });
    }

    fn saves(&self, name: &str, text: &str) {
        fs::write(self.desk.vault().join(name), text).unwrap();
    }

    fn left_alone(&self) -> Vec<String> {
        let vault = self.desk.vault();
        let (store, _) = crate::vault::store_of(vault.to_str().unwrap()).unwrap();
        let changes = store.changes(self.asked["id"].as_str().unwrap()).unwrap();
        let others = changes.changed_by_others.into_iter();
        others.flat_map(|one| one.files).collect()
    }

    /// The files Atlas asks about, as it cannot tell who changed them.
    fn doubts(&self) -> Vec<String> {
        let doubts = self.cannot_tell();
        let doubts = doubts.as_array().unwrap().iter();
        let mut files: Vec<String> = doubts
            .map(|doubt| doubt["path"].as_str().unwrap().to_owned())
            .collect();
        files.sort();
        files
    }

    fn cannot_tell(&self) -> Value {
        let vault = self.desk.vault();
        let (store, _) = crate::vault::store_of(vault.to_str().unwrap()).unwrap();
        let changes = store.changes(self.asked["id"].as_str().unwrap()).unwrap();
        serde_json::to_value(changes.cannot_tell).unwrap()
    }

    /// With what the tool answers.
    fn ends_with(&self, call: &Value, response: Value) {
        let mut ended = call.clone();
        ended["hook_event_name"] = json!("PostToolUse");
        ended["tool_response"] = response;
        self.desk.answered(0, ended);
    }

    fn undoes(&self) {
        let (vault, id) = (self.desk.vault(), self.asked["id"].as_str().unwrap());
        let vault = vault.to_str().unwrap().to_owned();
        let undo = crate::agent_undo::agent_undo_undo(vault, id.to_owned(), None, vec![]);
        let undone = tauri::async_runtime::block_on(undo).unwrap();
        assert!(undone.refused.is_empty());
    }
}

fn runs(command: &str) -> Value {
    calls("Bash", &json!({ "command": command }))
}

#[test]
fn what_a_command_may_have_changed_is_asked_about_and_what_stood_before_it_is_left() {
    let talk = Talk::opened(|_| {});
    talk.prompts("write");
    talk.saves("before.md", "saved elsewhere");
    let command = runs("write");
    talk.judged(command.clone());
    talk.saves("during.md", "written, or saved while a rule made it wait");
    talk.ends(&command);
    talk.saves("later.md", "saved, or written by what it left running");
    talk.judged(runs("one that is stopped"));
    talk.saves("half.md", "written before it was stopped");
    let stopped = json!({ "hook_event_name": "Interrupt" });
    talk.desk.answered(0, stopped);
    talk.stops();
    assert!(talk.changed().is_empty());
    assert_eq!(talk.left_alone(), ["before.md"]);
    assert_eq!(talk.doubts(), ["during.md", "half.md", "later.md"]);
}

#[test]
fn an_edit_over_words_that_were_saved_while_it_waited_goes_back_to_those_words() {
    let talk = Talk::opened(|_| {});
    let note = talk.desk.vault().join("note.md");
    fs::write(&note, "one\ntwo\n").unwrap();
    talk.prompts("write");
    let person_s = "one\ntwo\nthe person's\n";
    let input = json!({ "file_path": note, "old_string": "two", "new_string": "three" });
    let call = calls("Edit", &input);
    talk.judged(call.clone());
    talk.saves("note.md", person_s);
    talk.saves("note.md", "one\nthree\nthe person's\n");
    talk.ends_with(&call, json!({ "originalFile": person_s }));
    talk.stops();
    assert_eq!(talk.changed(), ["note.md"]);
    assert_eq!(talk.left_alone(), ["note.md"]);
    talk.undoes();
    assert_eq!(fs::read_to_string(note).unwrap(), person_s);
}

#[test]
fn a_write_over_a_text_it_does_not_tell_whole_is_asked_about() {
    for (stood, response) in [
        (
            "one",
            json!({ "type": "update", "content": "two", "originalFile": null }),
        ),
        (
            "one\r\n",
            json!({ "type": "update", "content": "two", "originalFile": "other\n" }),
        ),
    ] {
        let talk = Talk::opened(|_| {});
        let note = talk.desk.vault().join("note.md");
        fs::write(&note, stood).unwrap();
        talk.prompts("write");
        let call = calls("Write", &json!({ "file_path": note, "content": "two" }));
        talk.judged(call.clone());
        talk.saves("note.md", "two");
        talk.ends_with(&call, response);
        talk.stops();
        assert!(talk.changed().is_empty(), "{stood:?}");
        assert_eq!(talk.doubts(), ["note.md"], "{stood:?}");
    }
}

/// The answer says the words with plain line ends, and the file it wrote whole no longer tells how they ended.
#[test]
fn words_under_a_whole_write_are_asked_about_where_nothing_says_how_their_lines_ended() {
    let whole = json!({ "type": "update", "content": "two\n", "originalFile": "one\nmine\n" });
    let of_a_notebook = json!({ "original_file": "one\nmine\n", "updated_file": "two\n" });
    for (saved, tool, file, told) in [
        ("one\r\nmine\r\n", "Write", "file_path", &whole),
        ("one\nmine\n", "Write", "file_path", &whole),
        (
            "one\nmine\n",
            "NotebookEdit",
            "notebook_path",
            &of_a_notebook,
        ),
    ] {
        let talk = Talk::opened(|_| {});
        let note = talk.desk.vault().join("note.md");
        fs::write(&note, "one\n").unwrap();
        talk.prompts("write");
        let call = calls(tool, &json!({ file: note, "content": "two\n" }));
        talk.judged(call.clone());
        talk.saves("note.md", saved);
        talk.saves("note.md", "two\n");
        talk.ends_with(&call, told.clone());
        talk.stops();
        assert!(talk.changed().is_empty(), "{tool} {saved:?}");
        assert_eq!(talk.doubts(), ["note.md"], "{tool} {saved:?}");
        let before = &talk.cannot_tell()[0]["before"]["text"];
        assert_eq!(before, "one\nmine\n", "{tool} {saved:?}");
    }
}

#[test]
fn a_text_that_a_tool_tells_with_its_own_line_ends_goes_back_with_those() {
    for saved in ["one\r\ntwo\r\n", "\u{feff}one\ntwo\n"] {
        let talk = Talk::opened(|_| {});
        let note = talk.desk.vault().join("note.md");
        fs::write(&note, "one\ntwo\n").unwrap();
        talk.prompts("write");
        let call = calls("Write", &json!({ "file_path": note, "content": "x\n" }));
        talk.judged(call.clone());
        talk.saves("note.md", saved);
        talk.saves("note.md", "x\n");
        let told = json!({ "type": "update", "content": "x\n", "originalFile": saved });
        talk.ends_with(&call, told);
        talk.stops();
        talk.undoes();
        assert_eq!(fs::read_to_string(note).unwrap(), saved);
    }
}

#[test]
fn a_text_that_a_tool_tells_with_other_line_ends_goes_back_as_it_stood() {
    let talk = Talk::opened(|_| {});
    let note = talk.desk.vault().join("note.md");
    fs::write(&note, "one\r\ntwo\r\n").unwrap();
    talk.prompts("write");
    let input = json!({ "file_path": note, "old_string": "two", "new_string": "three" });
    let call = calls("Edit", &input);
    talk.judged(call.clone());
    talk.saves("note.md", "one\r\nthree\r\n");
    talk.ends_with(&call, json!({ "originalFile": "one\ntwo\n" }));
    talk.stops();
    talk.undoes();
    assert_eq!(fs::read_to_string(note).unwrap(), "one\r\ntwo\r\n");
}

#[test]
fn a_tool_that_names_its_file_changed_no_other() {
    let talk = Talk::opened(|_| {});
    talk.prompts("write");
    let file = talk.desk.vault().join("agent.md");
    let writes = calls("Write", &json!({ "file_path": file, "content": "written" }));
    talk.judged(writes.clone());
    talk.saves("theirs.md", "saved while the terminal asked");
    talk.saves("agent.md", "written");
    talk.ends(&writes);
    talk.stops();
    assert_eq!(talk.changed(), ["agent.md"]);
    assert_eq!(talk.left_alone(), ["theirs.md"]);
}

#[test]
fn a_save_over_what_a_file_tool_was_to_leave_is_asked_about_and_never_given_back() {
    let talk = Talk::opened(|_| {});
    let named = |name: &str| talk.desk.vault().join(name);
    fs::write(named("edited.md"), "one\ntwo\n").unwrap();
    talk.prompts("write");
    let edits = |new: &str| {
        let input =
            json!({ "file_path": named("edited.md"), "old_string": "two", "new_string": new });
        calls("Edit", &input)
    };
    let writes = |name: &str| {
        calls(
            "Write",
            &json!({ "file_path": named(name), "content": "written" }),
        )
    };
    for (call, name, leaves) in [
        (edits("three"), "edited.md", "one\nthree\n"),
        (writes("its-own.md"), "its-own.md", "written"),
        (
            writes("mixed.md"),
            "mixed.md",
            "written, and the person's words",
        ),
    ] {
        talk.judged(call.clone());
        talk.saves(name, leaves);
        talk.ends(&call);
    }
    let not_known = edits("not there any more");
    talk.judged(not_known.clone());
    talk.saves("edited.md", "one\nanything\n");
    talk.ends(&not_known);
    talk.stops();
    assert_eq!(talk.changed(), ["edited.md", "its-own.md"]);
    assert_eq!(talk.doubts(), ["edited.md", "mixed.md"]);
}

#[test]
fn sources_that_came_after_the_opening_are_asked_for_as_those_before() {
    let talk = Talk::opened(|_| {});
    let sources = talk.desk.vault().join("sources");
    let edits = |file: PathBuf| {
        calls(
            "Edit",
            &json!({
                "file_path": file, "old_string": "a", "new_string": "b"
            }),
        )
    };
    let commands = [
        "rm -r notes",
        "cd sources && mv a.md b.md",
        "/bin/rm x",
        "sudo -n rm x",
        "find . -exec rm {} +",
        "sh -c 'rm x'",
    ];
    for command in commands {
        assert_eq!(talk.judged(runs(command)), None, "{command}");
    }
    fs::create_dir(&sources).unwrap();
    fs::write(sources.join("a.md"), "a").unwrap();
    std::os::unix::fs::symlink(&sources, talk.desk.vault().join("linked")).unwrap();
    for command in commands {
        assert_eq!(talk.judged(runs(command)), Some("ask"), "{command}");
    }
    for command in ["cargo test", "grep form a.md", "npm run warm"] {
        assert_eq!(talk.judged(runs(command)), None, "{command}");
    }
    for file in [
        sources.join("a.md"),
        sources.join("new.md"),
        talk.desk.vault().join("linked/a.md"),
    ] {
        assert_eq!(
            talk.judged(edits(file.clone())),
            Some("ask"),
            "{}",
            file.display()
        );
    }
    let beside = talk.desk.vault().join("sources-of-ours.md");
    assert_eq!(talk.judged(edits(beside)), None);
}

#[test]
fn a_talk_that_asks_for_each_write_asks_alike_from_the_start_and_from_the_middle() {
    let from_the_start = Talk::opened(|asked| {
        asked["limitOfTalk"] = json!("asks-each-write");
    });
    let from_the_middle = Talk::opened(|_| {});
    let hold = |talk: &Talk, limit: &str| {
        let input = json!({ "terminal": talk.told["terminal"], "limitOfTalk": limit, "keepsAsking": false });
        act(&talk.desk.acts(), "talk_hold", &input).unwrap();
    };
    hold(&from_the_middle, "asks-each-write");
    let asks = |talk: &Talk| {
        let file = talk.desk.vault().join("a.md");
        let mut theirs = calls("mcp__my_notes__send", &json!({}));
        theirs["mcp_server"] = json!({ "name": "my_notes", "source": "user" });
        [
            calls("Write", &json!({ "file_path": file, "content": "a" })),
            theirs,
            talk.of_atlas("add_concept", &json!({ "slug": "domains/a" })),
            talk.of_atlas("get_concept", &json!({ "slug": "domains/a" })),
        ]
        .map(|call| talk.judged(call))
    };
    let but_the_read = [Some("ask"), Some("ask"), Some("ask"), Some("allow")];
    let rules = |talk: &Talk| talk.desk.seen(0)["settings"]["permissions"]["ask"].clone();
    for talk in [&from_the_start, &from_the_middle] {
        assert_eq!(asks(talk), but_the_read);
        assert!(!rules(talk).as_array().unwrap().contains(&json!("Write")));
        hold(talk, "follows");
        assert_eq!(asks(talk), [None, None, Some("allow"), Some("allow")]);
    }
}

#[test]
fn no_file_of_an_opened_folder_is_taken_for_the_plan_of_the_agent() {
    let talk = Talk::opened(|asked| asked["limitOfTalk"] = json!("reads-only"));
    let plans = |file: PathBuf| {
        let mut call = calls("Write", &json!({ "file_path": file, "content": "a" }));
        call["permission_mode"] = json!("plan");
        talk.judged(call)
    };
    let vault = talk.desk.vault();
    let away = vault.with_file_name("home/.claude");
    fs::create_dir_all(&away).unwrap();
    std::os::unix::fs::symlink(&vault, away.join("linked")).unwrap();
    assert_eq!(plans(away.join("plans/a.md")), None);
    for file in [
        vault.join("plans/x.md"),
        vault.with_file_name("other").join("plans/x.md"),
        away.join("linked/plans/x.md"),
        PathBuf::from("plans/x.md"),
    ] {
        assert_eq!(plans(file.clone()), Some("deny"), "{}", file.display());
    }
}

#[test]
fn the_connected_code_is_read_unasked_by_each_name_it_has() {
    let talk = Talk::opened(|asked| {
        let vault = PathBuf::from(asked["folder"].as_str().unwrap());
        let link = vault.with_file_name("linked");
        std::os::unix::fs::symlink(vault.with_file_name("other"), &link).unwrap();
        asked["atlasServer"]["sourceRoot"] = json!(link);
        fs::create_dir(vault.join("sources")).unwrap();
    });
    let seen = talk.desk.seen(0);
    let rules = &seen["settings"]["permissions"];
    let has = |list: &str, rule: &str| rules[list].as_array().unwrap().contains(&json!(rule));
    let other = talk
        .desk
        .vault()
        .with_file_name("other")
        .canonicalize()
        .unwrap();
    let link = talk.desk.vault().with_file_name("linked");
    for folder in [other, link] {
        let folder = folder.display();
        assert!(has("allow", &format!("Read(/{folder}/**)")), "{rules}");
        assert!(!has("allow", &format!("Edit(/{folder}/**)")));
    }
    assert!(!seen["args"].to_string().contains("--add-dir"));
    assert!(has("ask", "Bash(rm *)") && has("ask", "Bash(mv *)"));
}

#[test]
fn what_a_turn_writes_can_be_undone_under_the_first_opening() {
    let talk = Talk::opened(|_| {});
    let notes = talk.desk.vault();
    talk.desk.answered(
        0,
        json!({ "hook_event_name": "UserPromptSubmit", "prompt": "write" }),
    );
    fs::write(notes.join("theirs.md"), "saved elsewhere").unwrap();
    let input = json!({ "file_path": notes.join("a.md"), "content": "a" });
    let mut call = calls("Write", &input);
    talk.desk.answered(0, call.clone());
    fs::write(notes.join("a.md"), "a").unwrap();
    call["hook_event_name"] = json!("PostToolUse");
    talk.desk.answered(0, call);
    let stop = json!({ "hook_event_name": "Stop", "background_tasks": [] });
    talk.desk.answered(0, stop);
    let undo = || talk.view()["turns"][1]["undo"]["kind"] == "ready";
    until("an undo", undo);
    until("the write", || talk.changed() == ["a.md"]);
}

/// Atlas's own server as the run would start it, spoken to as Claude Code does.
struct Server {
    program: Child,
    answers: BufReader<std::process::ChildStdout>,
    asked: usize,
}

impl Server {
    fn of(server: &Value) -> Self {
        let mut program = Command::new(server["command"].as_str().unwrap());
        for (name, value) in server["env"].as_object().unwrap() {
            program.env(name, value.as_str().unwrap());
        }
        let program = program.stdin(Stdio::piped()).stdout(Stdio::piped());
        let mut program = program.spawn().unwrap();
        let answers = BufReader::new(program.stdout.take().unwrap());
        let mut server = Self {
            program,
            answers,
            asked: 0,
        };
        let hello = json!({
            "protocolVersion": "2025-06-18", "capabilities": { "elicitation": {} },
            "clientInfo": { "name": "claude-code", "version": "2" },
        });
        server.asks("initialize", &hello);
        server.says(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
        server
    }

    fn says(&mut self, message: &Value) {
        writeln!(self.program.stdin.as_mut().unwrap(), "{message}").unwrap();
    }

    fn asks(&mut self, method: &str, params: &Value) -> Value {
        self.asked += 1;
        let id = self.asked;
        self.says(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        loop {
            let mut line = String::new();
            assert!(self.answers.read_line(&mut line).unwrap() > 0, "it left");
            // The test that serves says a word of its own first.
            let Ok(told) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            assert_ne!(told["method"], "elicitation/create", "it asks by itself");
            if told["id"] == json!(id) {
                return told["result"].clone();
            }
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        drop(self.program.stdin.take());
        let _ended = self.program.wait();
    }
}

#[test]
#[ignore = "the program of the server, which the next test starts"]
fn serves_the_map() {
    std::process::exit(mcp_server::server::run_stdio());
}

fn first_map(code: &str) -> [(&'static str, Value); 6] {
    let body = "Issues an invoice.\n\nAn amount below zero is refused (`src/invoice.js:L1-L4`).\n\n## Includes\n\n`issueInvoice`\n\n## Excludes\n\nPayment.\n\n## Uncertainty\n\nTaxes were not read.\n";
    let concept = |slug: &str, kind: &str, title: &str| json!({ "slug": slug, "kind": kind, "title": title, "body": body });
    let mut concepts = [
        concept("shop", "project", "Shop"),
        concept("domains/billing", "domain", "Billing"),
        concept(
            "capabilities/issue-invoice",
            "capability",
            "Issue an invoice",
        ),
        concept(
            "capabilities/collect-payment",
            "capability",
            "Collect a payment",
        ),
    ];
    concepts[0]["domains"] = json!(["domains/billing"]);
    for capability in &mut concepts[2..] {
        capability["domain"] = json!("domains/billing");
        capability["path"] = json!("src/invoice.js");
    }
    let answers = ["scope", "domains", "abilities", "evidence", "impact"].map(|id| {
        json!({ "id": id, "status": "partial", "answer": "Invoices.", "gap": "One file was read." })
    });
    [
        (
            "analyze_repo_structure",
            json!({ "rootPath": code, "sourceReads": [{ "path": "src/invoice.js", "symbol": "issueInvoice" }] }),
        ),
        ("add_concepts", json!({ "concepts": concepts })),
        (
            "add_relations",
            json!({ "relations": [{ "from": "capabilities/collect-payment", "to": "capabilities/issue-invoice",
                "type": "depends_on", "why": "It collects what an invoice says." }] }),
        ),
        ("validate_vault", json!({ "repoRoot": code })),
        (
            "connect_project_source",
            json!({ "projectSlug": "shop", "rootPath": code, "confirm": true }),
        ),
        (
            "finalize_project_meaning",
            json!({ "projectSlug": "shop", "answers": answers }),
        ),
    ]
}

#[test]
fn a_first_map_is_built_whole_in_a_panel_without_a_question_and_each_note_is_kept_for_an_undo() {
    let mut desk = PanelDesk::new();
    let vault = desk.vault();
    let code = vault.with_file_name("other");
    fs::create_dir(code.join("src")).unwrap();
    fs::write(code.join("package.json"), r#"{ "name": "shop" }"#).unwrap();
    let source = "export function issueInvoice(amount) {\n  if (amount < 0) throw new Error('amount');\n  return { amount };\n}\n";
    fs::write(code.join("src/invoice.js"), source).unwrap();
    let server = vault.with_file_name("server");
    let test = std::env::current_exe().unwrap();
    let test_name = concat!(module_path!(), "::serves_the_map");
    let (_, test_name) = test_name.split_once("::").unwrap();
    let script = format!(
        "#!/bin/sh\nexec '{}' --exact {test_name} --ignored --nocapture\n",
        test.display()
    );
    fs::write(&server, script).unwrap();
    fs::set_permissions(&server, fs::Permissions::from_mode(0o755)).unwrap();
    desk.reads.app = Arc::new(OfTheApp {
        atlas_server: Box::new(move || Some(server.clone())),
        ..nothing_of_the_app()
    });
    let talk = Talk::on(desk, |_| {});
    let seen = talk.desk.seen(0);
    let name = talk.told["atlasServer"].as_str().unwrap();
    let mut server = Server::of(&seen["servers"]["mcpServers"][name]);

    let begins = json!({ "hook_event_name": "UserPromptSubmit", "prompt": "build the map" });
    talk.desk.answered(0, begins);
    let mut questions = Vec::new();
    for (tool, input) in first_map(code.to_str().unwrap()) {
        let mut call = talk.of_atlas(tool, &input);
        if talk.judged(call.clone()) != Some("allow") {
            questions.push(tool);
        }
        let did = server.asks("tools/call", &json!({ "name": tool, "arguments": input }));
        assert!(did["content"].is_array(), "{tool}");
        assert_ne!(did["isError"], true, "{tool}: {did}");
        call["hook_event_name"] = json!("PostToolUse");
        talk.desk.answered(0, call);
    }
    assert!(questions.is_empty(), "{questions:?}");
    let stop = json!({ "hook_event_name": "Stop", "background_tasks": [] });
    talk.desk.answered(0, stop);

    let notes = [
        "shop.md",
        "domains/billing.md",
        "capabilities/issue-invoice.md",
        "capabilities/collect-payment.md",
    ];
    for note in notes {
        assert!(vault.join(note).is_file(), "{note}");
    }
    let connected = fs::read_to_string(vault.join(".ontology-atlas/project-sources.json"));
    assert!(connected.unwrap().contains(code.to_str().unwrap()));
    let last = fs::read_to_string(vault.join(notes[3])).unwrap();
    assert!(last.contains("capabilities/issue-invoice"), "{last}");
    let project = fs::read_to_string(vault.join(notes[0])).unwrap();
    assert!(project.contains("One file was read."), "{project}");
    until("each note", || {
        let changed = talk.changed();
        notes
            .iter()
            .all(|note| changed.iter().any(|one| one == note))
    });
    talk.stops();
    let connected = ".ontology-atlas/project-sources.json".to_owned();
    assert!(talk.changed().contains(&connected));
    assert!(talk.doubts().is_empty() && talk.left_alone().is_empty());
    talk.undoes();
    for made in notes.into_iter().chain([connected.as_str()]) {
        assert!(!vault.join(made).exists(), "{made}");
    }
}

fn a_fix(commands: CommandsHere) -> Talk {
    let mut desk = PanelDesk::new();
    let folder = desk.vault();
    desk.reads.app = Arc::new(OfTheApp {
        fix: Box::new(move |_, _| {
            Ok(PlaceOfFix {
                git_folders: vec![folder.join(".git")],
                folder: folder.clone(),
                commands,
            })
        }),
        ..nothing_of_the_app()
    });
    Talk::on(desk, |asked| {
        asked["run"] = json!({ "kind": "on-a-fix", "fix": "f1" });
        asked["atlasServer"] = json!({ "kind": "nobody" });
    })
}

#[test]
fn a_fix_writes_in_its_own_folder_without_a_question_and_nowhere_else() {
    let talk = a_fix(CommandsHere::InASandbox);
    let writes = |file: PathBuf, mode: &str| {
        let mut call = calls("Write", &json!({ "file_path": file, "content": "a" }));
        call["permission_mode"] = json!(mode);
        talk.judged(call)
    };
    let own = talk.desk.vault();
    assert_eq!(writes(own.join("src/a.ts"), "default"), Some("allow"));
    assert_eq!(writes(own.join("src/a.ts"), "plan"), None);
    for asks in [
        ".git/config",
        ".claude/settings.json",
        ".mcp.json",
        "../other/a.ts",
    ] {
        assert_eq!(writes(own.join(asks), "default"), None, "{asks}");
    }
    assert_eq!(talk.judged(runs("pnpm test")), None, "its sandbox holds it");
    let holds = json!({ "terminal": talk.told["terminal"], "limitOfTalk": "asks-each-write", "keepsAsking": false });
    act(&talk.desk.acts(), "talk_hold", &holds).unwrap();
    assert_eq!(writes(own.join("src/a.ts"), "default"), Some("ask"));
}

/// Its worktree holds a copy of the opened folder, one of the repository's own.
#[test]
fn a_fix_never_writes_a_taught_job_in_its_own_copy() {
    let mut desk = PanelDesk::new();
    let (vault, copy) = (desk.vault(), desk.vault().with_file_name("other"));
    with_jobs(&vault);
    fs::create_dir_all(copy.join("organization/rules")).unwrap();
    let folder = copy.clone();
    desk.reads.app = Arc::new(OfTheApp {
        fix: Box::new(move |_, _| {
            Ok(PlaceOfFix {
                git_folders: vec![folder.join(".git")],
                folder: folder.clone(),
                commands: CommandsHere::InASandbox,
            })
        }),
        ..nothing_of_the_app()
    });
    let talk = Talk::on(desk, |asked| {
        asked["run"] = json!({ "kind": "on-a-fix", "fix": "f1" });
        asked["atlasServer"] = json!({ "kind": "nobody" });
    });
    let writes = |file: &str| {
        let input = json!({ "file_path": copy.join(file), "content": "a" });
        talk.judged(calls("Write", &input))
    };
    assert_eq!(writes("organization/rules/quotes.md"), Some("deny"));
    assert_eq!(writes("src/organization/rules/old.ts"), Some("allow"));
    let removes = format!("rm {}/organization/rules/a.md", copy.display());
    assert_eq!(talk.judged(runs(&removes)), Some("deny"));
}

#[test]
fn a_fix_that_no_sandbox_holds_asks_for_each_command_and_says_so() {
    let talk = a_fix(CommandsHere::EachAsks);
    assert_eq!(talk.told["fixCommands"], "each-asks");
    assert!(talk.desk.seen(0)["settings"].get("sandbox").is_none());
    assert_eq!(talk.judged(runs("pnpm test")), Some("ask"));
    let file = talk.desk.vault().join("src/a.ts");
    let write = calls("Write", &json!({ "file_path": file, "content": "a" }));
    assert_eq!(talk.judged(write), Some("allow"));
}

#[test]
fn what_a_call_wrote_that_could_not_be_read_is_asked_about_and_its_question_is_told() {
    let talk = Talk::opened(|_| {});
    talk.prompts("write");
    let of_a_long_name = |event: &str| {
        let mut call = runs("write");
        call["hook_event_name"] = json!(event);
        call["tool_use_id"] = json!("u".repeat(600));
        call["tool_name"] = json!("W".repeat(600));
        call
    };
    assert_eq!(talk.judged(of_a_long_name("PreToolUse")), Some("ask"));
    talk.desk.answered(0, of_a_long_name("PermissionRequest"));
    let asks_there = |view: &TalkView| view.stands == TalkStanding::AsksElsewhere;
    let terminal = &talk.told["terminal"];
    talk.desk.waits("the question", terminal, asks_there);
    talk.saves("agent.md", "written");
    talk.desk.answered(0, of_a_long_name("PostToolUse"));
    talk.stops();
    assert!(talk.changed().is_empty() && talk.left_alone().is_empty());
    assert_eq!(talk.doubts(), ["agent.md"]);
}

#[test]
fn a_call_that_failed_wrote_nothing_that_it_was_judged_to() {
    let talk = Talk::opened(|_| {});
    let note = talk.desk.vault().join("note.md");
    fs::write(&note, "one\n").unwrap();
    talk.prompts("write");
    let input = json!({ "file_path": note, "old_string": "one", "new_string": "two" });
    let mut call = calls("Edit", &input);
    talk.judged(call.clone());
    // The person makes the same edit, so the tool finds no text to replace.
    talk.saves("note.md", "two\n");
    call["hook_event_name"] = json!("PostToolUseFailure");
    call["error"] = json!("String to replace not found in file.");
    talk.desk.answered(0, call);
    talk.stops();
    assert!(talk.changed().is_empty());
    assert_eq!(talk.doubts(), ["note.md"]);
}

#[test]
fn a_text_goes_back_with_the_ends_of_its_lines_or_is_asked_about() {
    let edited = "one\r\nthree\r\nmine\r\n";
    let saved = "one\r\ntwo\r\nmine\r\n";
    for (stood, saved, told, after, given_back) in [
        ("one\ntwo\n", saved, "one\ntwo\nmine\n", edited, Some(saved)),
        // The person changed the ends of the lines alone, or whoever wrote after the tool did.
        ("one\ntwo\nmine\n", saved, "one\ntwo\nmine\n", edited, None),
        (
            "\u{feff}one\ntwo\n",
            "\u{feff}one\ntwo\nmine\n",
            "one\ntwo\nmine\n",
            "\u{feff}one\nthree\nmine\n",
            Some("\u{feff}one\ntwo\nmine\n"),
        ),
    ] {
        let talk = Talk::opened(|_| {});
        let note = talk.desk.vault().join("note.md");
        fs::write(&note, stood).unwrap();
        talk.prompts("write");
        let input = json!({ "file_path": note, "old_string": "two", "new_string": "three" });
        let call = calls("Edit", &input);
        talk.judged(call.clone());
        talk.saves("note.md", saved);
        talk.saves("note.md", after);
        talk.ends_with(&call, json!({ "originalFile": told }));
        talk.stops();
        assert_eq!(talk.doubts().is_empty(), given_back.is_some(), "{saved:?}");
        talk.undoes();
        let stands = fs::read_to_string(note).unwrap();
        assert_eq!(stands, given_back.unwrap_or(after));
    }
}

/// Neither is Markdown, so no copy of the folder at the start of the turn holds them.
#[test]
fn a_file_of_another_kind_that_a_tool_wrote_over_goes_back_byte_for_byte() {
    let stood: &[u8] = b"a,b\r\n\xff\x00,2\n";
    for (tool, input, left, told) in [
        (
            "Write",
            json!({ "content": "x\n" }),
            "x\n".to_owned(),
            json!({ "type": "update", "content": "x\n", "originalFile": String::from_utf8_lossy(stood) }),
        ),
        (
            "Edit",
            json!({ "old_string": "a,b", "new_string": "c,d" }),
            String::from_utf8_lossy(stood).replace("a,b", "c,d"),
            json!({ "originalFile": String::from_utf8_lossy(stood) }),
        ),
    ] {
        let talk = Talk::opened(|_| {});
        let file = talk.desk.vault().join("data.csv");
        fs::write(&file, stood).unwrap();
        talk.prompts("write");
        let mut input = input;
        input["file_path"] = json!(file);
        let call = calls(tool, &input);
        talk.judged(call.clone());
        talk.saves("data.csv", &left);
        talk.ends_with(&call, told);
        talk.stops();
        assert_eq!(talk.changed(), ["data.csv"], "{tool}");
        talk.undoes();
        assert_eq!(fs::read(&file).unwrap(), stood, "{tool}");
    }
}

#[test]
fn a_write_to_a_file_with_secrets_goes_on_and_is_only_named() {
    let talk = Talk::opened(|_| {});
    talk.prompts("write");
    let secret = [".env", "auth.json", "id_rsa", "server.pem"];
    for name in secret {
        talk.saves(name, "planted");
        let file = talk.desk.vault().join(name);
        let call = calls("Write", &json!({ "file_path": file, "content": "x" }));
        talk.judged(call.clone());
        talk.saves(name, "x");
        let told = json!({ "type": "update", "content": "x", "originalFile": "planted" });
        talk.ends_with(&call, told);
    }
    talk.stops();
    assert!(talk.changed().is_empty());
    assert_eq!(talk.doubts(), secret);
    let kept = [json!({ "kind": "not-kept" }), json!({ "kind": "not-kept" })];
    for doubt in talk.cannot_tell().as_array().unwrap() {
        assert_eq!([doubt["before"].clone(), doubt["after"].clone()], kept);
    }
}
