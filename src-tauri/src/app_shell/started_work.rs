//! The page's side of work that starts from a sentence. Every answer, a refusal too, is a value that
//! says what is true now; an error is only the app itself failing.

use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::Turns;
use agent_accounts::{AccountId, Accounts};
use agent_programs::Tool;
use agent_talk::program::ModelName;
use agents_at_work::agent_processes;
use agents_at_work::running::Running;
use atlas_contract::{Budget, Text};
use serde::Serialize;
use started_work::{
    Ask, ChosenPlace, ChosenRules, ChosenStart, EndAnswer, ForThisTask, LostLine, Opens, Preview,
    Refusal, ReportAsked, Size, StartAnswer, StartedTask, StartedWork, TicketAsked,
};
use tauri::State;
use uuid::Uuid;

use command_pool::run_blocking;

/// A look at the programs that run, before a person's press goes on.
const LOOKS_FOR: Duration = Duration::from_secs(2);

#[derive(Serialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub(crate) enum Told<T, R = Refusal> {
    Done { value: T },
    Refused { why: R },
}

impl<T, R> From<Result<T, R>> for Told<T, R> {
    fn from(answer: Result<T, R>) -> Self {
        match answer {
            Ok(value) => Self::Done { value },
            Err(why) => Self::Refused { why },
        }
    }
}

/// What Start would do with the text typed so far. It writes nothing. `starts_from` and `place` are what
/// the box shows for this task alone; without one it is what the person kept for the project.
#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "each is one the page names")]
pub(crate) async fn started_work_preview(
    work: State<'_, StartedWork>,
    repository_path: String,
    message: String,
    branch: Option<String>,
    asks_report: Option<bool>,
    starts_from: Option<ChosenStart>,
    place: Option<ChosenPlace>,
    goes_on_with: Option<Text<1024>>,
    opens_terminal_only: Option<bool>,
    agent: Option<Tool>,
) -> Result<Preview, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        let repository = Path::new(&repository_path);
        let report = report_asked(asks_report);
        let own = ForThisTask {
            starts_from,
            place,
            goes_on_with,
            opens: opens(opens_terminal_only),
            program: agent.map(Tool::talks),
            ..ForThisTask::default()
        };
        Ok(work.preview(repository, &message, branch.as_deref(), &own, report))
    })
    .await
}

/// Answers once the agent's terminal is open, which is after the repository's own set-up. Meanwhile
/// `started_work_list` holds a row for it. `task` is the id of the box it was typed in. Without an
/// `account` the task opens on the project's. `asks_report` says that the box showed the preview's
/// `reportRequest`. `ticket` is the one written or taken for the work; without it, none is.
/// `goes_on_with` is a branch that is there, by its full name. Without an `agent` it is Atlas's own choice.
#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "each is one the page names")]
pub(crate) async fn started_work_start(
    work: State<'_, StartedWork>,
    task: Uuid,
    repository_path: String,
    message: String,
    branch: Option<String>,
    asks_report: Option<bool>,
    ticket: Option<TicketAsked>,
    account: Option<AccountId>,
    starts_from: Option<ChosenStart>,
    place: Option<ChosenPlace>,
    goes_on_with: Option<Text<1024>>,
    opens_terminal_only: Option<bool>,
    agent: Option<Tool>,
    model: Option<Text<200>>,
    rules: Option<ChosenRules>,
    cols: u16,
    rows: u16,
) -> Result<StartAnswer, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        let model = match model {
            Some(name) => Some(ModelName::read(name.as_str()).ok_or("this names no model")?),
            None => None,
        };
        let repository = PathBuf::from(repository_path);
        let program = agent.map(Tool::talks);
        let has_accounts = program.is_none_or(|one| one.account_variable().is_some());
        let account = account.map_or_else(
            || {
                if !has_accounts {
                    return Ok(AccountId::Terminal);
                }
                let own = Accounts::of_the_app().of_a_new_task(&repository)?;
                Ok(own.map_or(AccountId::Terminal, |own| AccountId::Own(own.id)))
            },
            Ok,
        );
        let account = match account {
            Ok(account) => account,
            Err(why) => {
                let why = Refusal::Account { why };
                return Ok(StartAnswer::Refused { why });
            }
        };
        let ask = Ask {
            id: task,
            repository,
            message,
            branch,
            own: ForThisTask {
                starts_from,
                place,
                goes_on_with,
                opens: opens(opens_terminal_only),
                program,
                model,
                rules,
            },
            conversation: None,
            report: report_asked(asks_report),
            ticket,
            account: account.into(),
            size: Size { cols, rows },
        };
        Ok(work.start(&Turns::of_the_app(), &ask))
    })
    .await
}

fn opens(terminal_only: Option<bool>) -> Opens {
    if terminal_only == Some(true) {
        Opens::Shell
    } else {
        Opens::Agent
    }
}

fn report_asked(asks_report: Option<bool>) -> ReportAsked {
    if asks_report == Some(true) {
        ReportAsked::Yes
    } else {
        ReportAsked::No
    }
}

#[tauri::command]
pub(crate) async fn started_work_list(
    work: State<'_, StartedWork>,
) -> Result<Told<Vec<StartedTask>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.list().into())).await
}

#[tauri::command]
pub(crate) async fn started_work_lost(
    work: State<'_, StartedWork>,
) -> Result<Told<Vec<LostLine>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.lost().into())).await
}

#[tauri::command]
pub(crate) async fn started_work_rename(
    work: State<'_, StartedWork>,
    task: Uuid,
    name: String,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.rename(task, &name).into())).await
}

/// Whether an agent that Atlas did not open for the task has its folder, which may have its conversation open too.
/// `false` also where nobody can tell.
fn stands_in_now(running: &Running, command: &str, folder: &Path) -> bool {
    let agents = running.agents_anew(&Budget::of(LOOKS_FOR));
    let agents = agents.ok().and_then(agent_processes::of_now);
    agents.is_some_and(|agents| agent_processes::stands_in(&agents, command, folder))
}

#[tauri::command]
pub(crate) async fn started_work_continue(
    app: tauri::AppHandle,
    work: State<'_, StartedWork>,
    task: Uuid,
    message: String,
    with_the_folders_rules: Option<bool>,
    cols: u16,
    rows: u16,
) -> Result<Told<String>, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        // Asked as each one opens: of many tasks the last may open minutes after the press.
        let conversation = work.conversation_to_go_on_with(task);
        let runs_elsewhere = |session: Uuid| {
            let running = Running::of(&app);
            match work.runs_unlisted_in(task) {
                Some((command, folder)) => stands_in_now(&running, command, &folder),
                None => crate::agent_sessions::runs_now(&running, &session.to_string()),
            }
        };
        if conversation.is_some_and(runs_elsewhere) {
            let why = Refusal::RunsElsewhere;
            return Ok(Told::Refused { why });
        }
        if with_the_folders_rules == Some(true)
            && let Err(why) = work.reads_the_folders_rules(task)
        {
            return Ok(Told::Refused { why });
        }
        Ok(work
            .continue_with(task, &message, Size { cols, rows })
            .into())
    })
    .await
}

#[tauri::command]
pub(crate) async fn started_work_open_terminal(
    work: State<'_, StartedWork>,
    task: Uuid,
    cols: u16,
    rows: u16,
) -> Result<Told<String>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.open_terminal(task, Size { cols, rows }).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_end(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<EndAnswer>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.end(&Turns::of_the_app(), task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_set_aside(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.set_aside(task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_put_back(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.put_back(task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_take_off(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.take_off(task).into())).await
}

#[cfg(test)]
mod tests {
    /// The grant, the search path and the base branch are the app's own, joined in `lib.rs`.
    #[cfg(unix)]
    #[test]
    fn a_granted_repository_starts_from_monitors_branch_and_another_folder_is_refused() {
        use super::*;
        use crate::test_folder::TestFolder;
        use crate::vault::EnforcedScope;

        let folder = TestFolder::canonical("started-work");
        let (shop, other) = (folder.join("shop"), folder.join("other"));
        for repository in [&shop, &other] {
            test_git_settings::repository(repository, &test_git_settings::TESTER);
            for args in [
                &["commit", "-q", "--allow-empty", "-m", "one"][..],
                &["update-ref", "refs/remotes/origin/main", "HEAD"],
                &["checkout", "-q", "-b", "mine"],
                &["commit", "-q", "--allow-empty", "-m", "two"],
            ] {
                let made = std::process::Command::new("git")
                    .args(args)
                    .current_dir(repository)
                    .status();
                assert!(made.unwrap().success(), "{args:?}");
            }
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&shop));
        let (host, accounts) = (terminal_host::Terminals::default(), Accounts::default());
        let sign_ins = terminal_host::SignIns::default();
        let work = StartedWork::new(crate::STARTED_WORK, host, accounts, sign_ins);
        let Preview::Would { from, folder, .. } = work.preview(
            &shop,
            "fix login",
            None,
            &ForThisTask::default(),
            ReportAsked::No,
        ) else {
            panic!("it is granted")
        };
        assert_eq!((from.name.as_str(), from.is_remote), ("origin/main", true));
        assert_eq!(
            folder,
            shop.with_file_name("shop-worktrees").join("fix-login")
        );
        let why = Refusal::NotGranted;
        assert_eq!(
            work.preview(
                &other,
                "fix login",
                None,
                &ForThisTask::default(),
                ReportAsked::No
            ),
            Preview::Refused { why }
        );
    }
}
