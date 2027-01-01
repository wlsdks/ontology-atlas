//! Against real repositories, each with a home folder of its own. No test reads the settings or the keys
//! of the person who runs it.

mod borrowed;
mod choosing;
mod earlier_name;
mod in_use;
#[cfg(unix)]
mod named_programs;
mod putting_back;
mod remembering;
#[cfg(target_os = "macos")]
mod signing_in;
mod submodules;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};

use act_door::{CatalogueBuilder, Door, PageMint, Turns};
use serde_json::{Value, json};
use test_acts::Acts;
use tokio::runtime::Builder;

use super::{GitAccounts, operations};
use crate::identity::settings::Surroundings;
use crate::identity::test_support::Planted;

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only this module asks for it"));

/// The process keeps its accepted keys in one file, as the app does, so these tests take turns.
static TURN: Mutex<()> = Mutex::new(());

fn data_folder() -> PathBuf {
    std::env::temp_dir().join(format!("atlas-git-accounts-{}", std::process::id()))
}

pub(super) struct World {
    pub(super) repo: Planted,
    acts: Acts,
    _turn: MutexGuard<'static, ()>,
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(data_folder());
    }
}

impl World {
    /// A person whom Git knows as Kim, and a repository without settings of its own.
    pub(super) fn new(label: &str) -> Self {
        Self::with_variables(label, &[])
    }

    fn with_variables(label: &str, set: &'static [(&str, &str)]) -> Self {
        let turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        let repo = Planted::new(label);
        repo.git(&["config", "--global", "user.name", "Kim"]);
        repo.git(&["config", "--global", "user.email", "kim@home.example"]);
        fs::create_dir_all(data_folder()).unwrap();
        git_calls::accepted_keys::keep_in(&data_folder());
        let acts = acts_of(&repo, set);
        Self {
            repo,
            acts,
            _turn: turn,
        }
    }

    /// Atlas closed and opened again.
    fn starts_again(&mut self) {
        self.acts = acts_of(&self.repo, &[]);
    }

    fn fetched(&self, name: &str, input: &Value) -> Value {
        let act_door::Dispatched::Pending(asked) = self.acts.ask(name, input) else {
            panic!("a fetch is read off the thread that asks")
        };
        let answer = self.acts.pool.block_on(asked.run());
        let answer = answer.map_err(|failure| failure.code()).unwrap();
        serde_json::from_str(&answer.into_string()).unwrap()
    }

    pub(super) fn here(&self) -> Value {
        self.here_in(&self.repo.work)
    }

    pub(super) fn here_in(&self, folder: &Path) -> Value {
        self.fetched("git_accounts_here", &json!({ "vaultPath": folder }))
    }

    fn act(&self, name: &str, input: &Value) -> Result<Value, String> {
        let offer = self.acts.offer(name, input)?;
        let mut ended = self.acts.pressed(&offer)?;
        let ended = ended[0].take();
        match ended["failure"]["code"].as_str() {
            Some(code) => Err(code.to_string()),
            None => Ok(ended["did"].clone()),
        }
    }

    fn save(&self, account: &Value) -> Result<String, String> {
        let did = self.act("git_account_save", &json!({ "account": account }))?;
        Ok(did["id"].as_str().unwrap().to_string())
    }

    pub(super) fn add(&self, label: &str, email: &str, signs_in: &Value) -> String {
        self.save(&typed(label, email, signs_in)).unwrap()
    }

    fn choose_with(&self, account: &Value, address: Option<&str>) -> Result<u64, String> {
        self.choose_in(&self.repo.work, account, address)
    }

    fn choose_in(
        &self,
        folder: &Path,
        account: &Value,
        address: Option<&str>,
    ) -> Result<u64, String> {
        let did = self.chosen_in(folder, account, address)?;
        Ok(did["undo"].as_u64().unwrap())
    }

    /// The whole answer to a choice.
    fn chosen_in(
        &self,
        folder: &Path,
        account: &Value,
        address: Option<&str>,
    ) -> Result<Value, String> {
        let asked = json!({ "vaultPath": folder, "account": account, "address": address });
        self.act("git_account_choose", &asked)
    }

    pub(super) fn choose(&self, id: &str) -> Result<u64, String> {
        self.choose_with(&json!({ "kind": "listed", "id": id }), None)
    }

    fn choose_default(&self) -> Result<u64, String> {
        self.choose_with(&json!({ "kind": "this-computers" }), None)
    }

    fn put_back(&self, undo: u64) -> Result<Value, String> {
        let asked = json!({ "vaultPath": self.repo.work, "undo": undo });
        self.act("git_account_put_back", &asked)
    }

    fn config(&self) -> String {
        fs::read_to_string(self.repo.config()).unwrap()
    }

    fn own(&self, key: &str) -> Option<String> {
        let mut git = self.repo.command(&self.repo.work);
        let out = git
            .args(["config", "--local", "--get", key])
            .output()
            .unwrap();
        let text = String::from_utf8(out.stdout).unwrap();
        out.status.success().then(|| text.trim().to_string())
    }

    fn origin(&self, url: &str) {
        self.repo.git(&["remote", "add", "origin", url]);
    }

    /// A file where a key could be. Nobody opens it.
    pub(super) fn key(&self, name: &str) -> PathBuf {
        let key = self.repo.top.join(name);
        fs::write(&key, "a key\n").unwrap();
        only_mine(&key);
        key
    }
}

/// What `ssh-keygen` leaves, and `ssh` asks for.
pub(super) fn only_mine(key: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(key, fs::Permissions::from_mode(0o600)).unwrap();
    }
    #[cfg(not(unix))]
    let _ = key;
}

fn acts_of(repo: &Planted, set: &'static [(&str, &str)]) -> Acts {
    let home = repo.top.join("home");
    let config = repo.persons_config();
    let surroundings = move || {
        Surroundings::from(|name| match name {
            "HOME" => Some(home.clone().into()),
            "GIT_CONFIG_GLOBAL" => Some(config.clone().into()),
            "GIT_CONFIG_NOSYSTEM" => Some("1".into()),
            name => {
                let mut set = set.iter();
                set.find_map(|(key, value)| (*key == name).then(|| (*value).into()))
            }
        })
    };
    let door = Door::with_log_in(data_folder(), Turns::shared_with_nobody());
    let mut catalogue = CatalogueBuilder::with_door(door);
    let accounts = GitAccounts::among(Some(&data_folder()), Box::new(surroundings));
    operations::register(&mut catalogue, &accounts);
    Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller())
}

fn typed(label: &str, email: &str, signs_in: &Value) -> Value {
    json!({ "id": null, "label": label, "name": "Kim", "email": email, "signsIn": signs_in })
}

pub(super) fn with_key(key: &Path) -> Value {
    json!({ "kind": "key", "path": key })
}

fn saved(user: &str, host: &str) -> Value {
    json!({ "kind": "saved", "user": user, "host": host })
}

fn as_computer() -> Value {
    json!({ "kind": "computer" })
}

/// As Git writes a place into its own files, on Windows too.
fn spelled(path: &Path) -> String {
    let path = path.display().to_string();
    if cfg!(windows) {
        path.replace('\\', "/")
    } else {
        path
    }
}

/// Everything Atlas wrote, but the lock of its log: that one is held, which on Windows keeps every
/// other reader out.
fn told_on_disk() -> String {
    let files = fs::read_dir(data_folder()).unwrap();
    let mut files = files.map(|entry| entry.unwrap().path());
    let mut told = String::new();
    while let Some(file) = files.find(|file| file.is_file()) {
        if file
            .extension()
            .is_some_and(|extension| extension == "lock")
        {
            assert_eq!(fs::metadata(&file).unwrap().len(), 0, "{file:?}");
        } else {
            told += &String::from_utf8_lossy(&fs::read(file).unwrap());
        }
    }
    assert!(told.contains("git_account_choose"), "the log of presses");
    told
}

/// The line has `/` on Windows too: Git has its `sh` start it, and no program on the way from there
/// to `ssh` takes that for an escape.
pub(super) fn command_of(key: &Path) -> String {
    let path = spelled(key);
    format!("ssh -i '{path}' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none")
}
