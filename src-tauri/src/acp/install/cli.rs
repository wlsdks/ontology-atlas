use std::path::{Path, PathBuf};

use crate::acp::registry::registry_agent;

/// Only CLIs meeting all four conditions of `.claude/rules/surfaces.md`
/// ("Installing an agent tool for the user"): version pinned and installed under the
/// app's own prefix, never global npm or the system PATH.
/// An agent whose registry launch is its own npm package installs that same pinned package,
/// so the session later runs exactly what was installed.
const INSTALLABLE_CLI: &[(&str, &str)] = &[
    ("claude-acp", "@anthropic-ai/claude-code@2.1.237"),
    ("codex-acp", "@openai/codex@0.148.0"),
    ("gemini", "@google/gemini-cli@0.74.1"),
    ("github-copilot-cli", "@github/copilot@1.0.129"),
    ("grok-build", "@xai-official/grok@1.0.118"),
    ("qwen-code", "@qwen-code/qwen-code@0.30.9"),
];

pub(crate) fn installable_package(runtime_id: &str) -> Option<&'static str> {
    INSTALLABLE_CLI
        .iter()
        .find(|(id, _)| *id == runtime_id)
        .map(|(_, pkg)| *pkg)
}

/// `engines.node` of each pinned package a Claude chat runs on, as its published manifest states
/// it. A pinned version's manifest never changes, so only a bump changes a row; a test holds the
/// rows to the pins.
pub(crate) const NODE_ENGINES: &[(&str, &str)] = &[
    ("@anthropic-ai/claude-code@2.1.237", ">=22.0.0"),
    ("@agentclientprotocol/claude-agent-acp@0.119.2", ">=22"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct NodeVersion {
    major: u32,
    minor: u32,
    patch: u32,
}

impl NodeVersion {
    /// The first version in `text`, a missing part read as 0: `v22.4.1`, `>=22`.
    pub(crate) fn find(text: &str) -> Option<Self> {
        let start = text.find(|c: char| c.is_ascii_digit())?;
        let version = text.get(start..)?;
        let end = version
            .find(|c: char| !(c.is_ascii_digit() || c == '.'))
            .unwrap_or(version.len());
        let mut parts = version.get(..end)?.split('.').map(str::parse::<u32>);
        let major = parts.next()?.ok()?;
        let mut rest = || parts.next().and_then(Result::ok).unwrap_or(0);
        Some(Self {
            major,
            minor: rest(),
            patch: rest(),
        })
    }

    /// The lowest one every pinned package runs on.
    pub(crate) fn lowest_needed() -> Option<Self> {
        NODE_ENGINES
            .iter()
            .filter_map(|(_, engines)| Self::find(engines))
            .max()
    }
}

/// The two layouts npm and Node.js use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum System {
    Unix,
    Windows,
}

impl System {
    pub(crate) const HERE: Self = if cfg!(windows) {
        Self::Windows
    } else {
        Self::Unix
    };

    /// Where npm puts the programs of a global package: on Windows the prefix itself.
    pub(crate) fn bin_dir(self, prefix: &Path) -> PathBuf {
        match self {
            Self::Unix => prefix.join("bin"),
            Self::Windows => prefix.to_path_buf(),
        }
    }

    /// Where npm puts the global packages themselves.
    pub(crate) fn modules_dir(self, prefix: &Path) -> PathBuf {
        match self {
            Self::Unix => prefix.join("lib").join("node_modules"),
            Self::Windows => prefix.join("node_modules"),
        }
    }

    /// The files npm writes for one program; the first is the one that starts it.
    fn shims(self, program: &str) -> Vec<String> {
        match self {
            Self::Unix => vec![program.to_string()],
            Self::Windows => [".cmd", ".ps1", ""]
                .map(|ending| format!("{program}{ending}"))
                .to_vec(),
        }
    }

    /// Whether this system can start a file of this name. npm writes a shell script beside each
    /// `.cmd`, and Windows cannot start the script.
    pub(crate) fn starts(self, path: &Path) -> bool {
        self == Self::Unix
            || path.extension().is_some_and(|ending| {
                ["exe", "cmd", "bat", "com"]
                    .iter()
                    .any(|known| ending.eq_ignore_ascii_case(known))
            })
    }
}

/// Nothing is written outside it.
pub(crate) fn managed_cli_prefix(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("managed-node")
}

pub(crate) fn managed_cli_bin_dir(app_data_dir: &Path) -> PathBuf {
    System::HERE.bin_dir(&managed_cli_prefix(app_data_dir))
}

/// The note beside a program while its install runs. One left by a run that never ended says the
/// files beside it are unfinished, so the program does not count as installed.
fn unfinished_note(program: &Path) -> Option<PathBuf> {
    let name = program.file_stem()?.to_str()?;
    Some(program.with_file_name(format!(".{name}.installing")))
}

pub(crate) fn is_unfinished(program: &Path) -> bool {
    unfinished_note(program).is_some_and(|note| note.exists())
}

/// One agent's package in the npm folder the installed agents share. Everything it names is its
/// own: another agent's package or program beside it is never listed.
pub(crate) struct AgentPackage {
    system: System,
    prefix: PathBuf,
    name: &'static str,
    program: &'static str,
}

impl AgentPackage {
    pub(crate) fn of(runtime_id: &str, app_data_dir: &Path) -> Option<Self> {
        let package = installable_package(runtime_id)?;
        Some(Self {
            system: System::HERE,
            prefix: managed_cli_prefix(app_data_dir),
            name: package.rsplit_once('@').map_or(package, |(name, _)| name),
            program: registry_agent(runtime_id)?.cli.as_deref()?,
        })
    }

    /// The file that starts the installed program.
    pub(crate) fn program_path(&self) -> PathBuf {
        let bin = self.system.bin_dir(&self.prefix);
        self.system
            .shims(self.program)
            .first()
            .map_or_else(|| bin.join(self.program), |shim| bin.join(shim))
    }

    /// Makes room for npm: what an unfinished run left would read to npm as already installed.
    pub(crate) fn begin(self) -> std::io::Result<UnfinishedPackage> {
        self.remove();
        let bin = self.system.bin_dir(&self.prefix);
        std::fs::create_dir_all(&bin)?;
        let unfinished = UnfinishedPackage {
            package: self,
            keep: false,
        };
        if let Some(note) = unfinished_note(&unfinished.package.program_path()) {
            std::fs::write(note, b"")?;
        }
        Ok(unfinished)
    }

    fn folder(&self) -> PathBuf {
        self.system.modules_dir(&self.prefix).join(self.name)
    }

    fn shim_paths(&self) -> impl Iterator<Item = PathBuf> {
        let bin = self.system.bin_dir(&self.prefix);
        self.system
            .shims(self.program)
            .into_iter()
            .map(move |shim| bin.join(shim))
    }

    /// Anything of this package is on this computer, what an unfinished run left included.
    pub(crate) fn is_here(&self) -> bool {
        self.shim_paths()
            .chain([self.folder()])
            .chain(self.leftovers())
            .any(|path| path.exists())
    }

    /// What an unfinished run leaves beside the package: its note, and npm's old copies of a
    /// package it was replacing, `.<name>-<random>`.
    pub(crate) fn leftovers(&self) -> Vec<PathBuf> {
        let folder = self.folder();
        let mut left: Vec<PathBuf> = unfinished_note(&self.program_path()).into_iter().collect();
        if let (Some(holder), Some(name)) = (folder.parent(), folder.file_name()) {
            let retired = format!(".{}-", name.to_string_lossy());
            left.extend(
                std::fs::read_dir(holder)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .filter(|entry| entry.file_name().to_string_lossy().starts_with(&retired))
                    .map(|entry| entry.path()),
            );
        }
        left
    }

    /// Removes this package, its programs, and each shared folder that is empty without them.
    fn remove(&self) {
        let folder = self.folder();
        let bin = self.system.bin_dir(&self.prefix);
        let _ = std::fs::remove_dir_all(&folder);
        for path in self.leftovers() {
            let _ = std::fs::remove_dir_all(&path).or_else(|_| std::fs::remove_file(&path));
        }
        for shim in self.shim_paths() {
            let _ = std::fs::remove_file(shim);
        }
        let inside = |dir: &Path| dir.starts_with(&self.prefix);
        for emptied in [folder.parent(), Some(bin.as_path())].into_iter().flatten() {
            // `remove_dir` refuses a folder that holds anything.
            for dir in emptied.ancestors().take_while(|dir| inside(dir)) {
                if std::fs::remove_dir(dir).is_err() && dir.exists() {
                    break;
                }
            }
        }
    }
}

/// A package npm is writing. Dropped before [`Self::keep`], it takes away what the run added.
pub(crate) struct UnfinishedPackage {
    package: AgentPackage,
    keep: bool,
}

impl UnfinishedPackage {
    pub(crate) fn program_path(&self) -> PathBuf {
        self.package.program_path()
    }

    /// npm finished and the program starts: from here it counts as installed, also if Atlas ends
    /// before the rest of the run does.
    pub(crate) fn finished(&self) -> std::io::Result<()> {
        match unfinished_note(&self.program_path()) {
            Some(note) => std::fs::remove_file(note),
            None => Ok(()),
        }
    }

    pub(crate) fn keep(mut self) {
        self.keep = true;
    }
}

impl Drop for UnfinishedPackage {
    fn drop(&mut self) {
        if !self.keep {
            self.package.remove();
        }
    }
}

/// npm's arguments for a pinned install under the app's prefix; the setup plan and the
/// connection check's install both run exactly these.
pub(crate) fn managed_install_args(package: &str, app_data_dir: &Path) -> Vec<String> {
    vec![
        "install".to_string(),
        "--prefix".to_string(),
        managed_cli_prefix(app_data_dir)
            .to_string_lossy()
            .into_owned(),
        "--global".to_string(),
        package.to_string(),
    ]
}

/// The literal command the screen shows before the press.
pub(crate) fn managed_install_command(runtime_id: &str, app_data_dir: &Path) -> Option<String> {
    let package = installable_package(runtime_id)?;
    Some(format!(
        "npm {}",
        managed_install_args(package, app_data_dir).join(" ")
    ))
}

#[cfg(test)]
mod tests;
