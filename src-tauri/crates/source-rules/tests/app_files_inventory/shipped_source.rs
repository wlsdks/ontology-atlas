//! The Rust the app ships, read from the manifests down: the app crate, the tool server beside it
//! and every workspace crate either links, without what only a test build compiles.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use syn::parse::ParseStream;
use syn::punctuated::Punctuated;
use syn::{Attribute, Item, Meta, Token};

/// The programs in the app's bundle: the app itself, and the `externalBin` of `tauri.conf.json`.
const BUNDLED_PROGRAMS: [&str; 2] = ["ontology-atlas", "mcp-server"];

/// One module of a shipped crate, named as its source names it (`granted_vault::grants`).
pub struct Module {
    pub path: String,
    pub items: Vec<Item>,
}

/// Every shipped module, the files they were read from, and each crate's folder by its name in code.
pub struct ShippedSource {
    pub modules: Vec<Module>,
    pub files: usize,
    pub crates: BTreeMap<String, PathBuf>,
}

pub fn read(workspace: &Path) -> ShippedSource {
    read_crates(bundled_crates(workspace))
}

/// The modules of `crates` that a build outside its tests can compile.
pub fn read_crates(crates: BTreeMap<String, PathBuf>) -> ShippedSource {
    let mut source = ShippedSource {
        modules: Vec::new(),
        files: 0,
        crates: BTreeMap::new(),
    };
    for (name, folder) in crates {
        let crate_name = name.replace('-', "_");
        source.crates.insert(crate_name.clone(), folder.clone());
        for root in ["lib.rs", "main.rs"] {
            let file = folder.join("src").join(root);
            if file.is_file() {
                read_file(&mut source, &crate_name, &file, &folder.join("src"));
            }
        }
    }
    source
}

/// Modules given as text.
pub fn planted(path: &str, text: &str) -> Vec<Module> {
    let parsed = syn::parse_file(text).expect("a planted module parses");
    let mut source = ShippedSource {
        modules: Vec::new(),
        files: 0,
        crates: BTreeMap::new(),
    };
    keep_module(&mut source, path, parsed.items, Path::new("planted"));
    source.modules
}

/// The folder of each crate of the workspace, by its name.
pub fn workspace_crates(workspace: &Path) -> BTreeMap<String, PathBuf> {
    let root = manifest(workspace);
    let members = root["workspace"]["members"].as_array().expect("members");
    let mut folders = BTreeMap::from([(package_name(&root), workspace.to_path_buf())]);
    for member in members {
        let folder = workspace.join(member.as_str().expect("a member is a path"));
        folders.insert(package_name(&manifest(&folder)), folder);
    }
    folders
}

fn bundled_crates(workspace: &Path) -> BTreeMap<String, PathBuf> {
    let folders = workspace_crates(workspace);
    let mut bundled = BTreeMap::new();
    let mut waiting: Vec<String> = BUNDLED_PROGRAMS.map(String::from).to_vec();
    while let Some(name) = waiting.pop() {
        let Some(folder) = folders.get(&name) else {
            continue;
        };
        if bundled.insert(name, folder.clone()).is_none() {
            waiting.extend(linked_by(&manifest(folder)));
        }
    }
    for program in BUNDLED_PROGRAMS {
        assert!(
            bundled.contains_key(program),
            "the workspace has no {program}"
        );
    }
    bundled
}

pub fn manifest(folder: &Path) -> toml::Table {
    let file = folder.join("Cargo.toml");
    let text =
        fs::read_to_string(&file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    text.parse()
        .unwrap_or_else(|error| panic!("{}: {error}", file.display()))
}

fn package_name(manifest: &toml::Table) -> String {
    let name = manifest["package"]["name"].as_str();
    name.expect("a package name").to_string()
}

/// The names under every `dependencies` table, those of one platform included. An optional one is left
/// out: only a feature links it, and no build that ships asks for one (R-FLAG-1).
pub fn linked_by(manifest: &toml::Table) -> BTreeSet<String> {
    let of_platforms = manifest
        .get("target")
        .and_then(toml::Value::as_table)
        .into_iter()
        .flat_map(toml::Table::values)
        .filter_map(|platform| platform.get("dependencies"));
    manifest
        .get("dependencies")
        .into_iter()
        .chain(of_platforms)
        .filter_map(toml::Value::as_table)
        .flatten()
        .filter(|(_, wanted)| wanted.get("optional").and_then(toml::Value::as_bool) != Some(true))
        .map(|(name, _)| name.clone())
        .collect()
}

fn read_file(source: &mut ShippedSource, path: &str, file: &Path, children: &Path) {
    let text =
        fs::read_to_string(file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    let parsed =
        syn::parse_file(&text).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    source.files += 1;
    if parsed.attrs.iter().all(ships) {
        keep_module(source, path, parsed.items, children);
    }
}

fn keep_module(source: &mut ShippedSource, path: &str, items: Vec<Item>, folder: &Path) {
    let mut kept = Vec::new();
    let mut nested = Vec::new();
    for item in items {
        if !attributes_of(&item).iter().all(ships) {
            continue;
        }
        match item {
            Item::Mod(module) => nested.push(module),
            other => kept.push(other),
        }
    }
    let operations = kept.iter().flat_map(listed_operations);
    let listed: BTreeSet<String> = operations
        .map(|line| line.segments[0].ident.to_string())
        .chain(kept.iter().flat_map(listed_features))
        .collect();
    source.modules.push(Module {
        path: path.to_string(),
        items: kept,
    });
    for name in listed {
        let file = folder.join(format!("{name}.rs"));
        // A line whose file is gone is T1's to name.
        if file.is_file() {
            read_file(
                source,
                &format!("{path}::{name}"),
                &file,
                &folder.join(&name),
            );
        }
    }
    for module in nested {
        let name = module.ident.to_string();
        let child = format!("{path}::{name}");
        let children = folder.join(&name);
        if let Some((_, items)) = module.content {
            keep_module(source, &child, items, &children);
            continue;
        }
        let beside = folder.join(format!("{name}.rs"));
        let file = if beside.is_file() {
            beside
        } else {
            children.join("mod.rs")
        };
        read_file(source, &child, &file, &children);
    }
}

/// The `file::Type` of each line of an `act_door::operations!`.
pub fn listed_operations(item: &Item) -> Vec<syn::Path> {
    let Item::Macro(call) = item else {
        return Vec::new();
    };
    let last = call.mac.path.segments.last();
    if last.is_none_or(|name| name.ident != "operations") {
        return Vec::new();
    }
    let lines = |input: ParseStream| {
        input.parse::<syn::Visibility>()?;
        input.parse::<syn::Ident>()?;
        input.parse::<Token![for]>()?;
        input.parse::<syn::Type>()?;
        input.parse::<Token![;]>()?;
        let mut listed = Vec::new();
        while !input.is_empty() {
            input.parse::<syn::Ident>()?;
            listed.push(input.parse()?);
            input.parse::<Token![;]>()?;
        }
        Ok(listed)
    };
    let listed = call.mac.parse_body_with(lines);
    listed.expect("the lines of an `operations!`")
}

/// The name on each line of the app crate's `features!`.
pub fn listed_features(item: &Item) -> Vec<String> {
    let Item::Macro(call) = item else {
        return Vec::new();
    };
    if !call.mac.path.is_ident("features") {
        return Vec::new();
    }
    let lines = Punctuated::<syn::Ident, Token![;]>::parse_terminated;
    let listed = call.mac.parse_body_with(lines);
    let listed = listed.expect("the lines of `features!`");
    listed.iter().map(ToString::to_string).collect()
}

fn text_of(value: &syn::Expr) -> Option<String> {
    match value {
        syn::Expr::Lit(literal) => match &literal.lit {
            syn::Lit::Str(text) => Some(text.value()),
            _ => None,
        },
        _ => None,
    }
}

pub fn attributes_of(item: &Item) -> &[Attribute] {
    match item {
        Item::Const(item) => &item.attrs,
        Item::Fn(item) => &item.attrs,
        Item::Impl(item) => &item.attrs,
        Item::Macro(item) => &item.attrs,
        Item::Mod(item) => &item.attrs,
        Item::Static(item) => &item.attrs,
        Item::Trait(item) => &item.attrs,
        Item::Use(item) => &item.attrs,
        _ => &[],
    }
}

/// Whether a build that ships can compile what this attribute guards: a platform's code can, a
/// test's or a `test-hooks` feature's cannot.
pub fn ships(attribute: &Attribute) -> bool {
    if !attribute.path().is_ident("cfg") {
        return true;
    }
    let condition = attribute.parse_args::<Meta>().expect("a cfg condition");
    truth(&condition) != Some(false)
}

/// `None` where the platform or a feature decides.
fn truth(condition: &Meta) -> Option<bool> {
    match condition {
        Meta::Path(path) if path.is_ident("test") => Some(false),
        Meta::NameValue(pair) if pair.path.is_ident("feature") => {
            (text_of(&pair.value)? == "test-hooks").then_some(false)
        }
        Meta::List(list) => {
            let parts = list
                .parse_args_with(Punctuated::<Meta, Token![,]>::parse_terminated)
                .expect("the parts of a cfg condition");
            let truths: Vec<Option<bool>> = parts.iter().map(truth).collect();
            if list.path.is_ident("not") {
                truths.first().copied().flatten().map(|held| !held)
            } else if list.path.is_ident("all") {
                joined(&truths, false)
            } else {
                joined(&truths, true)
            }
        }
        _ => None,
    }
}

fn joined(truths: &[Option<bool>], decides: bool) -> Option<bool> {
    if truths.contains(&Some(decides)) {
        Some(decides)
    } else if truths.contains(&None) {
        None
    } else {
        Some(!decides)
    }
}
