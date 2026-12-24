//! What the file a program runs from says of it.

use std::path::Path;

use crate::listing::ProcessFacts;

/// A program as its file names it. Never the file's path, and no `Debug`.
#[derive(Clone, PartialEq, Eq)]
pub struct Program {
    pub name: String,
    /// Part of the system itself.
    pub is_the_systems_own: bool,
    /// An application brought it along.
    pub is_an_apps_own: bool,
}

/// A program that runs the script it is given.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Runtime {
    Node,
    Python,
}

impl Runtime {
    /// By the kernel's name of the program.
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "node" => Some(Self::Node),
            "python3" | "Python" => Some(Self::Python),
            _ => None,
        }
    }
}

impl Program {
    /// The program `process` runs from `file`; by the kernel's name of it when the system refused the
    /// file.
    pub(super) fn of(process: &ProcessFacts, file: Option<&Path>) -> Self {
        Self {
            name: file
                .and_then(name_of)
                .unwrap_or_else(|| process.name.clone()),
            is_the_systems_own: file.is_some_and(is_the_systems_own),
            is_an_apps_own: file.is_some_and(is_an_apps_own),
        }
    }
}

/// The name of the outermost application `file` lies in, else of the file itself.
fn name_of(file: &Path) -> Option<String> {
    file.components()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .or_else(|| file.file_name()?.to_str())
        .map(str::to_string)
}

/// Python for macOS is itself packed as an app.
fn is_an_apps_own(file: &Path) -> bool {
    file.components()
        .rev()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .is_some_and(|innermost| innermost != "Python")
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
