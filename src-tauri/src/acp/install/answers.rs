//! Whether a program found on disk is one an agent can use. A file with the right name may be a
//! package whose own install never finished, or a Node.js older than Claude Code runs on, so the
//! two are asked for their version, and every place that looks for an agent asks the same way.
//!
//! No answer within the limit is not a no: the program counts, since macOS checks a new program
//! before its first run and a busy computer can take long over it, and it is asked again later.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use machine_calls::program_search::{is_node_modules_bin, joined_without_unjoinable};

use super::cli::{NodeVersion, System, is_unfinished};
use crate::acp::detection::command_lookup::{FsProbe, candidate_bin_dirs};
use crate::acp::detection::login_probe::real_probe;
use crate::acp::launch::runtime_environment::apply_runtime_environment;
use crate::child_process::command_output::{self, CaptureError};

/// Both answer in 10 to 20 ms once started before; a first start waits on the system's check,
/// which outlasts 5 s on a busy Mac.
const ANSWER_LIMIT: Duration = Duration::from_secs(15);
const MAX_ANSWER_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Question {
    /// Any version will do.
    Starts,
    /// At least [`NodeVersion::lowest_needed`].
    NodeIsNewEnough,
}

impl Question {
    fn for_program(path: &Path) -> Option<Self> {
        let name = path.file_stem()?;
        if name.eq_ignore_ascii_case("node") {
            Some(Self::NodeIsNewEnough)
        } else if name.eq_ignore_ascii_case("claude") {
            Some(Self::Starts)
        } else {
            None
        }
    }

    fn accepts(self, version: NodeVersion) -> bool {
        match self {
            Self::Starts => true,
            Self::NodeIsNewEnough => {
                NodeVersion::lowest_needed().is_none_or(|lowest| version >= lowest)
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Answer {
    Usable,
    Refused,
    /// The limit passed first.
    Late,
}

impl Answer {
    /// A yes holds while the file is the same one. A no is short: what a program needs may be
    /// installed beside it, and a version manager's `node` stays one file while its version
    /// changes. Only the questions of one screen share it.
    fn holds_for(self) -> Duration {
        match self {
            Self::Usable => Duration::MAX,
            Self::Refused => Duration::from_secs(2),
            Self::Late => Duration::from_mins(5),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct FileState {
    size: u64,
    changed: Option<SystemTime>,
}

struct Kept {
    file: FileState,
    answer: Answer,
    at: Instant,
}

static KEPT: Mutex<Option<HashMap<PathBuf, Kept>>> = Mutex::new(None);

/// The programs an agent can use, asked with the search path an agent would start them with.
pub(crate) struct AgentPrograms {
    path_env: OsString,
    home: Option<PathBuf>,
    app_data: Option<PathBuf>,
}

impl AgentPrograms {
    pub(crate) fn new(
        home: Option<&Path>,
        path_env: Option<&OsStr>,
        app_data: Option<&Path>,
    ) -> Self {
        let (is_executable, list_dir, read_text, _) = real_probe();
        let probe = FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &|_, _, _, _| None,
        };
        let dirs = candidate_bin_dirs(home, path_env, &probe, None, None);
        Self {
            path_env: joined_without_unjoinable(dirs.iter()),
            home: home.map(Path::to_path_buf),
            app_data: app_data.map(Path::to_path_buf),
        }
    }

    pub(crate) fn here(app_data: Option<&Path>) -> Self {
        Self::new(
            crate::home::home_folder().as_deref(),
            std::env::var_os("PATH").as_deref(),
            app_data,
        )
    }

    /// A version manager's stand-in reads settings from the folder it starts in, so that folder is
    /// the person's own where there is one. `claude` is never asked in the home folder: it could
    /// take the settings there for a project's.
    fn starts_in(&self, question: Question) -> PathBuf {
        let home = self
            .home
            .as_ref()
            .filter(|_| question == Question::NodeIsNewEnough);
        [self.app_data.as_ref(), home]
            .into_iter()
            .flatten()
            .find(|dir| dir.is_dir())
            .map_or_else(std::env::temp_dir, PathBuf::clone)
    }

    /// For [`FsProbe::is_executable`]: a file that can be started, that no install left
    /// unfinished, and that answers when it is one of the two asked.
    pub(crate) fn count(&self, path: &Path) -> bool {
        let (is_executable, ..) = real_probe();
        is_executable(path)
            && System::HERE.starts(path)
            && !is_unfinished(path)
            && Question::for_program(path)
                .is_none_or(|question| self.kept_answer(path, question) != Answer::Refused)
    }

    /// The same question about a program an install just wrote, before it counts.
    pub(crate) fn starts(&self, path: &Path) -> bool {
        Question::for_program(path)
            .is_none_or(|question| self.ask(path, question) != Answer::Refused)
    }

    fn kept_answer(&self, path: &Path, question: Question) -> Answer {
        let Some(file) = file_state(path) else {
            return Answer::Refused;
        };
        let kept = || KEPT.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(known) = kept().as_ref().and_then(|answers| answers.get(path))
            && known.file == file
            && known.at.elapsed() < known.answer.holds_for()
        {
            return known.answer;
        }
        let answer = self.ask(path, question);
        kept().get_or_insert_default().insert(
            path.to_path_buf(),
            Kept {
                file,
                answer,
                at: Instant::now(),
            },
        );
        answer
    }

    /// Never a program a package put on the search path of a repository: `candidate_bin_dirs`
    /// skips those folders, and so does this.
    fn ask(&self, path: &Path, question: Question) -> Answer {
        let Some(dir) = path
            .parent()
            .filter(|dir| dir.has_root() && !is_node_modules_bin(dir))
        else {
            return Answer::Refused;
        };
        let started = Instant::now();
        let answer = match command_output::run(
            self.version_command(path, dir, question),
            ANSWER_LIMIT,
            MAX_ANSWER_BYTES,
        ) {
            Ok((true, text)) if NodeVersion::find(&text).is_some_and(|v| question.accepts(v)) => {
                Answer::Usable
            }
            Err(CaptureError::TimedOut) => Answer::Late,
            Ok(_) | Err(CaptureError::Unavailable | CaptureError::TooLarge) => Answer::Refused,
        };
        log::info!(
            "agent program {}: {answer:?} in {} ms",
            path.file_name().unwrap_or_default().display(),
            started.elapsed().as_millis()
        );
        answer
    }

    fn version_command(
        &self,
        path: &Path,
        dir: &Path,
        question: Question,
    ) -> std::process::Command {
        let mut command = std::process::Command::new(path);
        crate::child_process::no_console::hide_console(&mut command);
        command
            .current_dir(self.starts_in(question))
            .arg("--version");
        // Its own folder first: a Claude Code installed as a script starts the Node.js beside it.
        let search = joined_without_unjoinable(
            std::iter::once(dir.to_path_buf())
                .chain(std::env::split_paths(&self.path_env))
                .collect::<Vec<_>>()
                .iter(),
        );
        apply_runtime_environment(&mut command, "claude-acp", &search.to_string_lossy());
        command
    }
}

fn file_state(path: &Path) -> Option<FileState> {
    let meta = std::fs::metadata(path).ok()?;
    Some(FileState {
        size: meta.len(),
        changed: meta.modified().ok(),
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::test_program::write_stand_in;

    struct Folder(crate::test_folder::TestFolder);

    impl Folder {
        fn new(name: &str) -> Self {
            Self(crate::test_folder::TestFolder::new(name))
        }

        fn program(&self, name: &str, body: &str) -> PathBuf {
            let path = self.0.join(name);
            write_stand_in(&path, body);
            path
        }

        fn asked(&self) -> usize {
            std::fs::read_to_string(self.0.join("asked")).map_or(0, |text| text.lines().count())
        }

        fn counting(&self, body: &str) -> String {
            format!("echo asked >> '{}'\n{body}", self.0.join("asked").display())
        }
    }

    fn programs() -> AgentPrograms {
        AgentPrograms::new(None, None, None)
    }

    #[test]
    fn claude_counts_only_when_it_answers() {
        let folder = Folder::new("answers-claude");
        let claude = folder.program("claude", "echo 'native binary not installed' >&2; exit 1");
        assert!(!programs().count(&claude));
        assert!(!programs().starts(&claude));
        let silent = Folder::new("answers-claude-silent");
        assert!(!programs().count(&silent.program("claude", "exit 0")));
        let good = Folder::new("answers-claude-good");
        assert!(programs().count(&good.program("claude", "echo '2.1.237 (Claude Code)'")));
    }

    #[test]
    fn node_counts_from_the_lowest_version_claude_code_runs_on() {
        for (version, counts) in [("v18.20.0", false), ("v21.9.9", false), ("v22.0.0", true)] {
            let folder = Folder::new("answers-node");
            let node = folder.program("node", &format!("echo {version}"));
            assert_eq!(programs().count(&node), counts, "{version}");
        }
    }

    #[test]
    fn a_version_question_starts_in_a_folder_of_the_person() {
        let folder = Folder::new("answers-folder");
        let (home, app_data) = (folder.0.join("home"), folder.0.join("app"));
        std::fs::create_dir_all(&home).unwrap();
        let asked_in = |name: &str| {
            let said = folder.0.join("said");
            let body = format!("pwd -P > '{}'; echo v24.1.0", said.display());
            let programs = AgentPrograms::new(Some(&home), None, Some(&app_data));
            assert!(programs.starts(&folder.program(name, &body)));
            PathBuf::from(std::fs::read_to_string(said).unwrap().trim_end())
        };
        let real = |dir: &Path| confined_files::real_path(dir).unwrap();
        assert_eq!(asked_in("node"), real(&home));
        assert_eq!(asked_in("claude"), real(&std::env::temp_dir()));
        std::fs::create_dir_all(&app_data).unwrap();
        assert_eq!(asked_in("node"), real(&app_data));
        assert_eq!(asked_in("claude"), real(&app_data));
    }

    /// The plan is read whenever a screen opens: the same file is asked once, a changed one again.
    #[test]
    fn a_program_is_asked_once_until_its_file_changes() {
        let folder = Folder::new("answers-kept");
        let node = folder.program("node", &folder.counting("echo v24.1.0"));
        for _ in 0..3 {
            assert!(programs().count(&node));
        }
        assert_eq!(folder.asked(), 1);
        folder.program("node", &folder.counting("echo v18.1.0"));
        // A stand-in is a link to a file that never changes, so an update puts a copy in its place.
        let update = folder.0.join("update");
        std::fs::copy(&node, &update).unwrap();
        let later = SystemTime::now() + Duration::from_secs(5);
        let copied = std::fs::File::open(&update).unwrap();
        copied.set_modified(later).unwrap();
        std::fs::rename(&update, &node).unwrap();
        assert!(!programs().count(&node));
        assert_eq!(folder.asked(), 2);
    }

    #[test]
    fn no_answer_in_time_is_not_a_no() {
        assert_ne!(Answer::Late, Answer::Refused);
        let folder = Folder::new("answers-late");
        let claude = folder.program("claude", &folder.counting("exit 1"));
        KEPT.lock().unwrap().get_or_insert_default().insert(
            claude.clone(),
            Kept {
                file: file_state(&claude).unwrap(),
                answer: Answer::Late,
                at: Instant::now(),
            },
        );
        assert!(programs().count(&claude));
        assert_eq!(
            folder.asked(),
            0,
            "a late program is not waited for again at once"
        );
    }

    /// A repository's own `node_modules/.bin` is on the search path of a terminal that runs its
    /// scripts; nothing there is started, and neither is a program named without its folder.
    #[test]
    fn a_program_of_a_repository_is_never_started() {
        let folder = Folder::new("answers-repository");
        let bin = folder.0.join("node_modules").join(".bin");
        std::fs::create_dir_all(&bin).unwrap();
        let claude = folder.program("node_modules/.bin/claude", &folder.counting("echo 2.1.237"));
        assert!(!programs().count(&claude));
        assert!(!programs().starts(&claude));
        assert!(!programs().starts(Path::new("claude")));
        assert_eq!(folder.asked(), 0);
    }

    #[test]
    fn a_program_an_install_left_unfinished_does_not_count() {
        let folder = Folder::new("answers-unfinished");
        let codex = folder.program("codex", "exit 0");
        assert!(programs().count(&codex));
        std::fs::write(folder.0.join(".codex.installing"), b"").unwrap();
        assert!(!programs().count(&codex));
    }
}
