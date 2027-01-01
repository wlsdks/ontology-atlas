//! The settings that Git takes the name and email of a commit from, and which of them wins.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use hardened_git::GitOutput;
use serde::Serialize;

use git_calls::classify::refused_by_git;
use git_calls::runner::{LocalRun, run_local_with_variables};

/// The settings read, as `git config --get-regexp` matches them: section and last part in lower
/// case. An address of `origin` may hold a token, and so may a rule that rewrites one: both are told to
/// nobody as they stand.
const READ: &str = r"^((user|author|committer)\.(name|email)|user\.signingkey|commit\.gpgsign|gpg\.format|gpg\.ssh\.defaultkeycommand|core\.(worktree|sshcommand)|credential\.(.*\.)?username|remote\.origin\.(url|pushurl)|url\..*\.(insteadof|pushinsteadof))$";

/// `git config` ends with this when nothing matches.
const NO_MATCH: i32 = 1;

/// The variables that decide who a commit is by, how `ssh` is started, or where the person's own settings
/// are.
const VARIABLES: [&str; 10] = [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_NOSYSTEM",
    "GIT_CONFIG_COUNT",
    "GIT_SSH_COMMAND",
    "GIT_SSH",
    "HOME",
];

/// Far above what anybody sets, for a received repository can have settings of any length.
const MOST_PRINTED: usize = 16 * 1024 * 1024;

/// Those variables as every Git run here gets them: Atlas's own, or the ones a test names.
pub(crate) struct Surroundings(Vec<(&'static str, OsString)>);

impl Surroundings {
    pub(crate) fn of_this_process() -> Self {
        Self::from(|name| std::env::var_os(name))
    }

    pub(crate) fn from(value: impl Fn(&str) -> Option<OsString>) -> Self {
        let given = VARIABLES
            .iter()
            .filter_map(|name| Some((*name, value(name)?)));
        Self(given.collect())
    }

    #[cfg(test)]
    pub(crate) fn with(mut self, name: &'static str, value: impl Into<OsString>) -> Self {
        self.0.push((name, value.into()));
        self
    }

    pub(crate) fn get(&self, name: &str) -> Option<&OsString> {
        self.0
            .iter()
            .find_map(|(given, value)| (*given == name).then_some(value))
    }

    pub(crate) fn git(
        &self,
        repo_root: &Path,
        kind: LocalRun<'_>,
        args: &[&str],
    ) -> Result<GitOutput, String> {
        let given = |(name, value): &(_, OsString)| (*name, Some(value.clone()));
        let removed = VARIABLES.iter().map(|name| (*name, None));
        let variables: Vec<_> = removed.chain(self.0.iter().map(given)).collect();
        run_local_with_variables(repo_root, kind, args, &variables, MOST_PRINTED)
    }

    /// The entries that `git config` prints for `options`, in the order Git reads them.
    pub(crate) fn config(
        &self,
        repo_root: &Path,
        options: &[&str],
    ) -> Result<Vec<Vec<u8>>, String> {
        let asked = [&["config"], options, &["-z", "--get-regexp", READ]].concat();
        let output = self.git(repo_root, LocalRun::Read, &asked)?;
        match output.code {
            Some(0) => Ok(fields_of(&output.stdout)),
            Some(NO_MATCH) => Ok(Vec::new()),
            _ => Err(refused_by_git(&output.stderr_text())),
        }
    }
}

fn fields_of(printed: &[u8]) -> Vec<Vec<u8>> {
    let printed = printed.strip_suffix(b"\0").unwrap_or(printed);
    printed
        .split(|byte| *byte == 0)
        .map(<[u8]>::to_vec)
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Field {
    Name,
    Email,
}

impl Field {
    /// The setting that Atlas writes.
    pub(crate) fn key(self) -> &'static str {
        match self {
            Self::Name => "user.name",
            Self::Email => "user.email",
        }
    }
}

/// `key` as `git config` prints it: only what stands between the first and the last dot keeps its case.
pub(crate) fn as_printed(key: &str) -> String {
    let (Some(first), Some(last)) = (key.find('.'), key.rfind('.')) else {
        return key.to_ascii_lowercase();
    };
    let (section, rest) = key.split_at(first);
    let (subsection, name) = rest.split_at(last - first);
    [
        &section.to_ascii_lowercase(),
        subsection,
        &name.to_ascii_lowercase(),
    ]
    .concat()
}

/// Where a value stands, the weakest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Source {
    /// The person's own settings, or the computer's.
    Person,
    /// This repository's settings, a file they include among them.
    Repository,
    /// The settings of this one worktree.
    Worktree,
    /// A variable that Atlas was started with.
    Environment,
}

/// One line of the settings.
#[derive(Debug, Clone)]
pub(crate) struct Entry {
    pub(crate) source: Source,
    /// The file that holds it, or the variables it came in.
    pub(crate) place: PathBuf,
    pub(crate) key: String,
    /// `None` for a key written without a value, which Git refuses where it needs a text.
    pub(crate) value: Option<Vec<u8>>,
}

impl Entry {
    /// `origin` as `--show-origin` prints it, and `line` the key, and after a line feed the value.
    pub(crate) fn new(repo_root: &Path, source: Source, origin: &[u8], line: &[u8]) -> Self {
        let origin = String::from_utf8_lossy(origin);
        // Relative to where Git ran, and with `/` on Windows too.
        let place = origin.strip_prefix("file:").map_or_else(
            || PathBuf::from("GIT_CONFIG_COUNT"),
            |file| {
                let file = dunce::simplified(repo_root).join(file);
                file.components().collect()
            },
        );
        let mut parts = line.splitn(2, |byte| *byte == b'\n');
        let key = String::from_utf8_lossy(parts.next().unwrap_or_default()).into_owned();
        Self {
            source,
            place,
            key,
            value: parts.next().map(<[u8]>::to_vec),
        }
    }

    pub(crate) fn text(&self) -> Option<&str> {
        let text = std::str::from_utf8(self.value.as_deref()?).ok()?;
        Some(text).filter(|text| !text.trim().is_empty())
    }

    pub(crate) fn is_in(&self, file: &Path) -> bool {
        confined_files::real_path(&self.place).is_ok_and(|place| place == file)
    }
}

/// The value that wins for one field, and where it stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Found {
    /// `None` when what wins there is empty.
    pub(crate) value: Option<String>,
    pub(crate) source: Source,
    pub(crate) place: String,
    /// A setting of the author or the committer alone, which wins over the one of both.
    is_of_one_role: bool,
}

/// Every setting of [`READ`] that holds here, in the order Git reads them: the last wins.
pub(crate) struct Settings<'a> {
    surroundings: &'a Surroundings,
    entries: Vec<Entry>,
}

impl<'a> Settings<'a> {
    pub(crate) fn read(repo_root: &Path, surroundings: &'a Surroundings) -> Result<Self, String> {
        let options = ["--show-scope", "--show-origin", "--includes"];
        let fields = surroundings.config(repo_root, &options)?;
        let entries = fields
            .as_chunks()
            .0
            .iter()
            .map(|[scope, origin, line]| {
                let source = match scope.as_slice() {
                    b"local" => Source::Repository,
                    b"worktree" => Source::Worktree,
                    b"command" => Source::Environment,
                    _ => Source::Person,
                };
                Entry::new(repo_root, source, origin, line)
            })
            .collect();
        Ok(Self {
            surroundings,
            entries,
        })
    }

    /// The same with `local` for what the repository's own settings say.
    pub(crate) fn with_local(&self, local: Vec<Entry>) -> Self {
        let of = |is_kept: fn(Source) -> bool| {
            let kept = self
                .entries
                .iter()
                .filter(move |entry| is_kept(entry.source));
            kept.cloned()
        };
        let entries = of(|source| source < Source::Repository)
            .chain(local)
            .chain(of(|source| source > Source::Repository));
        Self {
            surroundings: self.surroundings,
            entries: entries.collect(),
        }
    }

    /// A variable that every Git run here gets.
    pub(crate) fn variable(&self, name: &str) -> Option<&OsString> {
        self.surroundings.get(name)
    }

    pub(crate) fn last(&self, key: &str) -> Option<&Entry> {
        let key = as_printed(key);
        self.entries.iter().rev().find(|entry| entry.key == key)
    }

    /// The same order, of one setting.
    pub(crate) fn all(&self, key: &str) -> impl Iterator<Item = &Entry> {
        let key = as_printed(key);
        self.entries.iter().filter(move |entry| entry.key == key)
    }

    /// In the order Git reads them.
    pub(crate) fn of_this_repository(&self) -> impl Iterator<Item = &Entry> {
        let own = [Source::Repository, Source::Worktree];
        let entries = self.entries.iter();
        entries.filter(move |entry| own.contains(&entry.source))
    }

    /// Every setting of a section, wherever it stands.
    pub(crate) fn of_section(&self, section: &str) -> impl Iterator<Item = &Entry> {
        let is_of = move |entry: &&Entry| {
            entry
                .key
                .split_once('.')
                .is_some_and(|(of, _)| of == section)
        };
        self.entries.iter().filter(is_of)
    }

    /// Who the person is where no repository says otherwise, and the file that says it.
    pub(crate) fn of_the_person(&self, field: Field) -> Option<(&str, &Path)> {
        let persons = self.entries.iter().rev();
        let mut persons = persons.filter(|entry| entry.source == Source::Person);
        let entry = persons.find(|entry| entry.key == field.key())?;
        Some((entry.text()?, &entry.place))
    }

    pub(crate) fn author(&self, field: Field) -> Option<Found> {
        self.person(field, ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL"], "author")
    }

    pub(crate) fn committer(&self, field: Field) -> Option<Found> {
        let variables = ["GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];
        self.person(field, variables, "committer")
    }

    /// As `git` chooses (`ident.c`): the variable, also an empty one, then the setting of this role
    /// unless it is empty, then the one of both. The variable `EMAIL` is left out: Atlas commits with
    /// `user.useConfigOnly`, where Git does not read it.
    fn person(&self, field: Field, [name, email]: [&'static str; 2], role: &str) -> Option<Found> {
        let (variable, own) = match field {
            Field::Name => (name, format!("{role}.name")),
            Field::Email => (email, format!("{role}.email")),
        };
        if let Some(value) = self.surroundings.get(variable) {
            let value = value.to_string_lossy();
            return Some(Found {
                value: Some(value.into_owned()).filter(|value| !value.trim().is_empty()),
                source: Source::Environment,
                place: variable.to_string(),
                is_of_one_role: true,
            });
        }
        let of_role = self.last(&own).filter(|entry| entry.text().is_some());
        let entry = of_role.or_else(|| self.last(field.key()))?;
        Some(Found {
            value: entry.text().map(str::to_string),
            source: entry.source,
            place: entry.place.to_string_lossy().into_owned(),
            is_of_one_role: entry.key != field.key(),
        })
    }

    /// The first value that wins over any that Atlas could write to the repository's settings. A
    /// file they include is not looked for: whether it wins depends on the line it is included at.
    pub(crate) fn stronger_than_own(&self) -> Option<Found> {
        let fields = [Field::Name, Field::Email].into_iter();
        fields
            .flat_map(|field| [self.author(field), self.committer(field)])
            .flatten()
            .find(|found| found.source > Source::Repository || found.is_of_one_role)
    }

    /// Whether this repository, or this worktree, says who its commits are by.
    pub(crate) fn are_of_this_repository(&self) -> bool {
        self.entries.iter().any(|entry| {
            [Source::Repository, Source::Worktree].contains(&entry.source)
                && (entry.key.ends_with(".name") || entry.key.ends_with(".email"))
        })
    }

    /// Whether `config` holds the name or the email more than once.
    pub(crate) fn are_set_twice_in(&self, config: &Path) -> bool {
        [Field::Name, Field::Email].iter().any(|field| {
            let same = self.entries.iter().filter(|entry| entry.key == field.key());
            same.filter(|entry| entry.source == Source::Repository && entry.is_in(config))
                .count()
                > 1
        })
    }

    /// Whether commits are signed and the key is not named where `email` is. Without a setting that
    /// names one, OpenPGP looks for the key of the email itself.
    pub(crate) fn signs_with_a_key_from_elsewhere(&self, email: &Found) -> bool {
        if !self.last("commit.gpgsign").is_some_and(is_true) {
            return false;
        }
        let named = self.last("user.signingkey");
        let is_ssh = self
            .last("gpg.format")
            .is_some_and(|format| format.text() == Some("ssh"));
        let asked = self.last("gpg.ssh.defaultkeycommand").filter(|_| is_ssh);
        named
            .filter(|key| key.text().is_some())
            .or(asked)
            .is_some_and(|key| {
                key.source != email.source || key.place.to_string_lossy() != email.place
            })
    }
}

/// As Git reads a yes or no: a key without a value is a yes.
fn is_true(entry: &Entry) -> bool {
    let Some(value) = &entry.value else {
        return true;
    };
    let value = String::from_utf8_lossy(value).to_ascii_lowercase();
    ["true", "yes", "on"].contains(&value.as_str())
        || value.parse::<i64>().is_ok_and(|number| number != 0)
}
