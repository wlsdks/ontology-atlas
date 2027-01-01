//! What the file a program runs from says of it.

use std::cell::LazyCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::listing::ProcessFacts;

/// A program as its file names it. Never the file's path, and no `Debug`.
#[derive(Clone, PartialEq, Eq)]
pub struct Program {
    pub name: String,
    /// The identifier of the outermost application the file lies in.
    pub app: Option<String>,
    /// Part of the system itself.
    pub is_the_systems_own: bool,
    /// An application brought it along.
    pub is_an_apps_own: bool,
    /// Neither of the two, by a file the system told.
    pub is_a_persons_own: bool,
}

/// A program that runs the script it is given.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Runtime {
    Node,
    Python,
}

impl Runtime {
    /// By the kernel's name of the program. Python's file often carries its version, `python3.15`.
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "node" => Some(Self::Node),
            _ if is_python(name) => Some(Self::Python),
            _ => None,
        }
    }
}

/// `python` or `Python`, and its version alone after it: `python-config` is another program.
fn is_python(name: &str) -> bool {
    name.strip_prefix("python")
        .or_else(|| name.strip_prefix("Python"))
        .is_some_and(|version| version.bytes().all(|b| b.is_ascii_digit() || b == b'.'))
}

impl Program {
    /// The program `process` runs from `file`, one of `apps`; by the kernel's name of it when the system
    /// refused the file.
    pub(super) fn of(
        process: &ProcessFacts,
        file: Option<&Path>,
        is_new: bool,
        apps: &mut Apps<'_>,
    ) -> Self {
        Self {
            app: file
                .and_then(outermost_app)
                .and_then(|app| apps.identifier(app, is_new)),
            name: file
                .and_then(name_of)
                .unwrap_or_else(|| process.name.clone()),
            is_the_systems_own: file.is_some_and(is_the_systems_own),
            is_an_apps_own: file.is_some_and(is_an_apps_own),
            is_a_persons_own: file.is_some_and(Self::is_a_persons_own),
        }
    }

    /// Whether a program run from `file` is neither a part of the system nor one an application brought.
    pub fn is_a_persons_own(file: &Path) -> bool {
        !is_the_systems_own(file) && !is_an_apps_own(file)
    }
}

/// The name of the outermost application `file` lies in, else of the file itself.
fn name_of(file: &Path) -> Option<String> {
    file.components()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .or_else(|| file.file_name()?.to_str())
        .map(str::to_string)
}

/// The folder of the outermost application `file` lies in.
fn outermost_app(file: &Path) -> Option<&Path> {
    let mut above: Vec<&Path> = file.ancestors().collect();
    above.reverse();
    above.into_iter().find(|folder| {
        let name = folder.file_name().and_then(|name| name.to_str());
        name.and_then(|name| name.strip_suffix(".app"))
            .is_some_and(|app| app != PYTHON)
    })
}

/// The identifiers of the applications that programs of one reading lie in, by their folder. An app is
/// asked once while a program of it runs, and one macOS did not hold yet a few times more. No `Debug`: it
/// holds paths.
#[derive(Default)]
pub(super) struct AppIdentifiers(HashMap<PathBuf, Identified>);

#[derive(Clone)]
struct Identified {
    identifier: Option<String>,
    asked: u8,
}

/// A program is there a moment before macOS holds its app.
const ASKED_AT_MOST: u8 = 3;

impl AppIdentifiers {
    /// Where the app of `identifier` lies; of several copies the first by its path.
    pub(super) fn folder(&self, identifier: &str) -> Option<&Path> {
        let of_it = self
            .0
            .iter()
            .filter(|(_, one)| one.identifier.as_deref() == Some(identifier));
        of_it.map(|(folder, _)| folder.as_path()).min()
    }
}

pub(super) struct Apps<'a> {
    pub(super) read: AppIdentifiers,
    pub(super) earlier: Option<&'a AppIdentifiers>,
    /// Every app that runs, asked of macOS once a reading and only for one not known yet.
    pub(super) running:
        LazyCell<HashMap<PathBuf, String>, &'a dyn Fn() -> HashMap<PathBuf, String>>,
}

impl Apps<'_> {
    /// `is_new`: the reading before did not have the program, which may be the app itself, started after
    /// one of its helpers.
    fn identifier(&mut self, app: &Path, is_new: bool) -> Option<String> {
        let of_now = self.read.0.get(app);
        if let Some(known) = of_now
            && (known.identifier.is_some() || !is_new)
        {
            return known.identifier.clone();
        }
        let held = of_now.or_else(|| self.earlier.and_then(|earlier| earlier.0.get(app)));
        let one = match held {
            Some(held) if held.identifier.is_some() || (!is_new && held.asked >= ASKED_AT_MOST) => {
                held.clone()
            }
            _ => Identified {
                identifier: self.running.get(app).cloned(),
                asked: match of_now {
                    Some(known) => known.asked,
                    None => held.map_or(0, |held| held.asked).saturating_add(1),
                },
            },
        };
        let identifier = one.identifier.clone();
        self.read.0.insert(app.into(), one);
        identifier
    }
}

/// Python for macOS is itself packed as an app.
const PYTHON: &str = "Python";

fn is_an_apps_own(file: &Path) -> bool {
    file.components()
        .rev()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .is_some_and(|innermost| innermost != PYTHON)
}

/// The person's own disk also has a path under `/System`.
fn is_the_systems_own(file: &Path) -> bool {
    (file.starts_with("/System") && !file.starts_with("/System/Volumes/Data"))
        || file.starts_with("/usr/libexec")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_is_told_with_its_version_in_its_name_and_nothing_else_is() {
        for (name, runtime) in [
            ("python3.15", Some(Runtime::Python)),
            ("python3", Some(Runtime::Python)),
            ("Python", Some(Runtime::Python)),
            ("python", Some(Runtime::Python)),
            ("node", Some(Runtime::Node)),
            ("python-config", None),
            ("python3.15-intel64", None),
            ("pythonista", None),
        ] {
            assert_eq!(Runtime::named(name), runtime, "{name}");
        }
    }

    #[test]
    fn a_program_is_named_by_its_outermost_application_or_its_file() {
        for (path, name) in [
            (
                "/Applications/Sample Browser.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper",
                "Sample Browser",
            ),
            ("/opt/homebrew/bin/postgres", "postgres"),
            ("/Users/me/tools.apparatus/run", "run"),
        ] {
            assert_eq!(name_of(Path::new(path)).as_deref(), Some(name));
        }
        assert_eq!(name_of(Path::new("/")), None);
    }

    #[test]
    fn a_program_belongs_to_the_outermost_app_and_python_is_none() {
        for (path, app) in [
            (
                "/Applications/Sample Browser.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper",
                Some("/Applications/Sample Browser.app"),
            ),
            ("/opt/homebrew/bin/node", None),
            (
                "/Library/Frameworks/Python.framework/Resources/Python.app/Contents/MacOS/Python",
                None,
            ),
        ] {
            assert_eq!(outermost_app(Path::new(path)), app.map(Path::new), "{path}");
        }
    }

    #[test]
    fn the_systems_own_is_what_lies_in_its_own_folders() {
        for (path, own) in [
            (
                "/System/Library/CoreServices/Sample.app/Contents/MacOS/Sample",
                true,
            ),
            ("/usr/libexec/sampled", true),
            ("/System/Volumes/Data/Users/me/bin/server", false),
            ("/usr/libexecutable/server", false),
            ("/usr/local/bin/node", false),
            ("/Applications/Sample.app/Contents/MacOS/Sample", false),
        ] {
            assert_eq!(is_the_systems_own(Path::new(path)), own, "{path}");
        }
    }

    #[test]
    fn an_app_brought_what_lies_in_it_and_python_is_no_app() {
        let python = "Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python";
        for (path, own) in [
            (
                "/Applications/Sample Chat.app/Contents/Resources/bin/node".to_string(),
                true,
            ),
            ("/opt/homebrew/bin/node".to_string(), false),
            (format!("/Library/Frameworks/{python}"), false),
        ] {
            assert_eq!(is_an_apps_own(Path::new(&path)), own, "{path}");
        }
    }
}
