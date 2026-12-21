//! A source file reduced to what can change its behaviour, so two versions of a file can be asked
//! whether only comments, layout or the places modules are imported from changed between them.
//!
//! A language with a grammar is read from its syntax tree: the tree without its comments, every
//! literal byte for byte, and each script import or Rust `use` reduced to the names it brings in
//! ([`imports`], sorted, with the module it names left out). A language whose comments and quotes
//! are known by their marks alone is read by them ([`by_marks`], [`yaml`]). Any other file is
//! compared by its lines without trailing space or blank lines. Reading errs toward "changed": a
//! comment a tool reads as an instruction stays, and a file that cannot be read with certainty
//! compares by its lines.

mod by_marks;
mod imports;
mod instruction_comment;
mod yaml;

use std::fmt::Write as _;

use tree_sitter::Node;

use crate::bounded_parse::{ParseLimits, ParsedSource, ScopedVisitor, Visit, parse_bounded};
use crate::source_language::{SourceLanguage, extension_of};

/// The largest file read as a tree; a larger one compares by its lines.
const MAX_COMPARED_BYTES: usize = 1024 * 1024;

fn is_comment(kind: &str) -> bool {
    matches!(
        kind,
        "comment" | "line_comment" | "block_comment" | "multiline_comment" | "doc_comment"
    ) || kind.ends_with("_comment")
}

fn is_string_part(kind: &str) -> bool {
    kind.contains("string")
}

/// `{/* why */}` between tags: braces that hold nothing but comments.
fn is_comment_between_tags(node: Node<'_>) -> bool {
    node.kind() == "jsx_expression"
        && node.named_child_count() > 0
        && node
            .named_children(&mut node.walk())
            .all(|child| is_comment(child.kind()))
}

/// The C code a Go file hands to cgo is written in the comment above this import.
fn is_cgo_import(language: SourceLanguage, node: Node<'_>, text: &str) -> bool {
    language == SourceLanguage::Go && node.kind() == "import_spec" && text.ends_with("\"C\"")
}

/// Text between two tags with each run of space that holds a line break read as one break, as the
/// page reads it.
fn joined_lines(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(char::is_whitespace) {
        let (before, from_space) = rest.split_at(start);
        let end = from_space
            .find(|ch: char| !ch.is_whitespace())
            .unwrap_or(from_space.len());
        let (space, after) = from_space.split_at(end);
        out.push_str(before);
        out.push_str(if space.contains('\n') { "\n" } else { space });
        rest = after;
    }
    out.push_str(rest);
    out
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
struct Flattener<'text> {
    parsed: &'text ParsedSource<'text>,
    out: String,
    imports: Vec<String>,
    /// Up to where the text is in `out`, or left out on purpose.
    read_to: usize,
    /// The string literals around the node in front, where a space is text.
    open_strings: usize,
    /// The node just shown was read whole, so leaving it closes nothing.
    was_read_whole: bool,
    follows_entity: bool,
    /// A line break between tags, which only an entity beside it (`&amp;`) turns into a space.
    skipped_break: bool,
    /// The part being read that the grammar could not place, and the line the last one ended on.
    open_errors: usize,
    error_line: Option<usize>,
    is_unreadable: bool,
}

impl Flattener<'_> {
    fn write(&mut self, kind: &str, text: &str) {
        let is_entity = kind == "html_character_reference";
        if self.skipped_break && is_entity {
            self.out.push_str("break ");
        }
        self.skipped_break = false;
        self.follows_entity = is_entity;
        let _ = write!(self.out, "{kind}:{text} ");
    }

    /// Some grammars name no node for part of a literal; that part is code all the same.
    fn read_up_to(&mut self, offset: usize) {
        if let Some(unnamed) = self.parsed.text().get(self.read_to..offset)
            && !unnamed.is_empty()
        {
            if self.open_strings > 0 || !unnamed.trim().is_empty() {
                self.write("text", unnamed);
            } else if unnamed.contains('\n') {
                self.skip_break();
            }
        }
        self.read_to = self.read_to.max(offset);
    }

    fn skip_break(&mut self) {
        if std::mem::take(&mut self.follows_entity) {
            self.out.push_str("break ");
        } else {
            self.skipped_break = true;
        }
    }

    /// A comment where the grammar lost its place may be the text of a string it did not see open.
    fn may_be_text(&self, comment: Node<'_>) -> bool {
        self.open_errors > 0 || self.error_line == Some(comment.start_position().row)
    }

    fn whole(&mut self, node: Node<'_>) -> Visit {
        self.read_to = node.end_byte();
        self.was_read_whole = true;
        Visit::Over
    }

    fn text_between_tags(&mut self, text: &str) {
        let text = joined_lines(text);
        if text == "\n" {
            self.skip_break();
        } else {
            self.write("jsx_text", &text);
        }
    }
}

impl<'tree, 'text> ScopedVisitor<'tree> for Flattener<'text>
where
    'text: 'tree,
{
    fn enter(&mut self, node: Node<'tree>) -> Visit {
        let kind = node.kind();
        let language = self.parsed.language();
        let text = self.parsed.text_of(node);
        self.read_up_to(node.start_byte());
        if node.is_error() || node.is_missing() {
            self.error_line = Some(node.end_position().row);
        }
        if is_comment(kind) {
            if self.may_be_text(node)
                || instruction_comment::is_instruction(language, text, node.start_byte() == 0)
            {
                self.write(kind, text);
            }
            return self.whole(node);
        }
        if is_comment_between_tags(node) {
            return self.whole(node);
        }
        if is_cgo_import(language, node, text) {
            self.is_unreadable = true;
            return Visit::Stop;
        }
        if let Some(names) = imports::names_brought_in(self.parsed, node) {
            self.imports.extend(names);
            return self.whole(node);
        }
        if kind == "jsx_text" {
            self.text_between_tags(text);
            return self.whole(node);
        }
        if node.child_count() == 0 {
            self.write(kind, text);
            return self.whole(node);
        }
        let _ = write!(self.out, "{kind}( ");
        self.open_strings += usize::from(is_string_part(kind));
        self.open_errors += usize::from(node.is_error());
        Visit::Into
    }

    fn leave(&mut self, node: Node<'tree>) {
        if std::mem::take(&mut self.was_read_whole) {
            return;
        }
        self.read_up_to(node.end_byte());
        self.open_strings -= usize::from(is_string_part(node.kind()));
        self.open_errors -= usize::from(node.is_error());
        self.out.push_str(") ");
    }
}

fn exact_lines(source: &str) -> String {
    source
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn by_tree(source: &str, language: SourceLanguage) -> Option<String> {
    let limits = ParseLimits::for_imports(MAX_COMPARED_BYTES);
    let parsed = parse_bounded(language, source, limits).ok()?;
    let mut flattener = Flattener {
        parsed: &parsed,
        out: String::new(),
        imports: Vec::new(),
        read_to: 0,
        open_strings: 0,
        was_read_whole: false,
        follows_entity: false,
        skipped_break: false,
        open_errors: 0,
        error_line: None,
        is_unreadable: false,
    };
    parsed.walk_scoped(&mut flattener).ok()?;
    if flattener.is_unreadable {
        return None;
    }
    let Flattener {
        out, mut imports, ..
    } = flattener;
    if imports.is_empty() {
        return Some(out);
    }
    imports.sort();
    Some(format!("{out}\n\0imports\n{}", imports.join("\n")))
}

/// `text` of the file named `file_name`, reduced as the module comment says.
pub fn comparable_code(text: &str, file_name: &str) -> String {
    let source = text.replace("\r\n", "\n").replace('\r', "\n");
    let extension = extension_of(file_name).map_or_default(str::to_ascii_lowercase);
    let reduced = match extension.as_str() {
        ".yml" | ".yaml" => yaml::reduced(&source),
        // A Kotlin script has Kotlin's grammar, though its imports are not scanned.
        ".kts" => by_tree(&source, SourceLanguage::Kotlin),
        extension => match SourceLanguage::of_extension(extension) {
            Some(language) => by_tree(&source, language),
            None => by_marks::reduced(&source, extension),
        },
    };
    reduced.unwrap_or_else(|| exact_lines(&source))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_or_the_layout_does_not_change_a_script_but_a_literal_does() {
        let before = "// header\nexport function a(x) {\n  return x + 1; /* inc */\n}\n";
        let after = "export function a( x ) { return x +\n 1; }\n";
        assert_eq!(
            comparable_code(before, "a.ts"),
            comparable_code(after, "a.ts")
        );
        let changed = "export function a(x) { return x + 2; }\n";
        assert_ne!(
            comparable_code(before, "a.ts"),
            comparable_code(changed, "a.ts")
        );
        let string_before = "const s = 'a  b';\n";
        let string_after = "const s = 'a b';\n";
        assert_ne!(
            comparable_code(string_before, "a.ts"),
            comparable_code(string_after, "a.ts")
        );
    }

    #[test]
    fn moving_the_module_an_import_names_is_not_a_change_but_a_new_name_is() {
        let before = "import { a, b } from './old/place';\nexport const c = a;\n";
        let moved = "import { b, a } from './new/place';\nexport const c = a;\n";
        let renamed = "import { a, z } from './old/place';\nexport const c = a;\n";
        assert_eq!(
            comparable_code(before, "x.ts"),
            comparable_code(moved, "x.ts")
        );
        assert_ne!(
            comparable_code(before, "x.ts"),
            comparable_code(renamed, "x.ts")
        );
    }

    #[test]
    fn a_file_without_a_grammar_is_compared_by_its_lines() {
        assert_eq!(
            comparable_code("a  \n\n b\r\n", "notes.txt"),
            comparable_code("a\n b\n", "notes.txt")
        );
        assert_ne!(
            comparable_code("a\n", "notes.txt"),
            comparable_code("a\n# c\n", "notes.txt")
        );
    }

    #[track_caller]
    fn assert_same(file: &str, before: &str, after: &str) {
        assert_eq!(comparable_code(before, file), comparable_code(after, file));
    }

    #[track_caller]
    fn assert_changed(file: &str, before: &str, after: &str) {
        assert_ne!(comparable_code(before, file), comparable_code(after, file));
    }

    #[test]
    fn a_comment_a_tool_reads_is_code() {
        assert_changed("a.ts", "// @ts-nocheck\na();", "a();");
        assert_changed("a.py", "x = [] # type: int\n", "x = []\n");
        assert_changed("a.py", "#!/usr/bin/env python3\na()\n", "a()\n");
        assert_changed("a.go", "//go:build linux\npackage a\n", "package a\n");
        assert_changed(
            "a.go",
            "package a\n// int a;\nimport \"C\"\n",
            "package a\n// int b;\nimport \"C\"\n",
        );
    }

    #[test]
    fn the_text_a_grammar_names_no_node_for_is_code() {
        assert_changed("a.py", "s = 'old\\n'\n", "s = 'new\\n'\n");
        assert_changed("a.py", "s = '\\n  \\n'\n", "s = '\\n \\n'\n");
    }

    #[test]
    fn a_comment_where_the_grammar_lost_its_place_stays_and_one_elsewhere_goes() {
        assert_changed(
            "a.ts",
            "const a = \"open // one\n",
            "const a = \"open // two\n",
        );
        // The grammar does not read `typeof import(...)` as a type argument.
        let call = "const a = load<typeof import('./x')>();\n";
        assert_same(
            "a.ts",
            &format!("{call}// one\nb();\n"),
            &format!("{call}b();\n"),
        );
    }

    #[test]
    fn only_a_script_import_and_a_rust_use_leave_out_the_module() {
        assert_changed("a.go", "import \"fmt\"\n", "import \"log\"\n");
        assert_changed("a.py", "from a import b\n", "from b import a\n");
        assert_changed("A.java", "import a.B;", "import b.B;");
        assert_changed("a.ts", "import a from './x'", "import { a } from './x'");
        assert_changed("a.ts", "import './x'", "export * from './x'");
        assert_changed("a.rs", "use a::{b, c as d};", "use a::{b, c};");
        assert_same(
            "a.rs",
            "use a::b;\nuse a::c::{self, d};",
            "use {x::c::d, x::c, y::b};",
        );
    }

    #[test]
    fn a_comment_between_tags_and_the_layout_of_a_page_go() {
        let page = |children: &str| format!("const a = <p>{children}</p>;\n");
        assert_same("a.tsx", &page("\n  {/* why */}\n  <b/>\n"), &page("<b/>"));
        assert_changed("a.tsx", &page("&lt;\n  &gt;"), &page("&lt;&gt;"));
        assert_changed("a.tsx", &page("a b"), &page("a  b"));
    }
}
