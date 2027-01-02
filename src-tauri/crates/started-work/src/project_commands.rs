//! The commands a project names in its `package.json`, for a person to press. The file is read and nothing
//! of it runs: what a press types is a program of the list below and a name that is only letters, digits
//! and a few signs, so no script text reaches the shell.

use confined_files::ProbeFolder;
use icu_properties::CodePointMapData;
use icu_properties::props::GeneralCategory;
use masked_words::without_secrets;
use secret_text::MASK;
use serde::Deserialize;
use serde_json::{Map, Value};

const FILE: &str = "package.json";
const LARGEST_FILE: u64 = 1024 * 1024;
const MOST: usize = 3;
const LONGEST_NAME: usize = 64;
const LONGEST_TEXT: usize = 2000;

/// The scripts a person starts most, in that order. No package manager has a command of its own under one
/// of these names that would run in the script's place, but for those `ScriptRunner::line` knows.
const USUAL: [&str; 6] = ["dev", "start", "serve", "test", "build", "lint"];
/// The scripts that check a project, in the order a person reads them. No package manager has a command of its
/// own under one of these names either.
const CHECKS: [&str; 4] = ["test", "typecheck", "type-check", "lint"];
const MOST_CHECKS: usize = 2;
/// Of the `test` that `npm init` writes, which only fails.
const NO_TEST: &str = "no test specified";
/// Run by the package manager itself, around other commands.
const BY_ITSELF: [&str; 4] = ["prepare", "prepack", "postpack", "prepublish"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectCommand {
    /// What a press types.
    pub line: String,
    /// The script's own text, without what looks like a secret and with each hidden character spelled out. It is
    /// only shown.
    pub text: String,
}

#[derive(Deserialize)]
struct Package {
    #[serde(default)]
    scripts: Map<String, Value>,
    #[serde(default, rename = "packageManager")]
    manager: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ScriptRunner {
    Pnpm,
    Yarn,
    Bun,
    Npm,
}

impl ScriptRunner {
    const ALL: [(Self, &str, &[&str]); 4] = [
        (Self::Pnpm, "pnpm", &["pnpm-lock.yaml"]),
        (Self::Yarn, "yarn", &["yarn.lock"]),
        (Self::Bun, "bun", &["bun.lock", "bun.lockb"]),
        (Self::Npm, "npm", &["package-lock.json"]),
    ];

    /// The one the file names, else the one whose lock file stands beside it.
    fn of(named: &Value, folder: &ProbeFolder) -> Self {
        let named = named.as_str().and_then(|named| named.split('@').next());
        let mut all = Self::ALL.iter();
        let by_name = all.find(|(_, name, _)| Some(*name) == named);
        let has_lock = |locks: &&[&str]| locks.iter().any(|lock| folder.has_file(lock));
        let found = by_name.or_else(|| Self::ALL.iter().find(|(_, _, locks)| has_lock(locks)));
        found.map_or(Self::Npm, |(manager, _, _)| *manager)
    }

    /// `run` stands between wherever the short form would mean another command.
    fn line(self, script: &str) -> String {
        let is_usual = USUAL.contains(&script) || CHECKS.contains(&script);
        match self {
            Self::Pnpm if is_usual || script.contains(':') => format!("pnpm {script}"),
            Self::Yarn if is_usual || script.contains(':') => format!("yarn {script}"),
            Self::Npm if ["start", "test"].contains(&script) => format!("npm {script}"),
            Self::Pnpm => format!("pnpm run {script}"),
            Self::Yarn => format!("yarn run {script}"),
            Self::Bun => format!("bun run {script}"),
            Self::Npm => format!("npm run {script}"),
        }
    }
}

/// At most three, those a person starts most first. None where the folder has no such file, or one that
/// cannot be read as it is meant.
pub(crate) fn commands_of(folder: &ProbeFolder) -> Vec<ProjectCommand> {
    let Some(package) = package_of(folder) else {
        return Vec::new();
    };
    let manager = ScriptRunner::of(&package.manager, folder);
    let mut scripts: Vec<(&str, &str)> = package
        .scripts
        .iter()
        .filter_map(|(name, text)| Some((name.as_str(), text.as_str()?)))
        .filter(|(name, _)| is_plain_name(name) && !runs_by_itself(name, &package.scripts))
        .collect();
    scripts.sort_by_key(|(name, _)| (rank_of(name), *name));
    let scripts = scripts.into_iter().take(MOST);
    scripts
        .map(|(name, text)| ProjectCommand {
            line: manager.line(name),
            text: shown(text),
        })
        .collect()
}

/// Two at most, in the order of [`CHECKS`].
pub(crate) fn checks_of(folder: &ProbeFolder) -> Vec<ProjectCommand> {
    let Some(package) = package_of(folder) else {
        return Vec::new();
    };
    let manager = ScriptRunner::of(&package.manager, folder);
    let scripts = CHECKS.iter().filter_map(|name| {
        let text = package.scripts.get(*name)?.as_str()?;
        (!text.contains(NO_TEST)).then(|| ProjectCommand {
            line: manager.line(name),
            text: shown(text),
        })
    });
    scripts.take(MOST_CHECKS).collect()
}

fn package_of(folder: &ProbeFolder) -> Option<Package> {
    if !folder.has_file(FILE) || folder.is_only_in_the_cloud(FILE) {
        return None;
    }
    let text = folder.read_prefix(FILE, LARGEST_FILE + 1).ok()?;
    if u64::try_from(text.len()).ok()? > LARGEST_FILE {
        return None;
    }
    serde_json::from_slice(&text).ok()
}

/// It begins with a letter or a digit, so it is no option, and holds nothing a shell reads as its own.
fn is_plain_name(name: &str) -> bool {
    name.len() <= LONGEST_NAME
        && name.starts_with(|first: char| first.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|one| one.is_ascii_alphanumeric() || b":._-".contains(&one))
}

fn runs_by_itself(name: &str, scripts: &Map<String, Value>) -> bool {
    let around = ["pre", "post"].iter().any(|when| {
        name.strip_prefix(when).is_some_and(|other| {
            scripts.contains_key(other) || ["install", "publish", "version"].contains(&other)
        })
    });
    around || BY_ITSELF.contains(&name)
}

/// `desktop:dev` stands right behind `dev`.
fn rank_of(name: &str) -> usize {
    let last = name.rsplit(':').next().unwrap_or(name);
    let place = USUAL.iter().position(|usual| *usual == last);
    match place {
        Some(place) if last == name => place * 2,
        // A project may have dozens of `test:…`; only another way to start it is worth a line.
        Some(0) => 1,
        _ => USUAL.len() * 2,
    }
}

/// By the rule of the consent card (`mcp-server/src/consent/shown_text.rs`): a character that breaks or hides a
/// line is spelled out as `\u{<hex>}`, so no script reads as less than it runs.
fn shown(text: &str) -> String {
    let category = CodePointMapData::<GeneralCategory>::new();
    let is_hidden = |one: char| {
        use GeneralCategory::{Control, Format, LineSeparator, ParagraphSeparator};
        let of = category.get(one);
        [Control, Format, LineSeparator, ParagraphSeparator].contains(&of)
    };
    let masked = without_secrets(text);
    let whole: String = if !text.contains(is_hidden) {
        masked
    } else if masked.contains(MASK) {
        // Spelled out, a character in the middle of a secret would keep its halves from being known as one.
        MASK.into()
    } else {
        let spelled = text.chars().map(|one| {
            if is_hidden(one) {
                format!("\\u{{{:x}}}", u32::from(one))
            } else {
                one.into()
            }
        });
        spelled.collect()
    };
    let mut letters = whole.chars();
    let mut kept: String = letters.by_ref().take(LONGEST_TEXT).collect();
    if letters.next().is_some() {
        kept.push('…');
    }
    kept
}

#[cfg(test)]
#[path = "project_commands_tests.rs"]
mod tests;
