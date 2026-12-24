//! Questions answered without starting `git`: where the repository around a folder is, and what
//! `HEAD` names. One press asks them many times over, and each start costs as much as a read that
//! says something new.
//!
//! `git` answers the first question about a folder, so that a repository it refuses stays refused.
//! Where things are is then its own answer, given again for as long as every file that decided it
//! says what it said then. What `HEAD` names is read anew each time, from the two files `git` keeps
//! it in; whatever stands there and is not what `git` writes is left to `git`.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use crate::direct_read::read_whole;
use crate::named_programs::ReadRepository;
use crate::pre_read::{Environment, Place};
use crate::repository::CommitId;
use crate::repository_files::{ConfigTexts, RepositoryFiles};
use crate::runner::GitOutput;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Question {
    /// A `rev-parse` whose every word asks for a place.
    Place,
    /// `rev-parse HEAD`
    Commit,
    /// `symbolic-ref HEAD`
    Branch,
}

impl Question {
    fn of(args: &[String]) -> Option<Self> {
        let words: Vec<&str> = args.iter().map(String::as_str).collect();
        match words.as_slice() {
            ["rev-parse", "HEAD"] => Some(Self::Commit),
            ["symbolic-ref", "-q" | "--quiet", "HEAD"] => Some(Self::Branch),
            ["rev-parse", places @ ..] if !places.is_empty() && ask_for_places(places) => {
                Some(Self::Place)
            }
            _ => None,
        }
    }
}

fn ask_for_places(mut words: &[&str]) -> bool {
    while let [word, rest @ ..] = words {
        words = match (*word, rest) {
            ("--git-path", [_, rest @ ..]) => rest,
            (
                "--show-toplevel"
                | "--absolute-git-dir"
                | "--git-dir"
                | "--git-common-dir"
                | "--path-format=absolute",
                _,
            ) => rest,
            _ => return false,
        };
    }
    true
}

/// A repository as `git` was asked about it.
#[derive(Clone)]
struct State {
    files: Arc<RepositoryFiles>,
    texts: ConfigTexts,
}

impl State {
    /// `None` where what `git` says may hang on more than these files.
    fn now(place: &Place, environment: &Environment) -> Option<Self> {
        // Whatever is wrong here, the run itself is refused for it and says so.
        let read = ReadRepository::at(place, environment).ok()?;
        let files = Arc::clone(read.lasting_files()?);
        let texts = files.config_texts()?;
        Some(Self { files, texts })
    }

    fn still_holds(&self) -> bool {
        self.files.is_still_here() && self.files.config_texts().as_ref() == Some(&self.texts)
    }
}

/// What `git` answered about a repository in one state.
struct Accepted {
    state: State,
    places: HashMap<Vec<String>, GitOutput>,
}

fn accepted() -> &'static Mutex<HashMap<Place, Accepted>> {
    static ACCEPTED: OnceLock<Mutex<HashMap<Place, Accepted>>> = OnceLock::new();
    ACCEPTED.get_or_init(Mutex::default)
}

/// A question `git` has to answer, and the state it is asked in.
pub(crate) struct Asking {
    place: Place,
    state: State,
}

pub(crate) enum Known {
    Answer(GitOutput),
    /// With an [`Asking`] the answer is worth keeping.
    Ask(Option<Asking>),
}

pub(crate) fn known(cwd: &Path, args: &[String], environment: &Environment) -> Known {
    let Some(question) = Question::of(args) else {
        return Known::Ask(None);
    };
    let place = Place::Around(cwd.to_path_buf());
    let Some(state) = State::now(&place, environment) else {
        return Known::Ask(None);
    };
    if let Ok(all) = accepted().lock()
        && let Some(then) = all.get(&place)
        && then.state.texts == state.texts
        && then.state.files.is_still_here()
    {
        let answer = match question {
            Question::Place => then.places.get(args).cloned(),
            Question::Commit => state.head().map(|head| printed(head.commit.as_str())),
            Question::Branch => state.head().and_then(|head| Some(printed(&head.branch?))),
        };
        if let Some(answer) = answer {
            return Known::Answer(answer);
        }
    }
    Known::Ask(Some(Asking { place, state }))
}

fn printed(line: &str) -> GitOutput {
    GitOutput {
        code: Some(0),
        stdout: format!("{line}\n").into_bytes(),
        stderr: Vec::new(),
    }
}

impl Asking {
    /// Keeps what `git` said, unless what decided it changed while it was asked.
    pub(crate) fn keep(self, args: &[String], output: &GitOutput) {
        let Self { place, state } = self;
        if !output.success() || !state.still_holds() {
            return;
        }
        let Ok(mut all) = accepted().lock() else {
            return;
        };
        if let Some(then) = all.get_mut(&place)
            && then.state.texts == state.texts
            && then.state.files.is_still_here()
        {
            then.places.insert(args.to_vec(), output.clone());
        } else {
            let places = HashMap::from([(args.to_vec(), output.clone())]);
            all.insert(place, Accepted { state, places });
        }
    }
}

/// A branch, by its full name, where one is checked out, and the commit.
struct Head {
    branch: Option<String>,
    commit: CommitId,
}

impl State {
    /// `None` before the first commit, and where the name of the branch stands for another name or
    /// the id is not one of a SHA-1 object: `git` takes as much of a longer one as it needs.
    fn head(&self) -> Option<Head> {
        if !self.texts.name_sha1() {
            return None;
        }
        // Where a repository keeps its names in tables, `HEAD` names a branch that no file has.
        let head = line_of(&self.files.git_dir().join("HEAD"))?;
        let Some(branch) = head.strip_prefix("ref: ") else {
            let commit = object_id(&head)?;
            return Some(Head {
                branch: None,
                commit,
            });
        };
        let is_plain = branch.starts_with("refs/heads/") && !branch.contains("..");
        let commit = is_plain.then(|| line_of(&self.files.shared_file(branch)))??;
        Some(Head {
            branch: Some(branch.to_string()),
            commit: object_id(&commit)?,
        })
    }
}

fn object_id(text: &str) -> Option<CommitId> {
    CommitId::new(text).filter(|id| id.as_str() == text && text.len() == SHA1_NAME)
}

/// The length of a SHA-1 name in text.
const SHA1_NAME: usize = 40;
/// Longer than any name of a branch.
const LINE_LIMIT: u64 = 8 * 1024;

/// The one line of a file as `git` writes it. A link may stand for a name, so none is followed.
fn line_of(file: &Path) -> Option<String> {
    if !std::fs::symlink_metadata(file).ok()?.is_file() {
        return None;
    }
    let text = String::from_utf8(read_whole(file, LINE_LIMIT)?).ok()?;
    let line = text.strip_suffix('\n')?;
    let is_one_line = !line.contains(|sign: char| sign.is_control());
    is_one_line.then(|| line.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{GitInvocation, run_git};

    fn git(repo: &Path, args: &[&str]) -> String {
        let done = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
            .args(args)
            .current_dir(repo)
            .output()
            .expect("git");
        assert!(done.status.success(), "{args:?}");
        String::from_utf8(done.stdout).expect("text")
    }

    fn owned(args: &[&str]) -> Vec<String> {
        args.iter().map(|arg| (*arg).to_string()).collect()
    }

    /// What this crate answers, and whether it knew that without `git`.
    fn asked(repo: &Path, args: &[&str]) -> (GitOutput, bool) {
        let args = owned(args);
        let environment: Vec<_> = std::env::vars_os().collect();
        let is_known = matches!(known(repo, &args, &environment), Known::Answer(_));
        let output = run_git(GitInvocation::new(repo, &args)).expect("git runs");
        (output, is_known)
    }

    const PLACES: [&str; 6] = [
        "rev-parse",
        "--show-toplevel",
        "--absolute-git-dir",
        "--git-common-dir",
        "--git-path",
        "MERGE_HEAD",
    ];
    const QUESTIONS: [&[&str]; 3] = [
        &PLACES,
        &["rev-parse", "HEAD"],
        &["symbolic-ref", "-q", "HEAD"],
    ];

    fn folder_with_a_repository() -> (tempfile::TempDir, std::path::PathBuf) {
        let folder = tempfile::tempdir().expect("folder");
        let repo = std::fs::canonicalize(folder.path())
            .expect("folder")
            .join("repo");
        std::fs::create_dir(&repo).expect("folder");
        git(&repo, &["init", "-q", "-b", "main"]);
        (folder, repo)
    }

    /// Each step changes what one of the questions comes to, right after they were all answered.
    #[test]
    fn every_answer_is_the_one_git_gives_then_whatever_changed_since_the_last() {
        let (_folder, repo) = folder_with_a_repository();
        let elsewhere = repo.with_file_name("elsewhere");
        let long = |file: &str| {
            let id = git(&repo, &["rev-parse", "HEAD"]);
            let text = format!("{}{}\n", id.trim_end(), "a".repeat(24));
            std::fs::write(repo.join(".git").join(file), text).expect("written");
        };
        let steps: [(&str, &dyn Fn()); 13] = [
            ("no commit", &|| {}),
            ("a commit", &|| {
                drop(git(&repo, &["commit", "-qm", "1", "--allow-empty"]));
            }),
            ("another", &|| {
                drop(git(&repo, &["commit", "-qm", "2", "--allow-empty"]));
            }),
            ("names in one file", &|| {
                drop(git(&repo, &["pack-refs", "--all"]));
            }),
            ("another branch", &|| {
                drop(git(&repo, &["switch", "-qc", "a/b"]));
            }),
            ("a name moved", &|| {
                drop(git(&repo, &["update-ref", "refs/heads/a/b", "HEAD~1"]));
            }),
            ("a commit alone", &|| {
                drop(git(&repo, &["switch", "-q", "--detach"]));
            }),
            ("a name with more behind it", &|| long("refs/heads/a/b")),
            ("a commit with more behind it", &|| {
                git(&repo, &["switch", "-q", "--detach", "main"]);
                long("HEAD");
            }),
            ("another working tree", &|| {
                std::fs::create_dir(&elsewhere).expect("folder");
                let elsewhere = elsewhere.to_str().expect("text");
                git(&repo, &["config", "core.worktree", elsewhere]);
            }),
            ("its own again", &|| {
                drop(git(&repo, &["config", "--unset", "core.worktree"]));
            }),
            ("another repository", &|| {
                std::fs::rename(repo.join(".git"), repo.with_file_name("old")).expect("rename");
                git(&repo, &["init", "-q", "-b", "other"]);
            }),
            ("a name that is a link", &|| {
                git(&repo, &["commit", "-qm", "3", "--allow-empty"]);
                git(
                    &repo,
                    &["symbolic-ref", "refs/heads/link", "refs/heads/other"],
                );
                git(&repo, &["symbolic-ref", "HEAD", "refs/heads/link"]);
            }),
        ];
        for (step, change) in steps {
            change();
            for question in QUESTIONS {
                for time in ["first", "second"] {
                    let (answer, _) = asked(&repo, question);
                    let plain = std::process::Command::new("git")
                        .args(question)
                        .current_dir(&repo)
                        .output()
                        .expect("git");
                    let expected = (plain.status.code(), plain.stdout);
                    assert_eq!(
                        (answer.code, answer.stdout),
                        expected,
                        "{step}, {time}: {question:?}"
                    );
                }
            }
        }
    }

    /// Nothing in the first repository changes, only what the folder asked about is.
    #[test]
    fn no_answer_outlives_the_folder_it_was_given_for() {
        let (_folder, repo) = folder_with_a_repository();
        git(&repo, &["commit", "-qm", "1", "--allow-empty"]);
        let below = repo.join("below");
        let other = repo.with_file_name("other");
        git(&repo, &["init", "-q", "-b", "other", "../other"]);
        std::fs::create_dir(other.join("in-other")).expect("folder");
        let changes: [(&str, &dyn Fn()); 3] = [
            ("gone", &|| std::fs::remove_dir(&below).expect("remove")),
            ("a repository without a `.git`", &|| {
                drop(git(&repo, &["init", "-q", "--bare", "below"]));
            }),
            ("a link to another repository", &|| {
                std::fs::remove_dir(&below).expect("remove");
                #[cfg(unix)]
                std::os::unix::fs::symlink(other.join("in-other"), &below).expect("link");
                #[cfg(windows)]
                std::os::windows::fs::symlink_dir(other.join("in-other"), &below).expect("link");
            }),
        ];
        for (change, changed) in changes {
            if let Ok(metadata) = std::fs::symlink_metadata(&below)
                && metadata.is_dir()
            {
                std::fs::remove_dir_all(&below).expect("remove");
            }
            std::fs::create_dir(&below).expect("folder");
            let environment: Vec<_> = std::env::vars_os().collect();
            let is_known = |question: &[&str]| {
                matches!(
                    known(&below, &owned(question), &environment),
                    Known::Answer(_)
                )
            };
            for question in QUESTIONS {
                drop(asked(&below, question));
                assert!(is_known(question), "{change}: {question:?} before");
            }
            changed();
            for question in QUESTIONS {
                assert!(!is_known(question), "{change}: {question:?}");
            }
        }
    }

    #[test]
    fn git_answers_first_and_once() {
        let (_folder, repo) = folder_with_a_repository();
        git(&repo, &["commit", "-qm", "1", "--allow-empty"]);
        assert!(
            !asked(&repo, QUESTIONS[1]).1,
            "git may refuse the repository"
        );
        assert!(asked(&repo, QUESTIONS[1]).1);
        assert!(asked(&repo, QUESTIONS[2]).1);
        assert!(!asked(&repo, QUESTIONS[0]).1);
        assert!(asked(&repo, QUESTIONS[0]).1);
    }

    #[test]
    fn a_question_with_any_other_word_is_gits() {
        for args in [
            &["rev-parse"][..],
            &["rev-parse", "--show-toplevel", "HEAD"],
            &["rev-parse", "--git-path"],
            &["rev-parse", "--is-shallow-repository"],
            &["rev-parse", "HEAD^"],
            &["-c", "safe.bareRepository=all", "rev-parse", "--git-dir"],
            &["symbolic-ref", "HEAD", "refs/heads/x"],
            &["status"],
        ] {
            assert_eq!(Question::of(&owned(args)), None, "{args:?}");
        }
    }
}
