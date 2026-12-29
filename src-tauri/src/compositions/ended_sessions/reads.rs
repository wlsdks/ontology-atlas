use std::path::Path;
use std::sync::Arc;

use agent_accounts::{AccountId, Accounts};
use confined_files::verbatim;
use session_reading::agent_sessions::{
    EndedSession, NotEnded, RanWith, conversation_found_with, ran_with,
};
use started_work::{OpensBy, StartedWork};

use super::failure::EndedSessionFailure;

/// The session that ran as a process, once no program has its conversation open.
type EndedOf = dyn Fn(u32) -> Result<EndedSession, NotEnded> + Send + Sync;

/// What a session ran with, as far as its config home and its file tell it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) struct ItsAccount {
    pub(super) id: AccountId,
    pub(super) by: OpensBy,
}

type AccountOf = fn(&EndedSession, &Path) -> Result<ItsAccount, EndedSessionFailure>;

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

/// The account the session ran with, where Atlas opens it: gone on with on another one, what was said would
/// be sent with that one's sign-in.
pub(crate) fn account_it_ran_with(
    ended: &EndedSession,
    worktree: &Path,
) -> Result<ItsAccount, EndedSessionFailure> {
    let terminals = machine_calls::home::home_folder().map(|home| home.join(".claude"));
    let is_its = |folder: &Path| is_same_place(folder, &ended.home);
    let account = if terminals.is_some_and(|folder| is_its(&folder)) {
        AccountId::Terminal
    } else {
        let listed = Accounts::of_the_app().list(None);
        let listed = listed.map_err(|_| EndedSessionFailure::NotOpened)?;
        let mut accounts = listed.accounts.into_iter();
        let its = accounts.find(|one| one.folder.as_ref().is_some_and(|at| is_its(Path::new(at))));
        its.ok_or(EndedSessionFailure::OtherAccount)?.id
    };
    let file = conversation_found_with(&ended.home, worktree, ended.session);
    let by = match ran_with(&file.ok_or(EndedSessionFailure::NoConversation)?) {
        Some(RanWith::ASignIn) => OpensBy::ASignIn,
        Some(RanWith::AKey) => OpensBy::AKey,
        None => return Err(EndedSessionFailure::SignInNotTold),
    };
    Ok(ItsAccount { id: account, by })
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

    #[test]
    fn it_goes_on_with_no_other_account_than_its_own() {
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
        fs::write(home.join(conversation), "").unwrap();
        let refused = account_it_ran_with(&ended, worktree);
        assert_eq!(refused, Err(EndedSessionFailure::OtherAccount));
    }
}
