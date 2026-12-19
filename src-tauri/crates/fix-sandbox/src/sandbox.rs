//! The macOS sandbox a fix's command runs in without a card, on the pattern of
//! `work_status/agent_sessions/call.rs`: everything the program could do before, except open any
//! socket, write outside the fix's folders and its own temporary folder, or read what the person
//! keeps credentials in and Atlas's own data. Paths go in as parameters, never spliced into the
//! profile text.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::scope::{Hidden, Places, Scope};

pub const SANDBOX_PROGRAM: &str = "/usr/bin/sandbox-exec";

/// Folders and files below the home folder that hold logins, keys and agents' own credentials.
const CREDENTIAL_PLACES: &[&str] = &[
    ".ssh",
    ".aws",
    ".gnupg",
    ".netrc",
    ".npmrc",
    ".pgpass",
    ".git-credentials",
    ".docker",
    ".kube",
    ".azure",
    ".gcloud",
    ".config/gcloud",
    ".config/gh",
    ".claude",
    ".claude.json",
    ".codex",
    ".zshrc.local",
    "Library/Keychains",
];

/// Devices a command may write to: discarding output and talking to its own terminal.
const WRITABLE_DEVICES: &str =
    r#"(literal "/dev/null") (literal "/dev/zero") (regex #"^/dev/tty") (regex #"^/dev/fd/")"#;

/// One place a command may write, named as a sandbox parameter.
pub struct Writable {
    name: String,
    path: PathBuf,
    /// A whole folder, or exactly one file.
    folder: bool,
}

impl Writable {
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

/// Where a fix's command may write: the fix's folders and its temporary folder, and what
/// `git commit` on the fix branch needs: each folder's own administrative folder, the repository's
/// objects (not `objects/info` or `objects/pack`, which change how every object is found), and the
/// fix branch's own ref, its lock and its log. No other ref, the config and the hooks stay closed;
/// so does `packed-refs.lock`, which Git 2.54 tries during a commit and then goes on without: a
/// lock left there by a killed command would stop the person's own ref updates.
pub fn writable_places(places: &Places, temp: &Path) -> Vec<Writable> {
    let mut writable: Vec<Writable> = places
        .folders
        .iter()
        .enumerate()
        .map(|(index, folder)| Writable::folder(format!("ROOT_{index}"), folder))
        .collect();
    writable.extend(
        places
            .admin_folders
            .iter()
            .enumerate()
            .map(|(index, admin)| Writable::folder(format!("ADMIN_{index}"), admin)),
    );
    let common = &places.common_folder;
    let branch_ref = common.join("refs/heads").join(&places.branch);
    let mut branch_lock = branch_ref.clone().into_os_string();
    branch_lock.push(".lock");
    writable.extend([
        Writable::folder("TEMP", temp),
        Writable::folder("OBJECTS", &common.join("objects")),
        Writable::file("BRANCH_REF", branch_ref),
        Writable::file("BRANCH_LOCK", PathBuf::from(branch_lock)),
        Writable::file(
            "BRANCH_LOG",
            common.join("logs/refs/heads").join(&places.branch),
        ),
    ]);
    writable
}

/// The profile for `writable` places and `hidden` hidden ones. Later rules win: objects' `info`
/// and `pack` close again inside the open objects folder, and the fix's folders stay readable
/// inside the hidden app data folder. Only contents are hidden, not names: resolving a path inside
/// the worktree reads the metadata of every folder above it.
pub fn profile(writable: &[Writable], hidden: usize) -> String {
    let rules: String = writable.iter().map(Writable::rule).collect();
    let readable: String = writable
        .iter()
        .filter(|place| place.name.starts_with("ROOT_") || place.name == "TEMP")
        .map(Writable::rule)
        .collect();
    let hidden_places: String = (0..hidden)
        .map(|index| format!(r#" (subpath (param "HIDDEN_{index}"))"#))
        .collect();
    let mut text = String::from("(version 1)(allow default)(deny network*)");
    text.push_str(&format!(
        "(deny file-write*)(allow file-write*{rules} {WRITABLE_DEVICES})"
    ));
    text.push_str(
        r#"(deny file-write* (subpath (param "OBJECTS_INFO")) (subpath (param "OBJECTS_PACK")))"#,
    );
    if hidden > 0 {
        text.push_str(&format!("(deny file-read-data{hidden_places})"));
        text.push_str(&format!("(allow file-read-data{readable})"));
    }
    text
}

/// Every place a command must not read, canonical; missing ones are left out.
fn hidden_places(hidden: &Hidden) -> Vec<PathBuf> {
    let mut places: Vec<PathBuf> = hidden
        .home
        .iter()
        .flat_map(|home| CREDENTIAL_PLACES.iter().map(move |place| home.join(place)))
        .collect();
    places.push(hidden.app_data.clone());
    places
        .into_iter()
        .filter_map(|place| std::fs::canonicalize(place).ok())
        .collect()
}

/// A fresh temporary folder for one command inside the fix's own `temp_parent`, removed when the
/// command is released.
pub fn temp_folder(temp_parent: &Path, name: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(temp_parent).map_err(|err| format!("temp-failed:{err}"))?;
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

/// The command as the agent asked, run in the sandbox from `cwd` (inside the fix's folders).
pub fn sandboxed_command(program: Program<'_>, cwd: &Path, scope: &Scope, temp: &Path) -> Command {
    let home = scope.hidden.home.as_deref();
    let hidden = hidden_places(&scope.hidden);
    let places = &scope.places;
    let writable = writable_places(places, temp);
    let objects = places.common_folder.join("objects");
    let mut command = Command::new(SANDBOX_PROGRAM);
    for place in &writable {
        command
            .arg("-D")
            .arg(format!("{}={}", place.name, place.path.display()));
    }
    for (index, place) in hidden.iter().enumerate() {
        command
            .arg("-D")
            .arg(format!("HIDDEN_{index}={}", place.display()));
    }
    command
        .arg("-D")
        .arg(format!("OBJECTS_INFO={}", objects.join("info").display()))
        .arg("-D")
        .arg(format!("OBJECTS_PACK={}", objects.join("pack").display()))
        .arg("-p")
        .arg(profile(&writable, hidden.len()))
        .arg(program.command)
        .args(program.args);
    base_environment(&mut command, home, &scope.path);
    command
        .env("TMPDIR", temp)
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
