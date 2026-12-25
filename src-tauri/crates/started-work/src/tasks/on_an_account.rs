//! The account of Claude Code a task runs on. It is the one the person started it on, for good: its
//! conversation is in that account's folder.

use agent_accounts::{AccountId, Refusal as AccountRefusal, SignedIn};

use super::{Path, Refusal, StartedWork, Uuid};
use crate::terminals;

impl StartedWork {
    /// Takes over what the list of accounts says of a task's account now, as after its folder was
    /// picked again, and looks whether the folder is there. One that left the list stays as it was.
    pub(super) fn follow_accounts(&self) {
        let known: Vec<_> = {
            let held = self.held();
            let known = held.tasks.iter();
            known
                .filter_map(|task| Some((task.id, task.account.clone()?)))
                .collect()
        };
        for (id, was) in known {
            let account = self
                .accounts
                .as_listed(was.id)
                .unwrap_or_else(|| was.clone());
            let is_there = account.folder_is_there();
            let is_new = account != was;
            let is_kept = {
                let mut held = self.held();
                let Some(task) = held.find(id) else { continue };
                self.accounts.is_of_a_task(&account.folder);
                task.account = Some(account);
                task.account_is_there = is_there;
                task.is_kept
            };
            if is_new && is_kept {
                self.keep(id);
            }
        }
    }

    /// Makes `account` the project's own, for its new tasks: those it has keep theirs.
    pub fn use_in_project(
        &self,
        account: AccountId,
        repository: &Path,
    ) -> Result<(), AccountRefusal> {
        if !(self.settings.is_granted)(repository) {
            return Err(AccountRefusal::NotGranted);
        }
        self.accounts.use_in_project(account, repository)
    }

    pub(super) fn check_account(&self, id: Uuid) -> Result<(), Refusal> {
        self.follow_accounts();
        let mut held = self.held();
        if held.find(id).ok_or(Refusal::Unknown)?.account_is_there {
            return Ok(());
        }
        Err(Refusal::Account {
            why: AccountRefusal::FolderGone,
        })
    }

    /// How many tasks have a program running on this account.
    pub fn running_on(&self, account: Uuid) -> usize {
        let terminals = terminals::all(&self.host).unwrap_or_default();
        let held = self.held();
        let on_it = held.tasks.iter().filter(|task| {
            task.account.as_ref().is_some_and(|own| own.id == account)
                && (task.is_on_its_way()
                    || task
                        .row(&terminals)
                        .terminals
                        .iter()
                        .any(|one| one.is_running))
        });
        on_it.count()
    }

    /// Names the folder of the task's account again, where it was moved. It must hold the task's
    /// conversation, unless none can have begun, and be signed in to the same account or to none.
    pub fn repick_account(
        &self,
        id: Uuid,
        folder: &str,
        signed_in: &SignedIn,
    ) -> Result<(), Refusal> {
        let refused = |why| Refusal::Account { why };
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let (mut account, worktree, conversations, never_began) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            let account = task.account.clone();
            (
                account.ok_or_else(|| refused(AccountRefusal::NotListed))?,
                task.folder.clone(),
                task.conversations().collect::<Vec<_>>(),
                task.message.is_some() && !task.may_have_sent(&terminals),
            )
        };
        let holds = self.settings.holds_conversation;
        if !never_began && !holds(folder.as_ref(), &worktree, &conversations) {
            return Err(refused(AccountRefusal::NoConversation));
        }
        match self.accounts.repick(account.id, folder, signed_in) {
            Ok(()) => {}
            Err(AccountRefusal::NotListed) => {
                account.repick(folder, signed_in).map_err(refused)?;
                if let Some(task) = self.held().find(id) {
                    task.account = Some(account);
                }
                self.keep(id);
            }
            Err(why) => return Err(refused(why)),
        }
        self.follow_accounts();
        Ok(())
    }
}
