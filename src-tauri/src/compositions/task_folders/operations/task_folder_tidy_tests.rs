//! A task's folder cleared away and made again, as the page asks for it.

use std::fs;
use std::path::{Path, PathBuf};

use act_door::{CatalogueBuilder, Dispatched, Door, Turns};
use agent_accounts::{AccountId, Accounts};
use serde_json::{Value, json};
use started_work::{Ask, ForThisTask, Opens, ReportAsked, StartAnswer, StartedTask, StartedWork};
use terminal_host::{SignIns, Size, Terminals};
use test_acts::Acts;
use tokio::runtime::Builder;
use uuid::Uuid;

use super::super::register;
use crate::act_crash_tests::Scene;
use crate::compositions::task_folders::reads::Reads;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

const TIDY: &str = "task_folder_tidy";
const BRING_BACK: &str = "task_folder_bring_back";
const LET_GO: &str = "task_folder_let_go";
const SIZE: Size = Size { cols: 80, rows: 24 };

/// A repository `shop`, and the work started in it from a terminal alone.
struct Desk {
    root: TestFolder,
    work: StartedWork,
}

impl Desk {
    fn new() -> Self {
        let root = TestFolder::canonical("task-folders");
        for name in ["home", "records"] {
            fs::create_dir(root.join(name)).unwrap();
        }
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        fs::write(shop.join("note.md"), "one\n").unwrap();
        git(&shop, &["add", "."]);
        git(&shop, &["commit", "-qm", "one"]);
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/sh"));
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment: || std::env::vars_os().collect(),
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), SignIns::default());
        work.keep_in(&root.join("records"));
        Self { root, work }
    }

    fn shop(&self) -> PathBuf {
        self.root.join("shop")
    }

    /// A task with every kind of change in its folder, whose terminal still runs.
    fn started(&self) -> StartedTask {
        let ask = Ask {
            id: Uuid::new_v4(),
            repository: self.shop(),
            message: "Fix the shop".into(),
            branch: None,
            own: ForThisTask {
                opens: Opens::Shell,
                ..ForThisTask::default()
            },
            conversation: None,
            report: ReportAsked::No,
            ticket: None,
            account: AccountId::Terminal.into(),
            size: SIZE,
        };
        let task = match self.work.start(&Turns::shared_with_nobody(), &ask) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        };
        fs::write(task.folder.join("note.md"), "two\n").unwrap();
        git(&task.folder, &["add", "note.md"]);
        fs::write(task.folder.join("note.md"), "three\n").unwrap();
        fs::write(task.folder.join("새 것.md"), "new\n").unwrap();
        task
    }

    fn end(&self, task: &StartedTask) {
        self.work
            .end(&Turns::shared_with_nobody(), task.id)
            .unwrap();
    }

    fn rests(&self) -> StartedTask {
        let task = self.started();
        self.end(&task);
        task
    }

    fn catalogue(&self, door: Door) -> CatalogueBuilder {
        let mut catalogue = CatalogueBuilder::with_door(door);
        let reads = Reads::of(self.work.clone(), crate::WHAT_CLEARS_A_FOLDER);
        register(&mut catalogue, &reads);
        catalogue
    }

    fn acts(&self) -> Acts {
        let door = Door::with_log_in(self.root.join("log"), Turns::shared_with_nobody());
        Acts::of(self.catalogue(door), Builder::new_multi_thread(), || {
            MINT.caller()
        })
    }

    fn facts(&self, task: &StartedTask) -> Value {
        self.fetched("task_folder_facts", task)
    }

    fn branch_facts(&self, task: &StartedTask) -> Value {
        self.fetched("task_branch_facts", task)
    }

    /// The last press on a task, as a page sends it that showed the branch as it is now.
    fn last_of(&self, task: &StartedTask) -> Value {
        json!({ "task": task.id, "branchTip": self.branch_facts(task)["branch"]["tip"] })
    }

    /// A commit on the task's branch that is made from elsewhere, and its hash.
    fn goes_on(&self, task: &StartedTask) -> String {
        let shop = self.shop();
        let tree = git(&shop, &["write-tree"]);
        let args = [
            "commit-tree",
            tree.trim(),
            "-p",
            &task.branch,
            "-m",
            "later",
        ];
        let next = git(&shop, &args).trim().to_owned();
        let name = format!("refs/heads/{}", task.branch);
        git(&shop, &["update-ref", &name, &next]);
        next
    }

    fn let_go(&self, acts: &Acts, input: &Value) -> Value {
        let offer = acts.offer(LET_GO, input).unwrap();
        let ended = acts.pressed(&offer).unwrap();
        assert!(self.work.list().unwrap().is_empty(), "{ended}");
        ended[0]["did"].clone()
    }

    fn fetched(&self, name: &str, task: &StartedTask) -> Value {
        let catalogue = self.catalogue(Door::with_log_in(
            self.root.join("log"),
            Turns::shared_with_nobody(),
        ));
        let catalogue = catalogue.build().unwrap();
        let read = catalogue.dispatch(&MINT.caller(), name, &asked(task));
        let Ok(Dispatched::Pending(read)) = read else {
            panic!("it is a fetch");
        };
        let answer = tauri::async_runtime::block_on(read.run()).unwrap();
        serde_json::from_str(&answer.into_string()).unwrap()
    }

    fn row(&self, task: &StartedTask) -> StartedTask {
        let rows = self.work.list().unwrap();
        rows.into_iter().find(|row| row.id == task.id).unwrap()
    }
}

fn git(folder: &Path, args: &[&str]) -> String {
    let ended = std::process::Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(ended.status.success(), "git {args:?}");
    String::from_utf8_lossy(&ended.stdout).into_owned()
}

fn asked(task: &StartedTask) -> Value {
    json!({ "task": task.id })
}

fn press(acts: &Acts, act: &str, task: &StartedTask) -> Value {
    let offer = acts.offer(act, &asked(task)).unwrap();
    let ended = acts.pressed(&offer).unwrap();
    ended[0].clone()
}

fn changes(folder: &Path) -> [String; 3] {
    [
        git(folder, &["status", "--porcelain"]),
        git(folder, &["diff", "--cached"]),
        git(folder, &["diff"]),
    ]
}

pub(crate) fn tidy_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let task = desk.rests();
    Scene {
        catalogue: desk.catalogue(door),
        input: asked(&task),
        flips: task.folder,
        keeps: Box::new(desk),
    }
}

pub(crate) fn bring_back_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let task = desk.rests();
    let ended = press(&desk.acts(), TIDY, &task);
    assert_eq!(ended["kind"], "done", "{ended}");
    Scene {
        catalogue: desk.catalogue(door),
        input: asked(&task),
        flips: task.folder,
        keeps: Box::new(desk),
    }
}

pub(crate) fn let_go_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let task = desk.rests();
    let ended = press(&desk.acts(), TIDY, &task);
    assert_eq!(ended["kind"], "done", "{ended}");
    Scene {
        catalogue: desk.catalogue(door),
        input: desk.last_of(&task),
        flips: desk.shop().join(".git/refs/heads").join(&task.branch),
        keeps: Box::new(desk),
    }
}

#[test]
fn a_task_whose_folder_was_cleared_away_goes_for_good_with_its_branch_or_without() {
    for deletes_branch in [true, false] {
        let desk = Desk::new();
        let (acts, task) = (desk.acts(), desk.rests());
        git(&task.folder, &["commit", "-qm", "staged"]);
        let at = git(&task.folder, &["rev-parse", "HEAD"]);
        let goes = json!({ "kind": "goes", "tip": at.trim(), "onlyHere": 1, "isMadeHere": true });
        assert_eq!(
            desk.branch_facts(&task),
            json!({ "branch": goes, "heldOnly": 0 })
        );
        let asked_so = if deletes_branch {
            desk.last_of(&task)
        } else {
            json!({ "task": task.id, "branchTip": null })
        };
        assert_eq!(acts.offer(LET_GO, &asked_so), Err("task-folder-not-there"));
        press(&acts, TIDY, &task);
        assert_eq!(desk.let_go(&acts, &asked_so), "whole");
        let shop = desk.shop();
        assert_eq!(git(&shop, &["for-each-ref", "refs/atlas"]), "");
        let left = git(&shop, &["branch", "--list", &task.branch]);
        assert_eq!(left.is_empty(), deletes_branch, "{left}");
        assert_eq!(fs::read_dir(desk.root.join("records")).unwrap().count(), 0);
    }
}

#[test]
fn a_commit_the_person_was_not_told_of_keeps_the_task() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let told = desk.last_of(&task);
    press(&acts, TIDY, &task);
    let offer = acts.offer(LET_GO, &told).unwrap();
    let next = desk.goes_on(&task);
    let pressed = acts.pressed(&offer);
    assert!(
        !format!("{pressed:?}").contains("\"done\""),
        "since the offer: {pressed:?}"
    );
    assert_eq!(
        acts.offer(LET_GO, &told),
        Err("task-folder-went-on"),
        "since the question"
    );
    let shop = desk.shop();
    assert_eq!(git(&shop, &["rev-parse", &task.branch]).trim(), next);
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
}

#[test]
fn a_branch_that_is_open_elsewhere_by_now_stays_and_the_rest_goes() {
    for in_the_main_checkout in [true, false] {
        let desk = Desk::new();
        let (acts, task) = (desk.acts(), desk.rests());
        let told = desk.last_of(&task);
        press(&acts, TIDY, &task);
        let (shop, elsewhere) = (desk.shop(), desk.root.join("elsewhere"));
        if in_the_main_checkout {
            git(&shop, &["switch", "-q", &task.branch]);
        } else {
            let at = elsewhere.to_str().unwrap();
            git(&shop, &["worktree", "add", "-q", at, &task.branch]);
        }
        assert_eq!(desk.branch_facts(&task)["branch"]["kind"], "open");
        assert_eq!(desk.let_go(&acts, &told), "whole");
        assert_ne!(git(&shop, &["branch", "--list", &task.branch]), "");
        assert_eq!(git(&shop, &["for-each-ref", "refs/atlas"]), "");
    }
}

#[test]
fn commits_that_are_held_alone_are_told_before_they_go() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    git(&task.folder, &["commit", "-qam", "all"]);
    press(&acts, TIDY, &task);
    git(&desk.shop(), &["branch", "-qD", &task.branch]);
    let gone = json!({ "branch": { "kind": "gone" }, "heldOnly": 1 });
    assert_eq!(desk.branch_facts(&task), gone);
}

/// Atlas ended between the folder's other name and Git's forgetting the worktree.
#[test]
fn a_folder_cut_off_on_its_way_is_not_left_behind_unnamed() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let told = desk.last_of(&task);
    let kept = desk.root.join("kept-record");
    let record = git(&task.folder, &["rev-parse", "--absolute-git-dir"]);
    let record = PathBuf::from(record.trim());
    let copied = |from: &Path, to: &Path| {
        let done = std::process::Command::new("cp")
            .args(["-R", from.to_str().unwrap(), to.to_str().unwrap()])
            .status();
        assert!(done.unwrap().success());
    };
    let whole = desk.root.join("kept-folder");
    copied(&record, &kept);
    copied(&task.folder, &whole);
    press(&acts, TIDY, &task);
    let held = git(
        &desk.shop(),
        &["for-each-ref", "--format=%(objectname)", "refs/atlas"],
    );
    let name = task.folder.file_name().unwrap().to_str().unwrap();
    let moved = format!(".{name}.tidied-{}", &held[..12]);
    fs::create_dir_all(record.parent().unwrap()).unwrap();
    copied(&kept, &record);
    copied(&whole, &task.folder.with_file_name(&moved));
    let kept_branch = json!({ "task": task.id, "branchTip": null });
    for input in [&told, &kept_branch] {
        assert_eq!(acts.offer(LET_GO, input), Err("task-folder-cut-off"));
    }
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert!(task.folder.join("새 것.md").exists());
}

#[test]
fn a_task_s_folder_goes_and_comes_back_with_every_file_twice() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let before = changes(&task.folder);
    for _ in 0..2 {
        let facts = desk.facts(&task);
        assert_eq!(facts["uncommitted"]["files"], 2, "{facts}");
        assert_eq!(facts["goes"]["kind"], "folder", "{facts}");
        let offer = acts.offer(TIDY, &asked(&task)).unwrap();
        assert_eq!(offer["shown"]["files"], 2, "{offer}");
        let ended = acts.pressed(&offer).unwrap();
        assert_eq!(ended[0]["did"]["kind"], "whole", "{ended}");
        assert!(!task.folder.exists());
        let row = desk.row(&task);
        assert_eq!(row.tidied.map(|it| it.files), Some(2));
        assert!(!row.can_continue);

        let ended = press(&acts, BRING_BACK, &task);
        assert_eq!(ended["did"]["kind"], "whole", "{ended}");
        assert_eq!(changes(&task.folder), before);
        assert_eq!(desk.row(&task).tidied, None);
        assert_eq!(git(&desk.shop(), &["for-each-ref", "refs/atlas"]), "");
    }
    desk.work.open_terminal(task.id, SIZE).unwrap();
    desk.end(&task);
}

#[test]
fn task_folder_tidy_changes_nothing_that_changed_since_the_offer() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let offer = acts.offer(TIDY, &asked(&task)).unwrap();
    fs::write(task.folder.join("later.md"), "later\n").unwrap();
    let before = changes(&task.folder);
    let told = acts.pressed(&offer);
    assert!(!format!("{told:?}").contains("\"done\""), "{told:?}");
    assert_eq!(changes(&task.folder), before);
    assert_eq!(desk.row(&task).tidied, None);
    assert_eq!(git(&desk.shop(), &["for-each-ref", "refs/atlas"]), "");
}

#[test]
fn a_task_that_runs_or_holds_what_git_does_not_keeps_its_folder() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.started());
    assert_eq!(
        acts.offer(TIDY, &asked(&task)),
        Err("task-folder-in-use"),
        "its terminal runs"
    );
    // The question that would end it names what goes before anything ends.
    let facts = desk.facts(&task);
    assert_eq!(facts["uncommitted"]["files"], 2, "{facts}");
    assert_eq!(
        facts["goes"],
        json!({ "kind": "folder", "ignored": { "files": 0, "named": { "paths": [], "more": 0 } } })
    );
    let env = task.folder.join(".env.local");
    fs::write(&env, "KEY=1\n").unwrap();
    assert_eq!(desk.facts(&task)["goes"]["why"]["kind"], "secret");
    fs::remove_file(&env).unwrap();
    desk.end(&task);
    let exclude = desk.shop().join(".git/info");
    fs::create_dir_all(&exclude).unwrap();
    fs::write(exclude.join("exclude"), ".env\n").unwrap();
    fs::write(task.folder.join(".env"), "KEY=1\n").unwrap();
    assert_eq!(acts.offer(TIDY, &asked(&task)), Err("task-folder-stays"));
    let facts = desk.facts(&task);
    assert_eq!(facts["goes"]["why"]["kind"], "secret", "{facts}");
    assert_eq!(facts["goes"]["why"]["named"]["paths"], json!([".env"]));
    assert!(!facts.to_string().contains("KEY"));
    fs::write(exclude.join("exclude"), "").unwrap();
    assert_eq!(acts.offer(TIDY, &asked(&task)), Err("task-folder-stays"));
    let facts = desk.facts(&task);
    assert_eq!(facts["goes"]["why"]["named"]["paths"], json!([".env"]));
    let held = git(&desk.shop(), &["for-each-ref", "refs/atlas/"]);
    assert_eq!(held, "", "no commit has it");

    let back = acts.offer(BRING_BACK, &asked(&task));
    assert_eq!(back, Err("task-folder-not-there"), "nothing is held");
    let nobody = json!({ "task": Uuid::nil() });
    assert_eq!(acts.offer(TIDY, &nobody), Err("task-folder-not-there"));
}

/// Git shows neither, and nothing else would tell the person that they are gone.
#[test]
fn a_file_git_is_told_to_pass_over_keeps_the_folder_and_an_ignored_one_is_held() {
    let desk = Desk::new();
    fs::write(desk.shop().join(".gitignore"), "notes/\n").unwrap();
    git(&desk.shop(), &["add", "."]);
    git(&desk.shop(), &["commit", "-qm", "ignore"]);
    fs::create_dir(desk.shop().join("notes")).unwrap();
    fs::write(desk.shop().join("notes/old.md"), "old\n").unwrap();
    let (acts, task) = (desk.acts(), desk.rests());
    git(&task.folder, &["checkout", "-q", "HEAD", "--", "."]);
    fs::remove_file(task.folder.join("새 것.md")).unwrap();
    git(
        &task.folder,
        &["update-index", "--skip-worktree", "note.md"],
    );
    fs::write(task.folder.join("note.md"), "mine alone\n").unwrap();
    assert_eq!(acts.offer(TIDY, &asked(&task)), Err("task-folder-stays"));
    let facts = desk.facts(&task);
    assert_eq!(facts["goes"]["why"]["named"]["paths"], json!(["note.md"]));
    git(
        &task.folder,
        &["update-index", "--no-skip-worktree", "note.md"],
    );
    git(&task.folder, &["checkout", "-q", "HEAD", "--", "."]);

    fs::create_dir(task.folder.join("notes")).unwrap();
    let mine = task.folder.join("notes/only here.md");
    fs::write(&mine, "a day of work\n").unwrap();
    let facts = desk.facts(&task);
    assert_eq!(
        facts["goes"],
        json!({ "kind": "folder", "ignored": { "files": 1, "named": { "paths": ["notes/only here.md"], "more": 0 } } })
    );
    assert_eq!(press(&acts, TIDY, &task)["did"]["kind"], "whole");
    assert!(!mine.exists());
    assert_eq!(desk.row(&task).tidied.map(|it| it.files), Some(1));
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert_eq!(fs::read_to_string(&mine).unwrap(), "a day of work\n");
}

#[test]
fn a_task_taken_off_the_list_since_the_offer_keeps_its_folder() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let offer = acts.offer(TIDY, &asked(&task)).unwrap();
    desk.work.set_aside(task.id).unwrap();
    let told = acts.pressed(&offer);
    assert!(!format!("{told:?}").contains("\"done\""), "{told:?}");
    assert!(task.folder.exists());
    assert_eq!(git(&desk.shop(), &["for-each-ref", "refs/atlas"]), "");
}

/// The line says still that files are held, and Git has let go of them or they went on in the folder.
#[test]
fn a_press_cut_off_before_its_line_was_written_leaves_no_dead_end() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    press(&acts, TIDY, &task);
    let told = desk.work.task_worktree(task.id).unwrap().tidied;
    press(&acts, BRING_BACK, &task);
    desk.work.set_tidied(task.id, told.clone()).unwrap();
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");

    desk.work.set_tidied(task.id, told).unwrap();
    fs::write(task.folder.join("더.md"), "went on\n").unwrap();
    assert_eq!(press(&acts, TIDY, &task)["did"]["kind"], "whole");
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert!(task.folder.join("더.md").exists());
    assert_eq!(desk.row(&task).tidied, None);
}

#[test]
fn a_task_without_changes_loses_its_folder_alone_and_leaves_the_list() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    git(&task.folder, &["add", "-A"]);
    git(&task.folder, &["commit", "-qm", "all"]);
    assert_eq!(press(&acts, TIDY, &task)["did"]["kind"], "whole");
    assert_eq!(desk.row(&task).tidied.map(|it| it.files), Some(0));
    git(&desk.shop(), &["branch", "-qD", &task.branch]);
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    let text = fs::read_to_string(task.folder.join("note.md")).unwrap();
    assert_eq!(text, "three\n", "its commits came back with the branch");
}

#[test]
fn files_that_others_stand_in_the_way_of_stay_held_and_are_said_to_be() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    press(&acts, TIDY, &task);
    let folder = task.folder.to_str().unwrap();
    let shop = desk.shop();
    git(&shop, &["worktree", "add", "-q", folder, &task.branch]);
    fs::write(task.folder.join("새 것.md"), "somebody else\n").unwrap();
    let ended = press(&acts, BRING_BACK, &task);
    let held = json!({ "kind": "files-held", "files": 2 });
    assert_eq!(ended["did"], held, "{ended}");
    assert_eq!(desk.row(&task).tidied.map(|it| it.files), Some(2));
    assert_eq!(
        press(&acts, TIDY, &task)["failure"]["code"],
        "task-folder-holds-others",
        "what is held is not written over"
    );
    fs::remove_file(task.folder.join("새 것.md")).unwrap();
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert_eq!(desk.row(&task).tidied, None);
}

#[test]
fn a_branch_taken_elsewhere_and_a_line_nobody_can_write_stop_the_press() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let allow = |mode| {
        let mode = std::os::unix::fs::PermissionsExt::from_mode(mode);
        fs::set_permissions(desk.root.join("records"), mode).unwrap();
    };
    let before = changes(&task.folder);
    allow(0o555);
    let ended = press(&acts, TIDY, &task);
    allow(0o755);
    assert_eq!(ended["failure"]["code"], "task-folder-not-saved", "{ended}");
    assert_eq!(changes(&task.folder), before);

    press(&acts, TIDY, &task);
    let elsewhere = desk.root.join("elsewhere");
    let shop = desk.shop();
    let at = elsewhere.to_str().unwrap();
    git(&shop, &["worktree", "add", "-q", at, &task.branch]);
    assert_eq!(
        acts.offer(BRING_BACK, &asked(&task)),
        Err("task-folder-branch-elsewhere")
    );
}

/// Atlas ended right after Git made the folder again and the repository's hook wrote in it.
#[test]
fn a_press_cut_off_while_the_folder_was_made_ends_well_at_the_next() {
    let desk = Desk::new();
    let exclude = desk.shop().join(".git/info");
    fs::create_dir_all(&exclude).unwrap();
    fs::write(exclude.join("exclude"), "gen/\n").unwrap();
    let hook = desk.shop().join(".git/hooks/post-checkout");
    fs::create_dir_all(hook.parent().unwrap()).unwrap();
    fs::write(&hook, "#!/bin/sh\nmkdir -p gen; echo hook > gen/out.js\n").unwrap();
    fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let (acts, task) = (desk.acts(), desk.rests());
    let made = task.folder.join("gen/out.js");
    fs::write(&made, "mine\n").unwrap();
    let before = changes(&task.folder);
    assert_eq!(press(&acts, TIDY, &task)["did"]["kind"], "whole");
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert_eq!(fs::read_to_string(&made).unwrap(), "mine\n");

    assert_eq!(press(&acts, TIDY, &task)["did"]["kind"], "whole");
    let mut told = desk.work.task_worktree(task.id).unwrap().tidied.unwrap();
    told.comes_back = true;
    desk.work.set_tidied(task.id, Some(told)).unwrap();
    let at = task.folder.to_string_lossy();
    git(&desk.shop(), &["worktree", "add", "-q", &at, &task.branch]);
    assert_eq!(fs::read_to_string(&made).unwrap(), "hook\n");
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert_eq!(fs::read_to_string(&made).unwrap(), "mine\n");
    assert_eq!(changes(&task.folder), before);
    assert_eq!(desk.row(&task).tidied, None);
}

#[test]
fn a_repository_below_a_tracked_folder_keeps_the_task_s_folder() {
    let desk = Desk::new();
    let (acts, task) = (desk.acts(), desk.rests());
    let pkg = task.folder.join("pkg");
    fs::create_dir(&pkg).unwrap();
    fs::write(pkg.join("a.txt"), "a\n").unwrap();
    git(&task.folder, &["add", "-A"]);
    git(&task.folder, &["commit", "-qm", "pkg"]);
    test_git_settings::repository(&pkg, &test_git_settings::TESTER);
    assert_eq!(acts.offer(TIDY, &asked(&task)), Err("task-folder-stays"));
    let why = desk.facts(&task)["goes"]["why"].clone();
    assert_eq!(why["kind"], "cannot-hold", "{why}");
    assert_eq!(why["named"]["paths"], json!(["pkg/.git"]));
}

/// Every file came back, and Atlas ended before the line said so.
#[test]
fn a_press_cut_off_once_all_is_back_takes_nothing_out_again() {
    let desk = Desk::new();
    let exclude = desk.shop().join(".git/info");
    fs::create_dir_all(&exclude).unwrap();
    fs::write(exclude.join("exclude"), "gen/\n").unwrap();
    let (acts, task) = (desk.acts(), desk.rests());
    let made = task.folder.join("gen/mine.txt");
    fs::create_dir(made.parent().unwrap()).unwrap();
    fs::write(&made, "mine\n").unwrap();
    let cut_off = || {
        press(&acts, TIDY, &task);
        let mut told = desk.work.task_worktree(task.id).unwrap().tidied.unwrap();
        assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
        git(&desk.shop(), &["update-ref", &told.name, told.points_at()]);
        told.comes_back = true;
        desk.work.set_tidied(task.id, Some(told)).unwrap();
    };
    cut_off();
    let before = changes(&task.folder);
    assert_eq!(press(&acts, BRING_BACK, &task)["did"]["kind"], "whole");
    assert_eq!(changes(&task.folder), before);
    assert_eq!(fs::read_to_string(&made).unwrap(), "mine\n");
    assert_eq!(desk.row(&task).tidied, None);

    cut_off();
    fs::write(task.folder.join("새 것.md"), "worked on since\n").unwrap();
    for _ in 0..2 {
        let ended = press(&acts, BRING_BACK, &task);
        assert_eq!(ended["did"]["kind"], "files-held", "{ended}");
        assert_eq!(changes(&task.folder), before);
        let text = fs::read_to_string(task.folder.join("새 것.md")).unwrap();
        assert_eq!(text, "worked on since\n");
        assert_eq!(fs::read_to_string(&made).unwrap(), "mine\n");
    }
}
