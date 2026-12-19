//! The macOS sandbox a fix's command runs in without a card, on the pattern of
//! `work_status/agent_sessions/call.rs`: everything the program could do before, except open any
//! socket, write outside the fix's folders, its own temporary folder and its own object store, or
//! read anything under the home folder but the fix, its repository's `.git` and the toolchains a
//! build needs. Paths go in as parameters, never spliced into the profile text.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::scope::{Places, Scope};

pub const SANDBOX_PROGRAM: &str = "/usr/bin/sandbox-exec";

/// Names inside a fix folder whose files an agent program or Git reads as instructions, settings
/// or hooks: a command never writes them, and an edit to them always asks.
pub const AGENT_CONFIG_NAMES: &[&str] = &[
    ".git",
    ".claude",
    ".codex",
    ".agents",
    ".cursor",
    ".gemini",
    ".mcp.json",
];

/// Files of a worktree's administrative folder that say which worktree and repository it is.
/// Git reads them on every command; the app finds worktrees by them.
const ADMIN_IDENTITY_FILES: &[&str] = &["gitdir", "commondir", "config.worktree", "locked"];

/// What a build reads under the home folder: toolchains, their caches and the package store.
const TOOLCHAIN_PLACES: &[&str] = &[
    ".cargo",
    ".rustup",
    ".local/share/mise",
    "Library/pnpm",
    "Library/Caches/pnpm",
    ".cache/node/corepack",
];

/// pnpm's package store under the home folder. Commands are told it, or pnpm, unable to test a
/// link into the home folder, would fill an empty store inside the worktree; and pnpm records
/// each project it installs in `<store>/<version>/projects`, the one part of the store a command
/// writes. The packages stay read-only: other projects' `node_modules` share those files.
const PACKAGE_STORE: &str = "Library/pnpm/store";

/// The package store's folders a command may write: each version's project list.
fn package_store_registries(home: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(home.join(PACKAGE_STORE)) else {
        return Vec::new();
    };
    entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_string_lossy().starts_with('v'))
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path().join("projects"))
        .collect()
}

/// Git settings every fix command runs with.
const GIT_QUIET_SETTINGS: &[(&str, &str)] = &[
    ("rerere.enabled", "false"),
    ("gc.auto", "0"),
    ("maintenance.auto", "false"),
];

/// Git's own settings, which name the author of a commit.
const GIT_SETTINGS: &[&str] = &[
    ".gitconfig",
    ".config/git/config",
    ".config/git/ignore",
    ".config/git/attributes",
];

/// Tokens kept inside a toolchain folder that is otherwise readable.
const TOOLCHAIN_SECRETS: &[&str] = &[".cargo/credentials", ".cargo/credentials.toml"];

/// Devices a command may write to: discarding output and talking to its own terminal.
const WRITABLE_DEVICES: &str =
    r#"(literal "/dev/null") (literal "/dev/zero") (regex #"^/dev/tty") (regex #"^/dev/fd/")"#;

/// One path a rule names, as a sandbox parameter.
pub struct Place {
    name: String,
    path: PathBuf,
    /// A whole folder, or exactly one file.
    folder: bool,
}

impl Place {
    fn folder(name: impl Into<String>, path: &Path) -> Self {
        Self {
            name: name.into(),
            path: path.to_path_buf(),
            folder: true,
        }
    }

    fn file(name: impl Into<String>, path: PathBuf) -> Self {
        Self {
            name: name.into(),
            path,
            folder: false,
        }
    }

    fn rule(&self) -> String {
        let kind = if self.folder { "subpath" } else { "literal" };
        format!(r#" ({kind} (param "{}"))"#, self.name)
    }
}

/// Every path one command's profile names, by what the rule does with it.
pub struct Rules {
    writable: Vec<Place>,
    closed: Vec<Place>,
    unreadable: Vec<Place>,
    readable: Vec<Place>,
    secret: Vec<Place>,
}

/// The fix's own object store, beside its temporary folders: a commit writes its objects here and
/// reads the repository's through Git's alternates, so the shared store is never written.
pub fn private_objects(places: &Places) -> PathBuf {
    places.temp_parent.join("objects")
}

/// Where a fix's command may write: the fix's folders, its temporary folder, its own object store,
/// and what `git commit` on the fix branch needs besides: each folder's own administrative folder
/// and the fix branch's own ref, its lock and its log. Closed again inside them: each folder's
/// `.git` file and agent settings, and the administrative files that say which worktree is which.
/// No other ref, the config, the hooks and the shared objects stay closed; so does
/// `packed-refs.lock`, which Git 2.54 tries during a commit and then goes on without: a lock left
/// there by a killed command would stop the person's own ref updates. Read: nothing under the
/// home folder or Atlas's data but the fix, the repository's `.git`, Git's settings and the
/// toolchains.
pub fn rules(scope: &Scope, temp: &Path) -> Rules {
    let places = &scope.places;
    let common = &places.common_folder;
    let mut writable = Vec::new();
    let mut closed = Vec::new();
    for (index, folder) in places.folders.iter().enumerate() {
        writable.push(Place::folder(format!("ROOT_{index}"), folder));
        for (which, name) in AGENT_CONFIG_NAMES.iter().enumerate() {
            closed.push(Place::folder(
                format!("ROOT_{index}_CONFIG_{which}"),
                &folder.join(name),
            ));
        }
        closed.push(Place::file(format!("ROOT_{index}_ITSELF"), folder.clone()));
    }
    for (index, admin) in places.admin_folders.iter().enumerate() {
        writable.push(Place::folder(format!("ADMIN_{index}"), admin));
        for (which, name) in ADMIN_IDENTITY_FILES.iter().enumerate() {
            closed.push(Place::file(
                format!("ADMIN_{index}_IDENTITY_{which}"),
                admin.join(name),
            ));
        }
    }
    let branch_ref = common.join("refs/heads").join(&places.branch);
    let mut branch_lock = branch_ref.clone().into_os_string();
    branch_lock.push(".lock");
    writable.extend([
        Place::folder("TEMP", temp),
        Place::folder("OBJECTS", &private_objects(places)),
        Place::file("BRANCH_REF", branch_ref),
        Place::file("BRANCH_LOCK", PathBuf::from(branch_lock)),
        // Git takes this lock on every ref update and lets it go unless a ref is deleted; the
        // list it guards stays closed, so a commit ends cleanly and no other ref moves.
        Place::file("PACKED_REFS_LOCK", common.join("packed-refs.lock")),
        Place::file(
            "BRANCH_LOG",
            common.join("logs/refs/heads").join(&places.branch),
        ),
    ]);
    let hidden = &scope.hidden;
    let mut unreadable = vec![Place::folder("APP_DATA", &hidden.app_data)];
    let mut readable: Vec<Place> = places
        .folders
        .iter()
        .enumerate()
        .map(|(index, folder)| Place::folder(format!("READ_ROOT_{index}"), folder))
        .collect();
    readable.extend([
        Place::folder("READ_TEMP", temp),
        Place::folder("READ_OBJECTS", &private_objects(places)),
        Place::folder("READ_COMMON", common),
    ]);
    let mut secret = Vec::new();
    if let Some(home) = &hidden.home {
        unreadable.push(Place::folder("HOME", home));
        let toolchains = TOOLCHAIN_PLACES.iter().map(|place| home.join(place));
        // A program on the search path under the home folder must be readable to run.
        let on_path = std::env::split_paths(&scope.path).filter(|folder| folder.starts_with(home));
        for (index, folder) in toolchains.chain(on_path).enumerate() {
            readable.push(Place::folder(format!("READ_TOOL_{index}"), &folder));
        }
        for (index, file) in GIT_SETTINGS.iter().enumerate() {
            readable.push(Place::file(format!("READ_GIT_{index}"), home.join(file)));
        }
        for (index, file) in TOOLCHAIN_SECRETS.iter().enumerate() {
            secret.push(Place::file(format!("SECRET_{index}"), home.join(file)));
        }
    }
    if let Some(home) = &hidden.home {
        for (index, registry) in package_store_registries(home).iter().enumerate() {
            writable.push(Place::folder(format!("PACKAGE_PROJECTS_{index}"), registry));
        }
    }
    Rules {
        writable,
        closed,
        unreadable,
        readable,
        secret,
    }
}

impl Rules {
    fn every(&self) -> impl Iterator<Item = &Place> {
        self.writable
            .iter()
            .chain(&self.closed)
            .chain(&self.unreadable)
            .chain(&self.readable)
            .chain(&self.secret)
    }

    /// The profile text. Later rules win: what is closed inside the writable places closes again,
    /// and the readable places open again inside the home folder and the app data folder. Only
    /// contents are hidden, not names: resolving a path inside the worktree reads the metadata of
    /// every folder above it.
    pub fn profile(&self) -> String {
        let list = |places: &[Place]| -> String { places.iter().map(Place::rule).collect() };
        let mut text = String::from("(version 1)(allow default)(deny network*)");
        text.push_str(&format!(
            "(deny file-write*)(allow file-write*{} {WRITABLE_DEVICES})",
            list(&self.writable)
        ));
        text.push_str(&format!("(deny file-write*{})", list(&self.closed)));
        text.push_str(&format!("(deny file-read-data{})", list(&self.unreadable)));
        text.push_str(&format!("(allow file-read-data{})", list(&self.readable)));
        if !self.secret.is_empty() {
            text.push_str(&format!("(deny file-read-data{})", list(&self.secret)));
        }
        text
    }
}

/// A fresh temporary folder for one command inside the fix's own `temp_parent`, removed when the
/// command is released.
pub fn temp_folder(temp_parent: &Path, name: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(temp_parent).map_err(|err| format!("temp-failed:{err}"))?;
    std::fs::create_dir_all(temp_parent.join("objects"))
        .map_err(|err| format!("temp-failed:{err}"))?;
    let folder = temp_parent.join(name);
    std::fs::create_dir(&folder).map_err(|err| format!("temp-failed:{err}"))?;
    std::fs::canonicalize(&folder).map_err(|err| format!("temp-failed:{err}"))
}

/// A program, its arguments and the variables it adds, as the agent asked.
#[derive(Debug, Clone, Copy)]
pub struct Program<'a> {
    pub command: &'a str,
    pub args: &'a [String],
    pub env: &'a [(String, String)],
}

/// The variables every command starts with; the agent's own come after and may replace them.
fn base_environment(command: &mut Command, home: Option<&Path>, path_env: &str) {
    command.env_clear();
    if let Some(home) = home {
        command.env("HOME", home);
    }
    if !path_env.is_empty() {
        command.env("PATH", path_env);
    }
    for name in ["USER", "LOGNAME", "LANG"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    command.env("TERM", "dumb");
}

/// The folders that hold the fix branch's ref and log, made outside the sandbox: packing refs
/// (`git gc`) removes them once empty, and a command may write the branch's files but make no
/// folder there, which would let it make other branches.
fn ready_branch_folders(places: &Places) {
    let common = &places.common_folder;
    for file in [
        common.join("refs/heads").join(&places.branch),
        common.join("logs/refs/heads").join(&places.branch),
    ] {
        if let Some(folder) = file.parent() {
            let _ = std::fs::create_dir_all(folder);
        }
    }
}

/// `npm_config_store_dir` naming the home package store, when there is one.
fn package_store_env(scope: &Scope) -> Option<(&'static str, PathBuf)> {
    let store = scope.hidden.home.as_ref()?.join(PACKAGE_STORE);
    store.is_dir().then_some(("npm_config_store_dir", store))
}

/// The command as the agent asked, run in the sandbox from `cwd` (inside the fix's folders), with
/// Git writing objects to the fix's own store.
pub fn sandboxed_command(program: Program<'_>, cwd: &Path, scope: &Scope, temp: &Path) -> Command {
    ready_branch_folders(&scope.places);
    let rules = rules(scope, temp);
    let mut command = Command::new(SANDBOX_PROGRAM);
    for place in rules.every() {
        command
            .arg("-D")
            .arg(format!("{}={}", place.name, place.path.display()));
    }
    command
        .arg("-p")
        .arg(rules.profile())
        .arg(program.command)
        .args(program.args);
    base_environment(&mut command, scope.hidden.home.as_deref(), &scope.path);
    let places = &scope.places;
    command
        .env("TMPDIR", temp)
        .env("GIT_OBJECT_DIRECTORY", private_objects(places))
        .env(
            "GIT_ALTERNATE_OBJECT_DIRECTORIES",
            places.common_folder.join("objects"),
        )
        .envs(package_store_env(scope))
        // A shared compiler cache would let a fix's build change what other projects' builds
        // receive, and its server listens on a port; a fix compiles without it.
        // Git features that write to the shared repository beside the ref and objects (recorded
        // resolutions, automatic housekeeping) are off, so a commit ends cleanly instead of failing
        // on a folder it may not write.
        .envs(
            GIT_QUIET_SETTINGS
                .iter()
                .enumerate()
                .flat_map(|(index, (key, value))| {
                    [
                        (format!("GIT_CONFIG_KEY_{index}"), (*key).to_string()),
                        (format!("GIT_CONFIG_VALUE_{index}"), (*value).to_string()),
                    ]
                }),
        )
        .env("GIT_CONFIG_COUNT", GIT_QUIET_SETTINGS.len().to_string())
        .env("RUSTC_WRAPPER", "")
        .env("CARGO_BUILD_RUSTC_WRAPPER", "")
        .envs(program.env.iter().map(|(name, value)| (name, value)))
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

/// The command as the agent asked, after the person allowed it on a card: no sandbox, its own
/// working folder.
pub fn approved_command(
    program: Program<'_>,
    cwd: Option<&Path>,
    home: Option<&Path>,
    path_env: &str,
) -> Command {
    let mut command = Command::new(program.command);
    command.args(program.args);
    base_environment(&mut command, home, path_env);
    command.envs(program.env.iter().map(|(name, value)| (name, value)));
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}
