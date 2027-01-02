//! The same judge over the calls of Codex, in the names its hooks give them. No Codex runs here.

#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;

use agent_programs::CallsOfCodex;
use agent_talk::program::{By, ToolCall};
use agent_talk::{EndTells, RunsOn};
use serde_json::{Value, json};
use terminal_host::CallEnd;

use super::*;
use crate::compositions::task_asks::tests::panel::PanelDesk;
use crate::vault::{EnforcedScope, ListMoment, take_row_off};

struct Run {
    desk: PanelDesk,
    judge: JudgeOfPanel,
}

impl Run {
    fn opened() -> Self {
        Self::on(PanelDesk::new(), None)
    }

    fn on(desk: PanelDesk, code: Option<&Path>) -> Self {
        let mut asked = desk.new_talk();
        if let Some(code) = code {
            asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": code });
        }
        let asked: TalkOpenInput = serde_json::from_value(asked).unwrap();
        let place = PlaceOfRun::Folder(desk.vault());
        let notes = NotesOf::of(&asked, Uuid::nil(), None);
        let server = Some("atlas-vault-k3");
        let judge = JudgeOfPanel::of(
            &CallsOfCodex,
            &asked,
            &place,
            code.and_then(Path::to_str),
            server,
            notes,
            None,
            crate::compositions::task_asks::panel_run::folders_of(&asked, ListMoment::now()),
        );
        let judge = judge.unwrap();
        Self { desk, judge }
    }

    fn judged(&self, tool: &str, input: &Value, limit: TurnLimit) -> Judged {
        self.judged_in("default", tool, input, limit)
    }

    /// In a mode as the hooks of Codex name it.
    fn judged_in(&self, mode: &str, tool: &str, input: &Value, limit: TurnLimit) -> Judged {
        let folder = self.desk.vault();
        let call = CallToJudge {
            is_of_a_helper: false,
            id: "a",
            tool,
            input: input.as_object().unwrap(),
            server_from: None,
            mode: Some(mode),
            folder: folder.to_str(),
        };
        self.judge.judge(&call, limit)
    }

    fn goes(&self, tool: &str, input: &Value, limit: TurnLimit) -> Goes {
        self.judged(tool, input, limit).goes
    }
}

/// `OnlyAsked` is a refusal here, as Codex takes no question from a hook before a call.
#[test]
fn a_limit_is_left_to_codex_s_sandbox_but_for_what_that_does_not_see() {
    use Goes::{AsTheProgramFinds as Left, OnlyAsked, Unasked};
    use TurnLimit::{AsksEachWrite, Follows, ReadsOnly};
    let refused = || Goes::No(WhyHeldBack::ReadsOnly);
    let run = Run::opened();
    let patch = json!({ "command": "*** Begin Patch\n*** Add File: a.md\n+a\n*** End Patch" });
    let command = json!({ "command": "touch a" });
    let slug = json!({ "slug": "domains/a" });
    let nothing = json!({});
    for (tool, input, [follows, asks, reads]) in [
        ("apply_patch", &patch, [Left, Left, refused()]),
        ("Bash", &command, [Left, Left, Left]),
        ("view_image", &nothing, [Left, Left, Left]),
        ("mcp__mail__send", &nothing, [Left, OnlyAsked, OnlyAsked]),
        ("a_new_tool", &nothing, [Left, OnlyAsked, OnlyAsked]),
        (
            "mcp__atlas_vault_k3__get_concept",
            &slug,
            [Unasked, Unasked, Unasked],
        ),
        (
            "mcp__atlas_vault_k3__add_concept",
            &slug,
            [Unasked, Left, refused()],
        ),
        (
            "mcp__atlas_vault_k3__delete_concept",
            &slug,
            [Left, Left, refused()],
        ),
        (
            "mcp__ontology_atlas__delete_concept",
            &slug,
            [Left, OnlyAsked, OnlyAsked],
        ),
    ] {
        for (limit, goes) in [
            (Follows, follows),
            (AsksEachWrite, asks),
            (ReadsOnly, reads),
        ] {
            assert_eq!(run.goes(tool, input, limit), goes, "{tool} {limit:?}");
        }
    }
}

/// Codex asks before a tool that says it takes something away, unless the person has it ask nothing.
#[test]
fn what_atlas_does_not_let_go_unasked_is_refused_where_codex_would_ask_nobody() {
    use Goes::{AsTheProgramFinds as Left, OnlyAsked, Unasked};
    let run = Run::opened();
    let slug = json!({ "slug": "domains/a" });
    let outside = json!({ "repoRoot": "/elsewhere" });
    for (tool, input, asks_the_person, asks_nobody) in [
        ("delete_concept", &slug, Left, OnlyAsked),
        ("merge_concepts", &slug, Left, OnlyAsked),
        ("read_source", &outside, OnlyAsked, OnlyAsked),
        ("add_concept", &slug, Unasked, Unasked),
    ] {
        let tool = format!("mcp__atlas_vault_k3__{tool}");
        for (mode, goes) in [
            ("default", asks_the_person),
            ("bypassPermissions", asks_nobody),
        ] {
            let judged = run.judged_in(mode, &tool, input, TurnLimit::Follows);
            assert_eq!(judged.goes, goes, "{tool} {mode}");
        }
    }
    let patch = json!({ "command": "*** Begin Patch\n*** Add File: a.md\n+a\n*** End Patch" });
    for (tool, input) in [
        ("apply_patch", &patch),
        ("Bash", &json!({ "command": "ls" })),
    ] {
        let judged = run.judged_in("bypassPermissions", tool, input, TurnLimit::Follows);
        assert_eq!(judged.goes, Left, "{tool} is the person's own to settle");
    }
}

#[test]
fn the_server_the_person_registered_deletes_nothing_where_codex_would_ask_nobody() {
    use Goes::{AsTheProgramFinds as Left, OnlyAsked};
    let run = Run::opened();
    let slug = json!({ "slug": "domains/a" });
    for (tool, asks_nobody) in [
        ("mcp__ontology_atlas__delete_concept", OnlyAsked),
        ("mcp__ontology_atlas__merge_concepts", OnlyAsked),
        ("mcp__ontology_atlas__add_concept", Left),
        ("mcp__ontology_atlas__get_concept", Left),
        ("mcp__mail__delete_concept", Left),
    ] {
        for (mode, goes) in [("default", Left), ("bypassPermissions", asks_nobody)] {
            let judged = run.judged_in(mode, tool, &slug, TurnLimit::Follows);
            assert_eq!(judged.goes, goes, "{tool} {mode}");
        }
    }
}

/// One turn of a Codex whose undo is kept, as its hooks tell of it.
struct Turn {
    run: Run,
    keeps: Box<dyn KeepsTurns>,
}

impl Turn {
    fn over(files: &[(&str, &str)]) -> Self {
        let run = Run::opened();
        for (name, text) in files {
            run.saves(name, text);
        }
        let mut keeps = run.judge.keeps_turns().unwrap();
        keeps.begin(&[], RunsOn::Nothing).unwrap();
        Self { run, keeps }
    }

    /// `meanwhile` is what happens to the folder until its end is told.
    fn patches(&mut self, id: &str, body: &str, meanwhile: impl FnOnce(&Run)) {
        let input = json!({ "command": format!("*** Begin Patch\n{body}\n*** End Patch") });
        let judged = self.run.judged("apply_patch", &input, TurnLimit::Follows);
        assert_eq!(judged.goes, Goes::AsTheProgramFinds);
        self.keeps.before_a_write(id, &judged.may_write);
        meanwhile(&self.run);
        let call = ToolCall {
            id: id.to_owned(),
            tool: "apply_patch".to_owned(),
            input: input.as_object().unwrap().clone(),
            returned: None,
            end_tells: EndTells::HowItWent,
            made_its_files: false,
            wrote: None,
            mode: None,
            folder: None,
            server_from: None,
            is_of_the_run: false,
            by: By::default(),
        };
        self.keeps.ended(&call, CallEnd::Done);
    }

    /// The files in doubt once it is over and the one press was made.
    fn undone(mut self) -> (Run, Vec<String>) {
        self.keeps.end();
        let vault = self.run.desk.vault().to_str().unwrap().to_owned();
        let id = Uuid::nil().to_string();
        let undo = crate::agent_undo::agent_undo_undo(vault, id, None, vec![]);
        let undone = tauri::async_runtime::block_on(undo).unwrap();
        assert!(undone.refused.is_empty());
        let doubts = undone.changes.cannot_tell.into_iter();
        let mut doubts: Vec<_> = doubts.map(|doubt| doubt.file.path).collect();
        doubts.sort();
        (self.run, doubts)
    }
}

impl Run {
    fn saves(&self, name: &str, text: &str) {
        fs::write(self.desk.vault().join(name), text).unwrap();
    }

    fn removes(&self, name: &str) {
        fs::remove_file(self.desk.vault().join(name)).unwrap();
    }

    fn holds(&self, name: &str) -> Option<String> {
        fs::read_to_string(self.desk.vault().join(name)).ok()
    }
}

#[test]
fn one_press_takes_back_each_file_that_a_patch_of_codex_changed() {
    let mut turn = Turn::over(&[("a.md", "one\ntwo\n"), ("old.md", "x\ny\n")]);
    let body = "*** Update File: a.md\n@@\n-two\n+three\n*** Add File: new.md\n+n\n*** Update File: old.md\n*** Move to: moved.md\n@@\n-y\n+z";
    turn.patches("p1", body, |run| {
        run.saves("a.md", "one\nthree\n");
        run.saves("new.md", "n\n");
        run.saves("moved.md", "x\nz\n");
        run.removes("old.md");
    });
    turn.patches("p2", "*** Update File: a.md\n@@\n-one\n+1", |run| {
        run.saves("a.md", "1\nthree\n");
    });
    let (run, doubts) = turn.undone();
    assert_eq!(doubts, [""; 0]);
    let left = ["a.md", "old.md", "new.md", "moved.md"].map(|name| run.holds(name));
    let left = left.each_ref().map(Option::as_deref);
    assert_eq!(left, [Some("one\ntwo\n"), Some("x\ny\n"), None, None]);
}

#[test]
fn one_press_takes_back_the_files_of_other_kinds_that_a_patch_changed() {
    let mut turn = Turn::over(&[("data.csv", "1\n2\n"), ("old.json", "{}\n")]);
    let body = "*** Update File: data.csv\n@@\n-2\n+3\n*** Add File: new.toml\n+n\n*** Delete File: old.json";
    turn.patches("p1", body, |run| {
        run.saves("data.csv", "1\n3\n");
        run.saves("new.toml", "n\n");
        run.removes("old.json");
    });
    let (run, doubts) = turn.undone();
    assert_eq!(
        doubts,
        ["old.json"],
        "Codex reads nothing of a file it deletes"
    );
    let left = ["data.csv", "old.json", "new.toml"].map(|name| run.holds(name));
    let left = left.each_ref().map(Option::as_deref);
    assert_eq!(left, [Some("1\n2\n"), None, None]);
}

/// The person saved between the hook of the patch and the patch.
#[test]
fn a_file_of_a_patch_is_asked_about_where_its_text_does_not_prove_who_wrote_it() {
    for (body, saved, after, left) in [
        // Another line of it.
        (
            "*** Update File: a.md\n@@\n-two\n+three",
            "one\ntwo\nmine\n",
            Some("one\nthree\nmine\n"),
            Some("one\nthree\nmine\n"),
        ),
        // Codex finds this place by its likeness, and what it leaves there is not guessed at.
        (
            "*** Update File: a.md\n@@\n-  two\n+three",
            "one\ntwo\n",
            Some("one\nthree\n"),
            Some("one\nthree\n"),
        ),
        // Neither of these reads what stood there.
        ("*** Delete File: a.md", "mine\n", None, None),
        ("*** Add File: a.md\n+x", "mine\n", Some("x\n"), Some("x\n")),
    ] {
        let mut turn = Turn::over(&[("a.md", "one\ntwo\n")]);
        turn.patches("p1", body, |run| {
            run.saves("a.md", saved);
            match after {
                Some(after) => run.saves("a.md", after),
                None => run.removes("a.md"),
            }
        });
        let (run, doubts) = turn.undone();
        assert_eq!(doubts, ["a.md"], "{body}");
        assert_eq!(run.holds("a.md").as_deref(), left, "{body}");
    }
}

#[test]
fn a_file_that_was_moved_is_asked_about_where_the_new_place_holds_more_than_was_moved() {
    let mut turn = Turn::over(&[("a.md", "one\n")]);
    let body = "*** Update File: a.md\n*** Move to: b.md\n@@\n-one\n+two";
    turn.patches("p1", body, |run| {
        run.saves("b.md", "two\nmine\n");
        run.removes("a.md");
    });
    let (run, doubts) = turn.undone();
    assert_eq!(doubts, ["a.md", "b.md"]);
    assert_eq!(run.holds("b.md").as_deref(), Some("two\nmine\n"));
}

#[test]
fn a_patch_that_failed_is_asked_about_for_what_it_wrote_until_then() {
    let mut turn = Turn::over(&[("a.md", "one\n")]);
    let command = "*** Begin Patch\n*** Update File: a.md\n@@\n-one\n+two\n*** Update File: b.md\n@@\n-x\n+y\n*** End Patch";
    let input = json!({ "command": command });
    let judged = turn.run.judged("apply_patch", &input, TurnLimit::Follows);
    turn.keeps.before_a_write("p1", &judged.may_write);
    turn.run.saves("a.md", "two\n");
    // Codex runs no hook at the end of one.
    turn.patches("p2", "*** Add File: c.md\n+c", |run| {
        run.saves("c.md", "c\n");
    });
    let (run, doubts) = turn.undone();
    assert_eq!(doubts, ["a.md"]);
    assert_eq!(run.holds("c.md"), None);
}

#[test]
fn words_that_only_the_person_writes_are_guarded_in_each_file_of_a_patch() {
    let run = Run::opened();
    let role = "organization/roles/lead.md";
    let document = "---\ntype: role\ntitle: Lead\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n\nShe decides.\n";
    fs::create_dir_all(run.desk.vault().join(role).parent().unwrap()).unwrap();
    run.saves(role, document);
    run.saves("a.md", "one\n");
    let goes = |body: &str| {
        let input = json!({ "command": format!("*** Begin Patch\n{body}\n*** End Patch") });
        run.goes("apply_patch", &input, TurnLimit::Follows)
    };
    let first = "*** Update File: a.md\n@@\n-one\n+two\n";
    let no = goes(&format!(
        "{first}*** Update File: {role}\n@@\n-She decides.\n+He decides."
    ));
    assert!(matches!(no, Goes::No(WhyHeldBack::PersonsWords { .. })));
    for body in [
        format!("{first}*** Delete File: {role}"),
        format!("{first}*** Update File: {role}\n@@\n-  She decides.\n+He decides."),
        format!(
            "{first}*** Update File: a.md\n*** Move to: organization/roles/new.md\n@@\n-  two\n+x"
        ),
        "*** Environment ID: far\n*** Delete File: a.md".to_owned(),
    ] {
        assert_eq!(goes(&body), Goes::OnlyAsked, "{body}");
    }
    let summary = format!("{first}*** Update File: {role}\n@@\n-summary: S.\n+summary: T.");
    assert_eq!(goes(&summary), Goes::AsTheProgramFinds);
}

#[test]
fn no_file_of_a_patch_is_written_over_moved_onto_or_taken_from_the_taught_jobs() {
    let run = Run::opened();
    fs::create_dir_all(run.desk.vault().join("organization/rules")).unwrap();
    run.saves("organization/_template.md", "x\n");
    run.saves("organization/rules/quotes.md", "x\n");
    run.saves("a.md", "one\n");
    for body in [
        "*** Add File: organization/rules/new.md\n+b",
        "*** Delete File: organization/rules/quotes.md",
        "*** Update File: gone/../organization/rules/quotes.md\n@@\n-x\n+y",
        "*** Update File: organization/rules/quotes.md\n*** Move to: a2.md\n@@\n-x\n+y",
        "*** Update File: a.md\n*** Move to: organization/rules/quotes.md\n@@\n-one\n+y",
    ] {
        let input = json!({ "command": format!("*** Begin Patch\n{body}\n*** End Patch") });
        let goes = run.goes("apply_patch", &input, TurnLimit::Follows);
        assert!(
            matches!(goes, Goes::No(WhyHeldBack::PersonsWords { .. })),
            "{body}"
        );
    }
}

#[test]
fn a_patch_over_a_source_is_refused() {
    let run = Run::opened();
    fs::create_dir_all(run.desk.vault().join("sources")).unwrap();
    run.saves("sources/a.txt", "a\n");
    let input = json!({ "command": "*** Begin Patch\n*** Add File: b.md\n+b\n*** Delete File: sources/a.txt\n*** End Patch" });
    assert_eq!(
        run.goes("apply_patch", &input, TurnLimit::Follows),
        Goes::OnlyAsked
    );
}

/// One that reads, one that runs, one that writes, one of the map and one of another server.
fn goes_of_each(run: &Run, limit: TurnLimit) -> Vec<Goes> {
    let patch = "*** Begin Patch\n*** Add File: new.md\n+a\n*** End Patch";
    let calls = [
        ("Read", json!({ "file_path": "a.md" })),
        ("Bash", json!({ "command": "ls" })),
        ("apply_patch", json!({ "command": patch })),
        ("mcp__atlas-vault-k3__list_concepts", json!({})),
        ("mcp__other__search", json!({ "query": "a" })),
    ];
    let goes = calls
        .iter()
        .map(|(tool, input)| run.goes(tool, input, limit));
    goes.collect()
}

fn take_off(folder: &Path, staying: &[&Path]) {
    let rows: Vec<String> = staying
        .iter()
        .map(|row| row.to_string_lossy().into_owned())
        .collect();
    take_row_off(&folder.to_string_lossy(), &rows, |_| Ok(())).unwrap();
}

const LIMITS: [TurnLimit; 2] = [TurnLimit::Follows, TurnLimit::ReadsOnly];

fn refuses_all(run: &Run) -> bool {
    let all = LIMITS.iter().flat_map(|limit| goes_of_each(run, *limit));
    all.into_iter()
        .all(|goes| goes == Goes::No(WhyHeldBack::FolderLeftTheList))
}

fn refuses_none_for_it(run: &Run) -> bool {
    let mut all = LIMITS.iter().flat_map(|limit| goes_of_each(run, *limit));
    !all.any(|goes| goes == Goes::No(WhyHeldBack::FolderLeftTheList))
}

#[test]
fn no_tool_goes_once_the_folder_left_the_list_and_another_folder_s_talk_goes_on() {
    let (desk, other) = (PanelDesk::new(), PanelDesk::new());
    let (vault, other_vault) = (desk.vault(), other.vault());
    let _grants = EnforcedScope::granting(&[vault.clone(), other_vault.clone()]);
    let (run, in_other) = (Run::on(desk, None), Run::on(other, None));
    assert!(refuses_none_for_it(&run));
    take_off(&vault, &[&other_vault]);
    assert!(refuses_all(&run));
    assert!(refuses_none_for_it(&in_other));
    crate::vault::allow_as_one(&vault);
    assert!(refuses_all(&run), "also once the folder is back");
}

#[test]
fn no_tool_goes_once_the_connected_code_alone_left_the_list() {
    let (desk, without) = (PanelDesk::new(), PanelDesk::new());
    let code = desk.vault().with_file_name("other");
    let (vault, without_vault) = (desk.vault(), without.vault());
    let _grants = EnforcedScope::granting(&[vault.clone(), without_vault.clone(), code.clone()]);
    let (run, without) = (Run::on(desk, Some(&code)), Run::on(without, None));
    assert!(refuses_none_for_it(&run));
    take_off(&code, &[&vault, &without_vault]);
    assert!(refuses_all(&run));
    assert!(refuses_none_for_it(&without));
}
