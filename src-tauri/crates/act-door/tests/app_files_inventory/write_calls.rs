//! What each shipped function calls, by the path its `use` lines give it, and which of those calls
//! write a file. A function is named as its source names it: `vault::grants::Registry::persist`.

use std::collections::{BTreeMap, BTreeSet};

use syn::visit::{self, Visit};
use syn::{
    Attribute, Expr, ImplItem, Item, ItemConst, ItemStatic, Lit, Stmt, TraitItem, Type, UseTree,
    Visibility,
};

use crate::shipped_source::{Module, attributes_of, ships};

/// The end of a path that makes a file, gives it a name or fills it from another.
const WRITING_PATHS: [&str; 32] = [
    "fs::write",
    "fs::copy",
    "fs::rename",
    "fs::hard_link",
    "fs::soft_link",
    "fs::symlink",
    "fs::symlink_file",
    "fs::symlink_dir",
    "File::create",
    "File::create_new",
    "File::create_buffered",
    "fs::renameat",
    "fs::renameat_with",
    "fs::linkat",
    "fs::symlinkat",
    "fs::mknodat",
    "OFlags::CREATE",
    "OFlags::WRONLY",
    "OFlags::RDWR",
    "OFlags::APPEND",
    "FileSystem::CreateFileW",
    "FileSystem::MoveFileExW",
    "FileSystem::ReplaceFileW",
    "FileSystem::CopyFileW",
    "FileSystem::SetFileInformationByHandle",
    "FileSystem::NtCreateFile",
    "FileSystem::NtSetInformationFile",
    "rusqlite::Connection::open",
    "rusqlite::Connection::open_with_flags",
    "safetensors::serialize_to_file",
    "tauri_plugin_log::Builder::new",
    "tauri_plugin_window_state::Builder::new",
];
/// A crate every call of which writes.
const WRITING_CRATE: &str = "tempfile";
/// What an `OpenOptions` is asked before it opens a file it may write.
const WRITING_OPTIONS: [&str; 4] = ["write", "append", "create", "create_new"];

/// One shipped function, or one constant or macro that runs code.
#[derive(Debug, Default)]
pub struct Function {
    pub name: String,
    /// Where it can be called from: its module, its crate, or anywhere when empty.
    reach: String,
    paths: BTreeSet<String>,
    methods: BTreeSet<String>,
    /// Every text it spells, `c"…"` and `b"…"` included.
    pub texts: BTreeSet<String>,
    /// The bodies of the macros it calls, which are tokens and no parsed code.
    macros: Vec<String>,
}

impl Function {
    /// The calls that write a file, `helpers` being the functions that write the path they are
    /// given.
    pub fn write_calls(&self, helpers: &[&Self]) -> BTreeSet<String> {
        let within = |helper: &&&Self| self.name.starts_with(&helper.reach);
        let helpers: Vec<&Self> = helpers.iter().filter(within).copied().collect();
        let mut calls: BTreeSet<String> = self
            .paths
            .iter()
            .filter(|path| {
                writes(path) || helpers.iter().any(|helper| is_call_of(path, &helper.name))
            })
            .cloned()
            .collect();
        if self.paths.iter().any(|path| builds_options(path)) {
            let asked = WRITING_OPTIONS
                .iter()
                .filter(|name| self.methods.contains(**name));
            calls.extend(asked.map(|name| format!("OpenOptions::{name}")));
        }
        let methods = helpers.iter().filter_map(|helper| method_of(&helper.name));
        calls.extend(
            methods
                .filter(|name| self.methods.contains(*name))
                .map(|name| format!(".{name}")),
        );
        if self.reads_a_database_only() {
            calls.retain(|call| !ends_with(call, "Connection::open_with_flags"));
        }
        calls
    }

    /// The write calls a plain search finds in the bodies of the macros it calls. No parser saw
    /// them, so nothing says what they are given.
    pub fn in_macros(&self, helpers: &[&Self]) -> BTreeSet<String> {
        let of_helpers = helpers
            .iter()
            .filter(|helper| self.name.starts_with(&helper.reach))
            .map(|helper| match method_of(&helper.name) {
                Some(method) => format!(".{method}("),
                None => format!("{}(", last_part(&helper.name)),
            });
        WRITING_PATHS
            .iter()
            .map(|path| (*path).to_string())
            .chain([
                "OpenOptions".into(),
                "File::options".into(),
                format!("{WRITING_CRATE}::"),
            ])
            .chain(of_helpers)
            .filter(|text| self.macros.iter().any(|body| spells(body, text)))
            .collect()
    }

    /// The paths it names, a constant's among them.
    pub fn named(&self) -> impl Iterator<Item = &str> {
        self.paths.iter().map(String::as_str)
    }

    fn reads_a_database_only(&self) -> bool {
        self.paths
            .iter()
            .any(|path| ends_with(path, "OpenFlags::SQLITE_OPEN_READ_ONLY"))
    }
}

fn writes(path: &str) -> bool {
    WRITING_PATHS.iter().any(|known| ends_with(path, known))
        || path.split("::").next() == Some(WRITING_CRATE)
}

fn builds_options(path: &str) -> bool {
    path.split("::").any(|part| part == "OpenOptions") || ends_with(path, "File::options")
}

/// Whether `path` is `known` or ends in `::known`.
fn ends_with(path: &str, known: &str) -> bool {
    path.strip_suffix(known)
        .is_some_and(|before| before.is_empty() || before.ends_with("::"))
}

fn last_part(path: &str) -> &str {
    path.rsplit("::").next().unwrap_or(path)
}

/// A method is called by its name alone, since a parser does not know a value's type.
fn method_of(helper: &str) -> Option<&str> {
    let (owner, name) = helper.rsplit_once("::")?;
    last_part(owner)
        .starts_with(char::is_uppercase)
        .then_some(name)
}

/// A free function is re-exported at will, so its crate and its own name say which it is; a method
/// named through its type is told by the type.
fn is_call_of(path: &str, helper: &str) -> bool {
    if last_part(path) != last_part(helper) {
        return false;
    }
    match method_of(helper) {
        Some(_) => last_part(&parent(path)) == last_part(&parent(helper)),
        None => path.split("::").next() == helper.split("::").next(),
    }
}

/// Whether `text` stands in `body` as whole names, not as a part of a longer one.
fn spells(body: &str, text: &str) -> bool {
    let in_a_name = |part: char| part.is_alphanumeric() || part == '_';
    body.match_indices(text).any(|(at, _)| {
        let starts = !text.starts_with(in_a_name) || !body[..at].ends_with(in_a_name);
        let ends = !text.ends_with(in_a_name) || !body[at + text.len()..].starts_with(in_a_name);
        starts && ends
    })
}

/// Every function of `modules`, with the constants and the macros that run code beside them.
pub fn functions(modules: &[Module]) -> Vec<Function> {
    let mut all = Vec::new();
    let known: BTreeSet<&str> = modules.iter().map(|module| module.path.as_str()).collect();
    for module in modules {
        let names = Names::of(module, &known);
        for item in &module.items {
            read_item(&names, item, &mut all);
        }
    }
    all
}

fn read_item(names: &Names, item: &Item, all: &mut Vec<Function>) {
    let module = &names.module;
    let here = module.clone();
    match item {
        Item::Impl(part) => {
            let owner = type_name(&part.self_ty);
            for member in &part.items {
                if let Some((name, visibility)) = shipped_member(member) {
                    let path = format!("{module}::{owner}::{name}");
                    read(names, path, reach(module, visibility), all, |body| {
                        body.visit_impl_item(member);
                    });
                }
            }
        }
        Item::Trait(part) => {
            for member in &part.items {
                if let TraitItem::Fn(function) = member
                    && function.attrs.iter().all(ships)
                {
                    let path = format!("{module}::{}::{}", part.ident, function.sig.ident);
                    read(names, path, reach(module, &part.vis), all, |body| {
                        body.visit_trait_item(member);
                    });
                }
            }
        }
        Item::Fn(function) => {
            let path = format!("{module}::{}", function.sig.ident);
            read(names, path, reach(module, &function.vis), all, |body| {
                visit::visit_item_fn(body, function);
            });
        }
        Item::Const(ItemConst { ident, .. }) | Item::Static(ItemStatic { ident, .. }) => {
            read(names, format!("{module}::{ident}"), here, all, |body| {
                body.visit_item(item);
            });
        }
        Item::Macro(call) => {
            let name = call
                .ident
                .as_ref()
                .map_or_else(|| path_text(&call.mac.path), ToString::to_string);
            read(names, format!("{module}::{name}!"), here, all, |body| {
                body.visit_item(item);
            });
        }
        _ => {}
    }
}

fn shipped_member(member: &ImplItem) -> Option<(String, &Visibility)> {
    let (name, attributes, visibility) = match member {
        ImplItem::Fn(function) => (&function.sig.ident, &function.attrs, &function.vis),
        ImplItem::Const(constant) => (&constant.ident, &constant.attrs, &constant.vis),
        _ => return None,
    };
    attributes
        .iter()
        .all(ships)
        .then(|| (name.to_string(), visibility))
}

fn reach(module: &str, visibility: &Visibility) -> String {
    match visibility {
        Visibility::Public(_) => String::new(),
        Visibility::Restricted(_) => module.split("::").next().unwrap_or_default().to_string(),
        Visibility::Inherited => module.to_string(),
    }
}

fn type_name(owner: &Type) -> String {
    match owner {
        Type::Path(path) => path
            .path
            .segments
            .last()
            .map_or_default(|part| part.ident.to_string()),
        Type::Reference(reference) => type_name(&reference.elem),
        _ => "_".into(),
    }
}

fn path_text(path: &syn::Path) -> String {
    let parts: Vec<String> = path
        .segments
        .iter()
        .map(|part| part.ident.to_string())
        .collect();
    parts.join("::")
}

fn read<'n>(
    names: &'n Names,
    name: String,
    reach: String,
    all: &mut Vec<Function>,
    visit: impl FnOnce(&mut Body<'n>),
) {
    let mut body = Body {
        names,
        found: Function {
            name,
            reach,
            ..Function::default()
        },
        nested: Vec::new(),
    };
    visit(&mut body);
    all.append(&mut body.nested);
    all.push(body.found);
}

/// What a module's `use` lines, those inside its functions included, make a first name mean.
struct Names {
    module: String,
    children: BTreeSet<String>,
    imported: BTreeMap<String, String>,
    whole_modules: Vec<String>,
}

impl Names {
    fn of(module: &Module, known: &BTreeSet<&str>) -> Self {
        let below = format!("{}::", module.path);
        let children = known
            .range(below.as_str()..)
            .take_while(|path| path.starts_with(&below))
            .filter_map(|path| path.strip_prefix(&below))
            .filter(|name| !name.contains("::"))
            .map(ToString::to_string)
            .collect();
        let mut names = Self {
            module: module.path.clone(),
            children,
            imported: BTreeMap::new(),
            whole_modules: Vec::new(),
        };
        let mut lines = UseLines(Vec::new());
        for item in &module.items {
            lines.visit_item(item);
        }
        let mut imported = BTreeMap::new();
        let mut whole_modules = Vec::new();
        for line in &lines.0 {
            let mut flat = Vec::new();
            flatten(&line.tree, &mut Vec::new(), &mut flat);
            for (name, parts) in flat {
                let full = if line.leading_colon.is_some() {
                    parts.join("::")
                } else {
                    names.resolve(&parts)
                };
                match name {
                    Some(name) => {
                        imported.insert(name, full);
                    }
                    None => whole_modules.push(full),
                }
            }
        }
        names.imported = imported;
        names.whole_modules = whole_modules;
        names
    }

    fn resolve(&self, parts: &[String]) -> String {
        let Some((first, mut rest)) = parts.split_first() else {
            return String::new();
        };
        let mut path = match first.as_str() {
            "crate" => self
                .module
                .split("::")
                .next()
                .unwrap_or_default()
                .to_string(),
            "self" => self.module.clone(),
            "super" => parent(&self.module),
            name => match self.imported.get(name) {
                Some(full) => full.clone(),
                None if rest.is_empty() || self.children.contains(name) => {
                    format!("{}::{name}", self.module)
                }
                None => name.to_string(),
            },
        };
        while let Some(("super", after)) = rest
            .split_first()
            .map(|(next, after)| (next.as_str(), after))
        {
            path = parent(&path);
            rest = after;
        }
        for part in rest {
            path.push_str("::");
            path.push_str(part);
        }
        path
    }

    /// A bare name may come from a module imported whole.
    fn meanings(&self, parts: &[String]) -> Vec<String> {
        let mut meanings = vec![self.resolve(parts)];
        if let [name] = parts
            && !self.imported.contains_key(name)
        {
            meanings.extend(
                self.whole_modules
                    .iter()
                    .map(|module| format!("{module}::{name}")),
            );
        }
        meanings
    }
}

fn parent(path: &str) -> String {
    path.rsplit_once("::")
        .map_or(path, |(above, _)| above)
        .to_string()
}

struct UseLines(Vec<syn::ItemUse>);

impl<'ast> Visit<'ast> for UseLines {
    fn visit_item_use(&mut self, line: &'ast syn::ItemUse) {
        self.0.push(line.clone());
    }
}

/// Each name a `use` line brings and its path; no name for a `*`.
fn flatten(
    tree: &UseTree,
    before: &mut Vec<String>,
    flat: &mut Vec<(Option<String>, Vec<String>)>,
) {
    match tree {
        UseTree::Path(path) => {
            before.push(path.ident.to_string());
            flatten(&path.tree, before, flat);
            before.pop();
        }
        UseTree::Name(name) if name.ident == "self" => {
            flat.push((before.last().cloned(), before.clone()));
        }
        UseTree::Name(name) => flat.push((Some(name.ident.to_string()), with(before, &name.ident))),
        UseTree::Rename(renamed) if renamed.ident == "self" => {
            flat.push((Some(renamed.rename.to_string()), before.clone()));
        }
        UseTree::Rename(renamed) => {
            flat.push((
                Some(renamed.rename.to_string()),
                with(before, &renamed.ident),
            ));
        }
        UseTree::Glob(_) => flat.push((None, before.clone())),
        UseTree::Group(group) => {
            for part in &group.items {
                flatten(part, before, flat);
            }
        }
    }
}

fn with(before: &[String], last: &syn::Ident) -> Vec<String> {
    let mut parts = before.to_vec();
    parts.push(last.to_string());
    parts
}

struct Body<'n> {
    names: &'n Names,
    found: Function,
    nested: Vec<Function>,
}

impl<'ast> Visit<'ast> for Body<'_> {
    fn visit_stmt(&mut self, statement: &'ast Stmt) {
        let attributes = match statement {
            Stmt::Local(local) => &local.attrs,
            Stmt::Item(item) => attributes_of(item),
            Stmt::Macro(call) => &call.attrs,
            Stmt::Expr(..) => &[],
        };
        if attributes.iter().all(ships) {
            visit::visit_stmt(self, statement);
        }
    }

    fn visit_expr(&mut self, expression: &'ast Expr) {
        if attributes_of_expression(expression).iter().all(ships) {
            visit::visit_expr(self, expression);
        }
    }

    fn visit_field_value(&mut self, field: &'ast syn::FieldValue) {
        if field.attrs.iter().all(ships) {
            visit::visit_field_value(self, field);
        }
    }

    fn visit_arm(&mut self, arm: &'ast syn::Arm) {
        if arm.attrs.iter().all(ships) {
            visit::visit_arm(self, arm);
        }
    }

    fn visit_item_use(&mut self, _line: &'ast syn::ItemUse) {}

    fn visit_item_fn(&mut self, function: &'ast syn::ItemFn) {
        let name = format!("{}::{}", self.found.name, function.sig.ident);
        let reach = self.names.module.clone();
        read(self.names, name, reach, &mut self.nested, |body| {
            visit::visit_item_fn(body, function);
        });
    }

    fn visit_path(&mut self, path: &'ast syn::Path) {
        let parts: Vec<String> = path
            .segments
            .iter()
            .map(|part| part.ident.to_string())
            .collect();
        if path.leading_colon.is_some() {
            self.found.paths.insert(parts.join("::"));
        } else {
            self.found.paths.extend(self.names.meanings(&parts));
        }
        visit::visit_path(self, path);
    }

    fn visit_expr_method_call(&mut self, call: &'ast syn::ExprMethodCall) {
        self.found.methods.insert(call.method.to_string());
        visit::visit_expr_method_call(self, call);
    }

    fn visit_lit(&mut self, literal: &'ast Lit) {
        let text = match literal {
            Lit::Str(text) => text.value(),
            Lit::CStr(text) => text.value().to_string_lossy().into_owned(),
            Lit::ByteStr(text) => String::from_utf8_lossy(&text.value()).into_owned(),
            _ => return,
        };
        self.found.texts.insert(text);
    }

    fn visit_macro(&mut self, call: &'ast syn::Macro) {
        let body = call.tokens.to_string();
        let texts = body.split('"').skip(1).step_by(2);
        self.found.texts.extend(texts.map(ToString::to_string));
        let spelled = [
            (" :: ", "::"),
            (" (", "("),
            (" . ", "."),
            (". ", "."),
            (" .", "."),
        ]
        .iter()
        .fold(body, |body, (spaced, plain)| body.replace(spaced, plain));
        self.found.macros.push(spelled);
    }
}

fn attributes_of_expression(expression: &Expr) -> &[Attribute] {
    match expression {
        Expr::Assign(part) => &part.attrs,
        Expr::Block(part) => &part.attrs,
        Expr::Call(part) => &part.attrs,
        Expr::If(part) => &part.attrs,
        Expr::Macro(part) => &part.attrs,
        Expr::Match(part) => &part.attrs,
        Expr::MethodCall(part) => &part.attrs,
        Expr::Return(part) => &part.attrs,
        Expr::Unsafe(part) => &part.attrs,
        _ => &[],
    }
}
