//! What is switched off, on or over in every crate: R-LINT-2 and R-TEST-11 of all code, R-FLAG-1 of
//! the manifests and R-FLAG-2 of the code outside tests.
//!
//! It does not see:
//! - which names a module reads whose variable is known only as it runs: such a module is on the
//!   list itself, so a new name inside it passes unless a function is called with it alone;
//! - `use std::env as e`;
//! - a golden rewritten by hand, or by a switch whose name says nothing of writing.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use proc_macro2::{TokenStream, TokenTree};

use crate::marks::{Call, Marks, parts, text_of, texts_of};
use crate::shipped_source::{Module, manifest};
use crate::tree_names::{File, Offender, called, module_marks};
use crate::words;

/// Every Cargo feature the workspace may declare, none of them in a build that ships.
const FEATURES: [&str; 5] = [
    "test-hooks",
    // The generators of the page's types: `describe` in the rule, until its crates are touched.
    "typescript",
    // One set of switches for the tests of the crates cut from the app (`one_build_of_the_app.rs`).
    "one-build",
    // The two that exist for measurement.
    "differential-inputs",
    "index-dir-override",
];
const GOLDEN_SWITCH: &str = "ATLAS_WRITE_GOLDENS";
const REWRITES: [&str; 6] = [
    "WRITE",
    "REWRITE",
    "GOLDEN",
    "GOLDENS",
    "BLESS",
    "REGENERATE",
];

/// `#[allow(…)]` anywhere, a whole crate's included, and `#[expect(…)]` without a reason.
pub fn lint_offenders(file: &File) -> Vec<Offender> {
    let mut seen: BTreeMap<String, usize> = BTreeMap::new();
    let mut offenders = Vec::new();
    for opt_out in file.marks.attributes.iter().flat_map(opt_outs) {
        let count = seen.entry(opt_out.clone()).or_default();
        *count += 1;
        let number = if *count == 1 {
            String::new()
        } else {
            format!(" #{count}")
        };
        offenders.push(Offender {
            list: "lint_opt_outs",
            line: format!("{}: {opt_out}{number}", file.place),
            said: format!(
                "[R-LINT-2] `{}` holds `{opt_out}`: use `#[expect(…, reason = \"…\")]`",
                file.place
            ),
        });
    }
    offenders
}

fn opt_outs(attribute: &TokenStream) -> Vec<String> {
    let mut trees = attribute.clone().into_iter();
    let (Some(TokenTree::Ident(name)), Some(TokenTree::Group(inside))) =
        (trees.next(), trees.next())
    else {
        return Vec::new();
    };
    let inside = parts(inside.stream());
    if name == "cfg_attr" {
        return inside.iter().skip(1).flat_map(opt_outs).collect();
    }
    let (reasons, lints): (Vec<String>, Vec<String>) = inside
        .iter()
        .map(|part| part.to_string().replace(' ', ""))
        .partition(|part| part.starts_with("reason="));
    let lints = lints.join(", ");
    if name == "allow" {
        vec![format!("allow({lints})")]
    } else if name == "expect" && reasons.is_empty() {
        vec![format!("expect({lints}) without a reason")]
    } else {
        Vec::new()
    }
}

/// `folders` are those of the workspace's crates, by name.
pub fn feature_offences(folders: &BTreeMap<String, PathBuf>) -> Vec<String> {
    let each = folders
        .iter()
        .flat_map(|(name, folder)| undeclared_features(name, &manifest(folder)));
    each.collect()
}

pub fn undeclared_features(name: &str, manifest: &toml::Table) -> Vec<String> {
    let table = |of: &str| manifest.get(of).and_then(toml::Value::as_table);
    let declared = table("features").into_iter().flat_map(toml::Table::keys);
    // Cargo makes a feature of an optional dependency that no feature names with `dep:`.
    let features = table("features").map_or_else(String::new, ToString::to_string);
    let dependencies = table("dependencies").into_iter().flatten();
    let implied = dependencies
        .filter(|(_, of)| of.get("optional").and_then(toml::Value::as_bool) == Some(true))
        .map(|(name, _)| name)
        .filter(|name| !features.contains(&format!("\"dep:{name}\"")));
    declared
        .chain(implied)
        .filter(|feature| !FEATURES.contains(&feature.as_str()))
        .map(|feature| {
            format!(
                "[R-FLAG-1] feature `{feature}` in crate `{name}` is not on the list: wire the \
                 code at the root, or remove it"
            )
        })
        .collect()
}

/// The texts of constants, by where they stand and by name.
#[derive(Default)]
pub struct Texts(BTreeMap<String, BTreeMap<String, String>>);

impl Texts {
    pub fn of<'a>(places: impl Iterator<Item = (&'a str, &'a Marks)>) -> Self {
        let mut texts = Self::default();
        for (place, marks) in places {
            for (name, text) in &marks.constants {
                let here = texts.0.entry(name.clone()).or_default();
                here.insert(place.to_string(), text.clone());
            }
        }
        texts
    }

    /// The variables `argument` names: its texts, and the texts of its constants, each
    /// from the nearest place that has one; none when it is known only as the program runs.
    fn named(&self, argument: &TokenStream, place: &str) -> BTreeSet<String> {
        let mut names = BTreeSet::new();
        for tree in argument.clone() {
            match tree {
                TokenTree::Group(group) => names.extend(self.named(&group.stream(), place)),
                TokenTree::Literal(literal) => names.extend(text_of(&literal)),
                TokenTree::Ident(name) => {
                    if let Some(places) = self.0.get(&name.to_string()) {
                        let shared = |other: &String| {
                            let same = other.bytes().zip(place.bytes());
                            same.take_while(|(one, two)| one == two).count()
                        };
                        let nearest = places.iter().max_by_key(|(other, _)| shared(other));
                        names.extend(nearest.map(|(_, text)| text.clone()));
                    }
                }
                TokenTree::Punct(_) => {}
            }
        }
        names
    }
}

fn reads_a_variable(call: &Call) -> bool {
    let is_of_env =
        call.path.len() == 1 || call.path.iter().rev().nth(1).is_some_and(|of| of == "env");
    is_of_env && (called(call, "var") || called(call, "var_os"))
}

/// Each switch that rewrites a golden and is not the one, and each file whose failure names none.
pub fn golden_offenders(files: &[File]) -> Vec<Offender> {
    let texts = Texts::of(files.iter().map(|file| (file.place.as_str(), &file.marks)));
    let mut offenders = Vec::new();
    for file in files {
        let reads = file
            .marks
            .calls
            .iter()
            .filter(|call| reads_a_variable(call));
        let named = reads.flat_map(|call| call.arguments.iter());
        let switches: BTreeSet<String> = named
            .flat_map(|argument| texts.named(argument, &file.place))
            .filter(|name| name.split('_').any(|word| REWRITES.contains(&word)))
            .collect();
        let others = switches.iter().filter(|name| *name != GOLDEN_SWITCH);
        offenders.extend(others.map(|switch| Offender {
            list: "golden_switches",
            line: switch.clone(),
            said: format!(
                "[R-TEST-11] `{switch}` in `{}` rewrites a golden: use the one switch, \
                 `{GOLDEN_SWITCH}=1`",
                file.place
            ),
        }));
        if !switches.is_empty() && !says_its_command(&file.marks) {
            offenders.push(Offender {
                list: "silent_goldens",
                line: file.place.clone(),
                said: format!(
                    "[R-TEST-11] this golden's failure does not name its rewrite command: `{}`",
                    file.place
                ),
            });
        }
    }
    offenders
}

/// Whether an assertion's own text holds `…=1 cargo …`, once the constants it names are filled in.
fn says_its_command(marks: &Marks) -> bool {
    let asserts = marks.calls.iter().filter(|call| {
        ["assert!", "assert_eq!", "panic!"]
            .iter()
            .any(|name| called(call, name))
    });
    let texts = asserts.flat_map(|call| &call.arguments).flat_map(texts_of);
    let mut whole = texts.map(|text| {
        let fill = |text: String, (name, value): &(String, String)| {
            text.replace(&format!("{{{name}}}"), value)
        };
        marks.constants.iter().fold(text, fill)
    });
    whole.any(|text| text.contains("=1 cargo ") || text.contains("=1 pnpm "))
}

/// The variables shipped code and build scripts read, by name, and each module whose variable is
/// known only as it runs, with one place that does. Cargo's own are left out.
pub fn variables_read(modules: &[Module]) -> BTreeMap<String, String> {
    let marks: Vec<(&Module, Marks)> = modules
        .iter()
        .map(|module| (module, module_marks(module)))
        .collect();
    let texts = Texts::of(
        marks
            .iter()
            .map(|(module, marks)| (module.path.as_str(), marks)),
    );
    let mut read = BTreeMap::new();
    for (module, marks) in &marks {
        let mut names = BTreeSet::new();
        let is_a_read = |path: &[String]| {
            path.iter().rev().nth(1).is_some_and(|of| of == "env")
                && path.last().is_some_and(|last| {
                    ["var", "var_os", "vars", "vars_os"].contains(&last.as_str())
                })
        };
        let mentions = words::of(module)
            .paths
            .iter()
            .filter(|path| is_a_read(path))
            .count();
        let mut told = 0;
        for call in &marks.calls {
            let is_built_in = called(call, "env!") || called(call, "option_env!");
            if !is_built_in && !is_a_read(&call.path) {
                continue;
            }
            let of_the_call = call.arguments.first();
            let of_the_call = of_the_call.map(|argument| texts.named(argument, &module.path));
            let of_the_call = of_the_call.unwrap_or_default();
            told += usize::from(!is_built_in && !of_the_call.is_empty());
            names.extend(of_the_call);
        }
        if told < mentions {
            names.insert(module.path.clone());
            let takes_a_name = marks.calls.iter().any(reads_a_variable);
            let alone = marks
                .calls
                .iter()
                .filter(|call| takes_a_name && call.arguments.len() == 1);
            let given = alone.flat_map(|call| texts.named(&call.arguments[0], &module.path));
            names.extend(given.filter(|name| is_a_variables_name(name)));
        }
        names.retain(|name| !name.starts_with("CARGO_"));
        read.extend(names.into_iter().map(|name| (name, module.path.clone())));
    }
    read
}

fn is_a_variables_name(text: &str) -> bool {
    let allowed =
        |letter: char| letter.is_ascii_uppercase() || letter.is_ascii_digit() || letter == '_';
    text.len() > 2 && text.chars().all(allowed)
}

/// `listed` is each variable, or module, with its one purpose.
pub fn variable_offences(read: &BTreeMap<String, String>, listed: &[(&str, &str)]) -> Vec<String> {
    let is_listed = |name: &str| listed.iter().any(|(one, _)| *one == name);
    let new = read.iter().filter(|(name, _)| !is_listed(name));
    let new = new.map(|(name, place)| {
        format!(
            "[R-FLAG-2] `std::env::var(\"{name}\")` in `{place}` is not on the list: add it with \
             its purpose, or pass the value in"
        )
    });
    let gone = listed.iter().filter(|(name, _)| !read.contains_key(*name));
    let gone =
        gone.map(|(name, _)| format!("[R-FLAG-2] nothing reads `{name}`: take it off the list"));
    new.chain(gone).collect()
}

/// The build script and the further programs of the crate in `folder`, to which no `mod` line leads.
pub fn other_roots(name: &str, folder: &Path) -> Vec<Module> {
    let programs = std::fs::read_dir(folder.join("src/bin"))
        .into_iter()
        .flatten();
    let programs = programs.map(|entry| entry.expect("an entry").path());
    let roots = programs.chain([folder.join("build.rs")]);
    let read = roots.filter(|root| root.is_file()).map(|root| {
        let text = std::fs::read_to_string(&root).expect("a root is text");
        let stem = root.file_stem().unwrap_or_default().to_string_lossy();
        Module {
            path: format!("{}::{stem}", name.replace('-', "_")),
            items: syn::parse_file(&text).expect("a root parses").items,
        }
    });
    read.collect()
}
