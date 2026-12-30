use agent_talk::program::ModelName;

use super::*;
use crate::answers::RulesUnusable;
use crate::{ChosenRules, FolderRules, RulesNotKept, UsualRules, WhyRulesNotRead};

/// Claude Code as far as the files it reads go: it writes down its call, its settings and every rule that lies
/// in its folder, as it finds them when it starts.
const READS_RULES: &str = r#"#!/usr/bin/env node
. "$HOME/bin/says-who"
[ "$1" != --version ] || { echo "2.1.358 (Claude Code)"; exit 0; }
case "$*" in *--session-id*|*--resume*) ;; *) exit 0 ;; esac
said="$HOME/said"
[ "$1" != --resume ] || [ -e "$said/began-$2" ] || exit 1
rm -f "$said/read"
echo "$*" | sed "s|--settings=[^ ]*|--settings|" >> "$said/calls"
for word in "$@"; do case "$word" in --settings=*) cat "${word#--settings=}" > "$said/settings" ;; esac; done
( cd .claude/rules/atlas-version 2>/dev/null && find . -type f | sort | while read -r file; do echo "$file: $(cat "$file")"; done ) > "$said/reading"
mv "$said/reading" "$said/read"
touch "$said/began-$2"
read -r typed
exit 0
"#;

const COPY: &str = ".claude/rules/atlas-version";

impl Desk {
    fn with_rules(rules: &str) -> Self {
        let desk = Self::new();
        desk.write_program("home/bin/claude", READS_RULES);
        desk.changes_rules(rules);
        desk
    }

    /// The rules of the project's own folder, committed there.
    fn changes_rules(&self, text: &str) {
        let shop = self.at("shop");
        fs::create_dir_all(shop.join(".claude/rules")).unwrap();
        fs::create_dir_all(shop.join("docs")).unwrap();
        fs::write(shop.join("CLAUDE.md"), "Begin. @docs/style.md\n").unwrap();
        fs::write(shop.join("docs/style.md"), format!("style {text}\n")).unwrap();
        fs::write(shop.join(".claude/rules/web.md"), format!("web {text}\n")).unwrap();
        git(&shop, &["add", "-A"]);
        git(&shop, &["commit", "-qm", text]);
    }

    fn saves(&self) -> u32 {
        self.work.save_rules(&self.at("shop")).unwrap()
    }

    fn uses(&self, model: &str, number: u32) {
        let usual = UsualRules::Version { number };
        self.work.use_rules(&self.at("shop"), model, usual).unwrap();
    }

    fn start_on(&self, model: Option<&str>, rules: Option<ChosenRules>) -> StartAnswer {
        let mut ask = self.ask("change the note");
        ask.id = Uuid::new_v4();
        ask.message = format!("change {}", ask.id);
        ask.own.model = model.and_then(ModelName::read);
        ask.own.rules = rules;
        self.work.start(&Turns::of_the_app(), &ask)
    }

    #[track_caller]
    fn runs_with(&self, model: Option<&str>, rules: Option<ChosenRules>) -> StartedTask {
        match self.start_on(model, rules) {
            StartAnswer::Started { task } => {
                self.wait_for_begin(task.id);
                task
            }
            other => panic!("{other:?}"),
        }
    }

    /// What lay there for the last one that started, one file a line.
    fn read(&self) -> String {
        self.said("read").unwrap()
    }

    /// A copy in `folder` that nobody holds, as a crash leaves it.
    fn crashes_in(&self, folder: &Path) {
        let copy = folder.join(COPY);
        let no_locks = rule_versions::ReadLocks::default();
        let rules = rule_versions::Rules::read(&self.at("shop"), &no_locks).unwrap();
        let laid = rule_versions::lay(folder, &rules).unwrap();
        fs::rename(&copy, self.at("away")).unwrap();
        drop(laid);
        fs::rename(self.at("away"), &copy).unwrap();
    }

    fn ends(&self, id: Uuid) {
        self.press_enter(id);
        self.wait_for_agent(id, Agent::Ended { status: 0 });
    }

    fn leaves(&self, id: Uuid) {
        self.ends(id);
        let copy = self.row(id).folder.join(COPY);
        until(|| !copy.exists(), || copy.display().to_string());
    }

    #[track_caller]
    fn goes_on(&self, id: Uuid, message: &str) -> String {
        let before = self.calls_of_rules().len();
        self.work.continue_with(id, message, SIZE).unwrap();
        let calls = || self.calls_of_rules();
        until(|| calls().len() > before, || format!("{:?}", calls()));
        // The stand-in touches it last.
        let began = self
            .at("home/said")
            .join(format!("began-{}", self.row(id).session));
        until(|| began.exists(), || "it read".into());
        self.wait_for_agent(id, Agent::Running);
        let read = || self.said("read").unwrap_or_default();
        until(|| read().contains("CLAUDE.md"), read);
        calls().pop().unwrap()
    }

    /// A folder by the copy's name, tracked by Git.
    fn has_its_own_in_the_place(&self) {
        let place = self.at("shop").join(COPY);
        fs::create_dir_all(&place).unwrap();
        fs::write(place.join("own.md"), "of the project").unwrap();
        git(&self.at("shop"), &["add", "-A", "-f"]);
        git(&self.at("shop"), &["commit", "-qm", "own"]);
    }

    fn calls_of_rules(&self) -> Vec<String> {
        let calls = self.said("calls").unwrap_or_default();
        calls.lines().map(str::to_owned).collect()
    }
}

const fn version(number: u32) -> ChosenRules {
    ChosenRules::Version { number }
}

#[test]
fn a_task_on_a_version_reads_all_of_it_and_is_told_to_leave_the_folder_s_own_out() {
    let desk = Desk::with_rules("first");
    assert_eq!(desk.saves(), 1);
    desk.changes_rules("second");
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    let read = desk.read();
    for (file, text) in [
        ("./.gitignore", "*"),
        ("./CLAUDE.md", "Begin. @docs/style.md"),
        ("./docs/style.md", "style first"),
        ("./.claude/rules/web.md", "web first"),
    ] {
        assert!(read.contains(&format!("{file}: {text}\n")), "{read}");
    }
    assert!(!read.contains("second"), "{read}");
    let folder = task.folder.display().to_string();
    let settings = desk.said("settings").unwrap();
    for own in ["CLAUDE.md", "AGENTS.md", ".claude/CLAUDE.md"] {
        assert!(settings.contains(&format!("{folder}/{own}")), "{settings}");
    }
    assert!(
        settings.contains("/.claude/rules/!(atlas-version)/**"),
        "{settings}"
    );
    let call = desk.calls_of_rules().pop().unwrap();
    assert!(call.contains(" --model opus --settings -- "), "{call}");
    assert_eq!(task.model.as_deref(), Some("opus"));
    assert_eq!(task.rules.unwrap().version, 1);
}

/// Criterion 3: the change of a task holds nothing of Atlas, and the person's folder is as before.
#[test]
fn a_commit_of_everything_and_a_merge_of_the_same_rule_take_nothing_of_the_copy() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let shop = desk.at("shop");
    let bytes = || {
        [
            "CLAUDE.md",
            "docs/style.md",
            ".claude/rules/web.md",
            "note.md",
        ]
        .map(|file| fs::read(shop.join(file)).unwrap())
    };
    let before = (bytes(), git(&shop, &["status", "--porcelain", "--ignored"]));
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    assert_eq!(
        (bytes(), git(&shop, &["status", "--porcelain", "--ignored"])),
        before
    );
    let folder = &task.folder;
    fs::write(folder.join("note.md"), "two\n").unwrap();
    git(folder, &["add", "-A"]);
    git(folder, &["commit", "-qm", "two"]);
    desk.changes_rules("second");
    git(folder, &["merge", "-q", "--no-edit", "main"]);
    assert!(folder.join(COPY).join("CLAUDE.md").exists());
    let changed = git(folder, &["diff", "--name-only", "main...HEAD"]);
    assert_eq!(changed.trim(), "note.md");
    assert_eq!(git(folder, &["ls-files", COPY]).trim(), "");
    desk.leaves(task.id);
    assert_eq!(
        git(folder, &["status", "--porcelain", "--ignored"]).trim(),
        ""
    );
}

/// Criterion 4.
#[test]
fn going_back_changes_the_next_task_and_never_one_that_is_there() {
    let desk = Desk::with_rules("first");
    desk.saves();
    desk.changes_rules("second");
    assert_eq!(desk.saves(), 2);
    desk.uses("opus", 2);
    let on_two = desk.runs_with(Some("opus"), None);
    assert!(desk.read().contains("web second"), "{}", desk.read());
    desk.uses("opus", 1);
    let on_one = desk.runs_with(Some("opus"), None);
    assert!(desk.read().contains("web first"), "{}", desk.read());
    assert_eq!(on_one.rules.unwrap().version, 1);
    let of_another = desk.runs_with(Some("sonnet"), None);
    assert_eq!((of_another.rules, desk.read().as_str()), (None, ""));
    for message in ["", "and the title"] {
        desk.leaves(on_two.id);
        let call = desk.goes_on(on_two.id, message);
        assert!(call.starts_with("--resume "), "{call}");
        assert!(call.contains(" --model opus --settings"), "{call}");
        assert!(desk.read().contains("web second"), "{}", desk.read());
        assert_eq!(desk.row(on_two.id).rules.unwrap().version, 2);
    }
}

/// Criterion 5: the line and the copy are for those who saved a version.
#[test]
fn a_person_who_saved_nothing_starts_as_before() {
    let desk = Desk::with_rules("first");
    let task = desk.started("change the note");
    desk.wait_for_begin(task.id);
    let call = desk.calls_of_rules().pop().unwrap();
    assert_eq!(
        call,
        format!("--session-id {} -- change the note", task.session)
    );
    assert_eq!((task.model, task.rules), (None, None));
    assert_eq!(desk.read(), "");
    assert!(!desk.at("home/settings/rule-versions").exists());
}

#[test]
fn a_restart_keeps_model_and_version_and_clears_what_a_crash_left() {
    let mut desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    desk.leaves(task.id);
    let left = task.folder.join(COPY);
    desk.crashes_in(&task.folder);
    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert!(!left.exists());
    assert_eq!(row.model.as_deref(), Some("opus"));
    assert_eq!(row.rules.unwrap().version, 1);
    let call = desk.goes_on(row.id, "");
    assert!(call.contains(" --model opus --settings"), "{call}");
    assert!(desk.read().contains("web first"), "{}", desk.read());
}

/// Whoever has claimed the folder looks at its files or moves them: none may go meanwhile.
#[test]
fn a_copy_left_in_a_claimed_folder_goes_once_the_claim_ends() {
    let mut desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    desk.leaves(task.id);
    desk.crashes_in(&task.folder);
    desk.restart();
    desk.work.bring_back();
    let left = task.folder.join(COPY);
    let id = desk.work.held().tasks[0].id;
    let claimed = desk.work.claim_folder(id).unwrap();
    desk.work.list().unwrap();
    assert!(left.exists(), "its files stand while the folder is claimed");
    assert!(
        desk.work.clear_unless_taken(id, &task.folder).is_none(),
        "nor go to one who found them before the claim"
    );
    assert!(left.exists());
    drop(claimed);
    desk.work.list().unwrap();
    assert!(!left.exists());
}

#[test]
fn another_atlas_takes_no_copy_away_from_a_running_agent() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    let other = desk.another_atlas();
    assert_eq!(other.list().unwrap().len(), 1);
    assert!(task.folder.join(COPY).join("CLAUDE.md").exists());
}

#[test]
fn no_file_of_the_person_s_own_is_taken_for_a_copy() {
    let mut desk = Desk::with_rules("first");
    desk.saves();
    desk.has_its_own_in_the_place();
    desk.start_on(Some("opus"), Some(version(1)));
    let task = desk.work.list().unwrap().remove(0);
    let own = task.folder.join(COPY).join("own.md");
    fs::write(&own, "edited").unwrap();
    for mark in [None, Some("*\n")] {
        if let Some(mark) = mark {
            fs::write(own.with_file_name(".gitignore"), mark).unwrap();
        }
        desk.restart();
        assert_eq!(desk.work.list().unwrap().len(), 1);
        assert_eq!(fs::read_to_string(&own).unwrap(), "edited");
    }
}

#[test]
fn a_version_that_cannot_be_used_starts_nothing_until_the_person_takes_the_folder_s() {
    let desk = Desk::with_rules("first");
    desk.saves();
    desk.has_its_own_in_the_place();
    let answer = desk.start_on(Some("opus"), Some(version(1)));
    let StartAnswer::WithoutAgent { task, why } = answer else {
        panic!("{answer:?}")
    };
    let refused = Refusal::Rules {
        version: 1,
        why: RulesUnusable::PlaceTaken,
    };
    assert_eq!(why, UnopenedAgent::Folder(refused.clone()));
    let told = desk.row(task.id).rules.unwrap();
    assert_eq!(told.refused, Some(RulesUnusable::PlaceTaken));
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), Err(refused));
    assert!(desk.calls_of_rules().is_empty());
    assert!(task.folder.join(COPY).join("own.md").exists());
    desk.work.reads_the_folders_rules(task.id).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_begin(task.id);
    let call = desk.calls_of_rules().pop().unwrap();
    assert!(
        call.contains("--session-id") && call.contains("-- change "),
        "{call}"
    );
    assert!(
        call.contains(" --model opus") && !call.contains("--settings"),
        "{call}"
    );
    assert_eq!(desk.row(task.id).rules, None);
}

#[test]
fn the_folder_s_rules_are_never_read_beside_a_copy_that_lies_there() {
    let mut desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    desk.leaves(task.id);
    let no_locks = rule_versions::ReadLocks::default();
    let saved = rule_versions::Rules::read(&desk.at("shop"), &no_locks).unwrap();
    let of_another = rule_versions::lay(&task.folder, &saved).unwrap();
    desk.work.reads_the_folders_rules(task.id).unwrap();
    let still_read = Refusal::Rules {
        version: 0,
        why: RulesUnusable::PlaceInUse,
    };
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), Err(still_read));
    let copy = task.folder.join(COPY);
    drop(of_another);
    desk.crashes_in(&task.folder);
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_agent(task.id, Agent::Running);
    assert!(!copy.exists());
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    desk.crashes_in(&task.folder);
    desk.restart();
    desk.work.list().unwrap();
    assert!(!copy.exists());
}

#[test]
fn an_alias_that_hides_its_program_starts_nothing_and_the_message_is_still_there() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let startup = desk.at("home/.zshrc");
    let own = fs::read_to_string(&startup).unwrap();
    let hides = "alias claude='claude --settings /mine.json'\n";
    fs::write(&startup, format!("{own}{hides}")).unwrap();
    let StartAnswer::Started { task } = desk.start_on(Some("opus"), Some(version(1))) else {
        panic!("its terminal opens")
    };
    desk.wait_for_agent(task.id, Agent::TakesNoOtherRules);
    let row = desk.row(task.id);
    assert_eq!(
        row.rules.unwrap().refused,
        Some(RulesUnusable::OtherProgram)
    );
    assert!(row.can_continue && row.holds_message);
    assert_eq!(desk.calls_of_rules(), Vec::<String>::new());
    let copy = task.folder.join(COPY);
    until(|| !copy.exists(), || "the copy to go".into());
    fs::write(&startup, own).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_begin(task.id);
    let call = desk.calls_of_rules().pop().unwrap();
    assert!(call.contains("-- change "), "{call}");
    assert_eq!(desk.row(task.id).rules.unwrap().refused, None);
}

#[test]
fn a_terminal_alone_and_a_branch_that_is_there_take_neither_model_nor_version() {
    let desk = Desk::with_rules("first");
    desk.saves();
    desk.uses("opus", 1);
    let mut ask = desk.ask("look");
    ask.own.model = ModelName::read("opus");
    ask.own.opens = Opens::Shell;
    let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &ask) else {
        panic!("it opens")
    };
    assert_eq!((task.model, task.rules), (None, None));
    assert!(!task.folder.join(COPY).exists());
}

#[test]
fn what_is_saved_is_told_with_who_uses_it_and_how_the_folder_stands() {
    let desk = Desk::with_rules("first");
    let shop = desk.at("shop");
    let told = || desk.work.saved_rules(&shop).unwrap();
    assert_eq!((told().next, told().folder), (1, FolderRules::New {}));
    desk.saves();
    assert_eq!(told().folder, FolderRules::SameAs { number: 1 });
    desk.changes_rules("second");
    assert_eq!((told().next, told().folder), (2, FolderRules::New {}));
    desk.saves();
    desk.uses("opus", 2);
    let task = desk.runs_with(Some("sonnet"), Some(version(1)));
    let numbers: Vec<u32> = told().versions.iter().map(|one| one.number).collect();
    assert_eq!(numbers, [2, 1]);
    assert_eq!(told().versions[0].usual_of, ["opus"]);
    assert_eq!(
        told().versions[1].in_use_by.as_deref(),
        Some(task.title.as_str())
    );
    let delete = |number| desk.work.delete_rules(&shop, number);
    assert_eq!(delete(1), Err(RulesNotKept::InUse));
    assert_eq!(delete(2), Err(RulesNotKept::InUse));
    desk.work
        .use_rules(&shop, "opus", UsualRules::Folder {})
        .unwrap();
    delete(2).unwrap();
    assert_eq!(told().next, 3);
    // Another worktree of the repository is the same project.
    let there = desk.work.saved_rules(&task.folder).unwrap();
    assert_eq!(there.versions.len(), 1);

    fs::write(shop.join("docs/style.md"), "\nsee @../../outside.md\n").unwrap();
    fs::write(desk.at("outside.md"), "outside").unwrap();
    let not_readable = FolderRules::NotReadable {
        file: "docs/style.md".into(),
        line: Some(2),
        why: WhyRulesNotRead::LeadsOutside,
    };
    assert_eq!(told().folder, not_readable);
    assert_eq!(desk.work.save_rules(&shop), Err(RulesNotKept::NotReadable));
}

#[test]
fn a_file_the_settings_keep_from_the_agent_is_in_no_version_and_in_no_copy() {
    let desk = Desk::with_rules("first");
    let shop = desk.at("shop");
    desk.saves();
    let denies = |text: &str| {
        fs::write(shop.join(".claude/denied"), text).unwrap();
        git(&shop, &["add", "-A"]);
        git(&shop, &["commit", "-qm", "deny"]);
    };
    denies("docs/**");
    let told = || desk.work.saved_rules(&shop).unwrap().folder;
    assert_eq!(
        told(),
        FolderRules::New {},
        "without the file it is another"
    );
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    let read = desk.read();
    assert!(
        read.contains("web first") && !read.contains("style first"),
        "{read}"
    );
    desk.leaves(task.id);

    denies("?");
    let unread = FolderRules::NotReadable {
        file: ".claude/denied".into(),
        line: None,
        why: WhyRulesNotRead::Unreadable,
    };
    assert_eq!(told(), unread);
    assert_eq!(desk.work.save_rules(&shop), Err(RulesNotKept::NotReadable));
    let StartAnswer::WithoutAgent { why, .. } = desk.start_on(Some("opus"), Some(version(1)))
    else {
        panic!("what is denied is not known")
    };
    let refused = Refusal::Rules {
        version: 1,
        why: RulesUnusable::SettingsUnread,
    };
    assert_eq!(why, UnopenedAgent::Folder(refused));
}

#[test]
fn what_was_written_in_a_copy_stays_and_the_task_says_so_until_it_is_gone() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    let copy = task.folder.join(COPY);
    fs::write(copy.join("CLAUDE.md"), "what the agent learned").unwrap();
    desk.work.list().unwrap();
    assert_eq!(desk.row(task.id).rules.unwrap().refused, None, "it runs");
    desk.ends(task.id);
    let told = || {
        let tasks = desk.work.list().unwrap();
        tasks[0].rules.as_ref().unwrap().refused
    };
    until(
        || told() == Some(RulesUnusable::CopyChanged),
        || format!("{:?}", told()),
    );
    let refused = |version| Refusal::Rules {
        version,
        why: RulesUnusable::CopyChanged,
    };
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), Err(refused(1)));
    desk.work.reads_the_folders_rules(task.id).unwrap();
    assert_eq!(desk.work.continue_with(task.id, "", SIZE), Err(refused(0)));
    assert_eq!(
        fs::read_to_string(copy.join("CLAUDE.md")).unwrap(),
        "what the agent learned"
    );
    fs::remove_dir_all(&copy).unwrap();
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    desk.wait_for_agent(task.id, Agent::Running);
}

#[test]
fn a_task_keeps_its_version_where_no_agent_can_begin() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    assert_eq!(
        desk.work.reads_the_folders_rules(task.id),
        Err(Refusal::AgentRuns)
    );
    assert_eq!(desk.row(task.id).rules.unwrap().version, 1);
    desk.leaves(task.id);
    let away = desk.at("away");
    fs::rename(&task.folder, &away).unwrap();
    assert!(desk.work.reads_the_folders_rules(task.id).is_err());
    fs::rename(&away, &task.folder).unwrap();
    assert_eq!(desk.row(task.id).rules.unwrap().version, 1);
}

#[test]
fn a_task_whose_folder_was_cleared_away_goes_on_with_its_own_version() {
    let desk = Desk::with_rules("first");
    desk.saves();
    let task = desk.runs_with(Some("opus"), Some(version(1)));
    desk.changes_rules("second");
    desk.leaves(task.id);
    let status = || git(&task.folder, &["status", "--porcelain", "--ignored"]);
    assert_eq!(status(), "", "nothing of the copy would be held");
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();

    tidying::clear_away(&desk, &task, 0);
    assert_eq!(desk.row(task.id).rules.unwrap().version, 1);
    let of = desk.work.task_worktree(task.id).unwrap();
    let turns = Turns::of_the_app();
    let turn = turns.wait([act_door::Claim::repository(&of.main)]).unwrap();
    assert_eq!(desk.work.make_again(&turn, &of), Ok(None));
    desk.work.set_tidied(task.id, None).unwrap();
    drop(turn);

    desk.goes_on(task.id, "and the title");
    assert!(desk.read().contains("web first"), "{}", desk.read());
    assert_eq!(git(&task.folder, &["status", "--porcelain"]), "");
    desk.leaves(task.id);
    assert_eq!(status(), "");
    assert_eq!(desk.row(task.id).rules.unwrap().version, 1);
}
