//! Steps kept and taken back with the real Git, in practice repositories. Scripts stand in for the agents.

#![cfg(unix)]
#![expect(
    clippy::unwrap_used,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test fails by panicking and plays the agents with a shell"
)]

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use agent_steps::{
    Becomes, CallWrites, Plan, Settings, Step, StepDesk, StepId, TakenBack, WatchedTalk, What,
    WhyLeft, WhyNotTaken,
};
use tempfile::TempDir;
use uuid::Uuid;

struct Practice {
    root: TempDir,
    desk: Arc<StepDesk>,
}

fn lines(name: &str) -> String {
    (1..=40).map(|at| format!("{name} line {at}\n")).collect()
}

fn sh(folder: &Path, script: &str) -> String {
    let ended = Command::new("sh")
        .args(["-ec", script])
        .current_dir(folder)
        .output();
    let ended = ended.unwrap();
    let said = String::from_utf8_lossy(&ended.stderr);
    assert!(ended.status.success(), "{script}: {said}");
    String::from_utf8(ended.stdout).unwrap()
}

/// Changes line `at` of a file as a command does.
fn over(file: &str, at: usize, word: &str) -> String {
    format!("sed 's/line {at}$/line {at} {word}/' {file} > x.tmp; cat x.tmp > {file}; rm x.tmp")
}

fn desk_in(root: &Path) -> Arc<StepDesk> {
    Arc::new(StepDesk::new(Settings {
        folder: root.join("kept"),
        indexes: root.join("indexes"),
        environment: || std::env::vars_os().collect(),
        is_withheld: |name| name.contains(".env") || name.ends_with(".key"),
    }))
}

impl Practice {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let shop = root.path().join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        for name in ["a.txt", "b.txt", "deep/c.txt"] {
            fs::create_dir_all(shop.join("deep")).unwrap();
            fs::write(shop.join(name), lines(name)).unwrap();
        }
        fs::write(shop.join("run.sh"), "echo hi\n").unwrap();
        fs::write(shop.join(".gitignore"), "out/\n").unwrap();
        sh(
            &shop,
            "git add -A; GIT_COMMITTER_DATE='2020-01-01T00:00:00Z' git commit -qm start",
        );
        let desk = desk_in(root.path());
        Self { root, desk }
    }

    fn shop(&self) -> PathBuf {
        self.root.path().join("shop")
    }

    fn agent(&self, name: &str, folder: &Path) -> WatchedTalk {
        self.desk.watches(Uuid::new_v4(), name, folder)
    }

    fn steps(&self) -> Vec<Step> {
        self.desk.steps(&self.shop().join(".git"))
    }

    fn of(&self, agent: &str) -> HashSet<StepId> {
        let steps = self.steps().into_iter();
        let ours = steps.filter(|step| step.of().is_some_and(|of| of.agent == agent));
        ours.map(|step| step.id).collect()
    }

    fn plan(&self, picked: &HashSet<StepId>) -> Plan {
        self.desk.plan(&self.shop(), picked).unwrap()
    }

    fn take(&self, picked: &HashSet<StepId>) -> TakenBack {
        self.desk.take_back(&self.plan(picked)).unwrap()
    }

    fn text(&self, name: &str) -> String {
        fs::read_to_string(self.shop().join(name)).unwrap()
    }

    fn status(&self) -> String {
        sh(&self.shop(), "git status --porcelain --untracked-files=all")
    }
}

fn runs(agent: &WatchedTalk, folder: &Path, script: &str) {
    let call = Uuid::new_v4().to_string();
    agent.before(&call, &CallWrites::Anything);
    sh(folder, script);
    agent.ended(&call);
}

fn left(plan: &Plan) -> Vec<(&str, &WhyLeft)> {
    let left = plan.files.iter().filter_map(|file| match &file.becomes {
        Becomes::Left(why) => Some((&*file.path, why)),
        _ => None,
    });
    left.collect()
}

#[test]
fn a_request_goes_back_whole_whether_a_command_or_a_tool_wrote() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let writes = CallWrites::These(vec!["a.txt".into()]);
    agent.before("edit", &writes);
    fs::write(shop.join("a.txt"), "by a tool\n").unwrap();
    agent.ended("edit");
    let script = "rm deep/c.txt; mkdir -p new/er; echo n > new/er/n.txt; mv a.txt moved.txt; chmod +x run.sh";
    runs(
        &agent,
        &shop,
        &format!("{}; {script}", over("b.txt", 5, "FIVE")),
    );
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(left(&plan), []);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "");
    assert!(
        !shop.join("new").exists(),
        "a folder that came with it is gone as well"
    );
}

#[test]
fn what_another_agent_and_the_person_wrote_in_the_same_file_stays() {
    let practice = Practice::new();
    let shop = practice.shop();
    let (claude, codex) = (
        practice.agent("claude", &shop),
        practice.agent("codex", &shop),
    );
    runs(&claude, &shop, &over("a.txt", 3, "CLAUDE"));
    sh(&shop, &over("a.txt", 20, "PERSON"));
    runs(&codex, &shop, &over("a.txt", 35, "CODEX"));
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(!text.contains("CLAUDE") && text.contains("PERSON") && text.contains("CODEX"));
}

#[test]
fn a_file_changed_again_on_the_same_line_is_left_and_names_who_did_it() {
    let practice = Practice::new();
    let shop = practice.shop();
    let (claude, codex) = (
        practice.agent("claude", &shop),
        practice.agent("codex", &shop),
    );
    runs(
        &claude,
        &shop,
        &format!(
            "{}; {}",
            over("a.txt", 3, "CLAUDE"),
            over("b.txt", 9, "CLAUDE")
        ),
    );
    runs(
        &codex,
        &shop,
        &over("a.txt", 3, "CLAUDE").replace("line 3$/line 3 CLAUDE/", "3 CLAUDE$/3 CODEX/"),
    );
    let before = practice.text("a.txt");
    assert!(before.contains("3 CODEX"));
    let plan = practice.plan(&practice.of("claude"));
    let by = practice.of("codex").into_iter().collect();
    assert_eq!(left(&plan), [("a.txt", &WhyLeft::ChangedSince { by })]);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("a.txt"), before);
    assert_eq!(practice.text("b.txt"), lines("b.txt"));
    let both = &practice.of("claude") | &practice.of("codex");
    practice.take(&both);
    assert_eq!(practice.text("a.txt"), lines("a.txt"));
}

#[test]
fn of_two_calls_at_once_only_what_a_tool_named_is_anybodys() {
    let practice = Practice::new();
    let shop = practice.shop();
    let (claude, codex) = (
        practice.agent("claude", &shop),
        practice.agent("codex", &shop),
    );
    claude.before("edit", &CallWrites::These(vec![shop.join("a.txt")]));
    codex.before("run", &CallWrites::Anything);
    let both = format!(
        "{}; {}; echo x > whose.txt",
        over("a.txt", 3, "CLAUDE"),
        over("b.txt", 3, "CODEX")
    );
    sh(&shop, &both);
    claude.ended("edit");
    sh(&shop, "echo y > later.txt");
    codex.ended("run");
    let steps = practice.steps();
    let names = |agent: &str| {
        let mut ours: Vec<&str> = Vec::new();
        let mut unsure: Vec<&str> = Vec::new();
        for step in steps
            .iter()
            .filter(|step| step.of().unwrap().agent == agent)
        {
            ours.extend(step.files.iter().map(|file| &*file.path));
            unsure.extend(step.untold.of_others_too.iter().map(String::as_str));
        }
        (ours, unsure)
    };
    // The command alone could have written the other two, as the tool says that it wrote one file.
    assert_eq!(names("claude"), (vec!["a.txt"], vec![]));
    assert_eq!(
        names("codex"),
        (vec!["b.txt", "whose.txt", "later.txt"], vec!["a.txt"])
    );
}

#[test]
fn two_commands_at_once_leave_nobody_who_can_tell() {
    let practice = Practice::new();
    let shop = practice.shop();
    let (claude, codex) = (
        practice.agent("claude", &shop),
        practice.agent("codex", &shop),
    );
    claude.before("one", &CallWrites::Anything);
    sh(&shop, "echo a > alone.txt");
    codex.before("two", &CallWrites::Anything);
    sh(&shop, "echo b > both.txt");
    claude.ended("one");
    codex.ended("two");
    let steps = practice.steps();
    let files: Vec<&str> = steps
        .iter()
        .flat_map(|step| &step.files)
        .map(|file| &*file.path)
        .collect();
    assert_eq!(
        files,
        ["alone.txt"],
        "before the second one began it was the first one's"
    );
    let unsure = steps
        .iter()
        .map(|step| step.untold.of_others_too.len())
        .sum::<usize>();
    assert_eq!(unsure, 2);
}

#[test]
fn a_commit_stays_and_the_way_back_is_a_change_like_any_other() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, &over("a.txt", 3, "CLAUDE"));
    runs(&agent, &shop, "git commit -qam one");
    runs(
        &agent,
        &shop,
        &format!(
            "{}; git commit -qa --amend -m two",
            over("b.txt", 3, "CLAUDE")
        ),
    );
    let head = sh(&shop, "git rev-parse HEAD");
    practice.take(&practice.of("claude"));
    assert_eq!(sh(&shop, "git rev-parse HEAD"), head);
    assert_eq!(practice.status(), " M a.txt\n M b.txt\n");
    assert_eq!(practice.text("a.txt"), lines("a.txt"));
}

#[test]
fn what_a_command_brought_in_from_git_is_not_its_own() {
    let practice = Practice::new();
    let shop = practice.shop();
    let made = "GIT_COMMITTER_DATE='2020-01-01T00:00:00Z'";
    let theirs = format!(
        "git switch -qc team; {}; {}; {made} git commit -qam team; git switch -q main",
        over("b.txt", 8, "TEAM"),
        over("a.txt", 30, "TEAM")
    );
    sh(&shop, &theirs);
    let agent = practice.agent("claude", &shop);
    runs(
        &agent,
        &shop,
        &format!(
            "git merge -q --ff-only team; {}",
            over("a.txt", 3, "CLAUDE")
        ),
    );
    let step = practice.steps().remove(0);
    assert_eq!(step.untold.from_git, 1);
    practice.take(&practice.of("claude"));
    assert_eq!(
        practice.status(),
        "",
        "the commit of the others stands whole"
    );
    runs(&agent, &shop, "git switch -q -C other HEAD~1");
    assert!(
        practice.steps().iter().all(|step| step.files.len() < 2),
        "a switch changes nothing"
    );
}

#[test]
fn the_work_of_two_worktrees_goes_from_the_project_once_both_are_merged_and_gone() {
    let practice = Practice::new();
    let shop = practice.shop();
    let folder = |name: &str| practice.root.path().join(name);
    sh(
        &shop,
        "git worktree add -q -b one ../one; git worktree add -q -b two ../two",
    );
    for (agent, name, line) in [
        ("claude", "one", 3),
        ("codex", "two", 30),
        ("other", "two", 12),
    ] {
        let agent_there = practice.agent(agent, &folder(name));
        let words = over("a.txt", line, &agent.to_uppercase());
        runs(
            &agent_there,
            &folder(name),
            &format!("{words}; echo x > {agent}.txt; git add -A; git commit -qm x"),
        );
    }
    for name in ["one", "two"] {
        sh(
            &shop,
            &format!(
                "git merge -q --squash {name}; git commit -qm {name}; git worktree remove --force ../{name}"
            ),
        );
    }
    sh(
        &shop,
        &format!("{}; git commit -qam mine", over("a.txt", 20, "PERSON")),
    );
    let ticket = &practice.of("claude") | &practice.of("codex");
    let plan = practice.plan(&ticket);
    assert_eq!(left(&plan), []);
    practice.desk.take_back(&plan).unwrap();
    let text = practice.text("a.txt");
    assert!(!text.contains("CLAUDE") && !text.contains("CODEX"));
    assert!(text.contains("OTHER") && text.contains("PERSON"));
    assert!(!shop.join("claude.txt").exists() && shop.join("other.txt").exists());
    assert!(
        !fs::read_dir(folder("kept"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path()
            .join("merges")
            .exists()
    );
}

#[test]
fn a_secret_name_an_ignored_file_and_a_large_one_are_never_copied() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let script = "echo TOPSECRETWORD > .env; echo TOPSECRETWORD > my.key; mkdir out; echo TOPSECRETWORD > out/x; \
                  head -c 9000000 /dev/zero > big.bin; printf 'a\\0b' > small.bin; ln -s a.txt link";
    runs(&agent, &shop, script);
    let step = practice.steps().remove(0);
    assert_eq!(step.untold.secret_names, 2);
    let kept = sh(practice.root.path(), "grep -rl TOPSECRETWORD kept || true");
    assert_eq!(kept, "");
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(left(&plan), [("big.bin", &WhyLeft::NotCopied)]);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "?? .env\n?? big.bin\n?? my.key\n");
}

#[test]
fn a_way_back_is_taken_back_in_turn_and_outlives_the_app() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(
        &agent,
        &shop,
        &format!("{}; rm b.txt; echo n > n.txt", over("a.txt", 3, "CLAUDE")),
    );
    drop(agent);
    let wanted = practice.status();
    let work = practice.of("claude");
    let Practice { root, desk } = practice;
    drop(desk);
    let practice = Practice {
        desk: desk_in(root.path()),
        root,
    };
    let back = practice.take(&work).step.unwrap();
    assert_eq!(practice.status(), "");
    assert!(
        practice.plan(&work).files.is_empty(),
        "nothing of it stands any more"
    );
    practice.take(&HashSet::from([back]));
    assert_eq!(practice.status(), wanted);
    let what = &practice.steps()[1].what;
    assert!(matches!(what, What::TakenBack { steps } if steps.len() == 1));
    practice.take(&work);
    assert_eq!(practice.status(), "", "and again");
}

#[test]
fn nothing_is_written_while_an_agent_works_or_over_a_file_that_moved() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(
        &agent,
        &shop,
        &format!(
            "{}; {}",
            over("a.txt", 3, "CLAUDE"),
            over("b.txt", 3, "CLAUDE")
        ),
    );
    let plan = practice.plan(&practice.of("claude"));
    agent.before("next", &CallWrites::Anything);
    assert_eq!(practice.desk.take_back(&plan), Err(WhyNotTaken::AgentWorks));
    agent.ended("next");
    sh(&shop, &over("a.txt", 30, "PERSON"));
    let taken = practice.desk.take_back(&plan).unwrap();
    let moved: Vec<bool> = taken.files.iter().map(|file| file.has_moved).collect();
    assert_eq!(moved, [true, false]);
    assert!(practice.text("a.txt").contains("PERSON"));
    sh(
        &shop,
        "git checkout -q -- .; git switch -qc side; git commit -q --allow-empty -m s; echo z >> a.txt; git commit -qam z; \
               git switch -q main; echo y >> a.txt; git commit -qam y; git merge side >/dev/null || true",
    );
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(
        practice.desk.take_back(&plan),
        Err(WhyNotTaken::GitIsAtWork)
    );
}

#[test]
fn the_ends_of_lines_come_back_as_they_were_on_the_disk() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(
        &shop,
        "echo 'w.txt text eol=crlf' > .gitattributes; printf 'one\\r\\ntwo\\r\\n' > w.txt; git add -A; git commit -qm w",
    );
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "printf 'one\\r\\nTWO\\r\\n' > w.txt");
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("w.txt"), "one\r\ntwo\r\n");
}

/// The one file that holds the steps of the shop.
fn step_file(practice: &Practice) -> PathBuf {
    let kept = fs::read_dir(practice.root.path().join("kept")).unwrap();
    let mut files = kept.map(|entry| entry.unwrap().path().join("steps.jsonl"));
    files.find(|file| file.is_file()).unwrap()
}

#[test]
fn a_newer_step_is_kept_as_it_is() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo new > new.txt");
    drop(agent);
    let file = step_file(&practice);
    let ours = fs::read_to_string(&file).unwrap();
    let newer = "{\"format\":2,\"span\":{\"of\":\"a later Atlas\"}}\n";
    let old = ours.replace("\"endedAt\":", "\"endedAt\":1,\"was\":");
    assert_ne!(old, ours);
    fs::write(&file, format!("{newer}{old}")).unwrap();
    let Practice { root, desk } = practice;
    drop(desk);

    let desk = desk_in(root.path());
    desk.tidy();
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        newer,
        "ours was past its days"
    );
    assert_eq!(desk.steps(&shop.join(".git")), []);
    drop(desk);
    fs::write(&file, "").unwrap();
    desk_in(root.path()).tidy();
    assert!(!file.exists(), "nothing is kept, so the folder goes too");
}

/// Numbers that are the same on every run.
struct Dice(u64);

impl Dice {
    fn below(&mut self, most: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from((self.0 >> 33) % most as u64).unwrap()
    }
}

#[test]
fn whatever_the_order_no_line_of_another_is_lost_and_none_of_the_picked_stays() {
    let mut taken = 0;
    for seed in 1..=8 {
        let practice = Practice::new();
        let shop = practice.shop();
        let mut dice = Dice(seed);
        let agents = ["A", "B"].map(|name| practice.agent(name, &shop));
        let mut number = 0;
        for _ in 0..12 {
            let who = dice.below(3);
            let name = ["a.txt", "b.txt"][dice.below(2)];
            let mut text: Vec<String> = practice.text(name).lines().map(str::to_owned).collect();
            let at = dice.below(text.len());
            number += 1;
            let line = format!("[{}#{number}]", ["A", "B", "P"][who]);
            match dice.below(3) {
                0 => text.insert(at, line),
                1 => text[at] = line,
                _ => drop(text.remove(at)),
            }
            let write = || fs::write(shop.join(name), text.join("\n") + "\n").unwrap();
            if let Some(agent) = agents.get(who) {
                agent.before("call", &CallWrites::Anything);
                write();
                agent.ended("call");
            } else {
                write();
            }
        }
        let picked = practice.of("A");
        let plan = practice.plan(&picked);
        let before = ["a.txt", "b.txt"].map(|name| (name, practice.text(name)));
        practice.desk.take_back(&plan).unwrap();
        for (name, before) in before {
            let now = practice.text(name);
            if left(&plan).iter().any(|(path, _)| *path == name) {
                assert_eq!(now, before);
                continue;
            }
            taken += 1;
            assert!(!now.contains("[A#"), "seed {seed}: {now}");
            let others = before
                .lines()
                .filter(|line| line.starts_with('[') && !line.starts_with("[A#"));
            for line in others {
                assert!(now.contains(line), "seed {seed} lost {line}");
            }
        }
    }
    assert!(taken >= 4, "too many were left to prove a thing: {taken}");
}
