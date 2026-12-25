//! What each shipped function calls, by the path its `use` lines give it, and which of those calls
//! write a file. A function is named as its source names it: `vault::grants::Registry::persist`.

use std::collections::{BTreeMap, BTreeSet};

use syn::visit::{self, Visit};
use syn::{
    Attribute, Expr, ImplItem, Item, ItemConst, ItemStatic, Lit, Stmt, TraitItem, Type, Visibility,
};

use crate::names_in_use::{Names, crate_of, last_part, parent};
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
const OPTIONS: &str = "OpenOptions";

/// These read the file their first argument names.
const READS_ITS_FIRST: [&str; 5] = [
    "fs::copy",
    "fs::hard_link",
    "fs::soft_link",
    "fs::symlink",
    "fs::symlink_file",
];

/// A file name a call is given: spelled there, or by a constant.
#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub enum GivenName {
    Text(String),
    Constant(String),
}

/// The functions that write the path they are given, among all the shipped ones.
pub struct Helpers<'a> {
    /// By the last part of their names, the one thing every way to call them spells.
    functions: BTreeMap<&'a str, Vec<&'a Function>>,
    names: BTreeSet<&'a str>,
    /// Each method by its type's own name, so one of the same name on another type is told apart.
    methods: BTreeSet<(&'a str, &'a str)>,
}

impl<'a> Helpers<'a> {
    pub fn of(functions: &'a [Function], passes_on: &[&str]) -> Self {
        let mut by_last_part: BTreeMap<&str, Vec<&Function>> = BTreeMap::new();
        for function in functions
            .iter()
            .filter(|function| passes_on.contains(&function.name.as_str()))
        {
            by_last_part
                .entry(last_part(&function.name))
                .or_default()
                .push(function);
        }
        Self {
            functions: by_last_part,
            names: functions
                .iter()
                .map(|function| function.name.as_str())
                .collect(),
            methods: functions
                .iter()
                .filter_map(|function| {
                    let (owner, _) = function.name.rsplit_once("::")?;
                    Some((last_part(owner), method_of(&function.name)?))
                })
                .collect(),
        }
    }

    fn within_reach_of(&self, caller: &str) -> impl Iterator<Item = &'a Function> {
        let all = self.functions.values().flatten().copied();
        all.filter(move |helper| caller.starts_with(&helper.reach))
    }

    /// Those `caller` can call whose names end in `name`.
    fn named(&self, name: &str, caller: &str) -> impl Iterator<Item = &'a Function> {
        let all = self.functions.get(name).into_iter().flatten().copied();
        all.filter(move |helper| caller.starts_with(&helper.reach))
    }

    /// Whether a method call can be of `helper`. A value whose type is not written beside it can
    /// be of any type; one whose written type has its own method of that name is not of the
    /// helper's.
    fn is_method_of(&self, call: &Method, helper: &str) -> bool {
        let Some(name) = method_of(helper).filter(|name| *name == call.name) else {
            return false;
        };
        call.receiver.as_deref().is_none_or(|receiver| {
            receiver == last_part(&parent(helper)) || !self.methods.contains(&(receiver, name))
        })
    }

    /// A path that names a shipped function is a call of that one and no other.
    fn is_call_of(&self, path: &str, helper: &str) -> bool {
        path == helper || (!self.names.contains(path) && is_call_of(path, helper))
    }
}

/// One method call and the type its value is written with.
#[derive(Debug, Eq, Ord, PartialEq, PartialOrd)]
struct Method {
    name: String,
    receiver: Option<String>,
}

/// One shipped function, or one constant or macro that runs code.
#[derive(Debug, Default)]
pub struct Function {
    pub name: String,
    /// Where it can be called from: its module, its crate, or anywhere when empty.
    reach: String,
    paths: BTreeSet<String>,
    methods: BTreeSet<Method>,
    /// What an `OpenOptions` in it is asked before it opens a file it may write.
    asked: BTreeSet<String>,
    /// The file name each call is given, by what is called; a method as `.name`.
    given: BTreeSet<(String, GivenName)>,
    /// The names it puts in place of another file's, which are file names whatever is called.
    renamed_to: BTreeSet<GivenName>,
    /// Every text it spells, `c"…"` and `b"…"` included.
    pub texts: BTreeSet<String>,
    /// The bodies of the macros it calls, which are tokens and no parsed code.
    macros: Vec<String>,
}

impl Function {
    /// The calls that write a file.
    pub fn write_calls(&self, helpers: &Helpers<'_>) -> BTreeSet<String> {
        let mut calls: BTreeSet<String> = self
            .paths
            .iter()
            .filter(|path| self.writes_by(path, helpers))
            .cloned()
            .collect();
        if self.builds_options() {
            calls.extend(self.asked.iter().map(|name| format!("OpenOptions::{name}")));
        }
        calls.extend(
            self.methods
                .iter()
                .filter(|call| {
                    helpers
                        .named(&call.name, &self.name)
                        .any(|helper| helpers.is_method_of(call, &helper.name))
                })
                .map(|call| format!(".{}", call.name)),
        );
        calls
    }

    fn writes_by(&self, path: &str, helpers: &Helpers<'_>) -> bool {
        let only_reads =
            ends_with(path, "Connection::open_with_flags") && self.reads_a_database_only();
        (writes(path) && !only_reads)
            || helpers
                .named(last_part(path), &self.name)
                .any(|helper| helpers.is_call_of(path, &helper.name))
    }

    /// The file names its write calls are given.
    pub fn given_names(&self, helpers: &Helpers<'_>) -> impl Iterator<Item = &GivenName> {
        let calls = self.write_calls(helpers);
        let opens_to_write = self.builds_options() && !self.asked.is_empty();
        self.given
            .iter()
            .filter(move |(called, _)| {
                calls.contains(called) || (opens_to_write && called == ".open")
            })
            .map(|(_, name)| name)
            .chain(&self.renamed_to)
    }

    /// The write calls a plain search finds in the bodies of the macros it calls. No parser saw
    /// them, so nothing says what they are given.
    pub fn in_macros(&self, helpers: &Helpers<'_>) -> BTreeSet<String> {
        if self.macros.is_empty() {
            return BTreeSet::new();
        }
        let of_helpers =
            helpers
                .within_reach_of(&self.name)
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

    /// Whether it is a constant, by the case of its name.
    pub fn is_a_constant(&self) -> bool {
        !last_part(&self.name).contains(char::is_lowercase)
    }

    /// The paths it names, a constant's among them.
    pub fn named(&self) -> impl Iterator<Item = &str> {
        self.paths.iter().map(String::as_str)
    }

    fn builds_options(&self) -> bool {
        self.paths.iter().any(|path| builds_options(path))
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
    for (module, names) in modules.iter().zip(Names::of_all(modules, &known)) {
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
                    // A trait's method is called wherever the trait is, not only in this module.
                    let reach = match part.trait_ {
                        Some(_) => crate_of(module),
                        None => reach(module, visibility),
                    };
                    read(names, path, reach, all, |body| {
                        body.types.insert("self".into(), owner.clone());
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
        Visibility::Restricted(_) => crate_of(module),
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
        types: BTreeMap::new(),
    };
    visit(&mut body);
    all.append(&mut body.nested);
    all.push(body.found);
}

struct Body<'n> {
    names: &'n Names,
    found: Function,
    nested: Vec<Function>,
    /// The type each value is written with: where it is declared, or by the constructor it is made
    /// with. A value of any other origin has none here.
    types: BTreeMap<String, String>,
}

impl Body<'_> {
    fn meanings(&self, path: &syn::Path) -> Vec<String> {
        let parts: Vec<String> = path
            .segments
            .iter()
            .map(|part| part.ident.to_string())
            .collect();
        if path.is_ident("self") {
            // The value, not the module.
            Vec::new()
        } else if path.leading_colon.is_some() {
            vec![parts.join("::")]
        } else {
            self.names.meanings(&parts)
        }
    }

    fn type_of(&self, value: &Expr) -> Option<String> {
        match value {
            Expr::Path(path) => self.types.get(&path.path.get_ident()?.to_string()).cloned(),
            Expr::Struct(made) => made.path.segments.last().map(|part| part.ident.to_string()),
            Expr::Call(call) => match &*call.func {
                Expr::Path(path)
                    if self
                        .meanings(&path.path)
                        .iter()
                        .any(|to| builds_options(to)) =>
                {
                    Some(OPTIONS.into())
                }
                Expr::Path(path) => {
                    let named = path_text(&path.path);
                    let (owner, made) = named.rsplit_once("::")?;
                    let owner = last_part(owner);
                    (["new", "default"].contains(&made) && owner.starts_with(char::is_uppercase))
                        .then(|| owner.to_string())
                }
                _ => None,
            },
            Expr::Macro(call) if call.mac.path.is_ident("vec") => Some("Vec".into()),
            // Each setter of an `OpenOptions` answers it; its `open` answers a file.
            Expr::MethodCall(call) if call.method != "open" => {
                self.type_of(&call.receiver).filter(|name| name == OPTIONS)
            }
            Expr::Paren(inner) => self.type_of(&inner.expr),
            Expr::Reference(inner) => self.type_of(&inner.expr),
            _ => None,
        }
    }

    /// Whether `call` asks an `OpenOptions` to write: its setters take one `bool`, which a lock's
    /// `write` and a list's `append` do not. A value of no written type may be one.
    fn asks_to_write(&self, call: &syn::ExprMethodCall) -> bool {
        let [asked] = call.args.iter().collect::<Vec<_>>()[..] else {
            return false;
        };
        let is_asked = match asked {
            Expr::Lit(literal) => matches!(&literal.lit, Lit::Bool(yes) if yes.value),
            Expr::Reference(_) => false,
            _ => true,
        };
        is_asked
            && WRITING_OPTIONS.iter().any(|name| call.method == name)
            && self
                .type_of(&call.receiver)
                .is_none_or(|name| name == OPTIONS)
    }

    /// The name a call's argument ends in: `folder.join("name")` or `folder.with_file_name(NAME)`.
    fn name_at_the_end_of(&self, argument: &Expr) -> Vec<GivenName> {
        match argument {
            Expr::Reference(inner) => self.name_at_the_end_of(&inner.expr),
            Expr::Paren(inner) => self.name_at_the_end_of(&inner.expr),
            Expr::MethodCall(call) if call.method == "join" || call.method == "with_file_name" => {
                call.args
                    .first()
                    .map_or_default(|name| self.given_name(name))
            }
            _ => Vec::new(),
        }
    }

    fn given_name(&self, name: &Expr) -> Vec<GivenName> {
        match name {
            Expr::Lit(literal) => match &literal.lit {
                Lit::Str(text) => vec![GivenName::Text(text.value())],
                _ => Vec::new(),
            },
            Expr::Path(path) => self
                .meanings(&path.path)
                .into_iter()
                .map(GivenName::Constant)
                .collect(),
            _ => Vec::new(),
        }
    }

    fn keep_given<'a>(&mut self, called: &str, arguments: impl Iterator<Item = &'a Expr>) {
        let read_first = usize::from(READS_ITS_FIRST.iter().any(|known| ends_with(called, known)));
        for argument in arguments.skip(read_first) {
            for name in self.name_at_the_end_of(argument) {
                self.found.given.insert((called.to_string(), name));
            }
        }
    }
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

    /// A doc comment is an attribute that spells a text.
    fn visit_attribute(&mut self, _attribute: &'ast Attribute) {}

    fn visit_item_fn(&mut self, function: &'ast syn::ItemFn) {
        let name = format!("{}::{}", self.found.name, function.sig.ident);
        let reach = self.names.module.clone();
        read(self.names, name, reach, &mut self.nested, |body| {
            visit::visit_item_fn(body, function);
        });
    }

    fn visit_path(&mut self, path: &'ast syn::Path) {
        self.found.paths.extend(self.meanings(path));
        visit::visit_path(self, path);
    }

    fn visit_local(&mut self, local: &'ast syn::Local) {
        visit::visit_local(self, local);
        if let (syn::Pat::Ident(name), Some(value)) = (&local.pat, &local.init)
            && let Some(written) = self.type_of(&value.expr)
        {
            self.types.insert(name.ident.to_string(), written);
        }
    }

    fn visit_pat_ident(&mut self, name: &'ast syn::PatIdent) {
        self.types.remove(&name.ident.to_string());
        visit::visit_pat_ident(self, name);
    }

    fn visit_pat_type(&mut self, declared: &'ast syn::PatType) {
        visit::visit_pat_type(self, declared);
        if let syn::Pat::Ident(name) = &*declared.pat {
            self.types
                .insert(name.ident.to_string(), type_name(&declared.ty));
        }
    }

    fn visit_expr_call(&mut self, call: &'ast syn::ExprCall) {
        if let Expr::Path(path) = &*call.func {
            for called in self.meanings(&path.path) {
                self.keep_given(&called, call.args.iter());
            }
        }
        visit::visit_expr_call(self, call);
    }

    fn visit_expr_method_call(&mut self, call: &'ast syn::ExprMethodCall) {
        let name = call.method.to_string();
        if self.asks_to_write(call) {
            self.found.asked.insert(name.clone());
        }
        if name == "with_file_name"
            && let Some(given) = call.args.first()
        {
            let names = self.given_name(given);
            self.found.renamed_to.extend(names);
        }
        self.keep_given(&format!(".{name}"), call.args.iter());
        let receiver = self.type_of(&call.receiver);
        self.found.methods.insert(Method { name, receiver });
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
        let (body, texts) = without_texts(&call.tokens.to_string());
        self.found.texts.extend(texts);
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

/// The code of a macro's body with its texts emptied, and those texts: what a message says is no
/// call.
fn without_texts(body: &str) -> (String, Vec<String>) {
    let mut code = String::new();
    let mut texts = Vec::new();
    let mut rest = body;
    while let Some(at) = rest.find('"') {
        let (before, after) = (&rest[..at], &rest[at + 1..]);
        code.push_str(before);
        code.push('"');
        if before.ends_with('\'') || before.ends_with("'\\") {
            rest = after;
            continue;
        }
        let hashes = before.len() - before.trim_end_matches('#').len();
        let raw = before[..before.len() - hashes].ends_with('r');
        let end = if raw {
            after.find(&format!("\"{}", "#".repeat(hashes)))
        } else {
            end_of_text(after)
        };
        let end = end.unwrap_or(after.len());
        texts.push(after[..end].to_string());
        rest = &after[end..];
        if let Some(closed) = rest.strip_prefix('"') {
            code.push('"');
            rest = closed;
        }
    }
    code.push_str(rest);
    (code, texts)
}

/// Where the first quote stands that no backslash escapes.
fn end_of_text(text: &str) -> Option<usize> {
    let mut escaped = false;
    for (at, part) in text.char_indices() {
        match part {
            '"' if !escaped => return Some(at),
            '\\' => escaped = !escaped,
            _ => escaped = false,
        }
    }
    None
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
