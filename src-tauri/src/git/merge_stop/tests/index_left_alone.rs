//! What the Git screen asks leaves the index to whoever writes it, and takes no file that was only
//! touched for a change.

use std::time::Duration;

use super::*;
use crate::git::PageIndexes;
use crate::git::commits::git_diff;
use crate::git::merge_stop::stopped::{edited, unlike_the_last_commit};
use crate::git::repository_changes::repository_changes;
use crate::git::status::git_status;
use crate::git::unseen_edits::unseen_edits;

/// Stopped in a merge over `a.txt`. `program.sh` was only made a program, and two were only touched,
/// one of them behind a mark.
fn stopped_in_a_merge() -> Planted {
    let files = [
        "a.txt",
        "back.txt",
        "marked.txt",
        "program.sh",
        "touched.txt",
    ];
    let files = files.map(|name| (name, "one\n"));
    let planted = Planted::new("index-left-alone", &files);
    planted.git(&["switch", "-qc", "side"]);
    planted.write("a.txt", "theirs\n");
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", "ours\n");
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "-q", "side"]), "it stops");

    planted.git(&["update-index", "--assume-unchanged", "marked.txt"]);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let program = fs::Permissions::from_mode(0o755);
        fs::set_permissions(planted.work.join("program.sh"), program).unwrap();
    }
    for name in ["marked.txt", "touched.txt"] {
        let file = fs::File::options()
            .append(true)
            .open(planted.work.join(name))
            .unwrap();
        file.set_modified(SystemTime::now() + Duration::from_mins(1))
            .unwrap();
    }
    planted
}

/// Its content, its time and the names beside it, where a copy or a part of a split one would stand.
fn index(work: &Path) -> (Vec<u8>, SystemTime, Vec<String>) {
    let folder = work.join(".git");
    let file = folder.join("index");
    let time = fs::metadata(&file).unwrap().modified().unwrap();
    let beside = fs::read_dir(folder).unwrap();
    let beside = beside.map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned());
    let mut beside: Vec<String> = beside.collect();
    beside.sort();
    (fs::read(file).unwrap(), time, beside)
}

/// Asks `question`, and whether its answer names the file that was made a program.
#[track_caller]
fn leaves_the_index(planted: &Planted, question: impl FnOnce(String) -> Value) -> bool {
    let before = index(&planted.work);
    let answer = question(planted.vault()).to_string();
    assert!(index(&planted.work) == before, "the index is written");
    for file in ["marked.txt", "touched.txt"] {
        assert!(!answer.contains(file), "{file} is listed: {answer}");
    }
    answer.contains("program.sh")
}

#[test]
fn no_question_of_the_git_screen_writes_the_index_or_lists_a_file_only_touched() {
    let planted = stopped_in_a_merge();
    planted.git(&["config", "core.splitIndex", "true"]);
    for differ in [edited, unlike_the_last_commit] {
        let names = |_| json!(differ(&planted.work).unwrap());
        assert_eq!(leaves_the_index(&planted, names), cfg!(unix));
    }
    leaves_the_index(&planted, |vault| json!(git_merge_abort_ask(vault).unwrap()));

    // On disk what the last commit has, and not what is staged.
    planted.write("back.txt", "staged\n");
    planted.git(&["add", "back.txt"]);
    planted.write("back.txt", "one\n");
    let changes =
        |vault: String| json!(repository_changes(&vault, &PageIndexes::default()).unwrap());
    assert_eq!(leaves_the_index(&planted, changes), cfg!(unix));
    let diff = |vault| json!(git_diff(vault, None).unwrap());
    assert_eq!(leaves_the_index(&planted, diff), cfg!(unix));

    leaves_the_index(&planted, |vault| json!(git_status(vault).unwrap()));
    leaves_the_index(&planted, |vault| json!(git_stopped(vault).unwrap()));
    leaves_the_index(&planted, |_| {
        json!(unseen_edits(&planted.work, ".").unwrap())
    });
}
