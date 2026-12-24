//! The app crate's modules, which of them name which, and the commands its handler list answers,
//! against `shrinking-lists.toml`.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use syn::{Item, UseTree};

use crate::shipped_source::Module;
use crate::tree_names::Offender;
use crate::words::{self, Words};

const APP: &str = "ontology_atlas";
/// Where new code of the app crate goes; every other module is on the list.
const PLACES: [&str; 4] = ["app_shell", "transports", "compositions", FEATURES];
const FEATURES: &str = "features";
/// The crates a transport calls the dispatcher by.
const DISPATCHER: [&str; 2] = ["act_door", "atlas_contract"];
const LOWER: &str = "`ATLAS_LOWER_LISTS=1 cargo test --manifest-path src-tauri/Cargo.toml -p act-door --test structure_rules`";

/// The lists that only shrink.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Lists {
    pub commands: BTreeSet<String>,
    /// The commands of `app_shell`, which need the window or the tray and stay on the handler list.
    pub shell_commands: BTreeSet<String>,
    /// The names of commands that R-NAME-4 refuses to a new operation: one keeps its name when it
    /// moves into the catalogue.
    pub kept_names: BTreeSet<String>,
    /// The types that crossed to the page before `#[wire(…)]`.
    pub spelled_before_the_rules: BTreeSet<String>,
    pub modules: BTreeSet<String>,
    /// `from -> to`.
    pub edges: BTreeSet<String>,
    /// R4: `<kind of read>: <module>`, of every shipped crate.
    pub unowned_reads: BTreeSet<String>,
    /// R8: each static lock, thread start and queue without a bound of the app crate.
    pub waits: BTreeSet<String>,
    /// The lists of `TREE`, by name.
    pub tree: BTreeMap<String, BTreeSet<String>>,
}

/// The lists of the rules over every crate, tests included, with the rule each belongs to.
const TREE: [(&str, &str); 7] = [
    ("kind_names", "R-NAME-2"),
    ("mod_files", "R-NAME-3"),
    ("named_events", "R-NAME-8"),
    ("lint_opt_outs", "R-LINT-2"),
    ("tests_from_outside", "R-TEST-10"),
    ("golden_switches", "R-TEST-11"),
    ("silent_goldens", "R-TEST-11"),
];

impl Lists {
    pub fn read(text: &str) -> Self {
        let table: toml::Table = text.parse().expect("shrinking-lists.toml is TOML");
        let list = |name: &str| {
            let lines = table.get(name).and_then(toml::Value::as_array);
            lines
                .unwrap_or_else(|| panic!("shrinking-lists.toml has no list `{name}`"))
                .iter()
                .map(|line| line.as_str().expect("a text").to_string())
                .collect()
        };
        Self {
            commands: list("commands"),
            shell_commands: list("shell_commands"),
            kept_names: list("kept_names"),
            spelled_before_the_rules: list("spelled_before_the_rules"),
            modules: list("modules"),
            edges: list("edges"),
            unowned_reads: list("unowned_reads"),
            waits: list("waits"),
            tree: TREE
                .iter()
                .map(|(name, _)| (name.to_string(), list(name)))
                .filter(|(_, lines): &(String, BTreeSet<String>)| !lines.is_empty())
                .collect(),
        }
    }

    pub fn text(&self, head: &str) -> String {
        let mut text = head.to_string();
        let of_the_app = [
            ("commands", &self.commands),
            ("shell_commands", &self.shell_commands),
            ("kept_names", &self.kept_names),
            ("spelled_before_the_rules", &self.spelled_before_the_rules),
            ("modules", &self.modules),
            ("edges", &self.edges),
            ("unowned_reads", &self.unowned_reads),
            ("waits", &self.waits),
        ];
        let none = BTreeSet::new();
        let of_the_tree = TREE
            .iter()
            .map(|(name, _)| (*name, self.tree.get(*name).unwrap_or(&none)));
        for (name, lines) in of_the_app.into_iter().chain(of_the_tree) {
            let _ = writeln!(text, "\n{name} = [");
            for line in lines {
                let _ = writeln!(text, "  \"{line}\",");
            }
            text.push_str("]\n");
        }
        text
    }

    /// The lines both hold.
    pub fn shared_with(&self, other: &Self) -> Self {
        let both = |one: &BTreeSet<String>, two| one.intersection(two).cloned().collect();
        Self {
            commands: both(&self.commands, &other.commands),
            shell_commands: both(&self.shell_commands, &other.shell_commands),
            kept_names: both(&self.kept_names, &other.kept_names),
            spelled_before_the_rules: both(
                &self.spelled_before_the_rules,
                &other.spelled_before_the_rules,
            ),
            modules: both(&self.modules, &other.modules),
            edges: both(&self.edges, &other.edges),
            unowned_reads: both(&self.unowned_reads, &other.unowned_reads),
            waits: both(&self.waits, &other.waits),
            tree: self
                .tree
                .iter()
                .map(|(name, lines)| {
                    let still = |line: &&String| {
                        other.tree.get(name).is_some_and(|now| now.contains(*line))
                    };
                    (name.clone(), lines.iter().filter(still).cloned().collect())
                })
                .collect(),
        }
    }

    pub fn counts(&self) -> String {
        format!(
            "R1: {} commands; R4: {} reads; R8: {} locks, threads and queues; R11: {} modules, {} edges",
            self.commands.len(),
            self.unowned_reads.len(),
            self.waits.len(),
            self.modules.len(),
            self.edges.len()
        )
    }
}

/// What stands in the source now, and where a transport or a composition names what it may not.
pub struct AppCrate {
    pub now: Lists,
    pub misplaced: Vec<String>,
}

pub fn read(modules: &[Module], crates: &BTreeSet<String>) -> AppCrate {
    let tops: BTreeSet<&str> = modules.iter().filter_map(|one| top(&one.path)).collect();
    let root = modules
        .iter()
        .find(|module| module.path == APP)
        .expect("the app crate has a root");
    let passed_on = passed_on(root);
    let (shell_commands, commands) = handler_list(&words::of(root));
    let mut now = Lists {
        commands,
        shell_commands,
        modules: tops
            .iter()
            .filter(|name| !PLACES.contains(name))
            .map(ToString::to_string)
            .collect(),
        ..Lists::default()
    };
    let mut misplaced = BTreeSet::new();
    for module in modules {
        let Some(from) = top(&module.path) else {
            continue;
        };
        let words = words::of(module);
        for to in named_modules(module, &words, &passed_on) {
            if to != from && tops.contains(to.as_str()) {
                if from == "transports" {
                    misplaced.insert(transport_offence(&module.path, &to));
                }
                // Nothing but the root may name a feature, so what one uses ties no two modules.
                if from != FEATURES {
                    now.edges.insert(format!("{from} -> {to}"));
                }
            }
        }
        misplaced.extend(other_features(module, &words).map(|other| {
            format!(
                "[T18] `{}` names the feature `{other}`: move what both need down, to `src/shared/` \
                 of the page or a crate, so that each can leave alone",
                module.path
            )
        }));
        for path in &words.paths {
            let first = path.first().map_or("", String::as_str);
            if from == "transports"
                && path.len() > 1
                && crates.contains(first)
                && !DISPATCHER.contains(&first)
            {
                misplaced.insert(transport_offence(&module.path, first));
            }
            if from == "compositions" && (first == "tauri" || first.starts_with("tauri_")) {
                misplaced.insert(format!(
                    "[T18] `{}` names `{first}`: pass what you need in as a port",
                    module.path
                ));
            }
        }
    }
    AppCrate {
        now,
        misplaced: misplaced.into_iter().collect(),
    }
}

/// The features beside its own that `module` names.
fn other_features<'a>(module: &'a Module, words: &'a Words) -> impl Iterator<Item = String> + 'a {
    let place: Vec<&str> = module.path.split("::").collect();
    let own = (place.get(1) == Some(&FEATURES)).then(|| place.get(2).copied());
    words.paths.iter().filter_map(move |path| {
        let own = own??;
        let ups = path.iter().take_while(|part| *part == "super").count();
        let above = match path.first().map(String::as_str) {
            Some("crate") => &place[..1],
            _ if ups > 0 => place.get(..place.len().checked_sub(ups)?)?,
            _ => return None,
        };
        let below = path.iter().skip(ups.max(1)).map(String::as_str);
        let named: Vec<&str> = above.iter().copied().chain(below).collect();
        let other = named.get(2).filter(|_| named.get(1) == Some(&FEATURES))?;
        let is_module = other.starts_with(|c: char| c.is_ascii_lowercase());
        (is_module && *other != own).then(|| (*other).to_string())
    })
}

fn transport_offence(module: &str, named: &str) -> String {
    format!(
        "[T17] `{module}` names `{named}`: a transport calls `dispatch`: put the logic in an \
         operation"
    )
}

/// The app's top-level module that holds `path`.
fn top(path: &str) -> Option<&str> {
    path.strip_prefix(APP)?
        .strip_prefix("::")?
        .split("::")
        .next()
}

/// The app's top-level modules `words` name, through what the root passes on too.
fn named_modules(
    module: &Module,
    words: &Words,
    passed_on: &BTreeMap<String, String>,
) -> BTreeSet<String> {
    let depth = module.path.split("::").count();
    // An attribute names a function by a text: `#[serde(with = "crate::…")]`.
    let in_texts = words.texts.iter().filter_map(|text| {
        let parts: Vec<String> = text.split("::").map(String::from).collect();
        let is_path = parts.iter().all(|part| {
            !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        });
        (is_path && parts.len() > 1).then_some(parts)
    });
    let from_root = |path: &[String]| {
        let ups = path.iter().take_while(|part| *part == "super").count();
        let steps = match path.first().map(String::as_str) {
            Some("crate") => 1,
            Some("super") if ups + 1 == depth => ups,
            _ => return None,
        };
        path.get(steps).cloned()
    };
    words
        .paths
        .iter()
        .cloned()
        .chain(in_texts)
        .filter_map(|path| from_root(&path))
        .map(|name| passed_on.get(&name).cloned().unwrap_or(name))
        .collect()
}

/// The module behind each name the root's `use` lines bring, by which others reach it.
fn passed_on(root: &Module) -> BTreeMap<String, String> {
    let mut names = BTreeMap::new();
    for item in &root.items {
        if let Item::Use(line) = item {
            brought(&line.tree, None, &mut names);
        }
    }
    names
}

fn brought(tree: &UseTree, first: Option<&str>, names: &mut BTreeMap<String, String>) {
    let mut keep = |name: &syn::Ident| {
        if let Some(first) = first {
            names.insert(name.to_string(), first.to_string());
        }
    };
    match tree {
        UseTree::Path(path) => {
            let own = path.ident.to_string();
            let is_the_root = matches!(own.as_str(), "crate" | "self");
            let own = (!is_the_root).then_some(own.as_str());
            let first = first.or(own);
            brought(&path.tree, first, names);
        }
        UseTree::Name(name) => keep(&name.ident),
        UseTree::Rename(renamed) => keep(&renamed.rename),
        UseTree::Group(group) => {
            for part in &group.items {
                brought(part, first, names);
            }
        }
        UseTree::Glob(_) => {}
    }
}

/// The commands of `generate_handler!`: those of the shell, which are under `app_shell`, and the
/// others.
fn handler_list(root: &Words) -> (BTreeSet<String>, BTreeSet<String>) {
    let (shell, others): (Vec<_>, Vec<_>) = root
        .macros
        .iter()
        .filter(|(name, _)| name == "generate_handler")
        .flat_map(|(_, list)| words::listed_paths(list.clone()))
        .partition(|path| path.first().is_some_and(|first| first == "app_shell"));
    let names = |paths: Vec<Vec<String>>| paths.into_iter().filter_map(|mut path| path.pop());
    (names(shell).collect(), names(others).collect())
}

fn wait_offences(committed: &BTreeSet<String>, now: &BTreeSet<String>) -> Vec<String> {
    let new = now.difference(committed).map(|wait| {
        format!(
            "[R8] static locks, thread starts and queues without a bound rose from {} to {}: \
             `{wait}` is new: let one owner hold the value, and read a source through a `Lane` of \
             `actor-kit`",
            committed.len(),
            now.len()
        )
    });
    let mut offences: Vec<String> = new.collect();
    let gone: Vec<&str> = committed.difference(now).map(String::as_str).collect();
    if !gone.is_empty() {
        offences.push(format!(
            "[R8] gone from the app crate: {}: run {LOWER}",
            gone.join(", ")
        ));
    }
    offences
}

fn spelling_offences(was: &BTreeSet<String>, is: &BTreeSet<String>) -> Vec<String> {
    let mut offences: Vec<String> = is
        .difference(was)
        .map(|name| {
            format!(
                "[R-SER-1] `{name}` is new in `spelled_before_the_rules!`: write `#[wire(input)]` or \
                 `#[wire(output)]` on it instead"
            )
        })
        .collect();
    let gone: Vec<&str> = was.difference(is).map(String::as_str).collect();
    if !gone.is_empty() {
        offences.push(format!(
            "[R-SER-1] no longer spelled before the rules: {}: run {LOWER}",
            gone.join(", ")
        ));
    }
    offences
}

/// What a rule over every crate refuses and its list lacks, and what is listed and offends no more.
pub fn tree_offences(committed: &Lists, offenders: &[Offender]) -> Vec<String> {
    let lines = |name: &str| committed.tree.get(name).into_iter().flatten();
    let is_new = |one: &&Offender| !lines(one.list).any(|line| *line == one.line);
    let mut offences: Vec<String> = offenders
        .iter()
        .filter(is_new)
        .map(|one| one.said.clone())
        .collect();
    for (name, rule) in TREE {
        let still = |line: &&String| {
            let mut same = offenders.iter().filter(|one| one.list == name);
            same.any(|one| one.line == **line)
        };
        let gone: Vec<&str> = lines(name)
            .filter(|line| !still(line))
            .map(String::as_str)
            .collect();
        if !gone.is_empty() {
            offences.push(format!(
                "[{rule}] on `{name}` and no longer an offender: {}: run {LOWER}",
                gone.join(", ")
            ));
        }
    }
    offences
}

/// `offenders` as the lists that would hold them.
pub fn listed(offenders: &[Offender]) -> BTreeMap<String, BTreeSet<String>> {
    let mut lists: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for one in offenders {
        let list = lists.entry(one.list.to_string()).or_default();
        list.insert(one.line.clone());
    }
    lists
}

/// Each line of `now` the committed lists lack, and each committed line that is gone.
pub fn list_offences(committed: &Lists, now: &Lists) -> Vec<String> {
    let mut offences: Vec<String> = now
        .commands
        .difference(&committed.commands)
        .map(|name| {
            format!(
                "[T16] `{name}` is new on the handler list: declare it as an operation: `pnpm \
                 operation:new`"
            )
        })
        .collect();
    let new_shell = now.shell_commands.difference(&committed.shell_commands);
    offences.extend(new_shell.map(|name| {
        format!(
            "[T16] `{name}` is a new shell command: declare it as an operation: `pnpm \
             operation:new`; only one that needs the window or the tray stays, once it stands in \
             `shell_commands` of `shrinking-lists.toml`"
        )
    }));
    let fell: Vec<&str> = committed
        .commands
        .difference(&now.commands)
        .chain(committed.shell_commands.difference(&now.shell_commands))
        .map(String::as_str)
        .collect();
    if !fell.is_empty() {
        offences.push(format!(
            "[R1] gone from its place on the old handler list, and still on `shrinking-lists.toml`: {}: run \
             {LOWER}",
            fell.join(", ")
        ));
    }
    let unused: Vec<&str> = committed
        .kept_names
        .difference(&now.kept_names)
        .map(String::as_str)
        .collect();
    if !unused.is_empty() {
        offences.push(format!(
            "[R-NAME-4] no command or operation is named {} now: run {LOWER}",
            unused.join(", ")
        ));
    }
    offences.extend(spelling_offences(
        &committed.spelled_before_the_rules,
        &now.spelled_before_the_rules,
    ));
    offences.extend(now.modules.difference(&committed.modules).map(|name| {
        format!(
            "[T20] `{name}` is a new module of the app crate: a new domain starts as a crate: \
             `pnpm operation:new -- --domain=<new>`; what joins two domains goes in \
             `compositions/`, what needs the window in `app_shell/`"
        )
    }));
    offences.extend(now.edges.difference(&committed.edges).map(|edge| {
        format!(
            "[R11] `{edge}` is a new edge between two modules of the app crate: pass the \
             value in where the root calls, or put what both need in a crate"
        )
    }));
    let new_reads: Vec<&String> = now
        .unowned_reads
        .difference(&committed.unowned_reads)
        .collect();
    offences.extend(new_reads.iter().map(|read| {
        format!(
            "[R4] files that run a process listing, `git status` or a session-file read outside \
             their fact owner: {} listed, {} now: `{read}` is new: ask the module that reads it \
             already",
            committed.unowned_reads.len(),
            now.unowned_reads.len()
        )
    }));
    let read_no_more: Vec<&str> = committed
        .unowned_reads
        .difference(&now.unowned_reads)
        .map(String::as_str)
        .collect();
    if !read_no_more.is_empty() {
        offences.push(format!(
            "[R4] no longer read: {}: run {LOWER}",
            read_no_more.join(", ")
        ));
    }
    offences.extend(wait_offences(&committed.waits, &now.waits));
    let gone: Vec<&str> = committed
        .modules
        .difference(&now.modules)
        .chain(committed.edges.difference(&now.edges))
        .map(String::as_str)
        .collect();
    if !gone.is_empty() {
        offences.push(format!(
            "[R11] gone from the app crate's module graph: {}: run {LOWER}",
            gone.join(", ")
        ));
    }
    offences
}
