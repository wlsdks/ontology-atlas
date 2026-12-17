//! The keys of a config that name a program, or a file `git` reads whole, as one table: what
//! `git config` is asked for, and what a config's text must hold for the question to be worth
//! asking, both come from it.

/// Whether a key has a name between its section and its last part.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Name {
    /// `core.sshCommand`
    Never,
    /// `filter.<name>.clean`
    Always,
    /// `credential.helper` and `credential.<url>.helper`
    Sometimes,
}

struct ProgramKeys {
    section: &'static str,
    name: Name,
    /// The last parts, any one when there are none. Section and last part are in lower case, as
    /// `git config` prints them.
    last: &'static [&'static str],
}

const fn keys(section: &'static str, name: Name, last: &'static [&'static str]) -> ProgramKeys {
    ProgramKeys {
        section,
        name,
        last,
    }
}

/// The keys that name a program for a verb this crate's callers run, those that name a file it reads
/// whole (`crate::text_files`), and those that say where else to look. `crate::named_programs` says what each comes to.
///
/// `git` starts a remote or credential helper as `git remote-<helper>`, and an alias answers for a
/// helper that is not installed, so an alias by such a name is a program too.
const TABLE: [ProgramKeys; 16] = [
    keys(
        "filter",
        Name::Always,
        &["clean", "smudge", "process", "required"],
    ),
    keys("merge", Name::Always, &["driver"]),
    keys("hook", Name::Always, &["command", "event"]),
    keys("alias", Name::Sometimes, &[]),
    keys(
        "core",
        Name::Never,
        &["alternaterefscommand", "sshcommand", "gitproxy"],
    ),
    keys("core", Name::Never, &["attributesfile", "excludesfile"]),
    keys("gc", Name::Never, &["recentobjectshook"]),
    keys("include", Name::Never, &["path"]),
    keys("includeif", Name::Always, &["path"]),
    keys("submodule", Name::Always, &["gitdir"]),
    keys("credential", Name::Sometimes, &["helper"]),
    keys(
        "remote",
        Name::Always,
        &["vcs", "uploadpack", "receivepack"],
    ),
    keys("gpg", Name::Sometimes, &["program"]),
    keys("gpg", Name::Always, &["defaultkeycommand"]),
    // git-lfs-config(5): an extension, a transfer agent and the choice of one.
    keys("lfs", Name::Always, &["clean", "smudge", "path", "args"]),
    keys("lfs", Name::Sometimes, &["standalonetransferagent"]),
];

/// The pattern `git config --get-regexp` finds every key of the table with.
pub(crate) fn pattern() -> String {
    let rows: Vec<String> = TABLE
        .iter()
        .map(|row| {
            let name = match row.name {
                Name::Never => "",
                Name::Always => ".*\\.",
                Name::Sometimes => "(.*\\.)?",
            };
            let last = if row.last.is_empty() {
                ".*".to_string()
            } else {
                format!("({})", row.last.join("|"))
            };
            format!("{}\\.{name}{last}", row.section)
        })
        .collect();
    format!("^({})$", rows.join("|"))
}

/// Whether a config with this text may hold a key of the table. A section's word follows its `[`
/// at once and a key's last part is one word, neither can be escaped, and both are read in any
/// case: a text without them has no such key.
pub(crate) fn may_hold_one(config: &[u8]) -> bool {
    let config = config.to_ascii_lowercase();
    let holds = |word: &str| {
        config
            .windows(word.len())
            .any(|window| window == word.as_bytes())
    };
    TABLE.iter().any(|row| {
        holds(&format!("[{}", row.section))
            && (row.last.is_empty() || row.last.iter().any(|last| holds(last)))
    })
}

/// One key for each entry of the table, spelled as a person might.
#[cfg(test)]
pub(crate) fn samples() -> Vec<String> {
    TABLE
        .iter()
        .flat_map(|row| {
            let name = match (row.section, row.name) {
                ("lfs", Name::Always) if row.last.contains(&"clean") => "Extension.x.",
                (_, Name::Always) => "Some Name.",
                (_, Name::Never | Name::Sometimes) => "",
            };
            let last = if row.last.is_empty() {
                &["remote-x"][..]
            } else {
                row.last
            };
            last.iter()
                .map(move |last| {
                    let name = match *last {
                        "path" | "args" if row.section == "lfs" => "CustomTransfer.x.",
                        _ => name,
                    };
                    format!("{}.{name}{last}", row.section).replace("lfs.", "LFS.")
                })
                .collect::<Vec<_>>()
        })
        .collect()
}
