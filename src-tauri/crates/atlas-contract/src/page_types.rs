//! The TypeScript file of one domain: every type its operations take or answer, and a map from
//! each operation's name to its kind, input, output and own failure codes. The rows join the page's
//! maps of every operation, act and stream by themselves, so no shared file names a domain.

use std::any::TypeId;
use std::collections::BTreeMap;

use ts_rs::{Config, TS, TypeVisitor};

use crate::{Act, Cue, FailureCode, Fetch, Operation, Query, Stream};

/// The page's module that declares `Operations`, `Acts` and `Streams`, empty.
const CLIENT: &str = "@/shared/lib/atlas-client/call";

/// What a file says so far. Each part is in name order: `ts-rs` keeps what a type depends on in a
/// set whose order changes from one build to the next.
pub struct PageTypes {
    config: Config,
    imports: BTreeMap<&'static str, Vec<String>>,
    seen: BTreeMap<String, TypeId>,
    declarations: BTreeMap<String, String>,
    operations: BTreeMap<&'static str, String>,
    acts: BTreeMap<&'static str, String>,
    streams: BTreeMap<&'static str, String>,
}

impl Default for PageTypes {
    fn default() -> Self {
        Self {
            config: Config::new().with_large_int("number"),
            imports: BTreeMap::new(),
            seen: BTreeMap::new(),
            declarations: BTreeMap::new(),
            operations: BTreeMap::new(),
            acts: BTreeMap::new(),
            streams: BTreeMap::new(),
        }
    }
}

impl PageTypes {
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
        let fields =
            format!("kind: 'act'; input: {input}; shown: {shown}; did: {did}; code: {code}");
        self.acts.insert(A::NAME, row_of::<A>(&fields));
        self
    }

    #[must_use]
    pub fn stream<S: Stream<Input: TS + 'static, Snapshot: TS + 'static, Item: TS + 'static>>(
        mut self,
    ) -> Self {
        self.reach::<S::Input>();
        self.reach::<S::Snapshot>();
        self.reach::<S::Item>();
        let (input, snapshot, item) = (
            S::Input::name(&self.config),
            S::Snapshot::name(&self.config),
            S::Item::name(&self.config),
        );
        let code = union_of::<S::Failure>();
        let fields = format!(
            "kind: 'stream'; input: {input}; snapshot: {snapshot}; item: {item}; code: {code}"
        );
        self.streams.insert(S::NAME, row_of::<S>(&fields));
        self
    }

    /// Of every kind, sorted.
    pub fn names(&self) -> Vec<&'static str> {
        let rows = [&self.operations, &self.acts, &self.streams];
        let mut names: Vec<_> = rows.into_iter().flat_map(BTreeMap::keys).copied().collect();
        names.sort_unstable();
        names
    }

    /// The whole file; `command` is what writes it again.
    pub fn text(&self, command: &str) -> String {
        let mut parts = vec![format!(
            "// Generated from the Rust types; do not edit. Regenerate with\n// `{command}`.\n"
        )];
        let is_named = |name: &String| {
            let rows = [&self.operations, &self.acts, &self.streams];
            let rows = rows.into_iter().flat_map(BTreeMap::values);
            let mut texts = self.declarations.values().chain(rows);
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
        parts.extend(self.joined_rows());
        parts.extend(self.declarations.values().cloned());
        let mut text = String::new();
        for line in parts.join("\n").lines() {
            text.push_str(line.trim_end());
            text.push('\n');
        }
        text
    }

    /// What the file adds to the page's maps, or `None` where it holds types alone.
    fn joined_rows(&self) -> Option<String> {
        let maps: String = [
            ("Operations", &self.operations),
            ("Acts", &self.acts),
            ("Streams", &self.streams),
        ]
        .into_iter()
        .filter(|(_, rows)| !rows.is_empty())
        .map(|(name, rows)| {
            let rows: String = rows.values().map(String::as_str).collect();
            format!("  interface {name} {{\n{rows}  }}\n")
        })
        .collect();
        (!maps.is_empty()).then(|| format!("declare module '{CLIENT}' {{\n{maps}}}\n"))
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
        let fields = format!("kind: '{kind}'; input: {input}; output: {output}; code: {code}");
        self.operations
            .insert(Asked::NAME, row_of::<Asked>(&fields));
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

fn row_of<Asked: Operation>(fields: &str) -> String {
    let (name, summary) = (Asked::NAME, Asked::SUMMARY);
    assert!(
        is_one_sentence(summary),
        "the summary of {name} is one sentence on one line that ends in a full stop, without `*/`: {summary:?}"
    );
    format!("    /** {summary} */\n    {name}: {{ {fields} }};\n")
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
