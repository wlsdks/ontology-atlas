//! The page's side of the person's accounts of Claude Code, and of who is signed in to an agent's tool.
//! The page names an account, a tool or a project; every folder of an account comes from Rust or the
//! system's own picker. No name, folder or address is logged.

use std::path::{Path, PathBuf};
use std::time::Duration;

use agent_accounts::{
    AccountId, Accounts, FoundFolder, Listed, Refusal, SignedIn, is_an_account_folder,
};
use agent_programs::{ClaudeCode, Tool};
use serde::Serialize;
use started_work::{StartedWork, signed_in};
use tauri::State;
use terminal_host::{Answered, By, Question, SignIns};
use uuid::Uuid;

use super::started_work::Told;
use command_pool::run_blocking;

const PATIENCE: Duration = Duration::from_secs(20);

type Answer<T> = Told<T, Refusal>;

/// What the tool said, and what that means for the list.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignInSeen {
    #[serde(flatten)]
    answer: Answered,
    /// The address last accepted, where the tool names another one now.
    before: Option<String>,
    /// The account of the list with this address, where a found folder was asked about.
    same_as: Option<AccountId>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum SignInTold {
    Seen(SignInSeen),
    Refused(Answer<()>),
}

/// Runs what waits for a tool. Quit waits for no answer, as the tool finishes without Atlas, so this is
/// not counted among the work a quit lets finish.
async fn waiting<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let waited = tauri::async_runtime::spawn_blocking(work).await;
    waited.map_err(|error| error.to_string())
}

/// For a press: Add, or the folder named again.
fn ask_in(sign_ins: &SignIns, folder: Option<String>) -> Option<Answered> {
    let question = Question {
        tool: &ClaudeCode,
        account: folder.map(Into::into),
        folder: None,
    };
    sign_ins.go_past_a_held_one(&question);
    sign_ins.ask(&question, PATIENCE)
}

/// None when the person's shell and the tool took longer than [`PATIENCE`]. The tool is still asked,
/// and the next call waits for the same answer. With `afresh` no answer of before is given: the person
/// may have signed in or out since. `pressed`: they asked for it themselves, so it also goes past a question that hangs.
/// Without an `account` it is the one that new tasks and new chats open on.
#[tauri::command]
pub(crate) async fn agent_sign_in(
    sign_ins: State<'_, SignIns>,
    tool: Tool,
    account: Option<AccountId>,
    afresh: Option<bool>,
    pressed: Option<bool>,
) -> Result<Option<SignInTold>, String> {
    let sign_ins = sign_ins.inner().clone();
    waiting(move || {
        let account = account.unwrap_or_else(|| Accounts::of_the_app().opens_new_tasks());
        let ask = |account: Option<String>| {
            let question = Question {
                tool: tool.program(),
                account: account.map(Into::into),
                folder: None,
            };
            if pressed == Some(true) {
                sign_ins.anew(&question, By::Person);
            } else if afresh == Some(true) {
                sign_ins.anew(&question, By::Itself);
            }
            sign_ins.ask(&question, PATIENCE)
        };
        if tool == Tool::Codex {
            let answer = ask(None)?;
            return Some(SignInTold::Seen(SignInSeen {
                answer,
                before: None,
                same_as: None,
            }));
        }
        let folder = match Accounts::of_the_app().folder_to_ask_in(account) {
            Ok(folder) => folder,
            Err(why) => return Some(SignInTold::Refused(Told::Refused { why })),
        };
        let answer = ask(folder)?;
        let signed_in = signed_in(Some(&answer));
        let same_as = match &signed_in {
            SignedIn::As(Some(address)) => Accounts::of_the_app().with_address(address),
            _ => None,
        };
        Some(SignInTold::Seen(SignInSeen {
            // A list that cannot be read or written says so where it is listed.
            before: Accounts::of_the_app()
                .told(account, &signed_in)
                .unwrap_or_default(),
            same_as: same_as.filter(|same| *same != account),
            answer,
        }))
    })
    .await
}

/// The accounts with how much of each plan is used, and what a new task of the project at
/// `repository_path` opens on.
#[tauri::command]
pub(crate) async fn agent_accounts_list(
    work: State<'_, StartedWork>,
    repository_path: Option<String>,
) -> Result<Answer<Listed>, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        work.hear_usage();
        Ok(Accounts::of_the_app()
            .list(repository_path.as_deref().map(Path::new))
            .into())
    })
    .await
}

/// The folders where an account may be signed in already. [`agent_sign_in`] says whether one is.
#[tauri::command]
pub(crate) async fn agent_accounts_find() -> Result<Answer<Vec<FoundFolder>>, String> {
    run_blocking(|| Ok(Accounts::of_the_app().find().into())).await
}

fn picked_folder(title: &str) -> Option<Result<PathBuf, Refusal>> {
    let folder = rfd::FileDialog::new().set_title(title).pick_folder()?;
    // The tool is not asked where it never ran: it would write its state there.
    Some(
        is_an_account_folder(&folder)
            .then_some(folder)
            .ok_or(Refusal::NotSignedIn),
    )
}

/// None when the person chose nothing.
#[tauri::command]
pub(crate) async fn agent_accounts_choose_folder(
    dialog_title: String,
) -> Result<Option<Answer<FoundFolder>>, String> {
    waiting(move || {
        let folder = match picked_folder(&dialog_title)? {
            Ok(folder) => folder,
            Err(why) => return Some(Told::Refused { why }),
        };
        let found = Accounts::of_the_app()
            .found_one(&folder)
            .ok_or(Refusal::NotSignedIn);
        Some(found.into())
    })
    .await
}

/// Adds a found folder. The tool must have named who is signed in there; the page asked it before, and
/// `shown` is the address it showed.
#[tauri::command]
pub(crate) async fn agent_accounts_add(
    sign_ins: State<'_, SignIns>,
    found: Uuid,
    shown: Option<String>,
) -> Result<Answer<AccountId>, String> {
    let sign_ins = sign_ins.inner().clone();
    waiting(move || {
        let folder = match Accounts::of_the_app().folder_to_ask_in(AccountId::Own(found)) {
            Ok(folder) => folder,
            Err(why) => return Told::Refused { why },
        };
        let answer = ask_in(&sign_ins, folder);
        Accounts::of_the_app()
            .add(found, &signed_in(answer.as_ref()), shown.as_deref())
            .into()
    })
    .await
}

#[tauri::command]
pub(crate) async fn agent_accounts_rename(
    account: AccountId,
    name: String,
) -> Result<Answer<()>, String> {
    run_blocking(move || Ok(Accounts::of_the_app().rename(account, &name).into())).await
}

/// The person takes `shown`, the address the row names, for this account's.
#[tauri::command]
pub(crate) async fn agent_accounts_accept(
    account: AccountId,
    shown: String,
) -> Result<Answer<()>, String> {
    run_blocking(move || Ok(Accounts::of_the_app().accept(account, &shown).into())).await
}

#[tauri::command]
pub(crate) async fn agent_accounts_open_new_tasks_on(
    account: AccountId,
) -> Result<Answer<()>, String> {
    run_blocking(move || Ok(Accounts::of_the_app().open_new_tasks_on(account).into())).await
}

#[tauri::command]
pub(crate) async fn agent_accounts_use_in_project(
    work: State<'_, StartedWork>,
    account: AccountId,
    repository_path: String,
) -> Result<Answer<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        Ok(work
            .use_in_project(account, Path::new(&repository_path))
            .into())
    })
    .await
}

/// Takes an account off the list, unless a program of a task runs on it. Its folder stays as it is.
#[tauri::command]
pub(crate) async fn agent_accounts_take_off(
    work: State<'_, StartedWork>,
    account: Uuid,
) -> Result<Answer<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || {
        let count = work.running_on(account);
        if count > 0 {
            return Ok(Told::Refused {
                why: Refusal::InUse { count },
            });
        }
        Ok(Accounts::of_the_app().take_off(account).into())
    })
    .await
}

#[tauri::command]
pub(crate) async fn agent_accounts_put_back(account: Uuid) -> Result<Answer<()>, String> {
    run_blocking(move || Ok(Accounts::of_the_app().put_back(account).into())).await
}

/// Lets the person name the account's folder again, or that of one task's. None when they chose
/// nothing.
#[tauri::command]
pub(crate) async fn agent_accounts_repick(
    sign_ins: State<'_, SignIns>,
    account: Uuid,
    dialog_title: String,
) -> Result<Option<Answer<()>>, String> {
    let sign_ins = sign_ins.inner().clone();
    waiting(move || {
        repicked(&sign_ins, &dialog_title, |folder, signed_in| {
            Accounts::of_the_app().repick(account, folder, signed_in)
        })
    })
    .await
}

/// As [`agent_accounts_repick`], for the folder that must hold the conversation of `task`.
#[tauri::command]
pub(crate) async fn started_work_repick_account(
    sign_ins: State<'_, SignIns>,
    work: State<'_, StartedWork>,
    task: Uuid,
    dialog_title: String,
) -> Result<Option<Told<(), started_work::Refusal>>, String> {
    let (sign_ins, work) = (sign_ins.inner().clone(), work.inner().clone());
    waiting(move || {
        repicked(&sign_ins, &dialog_title, |folder, signed_in| {
            work.repick_account(task, folder, signed_in)
        })
    })
    .await
}

trait OfAnAccount {
    fn of(why: Refusal) -> Self;
}

impl OfAnAccount for Refusal {
    fn of(why: Refusal) -> Self {
        why
    }
}

impl OfAnAccount for started_work::Refusal {
    fn of(why: Refusal) -> Self {
        Self::Account { why }
    }
}

fn repicked<R: OfAnAccount>(
    sign_ins: &SignIns,
    title: &str,
    take: impl FnOnce(&str, &SignedIn) -> Result<(), R>,
) -> Option<Told<(), R>> {
    let picked = picked_folder(title)?.map_err(R::of).and_then(|folder| {
        let folder = folder.to_str().ok_or_else(|| R::of(Refusal::NotSignedIn))?;
        let answer = ask_in(sign_ins, Some(folder.to_owned()));
        take(folder, &signed_in(answer.as_ref()))
    });
    Some(picked.into())
}

/// Shows the account's folder in Finder, or the desktop's file manager.
#[tauri::command]
pub(crate) async fn agent_accounts_show_folder(account: Uuid) -> Result<Answer<()>, String> {
    run_blocking(move || {
        let folder = match Accounts::of_the_app().folder_to_ask_in(AccountId::Own(account)) {
            Ok(folder) => folder.unwrap_or_default(),
            Err(why) => return Ok(Told::Refused { why }),
        };
        #[cfg(target_os = "macos")]
        super::select_in_finder(Path::new(&folder))?;
        #[cfg(not(target_os = "macos"))]
        super::reveal_in_file_manager(Path::new(&folder))?;
        Ok(Told::Done { value: () })
    })
    .await
}

#[cfg(test)]
mod tests {
    use serde_json::{json, to_value};
    use terminal_host::SignIn;

    use super::*;

    /// The page's types are `src/shared/lib/agent-accounts/agent-accounts-link.ts`.
    #[test]
    fn the_page_reads_these_names() {
        let sign_in = SignIn::Key {
            name: Some("ANTHROPIC_API_KEY".into()),
        };
        let seen = SignInTold::Seen(SignInSeen {
            answer: Answered::Program {
                path: None,
                version: None,
                sign_in,
            },
            before: Some("a@x".into()),
            same_as: Some(AccountId::Terminal),
        });
        let key = json!({ "is": "key", "name": "ANTHROPIC_API_KEY" });
        assert_eq!(
            to_value(seen).unwrap(),
            json!({
                "is": "program", "path": null, "version": null, "signIn": key,
                "before": "a@x", "sameAs": "computer",
            })
        );
        let why = Refusal::InUse { count: 2 };
        let refused = SignInTold::Refused(Told::Refused { why });
        assert_eq!(
            to_value(refused).unwrap(),
            json!({ "is": "refused", "why": { "is": "inUse", "count": 2 } })
        );
        let why = agent_accounts::Unreadable::Damaged;
        assert_eq!(
            to_value(Refusal::ListLost { why }).unwrap(),
            json!({ "is": "listLost", "why": "damaged" })
        );
        let shell_decides = SignIn::ShellDecides {
            address: Some("b@x".into()),
        };
        assert_eq!(
            to_value(shell_decides).unwrap(),
            json!({ "is": "shellDecides", "address": "b@x" })
        );
        let name = Some("ANTHROPIC_API_KEY".into());
        let refusals = [
            Refusal::ShellDecides,
            Refusal::NoProgram,
            Refusal::TooOld,
            Refusal::KeyUsed { name },
            Refusal::OtherAccount {
                listed: Some("a@x".into()),
                now: None,
            },
            Refusal::SignInChanged {
                now: Some("b@x".into()),
            },
        ];
        assert_eq!(
            to_value(refusals).unwrap(),
            json!([
                { "is": "shellDecides" },
                { "is": "noProgram" },
                { "is": "tooOld" },
                { "is": "keyUsed", "name": "ANTHROPIC_API_KEY" },
                { "is": "otherAccount", "listed": "a@x", "now": null },
                { "is": "signInChanged", "now": "b@x" },
            ])
        );
        let usage = agent_accounts::Usage::Figures(agent_accounts::Figures {
            five_hour: Some(agent_accounts::Limit {
                percent: 43.5,
                resets_at: 2,
            }),
            weekly: None,
            read_at: 1,
        });
        assert_eq!(
            to_value(usage).unwrap(),
            json!({
                "is": "figures", "fiveHour": { "percent": 43.5, "resetsAt": 2 }, "weekly": null,
                "readAt": 1,
            })
        );
        let listed: Answer<Listed> = Accounts::default().list(Some(Path::new("/shop"))).into();
        assert_eq!(
            to_value(listed).unwrap(),
            json!({ "is": "done", "value": {
                "accounts": [{
                    "id": "computer", "name": null, "folder": null, "address": null,
                    "shellDecides": false, "isSignedOut": false, "folderIsThere": true,
                    "opensNewTasks": true, "usedIn": [],
                    "usage": { "is": "afterAnswer" }, "lastTold": null,
                }],
                "chosen": { "is": "account", "id": "computer", "isOwn": false },
            }})
        );
    }
}
