//! The agent of a panel, which is of no task. It is in one of the same terminals, and on an account as a task
//! is: a new conversation on the one that a new task of the project opens on, one that goes on on its own.

use std::io;
use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

use agent_accounts::{Account, Refusal as AccountRefusal};
use agent_talk::TurnLimit;
use confined_files::epoch_milliseconds;
use machine_calls::process_key::ProcessKey;
use terminal_host::{HearsTalk, HeldFrom, KeptPicture, Opening, Program, Refusal, RuledRun, Size};

use super::StartedWork;
use super::who_is_signed_in::OpensWith;
use crate::terminals::{At, account_folder};

/// An account of the list that the program said it opens with, or is to be signed in to.
pub struct CheckedAccount {
    account: Account,
    with: OpensWith,
}

impl StartedWork {
    /// The account a new conversation about `repository` opens on. `None` for the terminal's own.
    pub fn account_of_a_new_talk(
        &self,
        repository: &Path,
    ) -> Result<Option<Account>, AccountRefusal> {
        let account = self.accounts.of_a_new_task(repository)?;
        if let Some(account) = &account {
            self.accounts.is_of_a_task(&account.folder);
        }
        Ok(account)
    }

    pub fn some_project_has_its_own_account(&self) -> Result<bool, AccountRefusal> {
        self.accounts.some_project_has_its_own()
    }

    /// Whether a conversation is kept on an account that the person took off the list.
    pub fn left_the_list(&self, account: &Account) -> bool {
        self.accounts.left_the_list(account.id)
    }

    pub fn has_several_accounts(&self) -> bool {
        self.accounts.has_several()
    }

    pub fn name_of_the_terminals_account(&self) -> Option<String> {
        self.accounts.name_of_the_terminals()
    }

    /// The account that a conversation is kept on, as the list has it now.
    pub fn account_now(&self, kept: &Account) -> Account {
        let account = self.accounts.as_it_is_now(kept);
        self.accounts.is_of_a_task(&account.folder);
        account
    }

    /// Asks the program who is signed in, as before each start of a task, which may take seconds.
    pub fn check_account_of_a_talk(
        &self,
        account: Account,
        folder: &Path,
    ) -> Result<CheckedAccount, AccountRefusal> {
        if !account.folder_is_there() {
            return Err(AccountRefusal::FolderGone);
        }
        let checked = self.is_on_its_account(&account, folder.to_path_buf(), || false);
        let with = checked.unwrap_or(Err(AccountRefusal::NotKnown))?;
        Ok(CheckedAccount { account, with })
    }

    /// The new terminal's id. Without an `account` it opens on the terminal's own.
    pub fn open_for_a_panel(
        &self,
        folder: &Path,
        account: Option<&CheckedAccount>,
        size: Size,
        run: RuledRun,
        talk: Arc<dyn HearsTalk>,
    ) -> Result<String, Refusal> {
        let place = At {
            folder,
            account: account.map(|one| &one.account),
        };
        let opened_at = epoch_milliseconds(SystemTime::now());
        // Whoever signs in there may be someone else, whose figures are not the account's.
        let is_the_account_s = account.is_none_or(|one| one.with == OpensWith::TheAccount);
        let status_line = is_the_account_s.then(|| self.status_line(place, opened_at));
        let of_the_list = account_folder(run.program, place);
        self.host.open(Opening {
            folder: folder.to_path_buf(),
            size,
            program: Program::Ruled(Box::new(run)),
            account: of_the_list,
            status_line: status_line.flatten(),
            talk: Some(talk),
            model: None,
            other_rules: None,
            judge: None,
        })
    }

    /// Holds the agent of the terminal to `limit` from here on. `None` where nothing does.
    pub fn hold(&self, terminal: &str, limit: TurnLimit) -> Option<HeldFrom> {
        self.host.hold(terminal, limit)
    }

    /// Keeps a picture where an agent can read it, until Atlas ends.
    pub fn keep_picture(&self, picture: &[u8]) -> io::Result<KeptPicture> {
        self.host.keep_picture(picture)
    }

    /// Ends all that runs in the terminal and waits for it, for a few seconds. Says whether nothing is left.
    pub fn end_agent_of_a_panel(&self, terminal: &str) -> bool {
        match self.host.end(terminal) {
            Ok(left) => left == Some(0),
            Err(why) => matches!(why, Refusal::Unknown | Refusal::Ended),
        }
    }

    /// The shell of the terminal. `None` where nothing runs there any more.
    pub fn shell_of(&self, terminal: &str) -> Option<ProcessKey> {
        self.host.shell_of(terminal)
    }

    /// The same, unless the person is at the terminal or `is_needed`. `ended` is told later whether it did.
    pub fn end_unless_in_use(
        &self,
        terminal: &str,
        is_needed: impl FnOnce() -> bool + Send + 'static,
        ended: impl FnOnce(bool) + Send + 'static,
    ) {
        self.host.end_unless_in_use(terminal, is_needed, ended);
    }

    /// Ends a run that nobody sees, also where a question or words stand in its terminal.
    pub fn end_unseen(&self, terminal: &str, ended: impl FnOnce(bool) + Send + 'static) {
        self.host.end_unseen(terminal, ended);
    }
}
