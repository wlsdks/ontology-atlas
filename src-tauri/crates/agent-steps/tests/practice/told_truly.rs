//! What the page is told of the steps is what the folder says.

use std::collections::HashSet;
use std::fs;
use std::thread::sleep;
use std::time::Duration;

use crate::stand_in::{Practice, desk_in, desk_with, left, lines, over, runs, sh, size_kept};
use agent_steps::{CallWrites, Limits, StepId, WhyLeft, WhyNotTaken};
use confined_files::fault_points::{Fault, FaultRun};

#[test]
fn a_change_that_git_brought_back_can_be_taken_back_again() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let words = over("a.txt", 3, "CLAUDE");
    runs(
        &agent,
        &shop,
        &format!("{words}; echo n > n.txt; git add -A; git commit -qm x"),
    );
    let work = practice.of("claude");
    practice.take(&work);
    assert!(practice.plan(&work).files.is_empty());
    sh(&shop, &over("a.txt", 30, "PERSON"));
    assert!(practice.plan(&work).files.is_empty(), "it is still undone");
    sh(&shop, "git restore --source=HEAD --staged --worktree .");
    let steps = practice.steps();
    let standing = practice.desk.standing(&shop, &steps);
    assert!(!standing.is_taken_back(steps[0].id, "a.txt"));
    assert_eq!(practice.plan(&work).files.len(), 2);
    practice.take(&work);
    assert_eq!(practice.text("a.txt"), lines("a.txt"));
}

#[test]
fn what_is_undone_in_one_folder_still_stands_in_another() {
    let practice = Practice::new();
    let shop = practice.shop();
    let one = practice.root.path().join("one");
    sh(&shop, "git worktree add -q -b one ../one");
    let agent = practice.agent("claude", &one);
    let words = over("a.txt", 3, "CLAUDE");
    runs(&agent, &one, &format!("{words}; git commit -qam x"));
    sh(&shop, "git merge -q --ff-only one");
    let work = practice.of("claude");
    let there = practice.desk.plan(&one, &work).unwrap();
    practice.desk.take_back(&there).unwrap();
    assert_eq!(practice.plan(&work).files.len(), 1);
    practice.take(&work);
    assert_eq!(practice.text("a.txt"), lines("a.txt"));
}

#[test]
fn wherever_a_way_back_is_cut_short_the_next_one_goes_on_and_nothing_is_lost() {
    let mut at = 0;
    loop {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        let names = ["a.txt", "b.txt", "n.txt"];
        let words = format!(
            "{}; {}; echo n > n.txt",
            over("a.txt", 3, "CLAUDE"),
            over("b.txt", 3, "CLAUDE")
        );
        runs(&agent, &shop, &words);
        drop(agent);
        let work = practice.of("claude");
        let read = || names.map(|name| fs::read_to_string(shop.join(name)).ok());
        let changed = read();
        let plan = practice.plan(&work);
        let dies = FaultRun::under(practice.root.path(), at, Fault::Dies);
        let _ = practice.desk.take_back(&plan);
        let is_over = dies.reached().is_none();
        drop(dies);
        // Atlas starts anew.
        let Practice { root, desk } = practice;
        drop(desk);
        let desk = desk_in(root.path());
        let practice = Practice { root, desk };
        let cut = read();
        let steps = practice.steps();
        let ways_back: HashSet<StepId> = steps.iter().skip(1).map(|step| step.id).collect();
        if cut != changed {
            assert_eq!(ways_back.len(), 1, "at {at}: files went with no way back");
            practice.take(&ways_back);
            assert_eq!(read(), changed, "at {at}: all of it came back");
        }
        practice.take(&work);
        let status = practice.status();
        // What a write that was cut short leaves goes with a later one.
        let left = status.lines().filter(|line| !line.contains("oatlas-tmp"));
        assert_eq!(left.collect::<Vec<_>>(), [""; 0], "at {at}: and went whole");
        if is_over {
            break;
        }
        at += 1;
    }
    assert!(at > 5, "{at}");
}

#[test]
fn nothing_is_written_where_it_cannot_be_written_down_first() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, &over("a.txt", 3, "CLAUDE"));
    let stood = practice.text("a.txt");
    let plan = practice.plan(&practice.of("claude"));
    let full = FaultRun::under(&practice.root.path().join("kept"), 0, Fault::DiskFull);
    assert_eq!(practice.desk.take_back(&plan), Err(WhyNotTaken::NotKept));
    drop(full);
    assert_eq!(practice.text("a.txt"), stood);
}

#[test]
fn a_call_that_nobody_could_look_at_is_told_of() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    // Git answers nothing while the call runs.
    agent.before("one", &CallWrites::Anything);
    let broken = "mv .git/index .git/away; echo broken > .git/index; echo x > x.txt";
    sh(&shop, broken);
    agent.ended("one");
    sh(&shop, "mv .git/away .git/index");
    let steps = practice.steps();
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].untold.not_seen, 1);

    // The command had ended before the look at the folder was over.
    let agent = practice.agent("late", &shop);
    sh(&shop, "echo y > y.txt");
    agent.before("two", &CallWrites::Anything);
    agent.went_without("two");
    sh(&shop, "echo z > z.txt");
    agent.ended("two");
    let step = practice.steps().pop().unwrap();
    assert_eq!(step.untold.not_seen, 1);
    assert_eq!(step.untold.unsure, ["z.txt"]);
    assert_eq!(
        step.untold.of_others_too, [""; 0],
        "no other agent was there"
    );
}

#[test]
fn the_days_and_the_size_hold_while_the_app_is_open() {
    let practice = Practice::new();
    let shop = practice.shop();
    let desk = desk_with(
        practice.root.path(),
        Limits {
            days: 14,
            bytes: 400_000,
        },
    );
    let practice = Practice { desk, ..practice };
    let agent = practice.agent("claude", &shop);
    for _ in 0..12 {
        runs(&agent, &shop, "head -c 100000 /dev/urandom > big.bin");
    }
    let size = size_kept(&practice);
    assert!(size < 700_000, "{size} bytes are kept");
    let steps = practice.steps().len();
    assert!((1..12).contains(&steps), "{steps}");

    drop(agent);
    let Practice { root, desk } = practice;
    drop(desk);
    let desk = desk_with(
        root.path(),
        Limits {
            days: 0,
            bytes: 1 << 30,
        },
    );
    let practice = Practice { root, desk };
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo n > n.txt");
    sleep(Duration::from_millis(5));
    assert_eq!(practice.steps(), []);
}

#[test]
fn what_a_commit_holds_counts_for_the_size_of_a_look() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let script = "for at in 0 1 2 3 4 5 6 7 8 9; do (echo $at; head -c 7500000 /dev/zero) > $at.bin; done; \
                  git add -A; git commit -qm large";
    runs(&agent, &shop, script);
    let size = size_kept(&practice);
    assert!(size < 65 * 1024 * 1024, "{size} bytes are kept");
    assert_eq!(practice.steps()[0].files.len(), 10, "each is named");
}

#[test]
fn what_is_kept_goes_with_a_folder_deeper_in_it_or_one_that_is_gone() {
    let ways: [(&str, &str, bool); 5] = [
        ("shop/deep", "true", false),
        ("shop", "mv shop moved", true),
        ("shop", "rm -rf shop", true),
        (".", "true", false),
        ("elsewhere", "mkdir elsewhere", true),
    ];
    for (folder, script, is_wanted) in ways {
        let practice = Practice::new();
        let agent = practice.agent("claude", &practice.shop());
        runs(&agent, &practice.shop(), "echo KEPTWORDS > n.txt");
        drop(agent);
        let root = practice.root.path().canonicalize().unwrap();
        sh(&root, script);
        let folder = root.join(folder);
        let folder = folder.components().collect::<std::path::PathBuf>();
        let kept = || sh(&root, "grep -rl KEPTWORDS kept | wc -l").trim() == "1";
        assert!(kept());
        if !is_wanted {
            practice.desk.forget(&folder, &|_| true).unwrap();
            assert!(kept(), "{folder:?}: the project is still on the list");
        }
        practice.desk.forget(&folder, &|_| is_wanted).unwrap();
        assert_eq!(kept(), folder.ends_with("elsewhere"), "{folder:?}");
    }
}

#[test]
fn the_text_of_a_secret_file_is_not_copied_under_another_name() {
    let secret = "API_TOKEN=TOPSECRETWORD\nDB_PASSWORD=TOPSECRETWORD2\n";
    let ways = [
        ("committed", "git mv .env settings.txt"),
        ("committed", "git mv .env settings.txt; git commit -qm x"),
        (
            "committed",
            "cp .env settings.txt; echo PORT=8080 >> settings.txt",
        ),
        ("ignored", "cp .env settings.txt"),
        ("ignored", "mv .env settings.txt"),
        ("ignored", "cat .env > settings.txt; rm .env"),
        (
            "ignored",
            "cp .env settings.txt; git add -A; git commit -qm x",
        ),
        ("deep", "cp hidden/prod/eu/.env settings.txt"),
        ("deep", "mv hidden/prod/eu/.env settings.txt"),
        ("large", "cp .env settings.txt"),
        ("new", "mv .env settings.txt"),
        ("new", "(echo '# mine'; cat .env) > settings.txt"),
    ];
    for (stands, script) in ways {
        let practice = Practice::new();
        let shop = practice.shop();
        fs::write(shop.join(".env"), secret).unwrap();
        match stands {
            "committed" => drop(sh(&shop, "git add -A; git commit -qm env")),
            "ignored" => drop(sh(&shop, "echo .env >> .gitignore; git commit -qam i")),
            "deep" => drop(sh(
                &shop,
                "mkdir -p hidden/prod/eu; mv .env hidden/prod/eu; echo hidden/ >> .gitignore; git commit -qam i",
            )),
            "large" => {
                let filled = format!("{secret}{}", "FILLED_LINE=0123456789\n".repeat(60_000));
                fs::write(shop.join(".env"), filled).unwrap();
                sh(&shop, "echo .env >> .gitignore; git commit -qam i");
            }
            _ => {}
        }
        sleep(Duration::from_millis(30));
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, script);
        runs(&agent, &shop, "echo more > more.txt");
        let kept = sh(practice.root.path(), "grep -rl TOPSECRETWORD kept || true");
        assert_eq!(kept, "", "{stands}: {script}");
        let step = practice.steps().remove(0);
        let is_told = step.untold.secret_names > 0 || !step.untold.was_there.is_empty();
        assert!(is_told, "{stands}: {script}");
    }
}

#[test]
fn a_file_whose_old_text_is_still_staged_is_named() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let script = format!(
        "{}; echo n > n.txt; git rm -q deep/c.txt; git add -A; {}",
        over("a.txt", 3, "CLAUDE"),
        over("b.txt", 3, "CLAUDE"),
    );
    runs(&agent, &shop, &script);
    let taken = practice.take(&practice.of("claude"));
    assert_eq!(taken.staged_apart, ["a.txt", "deep/c.txt", "n.txt"]);
}

#[test]
fn what_a_colleague_committed_during_a_call_is_not_the_agents() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(
        &shop,
        "git clone -q . ../theirs; cat .git/config >> ../theirs/.git/config; git remote add origin ../theirs",
    );
    let agent = practice.agent("claude", &shop);
    let theirs = over("b.txt", 8, "TEAM");
    let ours = over("a.txt", 3, "CLAUDE");
    let script = format!(
        "sleep 1.1; (cd ../theirs; {theirs}; git commit -qam team); \
         git fetch -q origin; git merge -q --ff-only origin/main; {ours}"
    );
    runs(&agent, &shop, &script);
    let step = practice.steps().remove(0);
    assert_eq!(step.untold.from_git, 1);
    practice.take(&practice.of("claude"));
    assert!(practice.text("b.txt").contains("TEAM"));
    assert_eq!(practice.text("a.txt"), lines("a.txt"));

    // Its own commits are its own, also a second later.
    let other = practice.agent("other", &shop);
    sh(&shop, "git checkout -q -- .");
    let ours = over("a.txt", 4, "OTHER");
    let script =
        format!("{ours}; sleep 1.1; git commit -qam one; git commit -q --allow-empty -m two");
    runs(&other, &shop, &script);
    practice.take(&practice.of("other"));
    assert_eq!(practice.text("a.txt"), lines("a.txt"));
}

#[test]
fn only_a_request_that_wrote_over_the_same_lines_is_named_for_it() {
    let practice = Practice::new();
    let shop = practice.shop();
    let (claude, codex) = (
        practice.agent("claude", &shop),
        practice.agent("codex", &shop),
    );
    runs(&claude, &shop, &over("a.txt", 3, "CLAUDE"));
    runs(&codex, &shop, &over("a.txt", 30, "CODEX"));
    sh(
        &shop,
        "sed 's/3 CLAUDE$/3 PERSON/' a.txt > x; cat x > a.txt; rm x",
    );
    let plan = practice.plan(&practice.of("claude"));
    let nobody = WhyLeft::ChangedSince { by: Vec::new() };
    assert_eq!(left(&plan), [("a.txt", &nobody)]);

    // A request that did it in a worktree of its own, which never came here.
    let practice = Practice::new();
    let shop = practice.shop();
    let two = practice.root.path().join("two");
    let claude = practice.agent("claude", &shop);
    let words = over("a.txt", 3, "CLAUDE");
    runs(&claude, &shop, &format!("{words}; git commit -qam x"));
    sh(&shop, "git worktree add -q -b two ../two");
    let codex = practice.agent("codex", &two);
    let theirs = "sed 's/3 CLAUDE$/3 CODEX/' a.txt > x; cat x > a.txt; rm x";
    runs(&codex, &two, theirs);
    sh(
        &shop,
        "sed 's/3 CLAUDE$/3 PERSON/' a.txt > x; cat x > a.txt; rm x",
    );
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(left(&plan), [("a.txt", &nobody)]);
}

#[test]
fn rights_and_empty_folders_of_the_person_stay() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(
        &shop,
        "echo mine > mine.txt; chmod 600 mine.txt; mkdir -p empty; sleep 0.05",
    );
    let agent = practice.agent("claude", &shop);
    runs(
        &agent,
        &shop,
        "rm mine.txt; echo n > empty/n.txt; mkdir -p new/er; echo n > new/er/n.txt",
    );
    let work = practice.of("claude");
    let back = practice.take(&work).step.unwrap();
    assert!(shop.join("empty").is_dir());
    assert!(!shop.join("new").exists());
    assert_eq!(
        sh(&shop, "stat -c %a mine.txt || stat -f %Lp mine.txt"),
        "600\n"
    );
    practice.take(&HashSet::from([back]));
    assert!(shop.join("new/er/n.txt").exists());
    practice.take(&work);
    assert!(!shop.join("new").exists() && shop.join("empty").is_dir());
}

#[cfg(target_os = "macos")]
#[test]
fn a_name_in_other_letters_or_pieces_is_the_same_file() {
    for given in ["\u{1100}\u{1161}.txt", "A.TXT"] {
        let practice = Practice::new();
        let shop = practice.shop();
        fs::write(shop.join("\u{ac00}.txt"), "one\n").unwrap();
        sh(&shop, "git add -A; git commit -qm names");
        let agent = practice.agent("claude", &shop);
        agent.before("edit", &CallWrites::These(vec![given.into()]));
        fs::write(shop.join(given), "by a tool\n").unwrap();
        agent.ended("edit");
        assert_eq!(practice.steps()[0].files.len(), 1, "{given}");
    }
}

#[test]
fn an_undo_keeps_no_copy_of_secret_text_that_was_pasted_since() {
    let practice = Practice::new();
    let shop = practice.shop();
    let secret = "API_TOKEN=TOPSECRETWORD\nDB_PASSWORD=TOPSECRETWORD2\n";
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
    fs::write(shop.join(".env"), secret).unwrap();
    sh(&shop, "echo .env >> .gitignore; cat .env >> a.txt");
    let stood = practice.text("a.txt");
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(left(&plan), [("a.txt", &WhyLeft::HoldsASecret)]);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("a.txt"), stood);
    assert!(!practice.text("b.txt").contains("CLAUDE"));
    let kept = sh(practice.root.path(), "grep -rl TOPSECRETWORD kept || true");
    assert_eq!(kept, "");
}

/// To take back a `git stash pop` would take out what somebody had stashed, and the stash is gone by then.
#[test]
fn what_an_agent_only_brings_back_is_not_its_own() {
    let ways = [
        // Stashed by the person, before any agent came.
        ("git stash -qu", "true", "git stash pop -q"),
        (
            "git stash -qu",
            "true",
            "git stash pop -q; echo n >> mine.txt",
        ),
        ("true", "git stash -qu", "git stash pop -q"),
        (
            "true",
            "cp a.txt mine.txt .git; git restore a.txt; rm mine.txt",
            "mv .git/a.txt .git/mine.txt .",
        ),
    ];
    for (person, one, two) in ways {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(
            &shop,
            &format!(
                "{}; echo mine > mine.txt; {person}",
                over("a.txt", 20, "PERSON")
            ),
        );
        let mut agent = practice.agent("claude", &shop);
        runs(&agent, &shop, one);
        let last = agent.asked(1);
        runs(&agent, &shop, two);
        let steps = practice.steps();
        let of_last = steps
            .iter()
            .filter(|step| step.of().is_some_and(|of| of.request == last));
        practice.take(&of_last.map(|step| step.id).collect());
        assert!(
            practice.text("a.txt").contains("PERSON"),
            "{person}, {one}, {two}"
        );
        assert!(
            practice.text("mine.txt").contains("mine"),
            "{person}, {one}, {two}"
        );
    }
}
