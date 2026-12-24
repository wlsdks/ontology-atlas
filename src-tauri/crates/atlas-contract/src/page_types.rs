//! The TypeScript file of one domain: every type its operations take or answer, and a map from
//! each operation's name to its kind, input, output and own failure codes.

use std::any::TypeId;
use std::collections::BTreeMap;

use ts_rs::{Config, TS, TypeVisitor};

use crate::{Act, Cue, FailureCode, Fetch, Operation, Query};

/// What a file says so far. Each part is in name order: `ts-rs` keeps what a type depends on in a
/// set whose order changes from one build to the next.
pub struct PageTypes {
    config: Config,
    operations_name: &'static str,
    /// The page's module whose map of that name the operations join.
    joined: Option<&'static str>,
    imports: BTreeMap<&'static str, Vec<String>>,
    seen: BTreeMap<String, TypeId>,
    declarations: BTreeMap<String, String>,
    operations: BTreeMap<&'static str, String>,
}

impl PageTypes {
    /// `operations_name` is what the page calls the map of the operations.
    pub fn new(operations_name: &'static str) -> Self {
        Self {
            config: Config::new().with_large_int("number"),
            operations_name,
            joined: None,
            imports: BTreeMap::new(),
            seen: BTreeMap::new(),
            declarations: BTreeMap::new(),
            operations: BTreeMap::new(),
        }
    }

    /// The operations join the map `operations_name` that `module` declares, so nothing else names this
    /// file for the page to ask them.
    pub fn joining(module: &'static str, operations_name: &'static str) -> Self {
        Self {
            joined: Some(module),
            ..Self::new(operations_name)
        }
    }

    /// `T` is declared by the generated file `from`.
    #[must_use]
    pub fn import<T: TS + 'static>(mut self, from: &'static str) -> Self {
        let name = T::ident(&self.config);
        self.seen.insert(name.clone(), TypeId::of::<T>());
        self.imports.entry(from).or_default().push(name);
        self
    }

    /// `T`, which operations of several domains share.
    #[must_use]
    pub fn shared<T: TS + 'static>(mut self) -> Self {
        self.declare::<T>();
        self
    }

    /// The codes of `Failure` as the type `name`, for codes that belong to no one operation.
    #[must_use]
    pub fn codes<Failure: FailureCode>(mut self, name: &'static str, summary: &str) -> Self {
        let union = union_of::<Failure>();
        let declaration = format!("/**\n * {summary}\n */\nexport type {name} = {union};\n");
        self.declarations.insert(name.to_string(), declaration);
        self
    }

    #[must_use]
    pub fn query<Q: Query<Input: TS + 'static, Output: TS + 'static>>(self) -> Self {
        self.operation::<Q, Q::Input, Q::Output, Q::Failure>("query")
    }

    #[must_use]
    pub fn fetch<F: Fetch<Input: TS + 'static, Output: TS + 'static>>(self) -> Self {
        self.operation::<F, F::Input, F::Output, F::Failure>("fetch")
    }

    #[must_use]
    pub fn cue<C: Cue<Input: TS + 'static>>(self) -> Self {
        self.operation::<C, C::Input, (), C::Failure>("cue")
    }

    #[must_use]
    pub fn act<A: Act<Input: TS + 'static, Shown: TS + 'static, Did: TS + 'static>>(
        mut self,
    ) -> Self {
        self.reach::<A::Input>();
        self.reach::<A::Shown>();
        self.reach::<A::Did>();
        let (input, shown, did) = (
            A::Input::name(&self.config),
            A::Shown::name(&self.config),
            A::Did::name(&self.config),
        );
        let code = union_of::<A::Failure>();
        self.row::<A>(&format!(
            "kind: 'act'; input: {input}; shown: {shown}; did: {did}; code: {code}"
        ))
    }

    /// The names of the operations, sorted.
    pub fn names(&self) -> Vec<&'static str> {
        self.operations.keys().copied().collect()
    }

    /// The whole file; `command` is what writes it again.
    pub fn text(&self, command: &str) -> String {
        let mut parts = vec![format!(
            "// Generated from the Rust types; do not edit. Regenerate with\n// `{command}`.\n"
        )];
        let is_named = |name: &String| {
            let mut texts = self.declarations.values().chain(self.operations.values());
            texts.any(|text| words_of(text).any(|word| word == name))
        };
        for (from, names) in &self.imports {
            let names: Vec<_> = names
                .iter()
                .filter(|name| is_named(name))
                .cloned()
                .collect();
            if names.is_empty() {
                continue;
            }
            let names = names.join(", ");
            parts.push(format!("import type {{ {names} }} from '{from}';\n"));
        }
        if !self.operations.is_empty() {
            let rows: String = self.operations.values().map(String::as_str).collect();
            let name = self.operations_name;
            parts.push(match self.joined {
                None => format!("export interface {name} {{\n{rows}}}\n"),
                Some(module) => {
                    let rows = rows.replace("\n  ", "\n    ");
                    format!(
                        "declare module '{module}' {{\n  interface {name} {{\n  {rows}  }}\n}}\n"
                    )
                }
            });
        }
        parts.extend(self.declarations.values().cloned());
        let mut text = String::new();
        for line in parts.join("\n").lines() {
            text.push_str(line.trim_end());
            text.push('\n');
        }
        text
    }

    fn operation<
        Asked: Operation,
        Input: TS + 'static,
        Output: TS + 'static,
        Failure: FailureCode,
    >(
        mut self,
        kind: &str,
    ) -> Self {
        self.reach::<Input>();
        self.reach::<Output>();
        let input = Input::name(&self.config);
        let output = Output::name(&self.config);
        let code = union_of::<Failure>();
        self.row::<Asked>(&format!(
            "kind: '{kind}'; input: {input}; output: {output}; code: {code}"
        ))
    }

    fn row<Asked: Operation>(mut self, fields: &str) -> Self {
        let (name, summary) = (Asked::NAME, Asked::SUMMARY);
        assert!(
            is_one_sentence(summary),
            "the summary of {name} is one sentence on one line that ends in a full stop, without `*/`: {summary:?}"
        );
        let row = format!("  /** {summary} */\n  {name}: {{ {fields} }};\n");
        self.operations.insert(name, row);
        self
    }

    /// Declares `T` and, for an `Option` or a list, which have no declaration, what it holds.
    fn reach<T: TS + 'static + ?Sized>(&mut self) {
        self.declare::<T>();
        T::visit_generics(&mut Declares(self));
    }

    fn declare<T: TS + 'static + ?Sized>(&mut self) {
        if T::output_path().is_none() {
            return;
        }
        let name = T::ident(&self.config);
        let this = TypeId::of::<T>();
        if let Some(first) = self.seen.insert(name.clone(), this) {
            assert!(first == this, "two Rust types reach the page as {name}");
            return;
        }
        let docs = T::docs().unwrap_or_default();
        let declaration = format!("{docs}export {}\n", T::decl(&self.config));
        self.declarations.insert(name, declaration);
        T::visit_dependencies(&mut Declares(self));
    }
}

/// `'log-changed' | 'log-unreadable'`, or `never` for a failure that cannot be.
fn union_of<Failure: FailureCode>() -> String {
    let codes: Vec<_> = Failure::codes()
        .into_iter()
        .map(|code| format!("'{code}'"))
        .collect();
    if codes.is_empty() {
        "never".to_string()
    } else {
        codes.join(" | ")
    }
}

fn words_of(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
}

fn is_one_sentence(text: &str) -> bool {
    text.len() > 1
        && text.ends_with('.')
        && !text.contains(['\n', '\r'])
        && !text.contains(". ")
        && !text.contains("*/")
}

struct Declares<'a>(&'a mut PageTypes);

impl TypeVisitor for Declares<'_> {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        self.0.declare::<T>();
    }
}
