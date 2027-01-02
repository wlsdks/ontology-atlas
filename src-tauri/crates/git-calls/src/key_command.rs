//! The one form in which a repository may name a key to sign in with.

use std::path::{Path, PathBuf};

/// A key's place as `ssh` opens it. `ssh` rewrites `%` and `$`, and a quote would end the word, so a
/// place with one would lead to another key than the person was shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyPath(String);

const BEFORE: &str = "ssh -i '";
/// No default key and no connection that is open already stands in for the chosen one.
const AFTER: &str = "' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none";

impl KeyPath {
    /// `None` for a place that `ssh` could read as another one.
    pub fn of(path: &Path) -> Option<Self> {
        let text = path.to_str()?;
        let text = if cfg!(windows) {
            text.replace('\\', "/")
        } else {
            text.to_string()
        };
        let is_plain = !text.contains(['%', '$', '\'', '\\']) && !text.contains(char::is_control);
        (path.is_absolute() && is_plain).then_some(Self(text))
    }

    /// The key that `command` names, where it is the fixed form to the letter.
    pub fn of_command(command: &str) -> Option<Self> {
        let path = command.strip_prefix(BEFORE)?.strip_suffix(AFTER)?;
        let key = Self::of(Path::new(path))?;
        (key.command() == command).then_some(key)
    }

    /// What `core.sshCommand` is set to.
    pub fn command(&self) -> String {
        format!("{BEFORE}{}{AFTER}", self.0)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn as_path(&self) -> PathBuf {
        PathBuf::from(&self.0)
    }

    /// The file is not opened.
    pub fn file(&self) -> KeyFile {
        let file = std::fs::metadata(self.as_path());
        match file {
            Ok(file) if file.is_file() => {
                if is_open_to_others(&file) {
                    KeyFile::OpenToOthers
                } else {
                    KeyFile::Usable
                }
            }
            _ => KeyFile::Gone,
        }
    }
}

/// Whether `ssh` would take the key. Where it would not, it signs in with another one and says nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyFile {
    Usable,
    Gone,
    /// Other users of this computer have a right to the file.
    OpenToOthers,
}

/// As OpenSSH's `sshkey_perm_ok` decides: a file of somebody else's is not held to it.
#[cfg(unix)]
fn is_open_to_others(file: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    file.mode() & 0o077 != 0 && file.uid() == rustix::process::getuid().as_raw()
}

#[cfg(not(unix))]
fn is_open_to_others(_: &std::fs::Metadata) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    const KEY: &str = "/home/kim/a key";
    #[cfg(windows)]
    const KEY: &str = "C:/Users/kim/a key";

    #[test]
    fn the_fixed_form_is_known_again_to_the_letter() {
        let command = KeyPath::of(Path::new(KEY)).unwrap().command();
        assert_eq!(
            command,
            format!(
                "ssh -i '{KEY}' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none"
            )
        );
        assert_eq!(KeyPath::of_command(&command).unwrap().as_str(), KEY);
        for changed in [
            format!("{command} -v"),
            format!("{command};touch planted"),
            format!("{command}\n"),
            format!(" {command}"),
            command.replace("ssh -i", "ssh -v -i"),
            command.replace("IdentitiesOnly=yes", "IdentitiesOnly=no"),
            command.replace("a key", "$(touch planted)"),
            command.replace("a key", "%h"),
            command.replace("a key", "a\nkey"),
            command.replace("a key", "a' -o 'ProxyCommand=touch planted"),
            command.replace(KEY, "key"),
        ] {
            assert_eq!(KeyPath::of_command(&changed), None, "{changed:?}");
        }
    }

    #[test]
    fn a_place_that_ssh_would_rewrite_is_no_key() {
        for name in ["%h", "$HOME", "o'key", "a\nb", "a\u{7f}"] {
            let path = Path::new(KEY).with_file_name(name);
            assert_eq!(KeyPath::of(&path), None, "{name:?}");
        }
        assert_eq!(KeyPath::of(Path::new("keys/one")), None);
    }
}
