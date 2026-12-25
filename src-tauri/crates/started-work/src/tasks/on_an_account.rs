//! The account of Claude Code a task runs on. It is the one the person started it on, for good: its
//! conversation is in that account's folder.

use std::sync::Arc;
use std::time::SystemTime;

use agent_accounts::{AccountId, Figures, Limit, Refusal as AccountRefusal, SignedIn};
use confined_files::epoch_milliseconds;
use terminal_host::{StatusLine, Usage};

use super::{OwnStatusLine, Path, Refusal, StartedWork, Uuid};
use crate::terminals::{self, At};

fn account_id(own: Option<Uuid>) -> AccountId {
    own.map_or(AccountId::Terminal, AccountId::Own)
}

fn figures(
    five_hour: Option<terminal_host::Limit>,
    weekly: Option<terminal_host::Limit>,
    read_at: SystemTime,
) -> Figures {
    let limit = |limit: terminal_host::Limit| Limit {
        percent: limit.percent,
        resets_at: epoch_milliseconds(limit.resets_at),
    };
    Figures {
        five_hour: five_hour.map(limit),
        weekly: weekly.map(limit),
        read_at: epoch_milliseconds(read_at),
    }
}

impl StartedWork {
    /// What an agent opened at `place` is handed, so that it says how much of its account's plan is used.
    pub(super) fn status_line(&self, place: At<'_>, opened_at: i64) -> Option<StatusLine> {
        let folder = place.account.map(|account| Path::new(&account.folder));
        let own = match (self.settings.own_status_line)(place.folder, folder) {
            OwnStatusLine::Command(command) => Some(command),
            OwnStatusLine::None => None,
            OwnStatusLine::Unknown => return None,
        };
        let accounts = self.accounts.clone();
        let id = account_id(place.account.map(|account| account.id));
        let tell = Arc::new(move |usage| match usage {
            Usage::NoAnswer => {}
            Usage::NotGiven => accounts.told_usage(id, opened_at, None),
            Usage::Figures {
                five_hour,
                weekly,
                read_at,
            } => accounts.told_usage(id, opened_at, Some(figures(five_hour, weekly, read_at))),
        });
        Some(StatusLine { own, tell })
    }

    /// Has the accounts say how much of each plan is used as of now.
    pub fn hear_usage(&self) {
        let silent = self.host.hear_usage();
        if silent.is_empty() {
            return;
        }
        let of_the_silent: Vec<_> = {
            let held = self.held();
            let tasks = held.tasks.iter().filter_map(|task| {
                let last = task.last_agent.as_ref()?;
                let is_silent = silent.contains(&last.terminal);
                is_silent.then_some((task, last.opened_at))
            });
            tasks
                .map(|(task, opened_at)| {
                    let account = task.account.as_ref().map(|account| account.id);
                    let conversations = task.conversations().collect::<Vec<_>>();
                    (account_id(account), opened_at, conversations)
                })
                .collect()
        };
        for (account, opened_at, conversations) in of_the_silent {
            if !(self.settings.have_begun)(&conversations).is_empty() {
                self.accounts.told_usage(account, opened_at, None);
            }
        }
    }

    /// Takes over what the list of accounts says of a task's account now, as after its folder was
    /// picked again, and looks whether the folder is there and holds the task's conversation. One that left
    /// the list stays as it was.
    pub(super) fn follow_accounts(&self) {
        let known: Vec<_> = {
            let held = self.held();
            let known = held.tasks.iter();
            known
                .filter_map(|task| {
                    let conversations = task.conversations().collect::<Vec<_>>();
                    let account = task.account.clone()?;
                    Some((task.id, account, task.folder.clone(), conversations))
                })
                .collect()
        };
        for (id, was, worktree, conversations) in known {
            let account = self
                .accounts
                .as_listed(was.id)
                .unwrap_or_else(|| was.clone());
            let is_there = account.folder_is_there();
            let holds = self.settings.holds_conversation;
            let holds_it = is_there && holds(account.folder.as_ref(), &worktree, &conversations);
            let mut is_new = account != was;
            let is_kept = {
                let mut held = self.held();
                let Some(task) = held.find(id) else { continue };
                self.accounts.is_of_a_task(&account.folder);
                task.account = Some(account);
                task.account_is_there = is_there;
                is_new |= holds_it && !task.has_begun;
                task.has_begun |= holds_it;
                task.conversation_is_there = holds_it || !task.has_begun;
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

    /// Whether the task can go on with its account. That of the terminal is whichever the shell opens.
    pub(super) fn check_account(&self, id: Uuid, folder: &Path) -> Result<(), Refusal> {
        self.follow_accounts();
        let refused = |why| Err(Refusal::Account { why });
        let account = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            if !task.account_is_there {
                return refused(AccountRefusal::FolderGone);
            }
            if !task.conversation_is_there {
                return refused(AccountRefusal::NoConversation);
            }
            task.account.as_ref().map(|account| account.id)
        };
        match account {
            Some(id) if self.accounts.is_of_the_shell(AccountId::Own(id)) => {
                refused(AccountRefusal::ShellDecides)
            }
            Some(_) => self.check_shell(folder),
            None => Ok(()),
        }
    }

    /// Whether `claude` opens on the account Atlas chooses, in a shell that begins in `folder`.
    pub(super) fn check_shell(&self, folder: &Path) -> Result<(), Refusal> {
        if self.host.shell_decides_the_account(folder) {
            let why = AccountRefusal::ShellDecides;
            return Err(Refusal::Account { why });
        }
        Ok(())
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
