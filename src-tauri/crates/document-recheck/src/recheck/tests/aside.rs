use super::*;
use crate::evidence::folder_history::FolderHistory;
use crate::recheck::aside::answers_here;
use shown_changes::test_support::{APART, WHOLE};
use std::process::Command;

const PAY: &str = "capabilities/pay.md";
const REFUND: &str = "capabilities/refund.md";
const SIDE: &str = "refs/heads/atlas/recheck";

/// `main`, the remote's default branch, with documents that each cite a file of `src/`.
struct Shop {
    scratch: Scratch,
    vault: String,
    kept: KeptDates,
}

fn text(name: &str) -> String {
    format!("---\nkind: capability\ntitle: {name}\npath: src/{name}.ts\n---\nDoes {name}.\n")
}

fn answer(name: &str) -> RecheckDocument {
    let before = text(name);
    let mark = format!("\nevidence_checked: {}\n---\n", "1".repeat(40));
    RecheckDocument {
        path: format!("capabilities/{name}.md"),
        after: before.replacen("\n---\n", &mark, 1),
        before,
    }
}

/// Another sentence than the file has.
fn corrected(name: &str) -> RecheckDocument {
    RecheckDocument {
        after: answer(name).after.replace("Does", "Really does"),
        ..answer(name)
    }
}

impl Shop {
    fn new(name: &str) -> Self {
        let scratch = Scratch::made(name, "", |scratch| {
            for folder in ["docs/capabilities", "src"] {
                fs::create_dir_all(scratch.work.join(folder)).unwrap();
            }
            for name in ["pay", "refund", "ship"] {
                let document = format!("docs/capabilities/{name}.md");
                fs::write(scratch.work.join(document), text(name)).unwrap();
                fs::write(scratch.work.join(format!("src/{name}.ts")), "one();\n").unwrap();
            }
            scratch.git(&["add", "."]);
            scratch.git(&["commit", "-qm", "shop"]);
        });
        default_branch_known(&scratch);
        let vault = scratch.work.join("docs").to_string_lossy().into_owned();
        Self {
            scratch,
            vault,
            kept: KeptDates::default(),
        }
    }

    fn git(&self, args: &[&str]) -> String {
        self.scratch.git(args)
    }

    fn head(&self) -> String {
        self.git(&["rev-parse", "HEAD"])
    }

    fn tip(&self) -> String {
        self.git(&["rev-parse", SIDE])
    }

    fn parents(&self, commit: &str) -> Vec<String> {
        let parents = self.git(&["log", "-1", "--format=%P", commit]);
        parents.split(' ').map(ToString::to_string).collect()
    }

    fn on_side(&self, document: &str) -> String {
        self.git(&["show", &format!("{SIDE}:docs/{document}")]) + "\n"
    }

    fn press(&self, documents: Vec<RecheckDocument>) -> RecheckCommit {
        commit(
            &journaled(&self.scratch, &self.vault),
            "pass-1",
            &self.head(),
            documents,
        )
    }

    fn answered(&self, names: &[&str]) -> String {
        let result = self.press(names.iter().map(|name| answer(name)).collect());
        assert_eq!(result.outcome, "committed", "{result:?}");
        let commit = result.commit.unwrap();
        assert_eq!(commit, self.tip());
        commit
    }

    fn undo(&self, run: &str, paths: &[&str]) -> RecheckUndo {
        let paths = paths.iter().map(ToString::to_string).collect();
        git_recheck_undo(self.vault.clone(), run.into(), paths, "docs: undo".into()).unwrap()
    }

    fn state(&self) -> RecheckGitState {
        git_recheck_state(self.vault.clone()).unwrap()
    }

    fn count(&self) -> usize {
        self.state().aside.expect("results go aside").answered.len()
    }

    fn reworded(&self) -> Vec<String> {
        self.state().aside.expect("results go aside").reworded
    }

    fn dropped(&self) -> Vec<String> {
        self.state().aside.expect("results go aside").dropped
    }

    /// The document as its file has it, marked as read at `HEAD` and its text changed by `correct`.
    fn of(&self, name: &str, correct: impl Fn(String) -> String) -> RecheckDocument {
        let path = format!("capabilities/{name}.md");
        let before = fs::read_to_string(Path::new(&self.vault).join(&path)).unwrap();
        let mark = format!("\nevidence_checked: {}\n---\n", self.head());
        let marked = without_marks(&before).replacen("\n---\n", &mark, 1);
        RecheckDocument {
            path,
            after: correct(marked),
            before,
        }
    }

    /// Runs `act`, whose commits are made some hours from now.
    fn at<T>(&self, hours: u64, act: impl FnOnce() -> T) -> T {
        let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
        let date = format!("export GIT_COMMITTER_DATE='@{} +0000'", now + hours * 3600);
        let _git = self.scratch.with_git(&date);
        act()
    }

    fn press_later(&self, hours: u64, document: RecheckDocument) -> RecheckCommit {
        self.at(hours, || self.press(vec![document]))
    }

    /// Commits `body` as `file` some hours after anything a test commits now.
    fn commit_later(&self, hours: u64, file: &str, body: &str) -> String {
        fs::write(self.scratch.work.join(file), body).unwrap();
        self.git(&["add", file]);
        let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
        let done = Command::new("git")
            .args(["commit", "-qm", body.trim()])
            .env(
                "GIT_COMMITTER_DATE",
                format!("@{} +0000", now + hours * 3600),
            )
            .current_dir(&self.scratch.work)
            .status();
        assert!(done.unwrap().success());
        self.head()
    }

    /// The commit that dates the document for the code it cites.
    fn dated_by(&self, document: &str) -> String {
        let around = crate::code_sources::CodeSources::of(Path::new(&self.vault)).unwrap();
        let cited = around.sources.into_iter().map(|source| (source, vec![]));
        let documents = [document.to_string()];
        let history = FolderHistory::read(
            &self.kept,
            Path::new(&self.vault),
            &documents,
            cited.collect(),
        );
        let facts = history.unwrap().unwrap().facts;
        facts.documents[document].last_commit.clone().unwrap()
    }

    /// Whether Review lists the document for `commit`, and the changes it tells since.
    fn is_listed(&self, name: &str, commit: &str) -> (bool, usize) {
        let row = ListedRow {
            document: format!("capabilities/{name}.md"),
            source: None,
            path: format!("src/{name}.ts"),
            commit: Some(commit.into()),
        };
        let standing = listed::standing(&self.kept, &self.vault, vec![row]);
        let part = standing.unwrap().unwrap().parts.pop().unwrap();
        (part.is_listed, part.changes.unwrap().len())
    }

    /// Every byte of the person's checkout and of what Git keeps for it.
    fn checkout(&self) -> Vec<(PathBuf, Vec<u8>)> {
        let mut found = Vec::new();
        let mut open = vec![self.scratch.work.clone()];
        while let Some(folder) = open.pop() {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() && path.file_name().unwrap() != ".git" {
                    open.push(path);
                } else if path.is_file() {
                    found.push((path.clone(), fs::read(path).unwrap()));
                }
            }
        }
        for name in ["index", "HEAD", "logs/HEAD", "refs/heads/main"] {
            let path = self.scratch.work.join(".git").join(name);
            found.push((path.clone(), fs::read(path).unwrap()));
        }
        found.sort();
        found
    }
}

#[test]
fn an_answer_and_its_undo_leave_the_checkout_byte_for_byte() {
    let shop = Shop::new("aside-untouched");
    fs::write(shop.scratch.work.join("src/ship.ts"), "unfinished\n").unwrap();
    fs::write(shop.scratch.work.join("staged.md"), "staged\n").unwrap();
    shop.git(&["add", "staged.md"]);
    let before = shop.checkout();
    let corrected = RecheckDocument {
        after: answer("pay").after.replace("Does pay.", "Pays once."),
        ..answer("pay")
    };
    let expected = corrected.after.clone();
    let result = shop.press(vec![corrected]);
    assert_eq!(
        (result.outcome, result.aside, result.written.as_slice()),
        ("committed", Some(ASIDE_BRANCH), &[PAY.to_string()][..])
    );
    assert_eq!(shop.on_side(PAY), expected);
    assert_eq!(shop.parents(SIDE), [shop.head()]);
    let changed = shop.git(&["diff", "--name-only", "HEAD", SIDE]);
    assert_eq!(changed, "docs/capabilities/pay.md");
    assert_eq!(shop.count(), 1);
    assert_eq!(shop.checkout(), before);

    let undo = shop.undo(&result.commit.unwrap(), &[PAY]);
    assert_eq!((undo.outcome, undo.aside), ("undone", Some(ASIDE_BRANCH)));
    assert_eq!(undo.commit, Some(shop.tip()));
    assert_eq!(shop.checkout(), before);
    assert!(journal_is_empty(&journaled(&shop.scratch, &shop.vault)));
}

#[test]
fn a_later_answer_goes_on_top_while_main_stands() {
    let shop = Shop::new("aside-on-top");
    let first = shop.answered(&["pay"]);
    let second = shop.answered(&["refund"]);
    assert_eq!(shop.parents(&second), [first]);
    assert_eq!(shop.on_side(PAY), answer("pay").after);
    assert_eq!(shop.count(), 2);
}

#[test]
fn once_main_moved_the_branch_takes_it_in_with_the_answers_that_still_hold() {
    let shop = Shop::new("aside-moved-on");
    let first = shop.answered(&["pay", "refund"]);
    let reworded = text("refund").replace("Does", "Really does");
    let head = shop.commit_later(1, "docs/capabilities/refund.md", &reworded);
    assert_eq!(shop.count(), 1, "one text is no longer the one answered");
    let second = shop.answered(&["ship"]);
    assert_eq!(shop.parents(&second), [first, head.clone()]);
    assert_eq!(shop.on_side(PAY), answer("pay").after);
    assert_eq!(shop.on_side(REFUND), reworded);
    let changed = shop.git(&["diff", "--name-only", &head, SIDE]);
    assert_eq!(
        changed,
        "docs/capabilities/pay.md\ndocs/capabilities/ship.md"
    );
    assert_eq!(shop.count(), 2);
}

#[test]
fn a_branch_that_main_took_in_starts_anew_there() {
    for squashes in [false, true] {
        let shop = Shop::new(&format!("aside-merged-{squashes}"));
        shop.answered(&["pay"]);
        if squashes {
            shop.git(&["merge", "-q", "--squash", SIDE]);
            shop.git(&["commit", "-qm", "squashed"]);
        } else {
            shop.git(&["merge", "-q", "--no-ff", "-m", "merged", SIDE]);
        }
        assert_eq!(shop.count(), 0);
        let second = shop.answered(&["refund"]);
        assert_eq!(shop.parents(&second), [shop.head()], "{squashes}");
        assert_eq!(shop.count(), 1);
    }
}

#[test]
fn work_taken_off_main_is_on_the_branch_no_more_and_the_answers_are() {
    let shop = Shop::new("aside-amended");
    shop.git(&["branch", "origin-main"]);
    fs::write(shop.scratch.work.join("src/secret-plan.ts"), "plan();\n").unwrap();
    shop.git(&["add", "src"]);
    shop.git(&["commit", "-qm", "a mistake"]);
    let first = shop.answered(&["pay"]);
    let corrected = shop.press(vec![corrected("ship")]).commit.unwrap();
    shop.git(&["reset", "-q", "--hard", "origin-main"]);
    assert_eq!(shop.count(), 2);

    let second = shop.answered(&["refund"]);
    assert_eq!(shop.parents(&second), [shop.head()]);
    let files = shop.git(&["diff", "--name-only", "HEAD", SIDE]);
    assert_eq!(files.lines().count(), 3, "{files}");
    assert!(!files.contains("secret-plan"));
    assert_eq!(shop.dated_by(PAY), first);
    assert_eq!(shop.reworded(), ["capabilities/ship.md"]);

    // Once more, so that what was kept is kept from the line that kept it.
    shop.git(&["commit", "-q", "--amend", "-m", "another word"]);
    shop.git(&["branch", "-f", "origin-main"]);
    let undo = shop.undo(&corrected, &["capabilities/ship.md"]);
    assert_eq!(undo.outcome, "undone", "{undo:?}");
    assert_eq!((shop.dated_by(PAY), shop.count()), (first.clone(), 2));
    assert_eq!(shop.undo(&first, &[PAY]).undone, [PAY]);
    assert_eq!(shop.count(), 1);
}

#[test]
fn an_answer_of_a_commit_git_cleaned_away_counts_as_none() {
    let shop = Shop::new("aside-cleaned");
    shop.answered(&["pay"]);
    shop.git(&["commit", "-q", "--amend", "-m", "another word"]);
    shop.answered(&["refund"]);
    assert_eq!(shop.count(), 2);
    shop.git(&["reflog", "expire", "--expire=now", "--all"]);
    shop.git(&["gc", "-q", "--prune=now"]);
    assert_eq!(shop.count(), 1);
}

#[test]
fn an_accepted_correction_is_not_marked_over_before_it_is_merged() {
    let shop = Shop::new("aside-corrected");
    let first = shop.press(vec![corrected("pay")]).commit.unwrap();
    let expected = shop.on_side(PAY);
    let later = shop.commit_later(1, "src/pay.ts", "two();\n");
    assert_eq!(shop.is_listed("pay", &later), (true, 1));
    let result = shop.press(vec![answer("pay"), answer("refund")]);
    assert_eq!(result.outcome, "committed", "{result:?}");
    assert_eq!(result.awaits_merge, [PAY]);
    assert_eq!(result.written, [REFUND]);
    assert_eq!(shop.on_side(PAY), expected);
    let alone = shop.press(vec![answer("pay")]);
    assert_eq!((alone.outcome, alone.awaits_merge.len()), ("nothing", 1));
    assert_eq!(shop.undo(&first, &[PAY]).undone, [PAY]);
    assert_eq!(shop.answered(&["pay"]), shop.tip());
}

/// Committed before the answer, and brought in after it: its date says that it was read.
#[test]
fn older_code_brought_in_after_an_answer_brings_the_question_back() {
    let shop = Shop::new("aside-pulled");
    shop.git(&["checkout", "-q", "-b", "elsewhere"]);
    let older = shop.commit_later(1, "src/pay.ts", "two();\n");
    shop.git(&["checkout", "-q", "main"]);
    let run = answered_later(&shop, 2, "pay");
    answered_later(&shop, 2, "refund");
    assert_eq!(shop.is_listed("pay", &older), (false, 0));
    shop.git(&["merge", "-q", "--ff-only", "elsewhere"]);
    assert_eq!(shop.dated_by(PAY), run);
    assert_eq!(shop.is_listed("pay", &older), (true, 1));
    assert_eq!(shop.is_listed("refund", &older), (false, 0));
}

#[test]
fn a_branch_open_in_a_worktree_or_made_by_somebody_else_holds() {
    let shop = Shop::new("aside-held");
    let held = |detail: &str| {
        let because = || {
            Some(RecheckHold {
                reason: "aside",
                detail: detail.into(),
            })
        };
        let state = shop.state();
        assert_eq!((state.hold, state.aside), (because(), None));
        let tip = shop.tip();
        let result = shop.press(vec![answer("refund")]);
        assert_eq!((result.outcome, result.hold), ("held", because()));
        assert_eq!(shop.tip(), tip);
    };
    let run = shop.answered(&["pay"]);
    let folder = shop.scratch.work.with_file_name("open-there");
    let folder = folder.to_str().unwrap();
    shop.git(&["worktree", "add", "-q", folder, ASIDE_BRANCH]);
    held("open-there");
    let undo = shop.undo(&run, &[PAY]);
    assert_eq!((undo.outcome, undo.hold.unwrap().reason), ("held", "aside"));
    shop.git(&["worktree", "remove", folder]);

    let words = |below: &str, message: &str| {
        shop.git(&[
            "commit-tree",
            &format!("{below}^{{tree}}"),
            "-p",
            below,
            "-m",
            message,
        ])
    };
    shop.git(&["update-ref", SIDE, &words(&run, "a person's")]);
    held(ASIDE_BRANCH);
    let own_words = shop.git(&["log", "-1", "--format=%B", &run]);
    shop.git(&["update-ref", SIDE, &words(SIDE, &own_words)]);
    held(ASIDE_BRANCH);

    // An amend keeps the words of Atlas's commit over a change of the person's.
    let blob = shop.git(&["hash-object", "-w", "src/pay.ts"]);
    let index = shop.scratch.work.join("../apart-index");
    let tree = {
        let _git = shop
            .scratch
            .with_git(&format!("export GIT_INDEX_FILE='{}'", index.display()));
        let entry = format!("100644,{blob},src/theirs.ts");
        shop.git(&["read-tree", &run]);
        shop.git(&["update-index", "--add", "--cacheinfo", &entry]);
        shop.git(&["write-tree"])
    };
    let amended = shop.git(&["commit-tree", &tree, "-p", "HEAD", "-m", &own_words]);
    shop.git(&["update-ref", SIDE, &amended]);
    held(ASIDE_BRANCH);
    shop.git(&["update-ref", "-d", SIDE]);
    shop.git(&["symbolic-ref", SIDE, "refs/heads/main"]);
    held(ASIDE_BRANCH);
}

#[test]
fn a_branch_whose_name_leaves_no_room_for_it_holds_before_anybody_reads() {
    for in_the_way in ["atlas", "atlas/recheck/old"] {
        let shop = Shop::new(&format!("aside-name-{}", in_the_way.len()));
        shop.git(&["branch", in_the_way]);
        let hold = shop.state().hold.expect("nothing can be committed");
        assert_eq!((hold.reason, hold.detail.as_str()), ("aside", in_the_way));
        shop.git(&["branch", "-m", in_the_way, "atlas/other"]);
        assert_eq!(shop.state().hold, None);
        shop.answered(&["pay"]);
    }
}

#[test]
fn a_map_in_a_submodule_is_answered_as_any_other() {
    let outer = Shop::new("aside-submodule");
    let url = outer.scratch.work.with_file_name("part.git");
    let url = url.to_str().unwrap();
    outer.git(&["clone", "-q", "--bare", ".", url]);
    let part = Shop::new("aside-submodule-outer");
    let allow = ["-c", "protocol.file.allow=always"];
    part.git(&[&allow[..], &["submodule", "add", "-q", url, "part"]].concat());
    let work = part.scratch.work.join("part");
    let git = |args: &[&str]| part.git(&[&["-C", work.to_str().unwrap()], args].concat());
    git(&["remote", "set-head", "origin", "main"]);
    git(&["config", "user.name", "shop"]);
    git(&["config", "user.email", "shop@example.invalid"]);
    let vault = work.join("docs").to_string_lossy().into_owned();
    let opened = journaled(&part.scratch, &vault);
    let head = git(&["rev-parse", "HEAD"]);
    let result = commit(&opened, "pass-1", &head, vec![answer("pay")]);
    assert_eq!(result.outcome, "committed", "{result:?}");
    assert_eq!(git(&["rev-parse", SIDE]), result.commit.unwrap());
}

#[test]
fn a_branch_or_a_main_that_moves_before_the_commit_lands_is_left_as_it_is() {
    let shop = Shop::new("aside-raced");
    let run = shop.answered(&["pay"]);
    let opened = journaled(&shop.scratch, &shop.vault);
    let head = shop.head();
    let other = shop.git(&["commit-tree", "HEAD^{tree}", "-p", &run, "-m", "other"]);
    let ref_moved = commit_with_shop(&opened, &head, || {
        shop.git(&["update-ref", SIDE, &shop.git(&["rev-parse", "HEAD"])]);
    });
    assert_eq!(ref_moved.outcome, "head-moved", "{ref_moved:?}");
    assert_eq!(shop.tip(), head);
    shop.git(&["update-ref", SIDE, &run]);
    let head_moved = commit_with_shop(&opened, &head, || {
        shop.git(&["update-ref", "HEAD", &other]);
    });
    assert_eq!(head_moved.outcome, "head-moved");
    assert_eq!(shop.tip(), run);
}

fn commit_with_shop(vault: &Vault, head: &str, during: impl FnOnce()) -> RecheckCommit {
    let run = RunIds {
        round: "round-1",
        pass: "pass-1",
    };
    let documents = vec![answer("refund")];
    commit_documents(&a_turn(), vault, run, head, "docs: mark", documents, during).unwrap()
}

#[test]
fn an_undo_takes_back_only_what_is_still_as_the_run_left_it() {
    let shop = Shop::new("aside-undo");
    let first = shop.answered(&["pay", "refund"]);
    let corrected = RecheckDocument {
        after: answer("refund").after + "More.\n",
        ..answer("refund")
    };
    assert_eq!(shop.press(vec![corrected]).outcome, "committed");
    let undo = shop.undo(&first, &[PAY, REFUND, "capabilities/ship.md"]);
    assert_eq!(undo.outcome, "undone", "{undo:?}");
    assert_eq!(undo.undone, [PAY]);
    assert_eq!(undo.skipped, [REFUND, "capabilities/ship.md"]);
    assert_eq!(shop.on_side(PAY), text("pay"));
    assert!(shop.on_side(REFUND).ends_with("More.\n"));
    assert_eq!(shop.count(), 1);
    assert_eq!(shop.undo(&first, &[PAY]).outcome, "nothing");
    assert_eq!(
        shop.undo(&shop.head(), &[PAY]).hold.unwrap().reason,
        "branch"
    );

    let third = shop.answered(&["ship"]);
    let head = shop.commit_later(1, "src/pay.ts", "two();\n");
    let undo = shop.undo(&third, &["capabilities/ship.md"]);
    assert_eq!(undo.outcome, "undone", "{undo:?}");
    assert_eq!(shop.parents(SIDE), [third, head]);
    assert_eq!(shop.on_side("capabilities/ship.md"), text("ship"));
    assert!(shop.on_side(REFUND).ends_with("More.\n"));
    let unknown = "3".repeat(40);
    assert_eq!(shop.undo(&unknown, &[PAY]).outcome, "gone");
}

#[test]
fn an_answer_is_taken_back_from_any_branch() {
    let shop = Shop::new("aside-undo-from-work");
    let run = shop.answered(&["pay", "refund"]);
    let main = shop.head();
    shop.git(&["checkout", "-q", "work"]);
    let before = (shop.head(), shop.git(&["status", "--porcelain"]));
    let undo = shop.undo(&run, &[PAY]);
    assert_eq!((undo.outcome, undo.aside), ("undone", Some(ASIDE_BRANCH)));
    assert_eq!(shop.on_side(PAY), text("pay"));
    assert_eq!((shop.head(), shop.git(&["status", "--porcelain"])), before);
    shop.git(&["checkout", "-q", "main"]);
    assert_eq!((shop.head(), shop.count()), (main, 1));
}

/// It is asked about no more there either, so the page has to say where the answer is.
#[test]
fn what_waits_there_is_told_on_another_branch_too() {
    let shop = Shop::new("aside-waits-elsewhere");
    assert_eq!(shop.state().waiting, None);
    shop.answered(&["pay", "refund"]);
    assert_eq!(shop.state().waiting, None, "`aside` tells it here");
    shop.git(&["switch", "-qc", "feat/other"]);
    shop.scratch.commit("mine.md", "mine");
    let told = shop.state();
    assert_eq!(told.aside, None, "a mark goes to the open branch");
    assert_eq!(told.waiting.unwrap().answered, [PAY, REFUND]);
    shop.git(&["merge", "-q", "--no-edit", "atlas/recheck"]);
    assert_eq!(shop.state().waiting, None);
}

#[test]
fn an_answered_document_leaves_the_list_and_comes_back_when_its_code_changes() {
    let shop = Shop::new("aside-listed");
    let moved = shop.commit_later(1, "src/refund.ts", "two();\n");
    assert_eq!(shop.is_listed("refund", &moved), (true, 1));
    let run = answered_later(&shop, 2, "refund");
    assert_eq!(shop.dated_by(REFUND), run);
    assert_eq!(shop.is_listed("refund", &moved), (false, 0));

    let again = shop.commit_later(3, "src/refund.ts", "three();\n");
    assert_eq!(shop.is_listed("refund", &again), (true, 1));

    // The same words again: the text is the one the branch has, and the answer a new one.
    let run = answered_later(&shop, 4, "refund");
    assert_eq!(shop.dated_by(REFUND), run);
    assert_eq!(shop.is_listed("refund", &again), (false, 0));

    // `HEAD` stands still while the branch goes back.
    shop.undo(&run, &[REFUND]);
    assert_eq!(shop.is_listed("refund", &again), (true, 2));
}

/// An answer whose commit is `hours` ahead of now.
fn answered_later(shop: &Shop, hours: u64, name: &str) -> String {
    let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
    let _git = shop.scratch.with_git(&format!(
        "export GIT_COMMITTER_DATE='@{} +0000'",
        now + hours * 3600
    ));
    shop.answered(&[name])
}

#[test]
fn two_answers_are_each_told_only_the_changes_since_their_own() {
    let shop = Shop::new("aside-changes");
    shop.commit_later(1, "src/pay.ts", "two();\n");
    answered_later(&shop, 2, "pay");
    shop.commit_later(3, "src/refund.ts", "two();\n");
    answered_later(&shop, 4, "refund");
    let pay = shop.commit_later(5, "src/pay.ts", "three();\n");
    let refund = shop.commit_later(6, "src/refund.ts", "three();\n");
    let row = |name: &str, commit: &str| ListedRow {
        document: format!("capabilities/{name}.md"),
        source: None,
        path: format!("src/{name}.ts"),
        commit: Some(commit.into()),
    };
    let rows = vec![row("pay", &pay), row("refund", &refund)];
    let standing = listed::standing(&shop.kept, &shop.vault, rows);
    let parts = standing.unwrap().unwrap().parts;
    let told: Vec<_> = parts
        .iter()
        .map(|part| (part.is_listed, part.changes.as_ref().unwrap().len()))
        .collect();
    assert_eq!(told, [(true, 1), (true, 1)]);
}

#[test]
fn an_answer_holds_on_every_branch_with_that_text_and_code_and_on_no_edited_document() {
    let shop = Shop::new("aside-ignored");
    let own = shop.dated_by(PAY);
    let run = shop.answered(&["pay"]);
    assert_eq!(shop.dated_by(PAY), run);
    let dates = || {
        let notes = [PAY.to_string()];
        let budget = atlas_contract::Budget::of(Duration::from_mins(1));
        let dates = crate::evidence::note_dates(&shop.vault, &notes, &budget);
        dates.unwrap().unwrap()[PAY].commit.clone().unwrap()
    };
    assert_eq!(dates(), run);
    let notes = FolderHistory::of_notes(&shop.kept, Path::new(&shop.vault), &[PAY.into()]);
    let changed = notes.unwrap().unwrap().facts.documents[PAY]
        .last_commit
        .clone();
    assert_eq!(changed.unwrap(), own, "the note itself did not change");

    let pay = shop.scratch.work.join("docs").join(PAY);
    fs::write(&pay, text("pay") + "Edited.\n").unwrap();
    assert_eq!((shop.dated_by(PAY), shop.count()), (own.clone(), 0));
    fs::write(&pay, text("pay")).unwrap();
    assert_eq!(shop.dated_by(PAY), run);

    shop.git(&["checkout", "-q", "work"]);
    assert_eq!((shop.dated_by(PAY), dates()), (run.clone(), run));
    assert_eq!(shop.state().aside, None);
    let moved = shop.commit_later(1, "src/pay.ts", "two();\n");
    assert_eq!(shop.is_listed("pay", &moved), (true, 1));
    let result = shop.press(vec![answer("pay")]);
    assert_eq!((result.outcome, result.aside), ("committed", None));
    assert_ne!(shop.dated_by(PAY), own);
}

#[test]
fn a_repository_without_the_branch_costs_one_read_of_git() {
    let shop = Shop::new("aside-absent");
    let log = shop.scratch.work.join("../asked");
    let _git = shop
        .scratch
        .with_git(&format!("echo \"$*\" >> '{}'", log.display()));
    assert!(answers_here(&shop.scratch.work).is_empty());
    let asked = fs::read_to_string(&log).unwrap();
    let questions = asked.lines().filter(|line| !line.contains(" config "));
    let questions: Vec<_> = questions.collect();
    assert!(
        matches!(questions.as_slice(), [one] if one.contains("for-each-ref")),
        "{asked}"
    );
}

#[test]
fn a_document_with_a_korean_name_is_answered_however_the_disk_spells_it() {
    for (name, spelled) in [("whole", WHOLE), ("apart", APART)] {
        let shop = Shop::new(&format!("aside-hangul-{name}"));
        let document = format!("capabilities/{spelled}.md");
        fs::write(shop.scratch.work.join("docs").join(&document), text("pay")).unwrap();
        shop.git(&["add", "."]);
        shop.git(&["commit", "-qm", "a Korean name"]);
        let answered = RecheckDocument {
            path: document.clone(),
            ..answer("pay")
        };
        let result = shop.press(vec![answered]);
        assert_eq!(result.written, [document.as_str()], "{result:?}");
        let files = shop.git(&["diff", "--name-status", "HEAD", SIDE]);
        assert_eq!(files.lines().count(), 1, "{files}");
        assert!(files.starts_with('M'), "{files}");
        let run = result.commit.unwrap();
        assert_eq!((shop.dated_by(&document), shop.count()), (run.clone(), 1));
        assert_eq!(shop.undo(&run, &[&document]).undone, [document.as_str()]);
        assert_eq!(shop.count(), 0);
    }
}

#[test]
fn line_ends_are_stored_as_git_add_stores_them() {
    let shop = Shop::new("aside-crlf");
    let work = &shop.scratch.work;
    let carried = |text: String| text.replace('\n', "\r\n");
    fs::write(work.join("docs").join(REFUND), carried(text("refund"))).unwrap();
    shop.git(&[
        "-c",
        "core.autocrlf=false",
        "commit",
        "-qam",
        "stored with CRLF",
    ]);
    let with_crlf = |name: &str| {
        let document = work.join(format!("docs/capabilities/{name}.md"));
        fs::write(document, carried(text(name))).unwrap();
        shop.git(&["add", "docs/capabilities"]);
        RecheckDocument {
            before: carried(answer(name).before),
            after: carried(answer(name).after),
            ..answer(name)
        }
    };
    // Read by its attributes alone, which nobody committed.
    fs::write(work.join("docs/.gitattributes"), "ship.md text eol=crlf\n").unwrap();
    let from_attributes = shop.press(vec![with_crlf("ship")]);
    assert_eq!(from_attributes.written.len(), 1, "{from_attributes:?}");
    // Git leaves a file that is stored with CRLF as it is, and makes LF of any other.
    shop.git(&["config", "core.autocrlf", "true"]);
    let result = shop.press(vec![with_crlf("pay"), with_crlf("refund")]);
    assert_eq!(result.written.len(), 2, "{result:?}");
    let stored = |name: &str| {
        let shown = Command::new("git")
            .args(["cat-file", "blob"])
            .arg(format!("{SIDE}:docs/capabilities/{name}.md"))
            .current_dir(work)
            .output();
        String::from_utf8(shown.unwrap().stdout).unwrap()
    };
    assert_eq!(stored("pay"), answer("pay").after);
    assert_eq!(stored("ship"), answer("ship").after);
    assert_eq!(stored("refund"), carried(answer("refund").after));
}

#[test]
fn the_file_mode_stays_and_no_hook_starts_and_the_persons_program_signs() {
    use std::os::unix::fs::PermissionsExt;
    let shop = Shop::new("aside-mode-hook-signature");
    let pay = shop.scratch.work.join("docs").join(PAY);
    fs::set_permissions(&pay, fs::Permissions::from_mode(0o755)).unwrap();
    shop.git(&["commit", "-qam", "executable"]);
    let ran = shop.scratch.work.join("../ran");
    for hook in [
        "pre-commit",
        "commit-msg",
        "post-commit",
        "reference-transaction",
    ] {
        let body = format!("echo {hook} >> '{}'\nexit 1", ran.display());
        shop.scratch.hook(hook, &body);
    }
    let signer = shop.scratch.work.join("../sign");
    test_git_settings::write_stand_in(
        &signer,
        "cat > /dev/null\nprintf '\\n[GNUPG:] SIG_CREATED \\n' >&2\necho signed",
    );
    let own = shop.scratch.work.join("../own.cfg");
    let (own, signer) = (own.to_str().unwrap(), signer.to_str().unwrap());
    shop.git(&["config", "--file", own, "gpg.program", signer]);
    shop.git(&["config", "commit.gpgsign", "true"]);
    {
        let _git = shop
            .scratch
            .with_git(&format!("export GIT_CONFIG_GLOBAL='{own}'"));
        shop.answered(&["pay"]);
    }
    let made = shop.git(&["cat-file", "commit", SIDE]);
    assert!(made.contains("gpgsig signed"), "{made}");
    let summary = shop.git(&["diff", "--summary", "HEAD", SIDE]);
    assert_eq!(summary, "", "no mode changed");
    assert!(!ran.exists());

    shop.git(&["config", "gpg.program", "./sign"]);
    assert_eq!(shop.state().hold, Some(git_hold_of(SIGNER_HOLD)));
    assert_eq!(shop.press(vec![answer("refund")]).outcome, "held");
}

/// As git-crypt leaves a repository: only its own config names the filter.
#[test]
fn a_file_only_the_repository_filters_stops_no_answer_of_another_and_holds_its_own() {
    let shop = Shop::new("aside-filter");
    shop.git(&["config", "filter.shift.clean", "tr a-z b-za"]);
    shop.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    fs::create_dir_all(shop.scratch.work.join(".git/info")).unwrap();
    fs::write(
        shop.scratch.work.join(".git/info/attributes"),
        "docs/capabilities/refund.md filter=shift\n",
    )
    .unwrap();
    shop.answered(&["pay"]);
    assert_eq!(shop.on_side(PAY), answer("pay").after);
    let result = shop.press(vec![answer("refund")]);
    assert_ne!(result.outcome, "committed", "{result:?}");
}

#[test]
fn a_default_branch_open_in_a_linked_worktree_is_answered_from_there() {
    let shop = Shop::new("aside-linked");
    shop.git(&["checkout", "-q", "work"]);
    let linked = shop.scratch.work.with_file_name("linked");
    shop.git(&["worktree", "add", "-q", linked.to_str().unwrap(), "main"]);
    let vault = linked.join("docs").to_string_lossy().into_owned();
    let opened = journaled(&shop.scratch, &vault);
    let result = commit(&opened, "pass-1", &shop.head(), vec![answer("pay")]);
    assert_eq!(result.commit, Some(shop.tip()), "{result:?}");
    assert_eq!(shop.on_side(PAY), answer("pay").after);
    let seen = git_recheck_state(vault).unwrap().aside.unwrap();
    assert_eq!(seen.answered, [PAY]);
    assert_eq!(shop.state().aside, None);
}

/// As when the code is in a repository of its own: it changes, and nothing here does.
#[test]
fn the_same_words_answered_again_date_the_document_anew() {
    let shop = Shop::new("aside-same-words");
    let first = shop.answered(&["pay"]);
    let second = answered_later(&shop, 1, "pay");
    assert_ne!(first, second);
    assert_eq!(shop.dated_by(PAY), second);
}

#[test]
fn an_accepted_correction_stays_when_main_changes_the_document_elsewhere() {
    let shop = Shop::new("aside-kept-words");
    let moved = shop.commit_later(1, "src/pay.ts", "two();\n");
    let first = shop.press(vec![corrected("pay")]).commit.unwrap();
    let edited = text("pay").replace("title: pay", "title: Payment");
    let edited = edited + "\nMore of it.\n";
    shop.commit_later(3, "docs/capabilities/pay.md", &edited);
    assert_eq!(shop.reworded(), [PAY]);
    let marked = RecheckDocument {
        path: PAY.into(),
        after: edited.replacen("\n---\n", "\nevidence_checked: 1\n---\n", 1),
        before: edited.clone(),
    };
    let result = shop.press(vec![marked, answer("refund")]);
    assert_eq!(result.awaits_merge, [PAY]);
    let words = shop.on_side(PAY);
    assert!(
        words.contains("Really does pay.") && words.contains("title: Payment"),
        "{words}"
    );
    assert_eq!(shop.reworded(), [PAY]);
    assert_eq!(shop.dated_by(PAY), first);
    assert!(!shop.is_listed("pay", &moved).0);

    shop.git(&[
        "mv",
        "docs/capabilities/pay.md",
        "docs/capabilities/paid.md",
    ]);
    shop.git(&["commit", "-qm", "rename"]);
    shop.answered(&["ship"]);
    let paid = "capabilities/paid.md";
    assert_eq!(shop.reworded(), [paid]);
    assert!(shop.on_side(paid).contains("Really does pay."));
    assert_eq!(shop.undo(&first, &[paid]).undone, [paid]);
    assert_eq!(shop.on_side(paid), edited);
}

#[test]
fn a_correction_over_several_lines_is_carried_too() {
    let shop = Shop::new("aside-several-lines");
    let long = text("pay") + "\nOne.\n\nTwo.\n\nThree.\n";
    shop.commit_later(0, "docs/capabilities/pay.md", &long);
    let after = long.replace("Does pay.", "Really does\npay.");
    shop.press(vec![RecheckDocument {
        path: PAY.into(),
        after: after.replacen("\n---\n", "\nevidence_checked: 1\n---\n", 1),
        before: long.clone(),
    }]);
    shop.commit_later(1, "docs/capabilities/pay.md", &long.replace("Three", "3"));
    shop.answered(&["refund"]);
    let expected =
        after
            .replace("Three", "3")
            .replacen("\n---\n", "\nevidence_checked: 1\n---\n", 1);
    assert_eq!(shop.on_side(PAY), expected);
}

#[test]
fn where_main_changed_the_same_words_its_own_stand() {
    let shop = Shop::new("aside-same-words");
    shop.press(vec![corrected("pay")]);
    let own = text("pay").replace("Does", "Never does");
    shop.commit_later(1, "docs/capabilities/pay.md", &own);
    assert_eq!(shop.dropped(), [PAY], "before a commit leaves them behind");
    let refund = shop.answered(&["refund"]);
    assert_eq!(shop.on_side(PAY), own);
    assert_eq!(shop.reworded(), Vec::<String>::new());
    assert_eq!(shop.dropped(), [PAY], "and after it");
    shop.undo(&refund, &[REFUND]);
    assert_eq!(shop.dropped(), [PAY], "with nothing else to merge");
    shop.answered(&["refund"]);
    assert_eq!(shop.dropped(), [PAY], "and in the chain after that");
    shop.git(&["commit", "-q", "--amend", "-m", "another word"]);
    shop.answered(&["ship"]);
    assert_eq!(shop.dropped(), [PAY], "also in a chain begun anew");
    let before = shop.head();
    shop.commit_later(2, "docs/capabilities/pay.md", &(own + "More.\n"));
    assert_eq!(shop.dropped(), Vec::<String>::new(), "written anew since");
    shop.git(&["reset", "-q", "--hard", &before]);
    let again = shop.of("pay", |text| text);
    assert_eq!(shop.press(vec![again]).outcome, "committed");
    assert_eq!(shop.dropped(), Vec::<String>::new(), "answered since");
}

#[test]
fn a_corrected_document_main_deleted_or_replaced_is_told_as_dropped() {
    for how in ["deleted", "replaced"] {
        let shop = Shop::new(&format!("aside-dropped-{how}"));
        shop.press(vec![corrected("pay")]);
        shop.answered(&["refund"]);
        shop.git(&["rm", "-q", "docs/capabilities/pay.md"]);
        if how == "replaced" {
            let other = "docs/capabilities/payment.md";
            fs::write(shop.scratch.work.join(other), "Another text.\n").unwrap();
            shop.git(&["add", other]);
        }
        shop.git(&["commit", "-qm", how]);
        shop.answered(&["ship"]);
        assert_eq!(shop.dropped(), [PAY], "{how}");
    }
}

#[test]
fn a_correction_main_took_in_is_not_told_as_dropped_whatever_became_of_it() {
    for (how, edited_before) in [
        ("rewritten", false),
        ("rewritten", true),
        ("deleted", true),
        ("renamed", false),
    ] {
        let shop = Shop::new(&format!("aside-taken-in-{how}-{edited_before}"));
        shop.press(vec![corrected("pay")]);
        if edited_before {
            let elsewhere = text("pay") + "\nMore of it.\n";
            shop.commit_later(1, "docs/capabilities/pay.md", &elsewhere);
            shop.answered(&["ship"]);
        }
        shop.git(&["merge", "-q", "--squash", SIDE]);
        shop.git(&["commit", "-qm", "squashed"]);
        let merged = fs::read_to_string(Path::new(&shop.vault).join(PAY)).unwrap();
        assert!(merged.contains("Really does"));
        if how == "deleted" {
            shop.git(&["rm", "-q", "docs/capabilities/pay.md"]);
            shop.git(&["commit", "-qm", "gone"]);
        } else {
            let own = merged.replace("Really does", "Seldom does");
            shop.commit_later(2, "docs/capabilities/pay.md", &own);
        }
        if how == "renamed" {
            shop.git(&["mv", "docs/capabilities/pay.md", "docs/capabilities/fee.md"]);
            shop.git(&["commit", "-qm", "renamed"]);
        }
        assert_eq!(shop.dropped(), Vec::<String>::new(), "{how}");
        shop.answered(&["refund"]);
        assert_eq!(shop.dropped(), Vec::<String>::new(), "{how}");
    }
}

/// Corrects `base`, has `main` make it `own`, and expects the correction to find no place in it.
fn no_place_is_guessed(name: &str, body: &str, correct: fn(String) -> String, own: [&str; 2]) {
    let shop = Shop::new(name);
    let base = text("pay") + body;
    shop.commit_later(0, "docs/capabilities/pay.md", &base);
    let document = shop.of("pay", correct);
    assert_ne!(without_marks(&document.after), base);
    assert_eq!(shop.press(vec![document]).outcome, "committed");
    let own = base.replace(own[0], own[1]);
    shop.commit_later(1, "docs/capabilities/pay.md", &own);
    shop.answered(&["refund"]);
    assert_eq!(shop.on_side(PAY), own);
    assert_eq!(shop.dropped(), [PAY]);
}

#[test]
fn a_corrected_line_that_stood_twice_goes_nowhere() {
    no_place_is_guessed(
        "aside-line-twice",
        "\n## Includes\n- Fees.\n- Other.\n\n## Excludes\n- Fees.\n- More.\n",
        |text| text.replace("Excludes\n- Fees.", "Excludes\n- Fees of a refund."),
        ["Excludes\n- Fees.", "Excludes"],
    );
}

#[test]
fn a_correction_is_not_taken_for_the_line_the_next_one_looks_for() {
    no_place_is_guessed(
        "aside-line-chain",
        "\n- Cash is taken.\n- Cards are taken.\n",
        |text| {
            let text = text.replace("- Cards are taken.", "- Cards and cash are taken.");
            text.replace("- Cash is taken.", "- Cards are taken.")
        },
        ["- Cards are taken.", "- Vouchers are taken."],
    );
}

#[test]
fn a_corrected_bullet_does_not_follow_into_the_opposite_list() {
    let includes = "\n## Includes\n- Refunds.\n- Fees.\n";
    no_place_is_guessed(
        "aside-other-list",
        &format!("{includes}\n## Excludes\n- Tips.\n"),
        |text| text.replace("- Refunds.", "- Refunds, full and partial."),
        [
            &format!("{includes}\n## Excludes\n- Tips.\n"),
            "\n## Includes\n- Fees.\n\n## Excludes\n- Tips.\n- Refunds.\n",
        ],
    );
}

#[test]
fn a_dropped_correction_waits_no_more_once_main_goes_on() {
    let shop = Shop::new("aside-dropped-then-by-hand");
    shop.press(vec![corrected("pay")]);
    let own = text("pay").replace("Does", "Never does");
    shop.commit_later(1, "docs/capabilities/pay.md", &own);
    shop.answered(&["refund"]);
    assert_eq!(shop.dropped(), [PAY]);
    let by_hand = text("pay").replace("Does", "Really does");
    for (after, now) in [(2, by_hand), (3, text("pay"))] {
        shop.commit_later(after, "docs/capabilities/pay.md", &now);
        assert_eq!(shop.dropped(), Vec::<String>::new());
        assert_eq!(shop.reworded(), Vec::<String>::new());
        shop.answered(&["ship"]);
        assert_eq!(shop.on_side(PAY), now);
        assert_eq!(shop.dropped(), Vec::<String>::new(), "after an answer");
    }
}

#[test]
fn a_line_added_and_two_joined_do_not_pair_up() {
    no_place_is_guessed(
        "aside-line-joined",
        "\n- Cards.\n- Vouchers.\n- Cash.\n- Coins.\n",
        |text| {
            let text = text.replace("- Cards.\n", "- Cards.\n- Transfers.\n");
            text.replace("- Cash.\n- Coins.", "- Cash and coins.")
        },
        ["- Vouchers.\n", "- Vouchers.\n  - Only of this shop.\n"],
    );
}

#[test]
fn accepted_words_outlive_the_commit_that_brought_them() {
    let shop = Shop::new("aside-cleaned-up");
    let moved = shop.commit_later(1, "src/pay.ts", "two();\n");
    marked_later(&shop, 2);
    let first = shop.press(vec![corrected("pay")]);
    assert_eq!(first.outcome, "committed", "{first:?}");
    shop.git(&["commit", "-q", "--amend", "-m", "another word"]);
    shop.answered(&["refund"]);
    shop.git(&["reflog", "expire", "--expire=now", "--all"]);
    shop.git(&["gc", "-q", "--prune=now"]);
    assert_eq!(shop.reworded(), [PAY]);
    assert!(
        shop.is_listed("pay", &shop.head()).0,
        "{moved}: read by nobody"
    );
    assert_eq!(shop.press(vec![answer("pay")]).awaits_merge, [PAY]);
    shop.commit_later(3, "src/other.ts", "x\n");
    shop.answered(&["ship"]);
    assert!(shop.on_side(PAY).contains("Really does pay."));
}

#[test]
fn code_taken_off_main_does_not_come_back_by_the_branch() {
    let shop = Shop::new("aside-second-parent");
    shop.answered(&["ship"]);
    let taken_back = shop.commit_later(1, "src/pay.ts", "plan();\n");
    answered_later(&shop, 2, "refund");
    shop.git(&["reset", "-q", "--hard", "HEAD~1"]);
    shop.answered(&["pay"]);
    let changed = shop.git(&["diff", "--name-only", "HEAD", SIDE]);
    assert!(!changed.contains("src/"), "{changed}");
    let holding = shop.git(&["branch", "--contains", &taken_back]);
    assert_eq!(holding, "", "no branch holds it any more");
    assert_eq!(shop.count(), 3);
}

#[test]
fn a_question_a_merge_of_two_changes_leaves_open_is_asked_again() {
    for how in ["merge", "squash"] {
        let shop = Shop::new(&format!("aside-joined-{how}"));
        shop.commit_later(1, "src/pay.ts", "two();\n");
        let corrected = shop.of("pay", |text| text.replace("Does", "Really does"));
        assert_eq!(shop.press_later(2, corrected).outcome, "committed");
        let again = shop.commit_later(3, "src/pay.ts", "three();\n");
        let edited = text("pay") + "\nSee also ship.\n";
        shop.commit_later(4, "docs/capabilities/pay.md", &edited);
        assert_eq!(shop.press_later(5, answer("refund")).outcome, "committed");
        assert!(shop.is_listed("pay", &again).0, "{how}, before");
        shop.at(6, || {
            if how == "merge" {
                shop.git(&["merge", "-q", "--no-ff", "-m", "marks", SIDE]);
            } else {
                shop.git(&["merge", "-q", "--squash", SIDE]);
                shop.git(&["commit", "-qm", "squashed"]);
            }
        });
        let merged = fs::read_to_string(shop.scratch.work.join("docs").join(PAY)).unwrap();
        assert!(merged.contains("Really does") && merged.contains("See also"));
        assert!(shop.is_listed("pay", &again).0, "{how}");
    }
}

/// The answer to `pay` as the app gives it: its mark names the commit the code was read at.
fn marked_later(shop: &Shop, hours: u64) {
    let document = shop.of("pay", |text| text);
    assert_eq!(shop.press_later(hours, document).outcome, "committed");
}

#[test]
fn a_question_comes_back_however_the_answer_came_to_main() {
    for how in ["squash", "rebase", "merge", "pulled"] {
        let shop = Shop::new(&format!("aside-landed-{how}"));
        let moved = if how == "pulled" {
            shop.git(&["checkout", "-q", "-b", "feature"]);
            let moved = shop.commit_later(1, "src/pay.ts", "two();\n");
            shop.git(&["checkout", "-q", "main"]);
            marked_later(&shop, 2);
            shop.git(&["merge", "-q", "--no-ff", "-m", "feature", "feature"]);
            moved
        } else {
            marked_later(&shop, 1);
            shop.commit_later(2, "src/pay.ts", "two();\n")
        };
        assert!(shop.is_listed("pay", &moved).0, "{how}");
        let later = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs() + 5 * 3600;
        let _git = shop
            .scratch
            .with_git(&format!("export GIT_COMMITTER_DATE='@{later} +0000'"));
        match how {
            "squash" => {
                shop.git(&["merge", "-q", "--squash", SIDE]);
                shop.git(&["commit", "-qm", "squashed"]);
            }
            "rebase" => {
                shop.git(&["cherry-pick", SIDE]);
            }
            _ => {
                shop.git(&["merge", "-q", "--no-ff", "-m", "marks", SIDE]);
            }
        }
        assert_eq!(shop.is_listed("pay", &moved), (true, 1), "{how}");
        shop.git(&["branch", "-D", ASIDE_BRANCH]);
        assert_eq!(
            shop.is_listed("pay", &moved),
            (true, 1),
            "{how}, without the branch"
        );
        assert!(!shop.is_listed("ship", &moved).0);
    }
}

#[test]
fn words_a_person_put_into_an_answer_are_not_marked_over() {
    let shop = Shop::new("aside-own-words");
    shop.answered(&["pay"]);
    shop.git(&["checkout", "-q", ASIDE_BRANCH]);
    let held = shop.press(vec![answer("refund")]).hold.unwrap();
    assert_eq!((held.reason, held.detail.as_str()), ("aside", "work"));
    let own = answer("pay").after.replace("Does pay.", "Pays by card.");
    fs::write(shop.scratch.work.join("docs").join(PAY), &own).unwrap();
    shop.git(&["commit", "-qa", "--amend", "--no-edit"]);
    shop.git(&["checkout", "-q", "main"]);
    let result = shop.press(vec![answer("pay")]);
    assert_eq!((result.outcome, result.awaits_merge.len()), ("nothing", 1));
    assert_eq!(shop.on_side(PAY), own);
}

#[test]
fn a_branch_main_ran_ahead_of_counts_from_older_work_too() {
    let shop = Shop::new("aside-ran-ahead");
    shop.git(&["branch", "feature"]);
    shop.answered(&["ship"]);
    shop.git(&["merge", "-q", "--ff-only", SIDE]);
    shop.commit_later(1, "src/other.ts", "x\n");
    let run = shop.answered(&["pay"]);
    shop.git(&["checkout", "-q", "feature"]);
    assert_eq!(shop.dated_by(PAY), run);
}

#[test]
fn a_default_branch_origin_does_not_name_takes_no_commit_either() {
    let shop = Shop::new("aside-unnamed-default");
    shop.git(&["remote", "set-head", "origin", "-d"]);
    let before = shop.head();
    assert_eq!(shop.press(vec![answer("pay")]).aside, Some(ASIDE_BRANCH));
    assert_eq!(shop.head(), before);
}

#[test]
fn a_document_that_is_a_link_is_left() {
    let shop = Shop::new("aside-link");
    let link = "capabilities/link.md";
    std::os::unix::fs::symlink("pay.md", shop.scratch.work.join("docs").join(link)).unwrap();
    shop.git(&["add", "."]);
    shop.git(&["commit", "-qm", "link"]);
    for branch in ["main", "work"] {
        shop.git(&["checkout", "-q", "-B", branch]);
        let document = RecheckDocument {
            path: link.into(),
            ..answer("pay")
        };
        let result = shop.press(vec![document]);
        assert_eq!(result.changed_meanwhile, [link], "{branch}: {result:?}");
    }
}

#[test]
fn a_file_cited_from_the_folder_it_stands_in_is_compared_by_commit_too() {
    let shop = Shop::new("aside-dotted");
    let dotted = text("pay").replace("path: src", "path: ./src");
    shop.commit_later(0, "docs/capabilities/pay.md", &dotted);
    shop.git(&["checkout", "-q", "-b", "elsewhere"]);
    let older = shop.commit_later(1, "src/pay.ts", "two();\n");
    shop.git(&["checkout", "-q", "main"]);
    {
        let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
        let date = format!("export GIT_COMMITTER_DATE='@{} +0000'", now + 2 * 3600);
        let _git = shop.scratch.with_git(&date);
        let after = answer("pay").after.replace("path: src", "path: ./src");
        let before = dotted;
        let path = PAY.into();
        shop.press(vec![RecheckDocument {
            path,
            before,
            after,
        }]);
    }
    shop.git(&["merge", "-q", "--ff-only", "elsewhere"]);
    let row = ListedRow {
        document: PAY.into(),
        source: None,
        path: "./src/pay.ts".into(),
        commit: Some(older),
    };
    let standing = listed::standing(&shop.kept, &shop.vault, vec![row]);
    assert!(standing.unwrap().unwrap().parts[0].is_listed);
}

#[test]
fn a_refresh_with_many_answers_compares_them_in_one_run_and_the_next_in_none() {
    let shop = Shop::new("aside-one-run");
    for name in ["pay", "refund", "ship"] {
        shop.answered(&[name]);
    }
    let log = shop.scratch.work.join("../asked");
    let _git = shop
        .scratch
        .with_git(&format!("echo \"$*\" >> '{}'", log.display()));
    let compared = || {
        fs::write(&log, "").unwrap();
        shop.is_listed("pay", &shop.head());
        let asked = fs::read_to_string(&log).unwrap();
        asked.matches("diff-tree --stdin").count()
    };
    assert_eq!((compared(), compared()), (1, 0));
}
