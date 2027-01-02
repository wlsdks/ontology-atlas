use std::path::Path;
use std::sync::Arc;

use crate::agent_sessions::{EndedSession, NotEnded, RanWith, conversation_found_with, ran_with};
use agent_accounts::{AccountId, Accounts, OpensOn};
use confined_files::verbatim;
use started_work::StartedWork;

use super::failure::EndedSessionFailure;

/// The session that ran as a process, once no program has its conversation open.
type EndedOf = dyn Fn(u32) -> Result<EndedSession, NotEnded> + Send + Sync;

type AccountOf = fn(&EndedSession, &Path) -> Result<OpensOn, EndedSessionFailure>;

#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) work: StartedWork,
    pub(super) ended_of: Arc<EndedOf>,
    pub(super) account_of: AccountOf,
}

impl Reads {
    pub(crate) fn of(work: StartedWork, ended_of: Arc<EndedOf>, account_of: AccountOf) -> Self {
        Self {
            work,
            ended_of,
            account_of,
        }
    }
}

/// The account the session ran with, on the list or not: gone on with on another one, what was said would be
/// sent with that one's sign-in.
pub(crate) fn account_it_ran_with(
    ended: &EndedSession,
    worktree: &Path,
) -> Result<OpensOn, EndedSessionFailure> {
    let terminals = machine_calls::home::home_folder().map(|home| home.join(".claude"));
    let account = if terminals.is_some_and(|folder| is_same_place(&folder, &ended.home)) {
        AccountId::Terminal.into()
    } else {
        let its = Accounts::of_the_app().of_a_session(&ended.home);
        let its = its.map_err(|_| EndedSessionFailure::NotOpened)?;
        its.ok_or(EndedSessionFailure::AccountGone)?
    };
    let file = conversation_found_with(&ended.home, worktree, ended.session);
    match ran_with(&file.ok_or(EndedSessionFailure::NoConversation)?) {
        Some(RanWith::ASignIn) => Ok(account),
        Some(RanWith::AKeyOrElsewhere) => Err(EndedSessionFailure::RanWithAKey),
        None => Err(EndedSessionFailure::SignInNotTold),
    }
}

fn is_same_place(one: &Path, other: &Path) -> bool {
    let real = |folder: &Path| verbatim::canonicalize(folder).ok();
    one == other || real(one).is_some_and(|one| real(other) == Some(one))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use uuid::Uuid;

    use super::*;
    use crate::test_folder::TestFolder;

    const WITH_A_SIGN_IN: &str =
        r#"{"type":"api-request-route","provider":"anthropic","credential":"login"}"#;

    #[test]
    fn it_goes_on_with_the_home_it_ran_in_and_no_other_account() {
        let root = TestFolder::canonical("ended-session-account");
        let home = root.join("a home Atlas does not list");
        let worktree = Path::new("/code/shop");
        let ended = EndedSession {
            session: Uuid::new_v4(),
            folder: worktree.into(),
            home: home.clone(),
        };
        let conversation = format!("projects/-code-shop/{}.jsonl", ended.session);
        fs::create_dir_all(home.join("projects/-code-shop")).unwrap();
        fs::write(home.join(conversation), WITH_A_SIGN_IN).unwrap();
        let refused = account_it_ran_with(&ended, worktree);
        assert_eq!(refused, Err(EndedSessionFailure::AccountGone));

        fs::write(home.join(".claude.json"), "{}").unwrap();
        let goes_on = account_it_ran_with(&ended, worktree);
        if cfg!(target_os = "macos") {
            let Ok(OpensOn::HomeOfASession(its)) = goes_on else {
                panic!("it goes on");
            };
            assert_eq!(Path::new(&its.folder), home);
        } else {
            assert!(goes_on.is_err(), "only macOS reads what it ran with");
        }
    }
}
