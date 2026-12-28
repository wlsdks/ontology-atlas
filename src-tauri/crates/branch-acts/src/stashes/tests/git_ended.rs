//! A Git that ends at any one of its runs, as a slow machine ends one that is late. What a press answers
//! then is true, whichever run it was.

use super::*;

/// `press` with a Git that does `body` before each of its runs.
fn with_git<T>(repo: &Planted, body: &str, press: impl FnOnce() -> T) -> T {
    let folder = repo.dir.join("ends");
    fs::create_dir_all(&folder).unwrap();
    let path = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{path}'\ncd '{}'\n{body}\ncd - >/dev/null\nexec git \"$@\"",
        folder.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let minute = std::time::Duration::from_mins(1);
    let _git = git_calls::test_git::stand_in::install(&folder, minute);
    press()
}

/// The run numbered `at` of all that `press` makes ends before it began, or once it is `done`. Answers
/// also whether there were that many.
fn with_a_run_ended<T>(
    repo: &Planted,
    at: usize,
    done: bool,
    press: impl FnOnce() -> T,
) -> (T, bool) {
    let first = if done {
        "cd - >/dev/null; git \"$@\"; "
    } else {
        ""
    };
    let body = format!(
        "echo >> count\n\
         if [ $(($(wc -l < count))) = {at} ]; then echo \"$@\" > ended; {first}kill -9 $$; fi"
    );
    let went = with_git(repo, &body, press);
    (went, repo.dir.join("ends/ended").exists())
}

#[test]
fn what_a_stash_answers_is_true_whichever_run_of_git_ends() {
    std::thread::scope(|scope| {
        for done in [false, true] {
            scope.spawn(move || {
                for at in 1.. {
                    let repo = with_changes("aside-ended");
                    let (texts, before) = (repo.texts(), repo.everything());
                    let (went, is_ended) =
                        with_a_run_ended(&repo, at, done, || repo.stash_as(None));
                    if !is_ended {
                        assert!(at > 40, "{at}");
                        break;
                    }
                    let run = fs::read_to_string(repo.dir.join("ends/ended")).unwrap();
                    let say = format!("{at}, done {done}, {went:?}: {run}");
                    let now = repo.texts();
                    assert_eq!(texts.difference(&now).count(), 0, "{say}");
                    let stray = repo.work.join("atlas-set-aside.lock");
                    assert!(!stray.exists(), "{say}");
                    match went {
                        Became::NotDone(why) => {
                            assert_eq!(repo.everything(), before, "{say}");
                            // Nobody else is at work here.
                            assert_ne!(why, BranchActFailure::Changed, "{say}");
                        }
                        Became::Done(StashMade::Made { stash, left }) => {
                            assert_eq!(repo.stashes(), [stash], "{say}");
                            assert_eq!(left, Vec::<String>::new(), "{say}");
                            assert_eq!(repo.git(&["status", "--porcelain"]), "", "{say}");
                        }
                        Became::Done(StashMade::Unclear { stash }) => {
                            assert_eq!(repo.stashes(), [stash], "{say}");
                        }
                        _ => panic!("{say}"),
                    }
                }
            });
        }
    });
}

/// The stash goes on the list, that Git ends, and none can read the list after it.
#[test]
fn a_stash_that_may_be_on_the_list_is_named() {
    let repo = with_changes("aside-list-closed");
    let files = repo.everything().files;
    let body = "case \"$*\" in\n\
                *' stash store '*) : > stored; cd - >/dev/null; git \"$@\"; kill -9 $$;;\n\
                *refs/stash*) [ -e stored ] && exit 1;;\nesac";
    let went = with_git(&repo, body, || repo.stash_as(None));
    let [stash] = &repo.stashes()[..] else {
        panic!("{went:?}");
    };
    let stash = stash.clone();
    assert_eq!(went, Became::Done(StashMade::Unclear { stash }));
    assert_eq!(repo.everything().files, files);
}
