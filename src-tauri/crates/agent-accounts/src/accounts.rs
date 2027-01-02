use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, OnceLock, PoisonError, TryLockError};
use std::time::{Duration, SystemTime};

use confined_files::{
    InTurn, OwnLogRefused, ProbeFolder, StoredError, epoch_milliseconds, is_same_folder,
    lock_in_turn, prune_set_aside, real_path, remove_left_temporaries,
};
use serde::Serialize;
use serde_json::Map;
use uuid::Uuid;

use crate::account_list::{
    Account, AccountId, AccountList, ProjectChoice, Unreadable, change, load, name_of,
};
use crate::folders::{found_folders, is_an_account_folder, made_at};
use crate::kept_usage::{self, Figures, Usage};

pub const MOST_ACCOUNTS: usize = 16;

/// A change takes milliseconds, so an Atlas that holds the files longer stands still.
const LONGEST_TURN: Duration = Duration::from_secs(5);

/// The figures a terminal told that are not written yet.
struct Told {
    id: AccountId,
    opened_at: i64,
    figures: Option<Figures>,
}

/// What the tool said of a folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignedIn {
    /// None where the tool names no address.
    As(Option<String>),
    Nobody,
    /// It was not asked, gave no answer, or uses a key before any sign-in.
    Unknown,
    /// What opens as the tool names a folder itself, whatever Atlas chose.
    AsTheShellDecides,
}

/// What an agent opens on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpensOn {
    Listed(AccountId),
    /// The config home a session ran in, which is on no list. Only that session's conversation goes on with it.
    HomeOfASession(Account),
}

impl From<AccountId> for OpensOn {
    fn from(id: AccountId) -> Self {
        Self::Listed(id)
    }
}

impl OpensOn {
    /// A session's home is held to the address the tool named, as no list holds it to one. None where it named none.
    #[must_use]
    pub fn held_to(self, address: Option<String>) -> Option<Self> {
        let Self::HomeOfASession(account) = self else {
            return Some(self);
        };
        let address = address?;
        Some(Self::HomeOfASession(Account {
            name: address.clone(),
            address: Some(address),
            ..account
        }))
    }
}

/// A folder that may hold an account and is not on the list. Its id asks about it and adds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundFolder {
    pub id: Uuid,
    pub folder: String,
    /// It stands where another app keeps its accounts, so that app may change or delete it.
    pub is_another_apps: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says one thing of the account on its own, and the page reads them by these names"
)]
pub struct AccountRow {
    pub id: AccountId,
    /// None for the terminal's own account until the person names it.
    pub name: Option<String>,
    /// None for the terminal's own account.
    pub folder: Option<String>,
    /// The address last accepted.
    pub address: Option<String>,
    /// The person's shell decided the account when the tool was asked last, so the address is not told.
    pub shell_decides: bool,
    /// The tool said last that nobody is signed in, so the figures belong to nobody who is here.
    pub is_signed_out: bool,
    pub folder_is_there: bool,
    pub opens_new_tasks: bool,
    /// The projects that are still on the disk and have this account for their own.
    pub used_in: Vec<PathBuf>,
    pub usage: Usage,
    /// As told last, with each window that started anew since: whether a limit that was met has reset.
    pub last_told: Option<Figures>,
}

/// What a new task of a project opens on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Chosen {
    Account {
        id: AccountId,
        /// Of the project itself, and not the one that opens new tasks everywhere.
        is_own: bool,
    },
    /// The project's own account left the list. Nothing takes its place until the person picks.
    NotListed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Listed {
    /// The terminal's own account first, then in the order they were added.
    pub accounts: Vec<AccountRow>,
    /// None when no project was asked about.
    pub chosen: Option<Chosen>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Refusal {
    NotSupportedHere,
    NotGranted,
    /// No account of the list, and no folder that was found, has this id.
    NotListed,
    FolderGone,
    /// This account is on the list already.
    Listed {
        account: AccountId,
    },
    /// Claude Code never ran in this folder, or says that nobody is signed in there.
    NotSignedIn,
    /// The tool did not say who is signed in there, or not in time.
    NotKnown,
    /// This Claude Code is too old to be asked: its question could lose the sign-in.
    TooOld,
    /// The search path of the person's shell has no such program. An alias is none.
    NoProgram,
    /// The tool uses this setting before the sign-in, so another would pay than the account that shows.
    /// None where the tool does not say which one.
    KeyUsed {
        name: Option<String>,
    },
    /// What opens as the tool names the folder of an account itself, so another would open than the one that
    /// was chosen.
    ShellDecides,
    /// Another account is signed in than the list has. Either is None where the tool names no address.
    OtherAccount {
        listed: Option<String>,
        now: Option<String>,
    },
    /// The tool named another address since than the one the person saw. None where it names none now.
    SignInChanged {
        now: Option<String>,
    },
    /// The folder does not hold the task's conversation.
    NoConversation,
    /// So many tasks run with this account.
    InUse {
        count: usize,
    },
    TooMany {
        most: usize,
    },
    NameEmpty,
    /// The list cannot be read, so nothing is known of any account but the terminal's.
    ListLost {
        why: Unreadable,
    },
    NotKept {
        reason: String,
    },
}

impl From<Unreadable> for Refusal {
    fn from(why: Unreadable) -> Self {
        Self::ListLost { why }
    }
}

impl From<StoredError> for Refusal {
    fn from(error: StoredError) -> Self {
        match error {
            StoredError::WrittenByNewerAtlas => Unreadable::WrittenByNewerAtlas.into(),
            error => Self::NotKept {
                reason: error.to_string(),
            },
        }
    }
}

/// The accounts of this person. A clone is the same accounts.
#[derive(Clone, Default)]
pub struct Accounts(Arc<Shared>);

#[derive(Default)]
struct Shared {
    file: OnceLock<PathBuf>,
    usage_file: OnceLock<PathBuf>,
    lock_file: OnceLock<PathBuf>,
    /// Held as long as a file here is read, changed and written.
    turn: Mutex<()>,
    looks_in: OnceLock<Places>,
    memory: Mutex<Memory>,
}

struct Turn<'a> {
    _here: MutexGuard<'a, ()>,
    _everywhere: Option<InTurn>,
}

/// Where an account may be signed in already.
struct Places {
    home: PathBuf,
    /// The folders another program keeps accounts in, below the home.
    others: fn(&Path) -> Vec<PathBuf>,
}

/// Of this run of Atlas only.
#[derive(Default)]
struct Memory {
    found: Vec<FoundFolder>,
    taken_off: Vec<TakenOff>,
    /// The address the tool last named, for the person to accept.
    seen: Vec<(AccountId, String)>,
    /// Where the shell decided when the tool was asked last.
    of_the_shell: Vec<AccountId>,
    /// Where the tool last said that nobody is signed in, and when.
    signed_out: Vec<(AccountId, i64)>,
    /// The homes on no list that sessions ran in, by folder.
    of_sessions: HashMap<String, Uuid>,
    /// The folders tasks run on, which may be of accounts that left the list.
    of_tasks: Vec<String>,
    /// The accounts whose last answer brought no figure.
    without_figures: Vec<AccountId>,
    /// Waits here while another change holds the files.
    told: Vec<Told>,
    /// Another sign-in was seen, and the figures of the one before could not be removed yet.
    of_another: Vec<AccountId>,
}

impl Memory {
    fn waits(&self) -> bool {
        !self.told.is_empty() || !self.of_another.is_empty()
    }
}

struct TakenOff {
    account: Account,
    opened_new_tasks: bool,
}

impl Accounts {
    /// The one list of this program: its commands change it, and a task and a read of the sessions ask
    /// it for folders.
    pub fn of_the_app() -> Self {
        static THE_APP: LazyLock<Accounts> = LazyLock::new(Accounts::default);
        THE_APP.clone()
    }

    /// Has [`Self::find`] look for `<home>/.claude-*`, and in what `others` names.
    pub fn look_in(&self, home: PathBuf, others: fn(&Path) -> Vec<PathBuf>) {
        let _ = self.0.looks_in.set(Places { home, others });
    }

    /// Keeps the list in `folder` from here on. Without this call there is no account but the
    /// terminal's, and none can be added.
    pub fn keep_in(&self, folder: &Path) {
        let now = SystemTime::now();
        prune_set_aside(folder, now);
        remove_left_temporaries(folder, now);
        let _ = self.0.file.set(folder.join("accounts.json"));
        let _ = self.0.usage_file.set(folder.join("usage.json"));
        let _ = self.0.lock_file.set(folder.join("accounts.lock"));
    }

    /// Lets one change at a time read and write the files, of this Atlas and of any other.
    fn turn(&self) -> Result<Turn<'_>, Refusal> {
        let here = self.0.turn.lock().unwrap_or_else(PoisonError::into_inner);
        self.turn_of_all(here, LONGEST_TURN)
    }

    /// None where another change holds the files now.
    fn turn_at_once(&self) -> Option<Turn<'_>> {
        let here = match self.0.turn.try_lock() {
            Ok(here) => here,
            Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => return None,
        };
        self.turn_of_all(here, Duration::ZERO).ok()
    }

    fn turn_of_all<'a>(
        &self,
        here: MutexGuard<'a, ()>,
        longest: Duration,
    ) -> Result<Turn<'a>, Refusal> {
        let everywhere = match self.0.lock_file.get() {
            Some(file) => match lock_in_turn(file, longest) {
                Ok(held) => Some(held),
                Err(error @ OwnLogRefused::HeldByAnother) => {
                    let reason = error.to_string();
                    return Err(Refusal::NotKept { reason });
                }
                // A disk without locks: a write is still refused where the file changed meanwhile.
                Err(_) => None,
            },
            None => None,
        };
        Ok(Turn {
            _here: here,
            _everywhere: everywhere,
        })
    }

    fn memory(&self) -> MutexGuard<'_, Memory> {
        self.0.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn load(&self) -> Result<AccountList, Refusal> {
        Ok(match self.0.file.get() {
            Some(file) => load(file)?,
            None => AccountList::default(),
        })
    }

    fn change<T>(
        &self,
        begins: bool,
        how: impl Fn(&mut AccountList) -> Result<T, Refusal>,
    ) -> Result<T, Refusal> {
        let file = self.0.file.get().ok_or(Refusal::NotSupportedHere)?;
        let _turn = self.turn()?;
        change(file, begins, how)
    }

    /// The accounts, and what a new task of `repository` opens on.
    pub fn list(&self, repository: Option<&Path>) -> Result<Listed, Refusal> {
        self.write_what_was_told();
        let list = self.load()?;
        let (usage, last_told) = (self.usage(), self.last_told());
        let of_the_shell = self.memory().of_the_shell.clone();
        let row = |id: AccountId, account: Option<&Account>| AccountRow {
            id,
            shell_decides: of_the_shell.contains(&id),
            is_signed_out: self.is_signed_out(id),
            name: account.map_or_else(
                || list.terminal_name.clone(),
                |account| Some(account.name.clone()),
            ),
            folder: account.map(|account| account.folder.clone()),
            address: account
                .map_or_else(
                    || list.terminal_address.clone(),
                    |account| account.address.clone(),
                )
                .filter(|_| !of_the_shell.contains(&id)),
            folder_is_there: account.is_none_or(|account| is_there(&account.folder)),
            opens_new_tasks: list.new_tasks == id,
            used_in: list
                .projects
                .iter()
                .filter(|project| project.account == id && is_a_folder(&project.repository))
                .map(|project| project.repository.clone())
                .collect(),
            usage: usage(id),
            last_told: last_told(id),
        };
        let own = list.accounts.iter();
        let own = own.map(|account| row(AccountId::Own(account.id), Some(account)));
        let accounts = std::iter::once(row(AccountId::Terminal, None)).chain(own);
        let chosen = repository.map(|repository| chosen(&list, repository));
        Ok(Listed {
            accounts: accounts.collect(),
            chosen,
        })
    }

    fn usage(&self) -> impl Fn(AccountId) -> Usage + use<> {
        let last_told = self.last_told();
        let without = self.memory().without_figures.clone();
        let now = epoch_milliseconds(SystemTime::now());
        move |id| match last_told(id).and_then(|figures| figures.at(now)) {
            Some(figures) => Usage::Figures(figures),
            None if without.contains(&id) => Usage::NotGiven,
            None => Usage::AfterAnswer,
        }
    }

    /// None of another sign-in.
    fn last_told(&self) -> impl Fn(AccountId) -> Option<Figures> + use<> {
        let kept = self
            .0
            .usage_file
            .get()
            .map_or_default(|file| kept_usage::load(file));
        let of_another = self.memory().of_another.clone();
        move |id| {
            let known = kept.iter().find(|(known, _)| *known == id);
            let (_, figures) = known.filter(|_| !of_another.contains(&id))?;
            Some(*figures)
        }
    }

    /// Claude Code told in a terminal opened at `opened_at` how much of `id`'s plan is used. None where an
    /// answer brought no figure. Nothing is taken of a terminal from before another sign-in was seen. Never
    /// waits for another change, as a quit tells the last figures of each terminal: what cannot be written
    /// now is written at the next look, and dropped where there is none.
    pub fn told_usage(&self, id: AccountId, opened_at: i64, figures: Option<Figures>) {
        {
            let mut memory = self.memory();
            // Only who signed in since gets an answer.
            if let Some(figures) = &figures {
                let is_older = |at: i64| figures.read_at <= at;
                memory
                    .signed_out
                    .retain(|(one, at)| *one != id || is_older(*at));
            }
            let told = &mut memory.told;
            told.retain(|one| (one.id, one.opened_at) != (id, opened_at));
            told.push(Told {
                id,
                opened_at,
                figures,
            });
        }
        self.write_what_was_told();
    }

    fn write_what_was_told(&self) {
        // Again, as one who came meanwhile found the files held by this one.
        while self.memory().waits() {
            let Some(_turn) = self.turn_at_once() else {
                return;
            };
            let of_another = self.memory().of_another.clone();
            if of_another
                .into_iter()
                .any(|id| self.remove_figures(id).is_err())
            {
                return;
            }
            // Not in the head of the loop, which would hold the memory to its end.
            let told = std::mem::take(&mut self.memory().told);
            for told in told {
                self.write_figures(&told);
            }
        }
    }

    /// Its caller has the turn.
    fn write_figures(&self, told: &Told) {
        if self.is_on_no_list(told.id) {
            return;
        }
        let file = self.0.usage_file.get();
        let is_of_before =
            file.is_some_and(|file| kept_usage::is_of_before(file, told.id, told.opened_at));
        if is_of_before || self.memory().of_another.contains(&told.id) {
            return;
        }
        {
            let without = &mut self.memory().without_figures;
            without.retain(|one| *one != told.id);
            if told.figures.is_none() {
                without.push(told.id);
            }
        }
        if let (Some(file), Some(figures)) = (file, told.figures) {
            let _ = kept_usage::keep(file, told.id, figures);
        }
    }

    /// As a session's own home is: nobody could take its figures away. `false` where the list cannot be read.
    fn is_on_no_list(&self, id: AccountId) -> bool {
        let AccountId::Own(id) = id else {
            return false;
        };
        let list = self.load();
        list.is_ok_and(|list| list.accounts.iter().all(|account| account.id != id))
    }

    /// The figures were of another sign-in, or of an account that is gone. Until they could be removed they
    /// do not show.
    fn forget_usage(&self, id: AccountId) -> Result<(), Refusal> {
        {
            let mut memory = self.memory();
            memory.without_figures.retain(|one| *one != id);
            memory.of_another.retain(|one| *one != id);
            memory.of_another.push(id);
        }
        let _turn = self.turn()?;
        self.remove_figures(id)
    }

    /// Its caller has the turn.
    fn remove_figures(&self, id: AccountId) -> Result<(), Refusal> {
        if let Some(file) = self.0.usage_file.get() {
            let now = epoch_milliseconds(SystemTime::now());
            kept_usage::forget(file, id, now)?;
        }
        self.memory().of_another.retain(|one| *one != id);
        Ok(())
    }

    /// What a new task of `repository` opens on, and a new chat about it: None for the terminal's own. Its
    /// folder may be gone.
    pub fn of_a_new_task(&self, repository: &Path) -> Result<Option<Account>, Refusal> {
        let mut list = self.load()?;
        let Chosen::Account { id, .. } = chosen(&list, repository) else {
            return Err(Refusal::NotListed);
        };
        let AccountId::Own(id) = id else {
            return Ok(None);
        };
        list.find(id).cloned().map(Some).ok_or(Refusal::NotListed)
    }

    /// Whether some project has an account of its own, so that it matters which one a folder is of.
    pub fn some_project_has_its_own(&self) -> Result<bool, Refusal> {
        Ok(!self.load()?.projects.is_empty())
    }

    /// Not where the list cannot be read, which is no word about it.
    pub fn left_the_list(&self, id: Uuid) -> bool {
        self.load().is_ok_and(|list| !list.has(AccountId::Own(id)))
    }

    /// The one of every project that has none of its own. The terminal's own where the list cannot be read, which
    /// each start then says.
    pub fn opens_new_tasks(&self) -> AccountId {
        self.load().map_or_default(|list| list.new_tasks)
    }

    /// Whether there is another account than the terminal's own.
    pub fn has_several(&self) -> bool {
        self.load().is_ok_and(|list| !list.accounts.is_empty())
    }

    /// None until the person names the terminal's own account.
    pub fn name_of_the_terminals(&self) -> Option<String> {
        self.load().ok()?.terminal_name
    }

    /// The account a task is to open on: None for the terminal's own.
    pub fn to_open(&self, on: &OpensOn) -> Result<Option<Account>, Refusal> {
        let account = match on {
            OpensOn::Listed(AccountId::Terminal) => return Ok(None),
            OpensOn::Listed(AccountId::Own(id)) => {
                let listed = self.load()?.find(*id).cloned();
                listed.ok_or(Refusal::NotListed)?
            }
            OpensOn::HomeOfASession(account) => account.clone(),
        };
        if !is_there(&account.folder) {
            return Err(Refusal::FolderGone);
        }
        self.is_of_a_task(&account.folder);
        Ok(Some(account))
    }

    /// What a session that ran with the config home `home` goes on with. None where no account is there. A home on
    /// no list keeps its id for this run, and never the one it would be listed by: whoever is signed in once it is
    /// listed may be someone else.
    pub fn of_a_session(&self, home: &Path) -> Result<Option<OpensOn>, Refusal> {
        let is_its = |account: &&Account| is_same_folder(Path::new(&account.folder), home);
        let listed = self.load()?.accounts;
        if let Some(account) = listed.iter().find(is_its) {
            return Ok(Some(AccountId::Own(account.id).into()));
        }
        let Some(folder) = home.to_str().filter(|folder| is_there(folder)) else {
            return Ok(None);
        };
        let mut memory = self.memory();
        let id = memory.of_sessions.entry(folder.into());
        let id = *id.or_insert_with(Uuid::new_v4);
        Ok(Some(OpensOn::HomeOfASession(Account {
            id,
            name: folder.into(),
            folder: folder.into(),
            address: None,
            later: Map::new(),
        })))
    }

    /// An account that is kept elsewhere, as the list has it now. One that left the list stays as it was.
    pub fn as_it_is_now(&self, kept: &Account) -> Account {
        let listed = self.load().ok();
        let listed = listed.and_then(|mut list| list.find(kept.id).cloned());
        listed.unwrap_or_else(|| kept.clone())
    }

    /// A task runs, or ran, on this folder, so [`Self::folders`] names it.
    pub fn is_of_a_task(&self, folder: &str) {
        let mut memory = self.memory();
        if !memory.of_tasks.iter().any(|one| one == folder) {
            memory.of_tasks.push(folder.into());
        }
    }

    /// Every folder a conversation of the person's accounts may be in.
    pub fn folders(&self) -> Vec<PathBuf> {
        let listed = self.load().map_or_default(|list| list.accounts);
        let mut folders: Vec<String> = listed.into_iter().map(|account| account.folder).collect();
        for folder in &self.memory().of_tasks {
            if !folders.contains(folder) {
                folders.push(folder.clone());
            }
        }
        folders.into_iter().map(PathBuf::from).collect()
    }

    /// Which folder the tool is asked in: None for the terminal's own account.
    pub fn folder_to_ask_in(&self, id: AccountId) -> Result<Option<String>, Refusal> {
        let AccountId::Own(id) = id else {
            return Ok(None);
        };
        let found = {
            let memory = self.memory();
            let mut found = memory.found.iter();
            let found = found.find(|one| one.id == id);
            found.map(|one| one.folder.clone())
        };
        // The list first: an account keeps the id it was found with, and its folder may have moved since.
        let listed = self
            .load()
            .map(|mut list| list.find(id).map(|account| account.folder.clone()));
        let folder = match (listed, found) {
            (Ok(Some(folder)), _) | (_, Some(folder)) => folder,
            (Ok(None), None) => return Err(Refusal::NotListed),
            (Err(why), None) => return Err(why),
        };
        if !is_there(&folder) {
            return Err(Refusal::FolderGone);
        }
        Ok(Some(folder))
    }

    fn is_signed_out(&self, id: AccountId) -> bool {
        let memory = self.memory();
        memory.signed_out.iter().any(|(one, _)| *one == id)
    }

    /// Notes what the tool said of `id`. The first address is taken for the person's; another one
    /// later waits for [`Self::accept`], and the address before it is the answer. An address is noted only
    /// once the figures of the one before are gone, so what fails is tried again with the next answer.
    pub fn told(&self, id: AccountId, signed_in: &SignedIn) -> Result<Option<String>, Refusal> {
        match signed_in {
            SignedIn::AsTheShellDecides => {
                let is_known = self.memory().of_the_shell.contains(&id);
                if !is_known {
                    self.forget_usage(id)?;
                    self.memory().of_the_shell.push(id);
                }
            }
            SignedIn::As(_) | SignedIn::Nobody => {
                self.memory().of_the_shell.retain(|one| *one != id);
            }
            SignedIn::Unknown => {}
        }
        match signed_in {
            SignedIn::Nobody => {
                let mut memory = self.memory();
                memory.signed_out.retain(|(one, _)| *one != id);
                memory
                    .signed_out
                    .push((id, epoch_milliseconds(SystemTime::now())));
            }
            SignedIn::As(_) | SignedIn::AsTheShellDecides => {
                self.memory().signed_out.retain(|(one, _)| *one != id);
            }
            SignedIn::Unknown => {}
        }
        let SignedIn::As(Some(address)) = signed_in else {
            return Ok(None);
        };
        let seen_before = self.seen(id);
        let mut list = self.load()?;
        // None for a folder that was found and is not on the list.
        let accepted = list.address(id).cloned();
        let was = seen_before.or_else(|| accepted.clone().flatten());
        // Figures from before any address are of nobody knows whom.
        let forgotten = if accepted.is_some() && was.as_ref() != Some(address) {
            self.forget_usage(id)
        } else {
            Ok(())
        };
        if forgotten.is_ok() {
            let mut memory = self.memory();
            memory.seen.retain(|(seen, _)| *seen != id);
            memory.seen.push((id, address.clone()));
        }
        match accepted {
            None => Ok(None),
            Some(Some(before)) => Ok((before != *address).then_some(before)),
            Some(None) => {
                forgotten?;
                self.accept(id, address).map(|()| None)
            }
        }
    }

    fn seen(&self, id: AccountId) -> Option<String> {
        let memory = self.memory();
        let mut seen = memory.seen.iter();
        let seen = seen.find(|(seen, _)| *seen == id);
        seen.map(|(_, address)| address.clone())
    }

    /// The account of the list that has this address.
    pub fn with_address(&self, address: &str) -> Option<AccountId> {
        let list = self.load().ok()?;
        same_address(&list, address)
    }

    /// The person takes `shown`, the address they saw, for theirs, as long as the tool named no other since.
    /// An account nobody renamed is called by its address, so its name goes with it.
    pub fn accept(&self, id: AccountId, shown: &str) -> Result<(), Refusal> {
        let seen = self.seen(id).ok_or(Refusal::NotKnown)?;
        if seen != shown {
            return Err(Refusal::SignInChanged { now: Some(seen) });
        }
        self.change(false, |list| {
            let before = list
                .address(id)
                .ok_or(Refusal::NotListed)?
                .replace(seen.clone());
            if let AccountId::Own(id) = id
                && let Some(account) = list.find(id)
                && Some(&account.name) == before.as_ref()
            {
                account.name.clone_from(&seen);
            }
            Ok(())
        })
    }

    /// The folders where an account may be signed in already and that are not on the list. Only the tool
    /// says whether one is.
    pub fn find(&self) -> Result<Vec<FoundFolder>, Refusal> {
        let list = self.load()?;
        let Some(Places { home, others }) = self.0.looks_in.get() else {
            return Ok(Vec::new());
        };
        let of_other_apps = others(home);
        let mut folders = found_folders(home);
        folders.extend(of_other_apps.iter().cloned());
        folders.retain(|folder| is_an_account_folder(folder));
        let is_listed = |folder: &Path| {
            let mut listed = list.accounts.iter();
            listed.any(|account| is_same_folder(Path::new(&account.folder), folder))
        };
        let new = folders.into_iter().filter(|folder| !is_listed(folder));
        let new = new.filter_map(|folder| {
            let is_another_apps = of_other_apps.contains(&folder);
            self.remember_found(&folder, Some(is_another_apps))
        });
        let new: Vec<FoundFolder> = new.collect();
        Ok(new.into_iter().take(MOST_ACCOUNTS).collect())
    }

    /// The id of a folder that the person chose. None for a path that is no text.
    pub fn found_one(&self, folder: &Path) -> Option<FoundFolder> {
        self.remember_found(folder, None)
    }

    /// `is_another_apps` is None where nobody looked: what a search said of the folder then stands.
    fn remember_found(&self, folder: &Path, is_another_apps: Option<bool>) -> Option<FoundFolder> {
        let folder = folder.to_str()?.to_owned();
        let mut memory = self.memory();
        if let Some(known) = memory.found.iter_mut().find(|one| one.folder == folder) {
            known.is_another_apps = is_another_apps.unwrap_or(known.is_another_apps);
            return Some(known.clone());
        }
        let found = FoundFolder {
            id: Uuid::new_v4(),
            folder,
            is_another_apps: is_another_apps.unwrap_or(false),
        };
        memory.found.push(found.clone());
        Some(found)
    }

    /// Puts a found folder on the list, named by its address until the person renames it. `shown` is the
    /// address the person saw beside it: None where they saw none, as for a folder they picked themselves.
    pub fn add(
        &self,
        id: Uuid,
        signed_in: &SignedIn,
        shown: Option<&str>,
    ) -> Result<AccountId, Refusal> {
        let folder = {
            let memory = self.memory();
            let mut found = memory.found.iter();
            let found = found.find(|one| one.id == id);
            found.ok_or(Refusal::NotListed)?.folder.clone()
        };
        let address = match signed_in {
            SignedIn::As(address) => address.clone(),
            SignedIn::Nobody => return Err(Refusal::NotSignedIn),
            SignedIn::Unknown => return Err(Refusal::NotKnown),
            SignedIn::AsTheShellDecides => return Err(Refusal::ShellDecides),
        };
        if shown.is_some() && shown != address.as_deref() {
            return Err(Refusal::SignInChanged { now: address });
        }
        let own_name = Path::new(&folder)
            .file_name()
            .map(|name| name.to_string_lossy());
        let name = address.clone().or_else(|| own_name.map(Into::into));
        let account = Account {
            id,
            name: name.unwrap_or_else(|| folder.clone()),
            folder,
            address,
            later: Map::new(),
        };
        self.change(true, |list| {
            put_on(list, &account)?;
            Ok(AccountId::Own(id))
        })
    }

    /// An empty name takes the terminal's own account back to having none.
    pub fn rename(&self, id: AccountId, name: &str) -> Result<(), Refusal> {
        let name = name_of(name);
        self.change(false, |list| {
            match id {
                AccountId::Terminal => list.terminal_name.clone_from(&name),
                AccountId::Own(id) => {
                    let name = name.clone().ok_or(Refusal::NameEmpty)?;
                    list.find(id).ok_or(Refusal::NotListed)?.name = name;
                }
            }
            Ok(())
        })
    }

    /// Takes the account off the list and leaves its folder as it is. New tasks open on the terminal's
    /// account where they opened on this one; a project of its own is left without one.
    pub fn take_off(&self, id: Uuid) -> Result<(), Refusal> {
        let taken_off = self.change(false, |list| {
            let account = list.find(id).ok_or(Refusal::NotListed)?.clone();
            list.accounts.retain(|account| account.id != id);
            let opened_new_tasks = list.new_tasks == AccountId::Own(id);
            if opened_new_tasks {
                list.new_tasks = AccountId::Terminal;
            }
            Ok((account, opened_new_tasks))
        })?;
        let _ = self.forget_usage(AccountId::Own(id));
        let (account, opened_new_tasks) = taken_off;
        self.memory().taken_off.push(TakenOff {
            account,
            opened_new_tasks,
        });
        Ok(())
    }

    /// Undoes a [`Self::take_off`] of this run.
    pub fn put_back(&self, id: Uuid) -> Result<(), Refusal> {
        let (account, opened_new_tasks) = {
            let memory = self.memory();
            let mut taken_off = memory.taken_off.iter().rev();
            let one = taken_off.find(|one| one.account.id == id);
            let one = one.ok_or(Refusal::NotListed)?;
            (one.account.clone(), one.opened_new_tasks)
        };
        self.change(false, |list| {
            if list.has(AccountId::Own(id)) {
                return Ok(());
            }
            put_on(list, &account)?;
            if opened_new_tasks && list.new_tasks == AccountId::Terminal {
                list.new_tasks = AccountId::Own(id);
            }
            Ok(())
        })
    }

    /// Names the folder again where the account is now, as after it was moved.
    pub fn repick(&self, id: Uuid, folder: &str, signed_in: &SignedIn) -> Result<(), Refusal> {
        self.change(false, |list| {
            let mut others = list.accounts.iter().filter(|account| account.id != id);
            let is_it = |one: &&Account| is_same_folder(Path::new(&one.folder), Path::new(folder));
            if let Some(other) = others.find(is_it) {
                let account = AccountId::Own(other.id);
                return Err(Refusal::Listed { account });
            }
            let account = list.find(id).ok_or(Refusal::NotListed)?;
            repicked(account, folder, signed_in)
        })
    }

    /// The account every new task opens on whose project has none of its own.
    pub fn open_new_tasks_on(&self, id: AccountId) -> Result<(), Refusal> {
        self.change(false, |list| {
            if !list.has(id) {
                return Err(Refusal::NotListed);
            }
            list.new_tasks = id;
            Ok(())
        })
    }

    /// The account of one project's new tasks. The tasks it has keep theirs.
    pub fn use_in_project(&self, id: AccountId, repository: &Path) -> Result<(), Refusal> {
        let repository = spelled(repository);
        self.change(false, |list| {
            if !list.has(id) {
                return Err(Refusal::NotListed);
            }
            let mut projects = list.projects.iter_mut();
            match projects.find(|one| one.repository == repository) {
                Some(project) => project.account = id,
                None => list.projects.push(ProjectChoice {
                    repository: repository.clone(),
                    account: id,
                    later: Map::new(),
                }),
            }
            Ok(())
        })
    }
}

fn chosen(list: &AccountList, repository: &Path) -> Chosen {
    let repository = spelled(repository);
    let mut projects = list.projects.iter();
    match projects.find(|one| one.repository == repository) {
        Some(own) if !list.has(own.account) => Chosen::NotListed,
        Some(own) => Chosen::Account {
            id: own.account,
            is_own: true,
        },
        None => Chosen::Account {
            id: list.new_tasks,
            is_own: false,
        },
    }
}

/// Points `account` at `folder`, where the tool names the same address or nobody: a sign-in belongs to
/// the folder's old path, so a folder that was only moved has none.
pub(crate) fn repicked(
    account: &mut Account,
    folder: &str,
    signed_in: &SignedIn,
) -> Result<(), Refusal> {
    match signed_in {
        SignedIn::Unknown => return Err(Refusal::NotKnown),
        SignedIn::AsTheShellDecides => return Err(Refusal::ShellDecides),
        SignedIn::As(now) if account.address.is_some() && account.address != *now => {
            return Err(Refusal::OtherAccount {
                listed: account.address.clone(),
                now: now.clone(),
            });
        }
        SignedIn::As(now) => account.address.clone_from(now),
        SignedIn::Nobody => {}
    }
    folder.clone_into(&mut account.folder);
    Ok(())
}

impl Account {
    /// As [`Accounts::repick`], for a task whose account left the list.
    pub fn repick(&mut self, folder: &str, signed_in: &SignedIn) -> Result<(), Refusal> {
        repicked(self, folder, signed_in)
    }

    pub fn folder_is_there(&self) -> bool {
        is_there(&self.folder)
    }

    /// Whether the folder that stands there was made after `time`, so another one than stood there then.
    pub fn folder_was_made_after(&self, time: i64) -> bool {
        made_at(Path::new(&self.folder)).is_some_and(|made| epoch_milliseconds(made) > time)
    }
}

fn put_on(list: &mut AccountList, account: &Account) -> Result<(), Refusal> {
    let folder = Path::new(&account.folder);
    let mut listed = list.accounts.iter();
    let same = listed
        .find(|one| is_same_folder(Path::new(&one.folder), folder))
        .map(|one| AccountId::Own(one.id));
    let same = same.or_else(|| same_address(list, account.address.as_deref()?));
    if let Some(account) = same {
        return Err(Refusal::Listed { account });
    }
    if list.accounts.len() >= MOST_ACCOUNTS {
        return Err(Refusal::TooMany {
            most: MOST_ACCOUNTS,
        });
    }
    list.accounts.push(account.clone());
    Ok(())
}

fn same_address(list: &AccountList, address: &str) -> Option<AccountId> {
    if list.terminal_address.as_deref() == Some(address) {
        return Some(AccountId::Terminal);
    }
    let mut own = list.accounts.iter();
    own.find(|account| account.address.as_deref() == Some(address))
        .map(|account| AccountId::Own(account.id))
}

/// An empty folder at the account's path is not the account's.
fn is_there(folder: &str) -> bool {
    is_an_account_folder(Path::new(folder))
}

fn is_a_folder(path: &Path) -> bool {
    ProbeFolder::open(path).is_ok()
}

/// One spelling of a project's folder, whichever way it was named.
fn spelled(repository: &Path) -> PathBuf {
    real_path(repository).unwrap_or_else(|_| repository.to_path_buf())
}

#[cfg(test)]
mod tests;
