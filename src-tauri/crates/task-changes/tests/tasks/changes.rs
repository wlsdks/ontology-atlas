//! What a task changed, read from real worktrees.
use std::fs;
#[cfg(unix)]
use std::path::Path;

use crate::shop::{Shop, commit, file, git, lines, names, of, ten_lines, total, tries, write};
use atlas_contract::Count;
use task_changes::{Extent, How, Kind, NotRead, Worktree};

#[test]
fn committed_staged_unstaged_and_new_are_one_comparison() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "src/pay.ts", &(ten_lines("src/pay.ts") + "one\n"));
    commit(&task, "one more");
    write(
        &task,
        "src/pay.ts",
        &(ten_lines("src/pay.ts") + "one\ntwo\n"),
    );
    git(&task, &["add", "src/pay.ts"]);
    write(
        &task,
        "src/pay.ts",
        &(ten_lines("src/pay.ts") + "one\ntwo\nthree\n"),
    );
    write(&task, "src/new.ts", "a\nb");
    fs::remove_file(task.join("README.md")).unwrap();
    write(&task, ".gitignore", "built/\n");
    write(&task, "built/out.js", "x\n");

    let changes = shop.changes("task");
    assert_eq!(
        names(&changes),
        [".gitignore", "README.md", "src/new.ts", "src/pay.ts"]
    );
    assert_eq!(lines(&changes, "src/pay.ts"), "+3 -0");
    assert_eq!(lines(&changes, "src/new.ts"), "+2 -0");
    assert_eq!(lines(&changes, "README.md"), "+0 -10");
    assert_eq!(file(&changes, "src/new.ts").how, How::New);
    assert_eq!(file(&changes, "src/pay.ts").how, How::Edited);
    assert_eq!(file(&changes, "README.md").how, How::Deleted);
    assert_eq!(file(&changes, "README.md").kind, Kind::Docs);
    assert_eq!(file(&changes, "README.md").changed_at, None);
    assert!(file(&changes, "src/pay.ts").changed_at.is_some());
    assert_eq!(total(&changes), (4, 6, 10));
    assert_eq!(changes.total.extent, Extent::Whole);
}

#[test]
fn the_files_that_wait_for_a_commit_are_counted_beside_those_the_branch_changed() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "committed.ts", "one\n");
    commit(&task, "committed");
    let waiting = |shop: &mut Shop| shop.changes("task").uncommitted.map(Count::get);
    assert_eq!(waiting(&mut shop), Some(0));
    write(&task, "src/pay.ts", "one\n");
    write(&task, "new.ts", "one\n");
    assert_eq!(waiting(&mut shop), Some(2));
    commit(&task, "both");
    assert_eq!(waiting(&mut shop), Some(0));
}

#[test]
fn what_main_brought_is_not_the_tasks() {
    let mut shop = Shop::new();
    let merges = shop.start("merges");
    let rebases = shop.start("rebases");
    let stays = shop.start("stays");
    for (folder, name) in [(&merges, "m.ts"), (&rebases, "r.ts"), (&stays, "s.ts")] {
        write(folder, name, "mine\n");
        commit(folder, name);
    }
    write(&shop.main(), "src/of-main.ts", &ten_lines("main"));
    commit(&shop.main(), "main moved");
    git(&merges, &["merge", "-q", "--no-edit", "main"]);
    git(&rebases, &["rebase", "-q", "main"]);

    assert_eq!(names(&shop.changes("merges")), ["m.ts"]);
    assert_eq!(names(&shop.changes("rebases")), ["r.ts"]);
    assert_eq!(names(&shop.changes("stays")), ["s.ts"]);
}

#[test]
fn a_task_merged_into_main_still_shows_its_work() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "mine.ts", "mine\n");
    commit(&task, "mine");
    git(
        &shop.main(),
        &["merge", "-q", "--no-ff", "--no-edit", "task"],
    );
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);
}

#[test]
fn an_old_branch_merged_into_main_later_leaves_the_count_where_it_was() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    git(&shop.main(), &["checkout", "-q", "-b", "old"]);
    write(&shop.main(), "old.ts", "old\n");
    commit(&shop.main(), "old");
    git(&shop.main(), &["checkout", "-q", "main"]);
    write(&shop.main(), "of-main.ts", "main\n");
    commit(&shop.main(), "main moved");
    write(&task, "mine.ts", "mine\n");
    commit(&task, "mine");
    git(&task, &["merge", "-q", "--no-edit", "main"]);
    git(&shop.main(), &["merge", "-q", "--no-edit", "old"]);
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);
}

#[test]
fn a_branch_whose_beginning_was_forgotten_is_counted_from_main() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "mine.ts", "mine\n");
    commit(&task, "mine");
    shop.ask(
        "task",
        Ok(Worktree {
            folder: task,
            began_at: None,
            counted_from: None,
        }),
    );
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);
}

#[test]
fn a_moved_file_is_one_file() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    fs::create_dir(task.join("lib")).unwrap();
    git(&task, &["mv", "src/pay.ts", "lib/pay now.ts"]);
    write(
        &task,
        "lib/pay now.ts",
        &(ten_lines("src/pay.ts") + "more\n"),
    );
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["lib/pay now.ts"]);
    let before = "src/pay.ts".to_string();
    assert_eq!(
        file(&changes, "lib/pay now.ts").how,
        How::Renamed { before }
    );
    assert_eq!(lines(&changes, "lib/pay now.ts"), "+1 -0");
}

#[test]
fn a_file_taken_out_of_git_and_kept_is_edited_not_gone() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    git(
        &task,
        &["rm", "-q", "--cached", "src/pay.ts", "src/cart.ts"],
    );
    write(&task, "src/pay.ts", &(ten_lines("src/pay.ts") + "more\n"));
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["src/pay.ts"]);
    assert_eq!(file(&changes, "src/pay.ts").how, How::Edited);
    assert_eq!(lines(&changes, "src/pay.ts"), "+1 -0");
}

#[test]
fn a_file_named_as_a_secret_is_named_and_never_opened() {
    let mut shop = Shop::new();
    write(&shop.main(), ".env.shared", "A=1\n");
    commit(&shop.main(), "shared");
    let task = shop.start("task");
    write(&task, ".env.shared", "A=1\nB=2\n");
    write(&task, "app/.env", "TOKEN=1\n");
    // As many bytes as may be read of new files: `later.ts` is counted when `.env` took none.
    write(&task, "later.ts", "12345678\n");
    shop.limits.bytes_of_new_files = 9;
    let changes = shop.changes("task");
    let withheld = "NotCounted { why: SecretName }";
    assert_eq!(lines(&changes, ".env.shared"), withheld);
    assert_eq!(lines(&changes, "app/.env"), withheld);
    assert_eq!(lines(&changes, "later.ts"), "+1 -0");
    assert_eq!(total(&changes), (3, 1, 0));
    assert_eq!(
        changes.total.extent,
        Extent::Whole,
        "three files are three, whatever is known of their lines"
    );
}

#[cfg(unix)]
#[test]
fn a_link_is_one_line_and_is_not_followed() {
    let mut shop = Shop::new();
    let outside = shop.root.join("outside");
    write(&outside, "long.txt", &ten_lines("outside"));
    let task = shop.start("task");
    std::os::unix::fs::symlink(outside.join("long.txt"), task.join("file.txt")).unwrap();
    std::os::unix::fs::symlink(&outside, task.join("folder")).unwrap();
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["file.txt", "folder"]);
    assert_eq!(lines(&changes, "file.txt"), "+1 -0");
    assert_eq!(lines(&changes, "folder"), "+1 -0");
}

/// Every way a setting can name a program, in the repository's settings and in the person's own.
#[cfg(unix)]
#[test]
fn no_program_of_the_settings_is_started() {
    use std::os::unix::fs::PermissionsExt;

    let mut shop = Shop::new();
    let program = shop.root.join("planted.sh");
    let started = shop.root.join("started");
    let script = format!(
        "#!/bin/sh\necho \"$0 $*\" >> '{}'\ncat\n",
        started.display()
    );
    fs::write(&program, script).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    let program = program.display();

    let mine = shop.root.join("mine.gitconfig");
    let own = format!(
        "[diff]\n external = {program}\n[core]\n pager = {program}\n fsmonitor = {program}\n\
         [diff \"own\"]\n textconv = {program}\n command = {program}\n\
         [filter \"own\"]\n clean = {program}\n process = {program}\n required = true\n"
    );
    fs::write(&mine, own).unwrap();
    let settings = [
        "diff.external",
        "diff.repo.textconv",
        "diff.repo.command",
        "filter.repo.clean",
        "filter.repo.process",
        "core.fsmonitor",
    ];
    write(
        &shop.main(),
        ".gitattributes",
        "*.own diff=own filter=own\n*.repo diff=repo filter=repo\n",
    );
    for name in ["a.own", "b.repo"] {
        write(&shop.main(), name, "one\n");
    }
    commit(&shop.main(), "attributes");
    let task = shop.start("task");
    for name in settings {
        git(&shop.main(), &["config", name, &program.to_string()]);
    }
    for name in ["a.own", "b.repo", "new.own", "new.repo"] {
        write(&task, name, "one\ntwo\n");
    }
    write(&task, "src/pay.ts", "one\n");

    shop.with_variable("GIT_CONFIG_GLOBAL", &mine);
    let changes = shop.changes("task");
    assert_eq!(fs::read_to_string(&started).unwrap_or_default(), "");
    assert_eq!(lines(&changes, "src/pay.ts"), "+1 -10");
    // Whether the two that Git tracks were edited, only the filter could say.
    assert_eq!(names(&changes), ["new.own", "new.repo", "src/pay.ts"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
    assert_eq!(changes.uncommitted, None);
    for name in ["new.own", "new.repo"] {
        let filtered = "NotCounted { why: Filter }";
        assert_eq!(lines(&changes, name), filtered, "{name}");
    }

    // The plain Git starts them: what was planted works.
    let _ = tries(&task, &["diff", "HEAD"]);
    assert_ne!(fs::read_to_string(&started).unwrap_or_default(), "");
}

#[test]
fn a_worktree_in_the_middle_of_something_says_so_and_spoils_no_other() {
    let mut shop = Shop::new();
    let rebases = shop.start("rebases");
    let merges = shop.start("merges");
    let works = shop.start("works");
    for folder in [&rebases, &merges] {
        write(folder, "src/pay.ts", "mine\n");
        commit(folder, "mine");
    }
    write(&shop.main(), "src/pay.ts", "main\n");
    commit(&shop.main(), "main moved");
    assert!(!tries(&rebases, &["rebase", "main"]).status.success());
    assert!(!tries(&merges, &["merge", "main"]).status.success());
    write(&works, "new.ts", "one\n");
    let folder = shop.root.join("nowhere");
    shop.ask(
        "unreadable",
        Ok(Worktree {
            folder,
            began_at: None,
            counted_from: None,
        }),
    );
    shop.ask("gone", Err(NotRead::Gone));

    let outcome = shop.read();
    assert_eq!(of(&outcome, "rebases"), Err(NotRead::Rebasing));
    assert_eq!(of(&outcome, "merges"), Err(NotRead::Merging));
    assert_eq!(of(&outcome, "unreadable"), Err(NotRead::Unreadable));
    assert_eq!(of(&outcome, "gone"), Err(NotRead::Gone));
    assert_eq!(names(&of(&outcome, "works").unwrap()), ["new.ts"]);
}

#[test]
fn a_folder_another_repository_took_over_is_not_read() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    fs::remove_dir_all(&task).unwrap();
    test_git_settings::repository(&task, &test_git_settings::TESTER);
    write(&task, "theirs.ts", "one\n");
    commit(&task, "theirs");
    assert_eq!(of(&shop.read(), "task"), Err(NotRead::Unreadable));
}

/// The `.git` file of the task names the main checkout's own Git folder, whose settings then say which
/// files Git looks at.
#[test]
fn files_outside_the_task_are_not_read_where_the_settings_point_at_them() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    let outside = shop.root.join("outside");
    write(&outside, "private.ts", "one\n");
    let main = shop.main();
    write(
        &task,
        ".git",
        &format!("gitdir: {}\n", main.join(".git").display()),
    );
    let elsewhere = outside.to_str().unwrap();
    git(&main, &["config", "core.worktree", elsewhere]);
    assert_eq!(of(&shop.read(), "task"), Err(NotRead::Unreadable));
}

#[test]
fn a_repository_inside_the_task_is_left_out_and_the_total_says_so() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "mine.ts", "one\n");
    let inner = task.join("inner");
    test_git_settings::repository(&inner, &test_git_settings::TESTER);
    write(&inner, "theirs.ts", "one\n");
    commit(&inner, "theirs");
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
    assert_eq!(changes.uncommitted, None);
}

/// `*.big` stands on the disk in capitals and in Git in small letters, as Git LFS keeps a pointer.
#[cfg(unix)]
#[test]
fn a_file_its_filter_wrote_is_not_called_edited() {
    let mut shop = Shop::new();
    let mine = shop.root.join("mine.gitconfig");
    let filter = "[filter \"big\"]\n clean = tr A-Z a-z\n smudge = tr a-z A-Z\n";
    fs::write(&mine, filter).unwrap();
    let with_filter = |folder: &Path, args: &[&str]| {
        let include = format!("include.path={}", mine.display());
        git(folder, &[&["-c", &include], args].concat());
    };
    let main = shop.main();
    write(&main, ".gitattributes", "*.big filter=big\n");
    for name in ["still.big", "staged.big", "committed.big"] {
        write(&main, name, "ONE\n");
    }
    with_filter(&main, &["add", "-A"]);
    with_filter(&main, &["commit", "-qm", "big"]);
    let task = shop.start("task");
    with_filter(&task, &["rm", "-qr", "--cached", "."]);
    with_filter(&task, &["reset", "-q", "--hard"]);
    assert_eq!(fs::read_to_string(task.join("still.big")).unwrap(), "ONE\n");
    write(&task, "committed.big", "TWO\n");
    with_filter(&task, &["commit", "-qam", "two"]);
    write(&task, "staged.big", "TWO\n");
    with_filter(&task, &["add", "-A"]);
    // Git looks into a file whose time is another than it knows.
    for name in ["still.big", "staged.big", "committed.big"] {
        let text = fs::read(task.join(name)).unwrap();
        fs::write(task.join(name), text).unwrap();
    }

    shop.with_variable("GIT_CONFIG_GLOBAL", &mine);
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["committed.big", "staged.big"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
}
