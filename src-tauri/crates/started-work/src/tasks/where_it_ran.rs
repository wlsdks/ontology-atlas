//! Where a conversation of another app ran, and what it needs there before it is gone on with.

use std::path::{Path, PathBuf};

use act_door::Turn;
use agent_accounts::AccountId;
use confined_files::{is_same_folder, real_path};
use hardened_git::{GitOutput, branches_held};
use terminal_host::Size;
use uuid::Uuid;

use super::StartedWork;
use super::project_folder::OnAccount;
use crate::answers::Refusal;
use crate::branch_name::{proposed, typed};
use crate::git::{CREATED, Git};
use crate::place::{entry_named_by, is_the_worktree_named};
use crate::project::{Checkout, free_branch, is_something_at};
use crate::terminals::{self, At, Conversation, Told};

/// What `git symbolic-ref --quiet` ends with where `HEAD` names a commit.
const NOT_A_SYMBOLIC_REF: i32 = 1;

/// A worktree beside the main checkout, with a branch checked out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LinkedWorktree {
    /// The checkout of its project that the person opened, the main one where that is.
    pub repository: PathBuf,
    pub top: PathBuf,
    /// By its full name.
    pub branch: String,
}

/// The same with no branch checked out, at `commit`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WorktreeWithoutBranch {
    pub repository: PathBuf,
    pub top: PathBuf,
    commit: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WhereItRan {
    Worktree(LinkedWorktree),
    WithoutBranch(WorktreeWithoutBranch),
    /// The checkout of the project that the person opened, in which no task works.
    OwnFolder(PathBuf),
}

impl WhereItRan {
    pub fn top(&self) -> &Path {
        match self {
            Self::Worktree(worktree) => &worktree.top,
            Self::WithoutBranch(worktree) => &worktree.top,
            Self::OwnFolder(folder) => folder,
        }
    }

    pub fn repository(&self) -> &Path {
        match self {
            Self::Worktree(worktree) => &worktree.repository,
            Self::WithoutBranch(worktree) => &worktree.repository,
            Self::OwnFolder(folder) => folder,
        }
    }
}

impl StartedWork {
    /// The checkout of the project `asked` that `folder` lies in, for who goes on in it. It may lie outside
    /// every folder the person opened, so Git is asked in the project alone.
    pub fn where_it_ran(&self, asked: &Path, folder: &Path) -> Result<WhereItRan, Refusal> {
        let checkout = Checkout::granted(asked, &self.settings)?;
        let folder = real_path(folder).map_err(|_| Refusal::FolderGone)?;
        // Another repository below the worktree is not the worktree.
        let mut above = folder.ancestors();
        let top = above.find(|above| is_something_at(&above.join(".git")));
        let top = top.ok_or(Refusal::FolderGone)?;
        let mut listed = checkout.folders.iter();
        let listed = listed.find(|one| is_same_folder(&one.path, top));
        let listed = listed.ok_or(Refusal::FolderGone)?;
        let first = checkout.folders.first();
        let is_main = first.is_some_and(|main| is_same_folder(&main.path, top));
        if !is_main && !is_the_worktree_named(top, checkout.shared()) {
            return Err(Refusal::FolderReplaced);
        }
        // The task's project has to stay one the person opened, and no task works in its own checkout.
        let main = checkout.main(&self.settings);
        let is_open = (self.settings.is_granted)(&main);
        let repository = if is_open { main } else { checkout.top };
        let top = top.to_path_buf();
        if is_same_folder(&repository, &top) {
            return Ok(WhereItRan::OwnFolder(repository));
        }
        if is_main {
            return Err(Refusal::BranchOpenHere { folder: top });
        }
        if let Some(branch) = &listed.branch {
            return Ok(WhereItRan::Worktree(LinkedWorktree {
                repository,
                top,
                branch: format!("refs/heads/{branch}"),
            }));
        }
        // A rebase or a bisect is on no branch either, and gives one back when it ends.
        let held = entry_named_by(&top).and_then(|entry| branches_held(&entry).ok());
        if held.is_none_or(|held| !held.is_empty()) {
            return Err(Refusal::FolderUnfinished);
        }
        let commit = listed.commit.clone().ok_or(Refusal::BranchGone)?;
        Ok(WhereItRan::WithoutBranch(WorktreeWithoutBranch {
            repository,
            top,
            commit,
        }))
    }

    /// Makes a branch at the commit the worktree stands at and puts the worktree on it, named by its folder.
    /// No file and nothing staged is touched. `turn` holds the repository.
    pub fn puts_on_a_branch(
        &self,
        turn: &Turn,
        worktree: &WorktreeWithoutBranch,
    ) -> Result<LinkedWorktree, Refusal> {
        let WorktreeWithoutBranch {
            repository,
            top,
            commit,
        } = worktree;
        let git = Git::at(repository, (self.settings.environment)());
        let shared = crate::project::absolute(&git, "--git-common-dir");
        let shared = shared.ok_or(Refusal::NoRepository)?;
        let prefix = self.kept_for(&shared).kept.prefix.unwrap_or_default();
        let reserved = self.held().being_made(&shared);
        let folder = top.file_name().unwrap_or_default().to_string_lossy();
        let name = typed(&folder).unwrap_or_else(|| proposed(""));
        let name = free_branch(&git, &prefix, &name, &reserved).ok_or(Refusal::NoRepository)?;
        let branch = format!("refs/heads/{name}");
        let reason = format!("{CREATED}{commit}");
        let is_done = |ran: Option<GitOutput>| ran.is_some_and(|ran| ran.success());
        let must_not_exist = "";
        let create = ["update-ref", "-m", &reason, &branch, commit, must_not_exist];
        if !is_done(git.change(turn, &create)) {
            return Err(Refusal::NotSaved);
        }
        let on_it = LinkedWorktree {
            repository: repository.clone(),
            top: top.clone(),
            branch,
        };
        let there = Git::at(top, (self.settings.environment)());
        let point = ["symbolic-ref", "-m", &reason, "HEAD", &on_it.branch];
        if is_done(there.change(turn, &point)) {
            self.takes_in_a_commit_made_meanwhile(turn, worktree, &on_it);
            return Ok(on_it);
        }
        self.takes_off_the_branch(turn, worktree, &on_it);
        Err(Refusal::NotSaved)
    }

    /// Somebody else may have committed there between the look and the switch: the branch then goes on to where
    /// the worktree stood last, so that commit stays on a branch. Only forward: where the newest line of `HEAD`'s
    /// log is gone, the one before it names an older commit, and the newest would be on no branch.
    fn takes_in_a_commit_made_meanwhile(
        &self,
        turn: &Turn,
        worktree: &WorktreeWithoutBranch,
        on_it: &LinkedWorktree,
    ) {
        let there = Git::at(&worktree.top, (self.settings.environment)());
        let commit = &worktree.commit;
        let stood = there.line(&["rev-parse", "--verify", "--quiet", "HEAD@{1}^{commit}"]);
        let Some(stood) = stood.filter(|stood| stood != commit) else {
            return;
        };
        let is_later = there.run(&["merge-base", "--is-ancestor", commit, &stood]);
        if is_later.is_some_and(|ran| ran.success()) {
            there.change(turn, &["update-ref", &on_it.branch, &stood, commit]);
        }
    }

    /// Takes back what [`Self::puts_on_a_branch`] did, while nothing was committed on the branch.
    pub fn takes_off_the_branch(
        &self,
        turn: &Turn,
        worktree: &WorktreeWithoutBranch,
        on_it: &LinkedWorktree,
    ) {
        let there = Git::at(&worktree.top, (self.settings.environment)());
        let commit = &worktree.commit;
        // Without a clear answer the worktree may stand on the branch, which then stays.
        let Some(stands_on) = there.run(&["symbolic-ref", "--quiet", "HEAD"]) else {
            return;
        };
        if stands_on.success() {
            let stand = ["update-ref", "--no-deref", "HEAD", commit, commit];
            let is_on_it = stands_on.stdout_text().trim_end() == on_it.branch;
            if is_on_it && !there.change(turn, &stand).is_some_and(|ran| ran.success()) {
                return;
            }
        } else if stands_on.code != Some(NOT_A_SYMBOLIC_REF) {
            return;
        }
        let git = Git::at(&worktree.repository, (self.settings.environment)());
        git.change(turn, &["update-ref", "-d", &on_it.branch, commit]);
    }

    /// Opens the conversation `session` in a terminal of the project's own folder, as if the person had typed
    /// it there: no task, no kept line and no hook is made for it. The terminal is found again as one of
    /// [`Self::project_folder`].
    pub fn goes_on_in_own_folder(
        &self,
        folder: &Path,
        account: AccountId,
        session: Uuid,
        size: Size,
    ) -> Result<String, Refusal> {
        let project = self.project_folder(folder)?;
        if !is_same_folder(&project.folder, folder) {
            return Err(Refusal::FolderReplaced);
        }
        if self.has_open_there(project.id, session)? {
            return Err(Refusal::AgentRuns);
        }
        let account = self.accounts.to_open(account);
        let on = OnAccount::of(&account);
        let account = account.map_err(|why| Refusal::Account { why })?;
        let at = At {
            folder: &project.folder,
            account: account.as_ref(),
        };
        let start = Conversation::With.start(session, String::new());
        let (program, told) = (self.settings.program, Told::default());
        let terminal = terminals::open_agent(program, &self.host, at, size, start, told)?;
        self.owns_there(project.id, &terminal, on, Some(session));
        Ok(terminal)
    }
}
