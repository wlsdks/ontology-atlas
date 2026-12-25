//! Where a declaration ends and which declaration a symbol names. A syntax tree says where; for a
//! language read line by line, a declaration runs to the line before the next one at its own indent
//! or shallower, trailing blank lines left off.

use crate::file_outline::{OutlineDeclaration, OutlineKind};
use crate::source_lines::{Lines, indent_at};

/// Which neighbours end a declaration whose own end is not known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ends {
    /// Any listed declaration, a re-export or a heading too.
    AtAnyDeclaration,
    /// Only a declaration of code.
    AtCode,
}

/// The last line of `declaration`.
pub fn declaration_end(
    lines: Lines<'_>,
    declarations: &[OutlineDeclaration],
    declaration: &OutlineDeclaration,
    ends: Ends,
) -> usize {
    if let Some(last_line) = declaration.last_line {
        return last_line.min(lines.len());
    }
    let indent = indent_at(lines, declaration.line);
    let next = declarations.iter().find(|candidate| {
        candidate.line > declaration.line
            && (ends == Ends::AtAnyDeclaration || candidate.kind.is_code())
            && indent_at(lines, candidate.line) <= indent
    });
    let mut end = next.map_or(lines.len(), |next| next.line - 1);
    while end > declaration.line
        && end
            .checked_sub(1)
            .and_then(|index| lines.get(index))
            .is_none_or(|line| line.trim().is_empty())
    {
        end -= 1;
    }
    end
}

/// Whether a declaration answers to `name`: exactly, or as `Receiver.name` (Go methods).
pub fn declares(declaration: &OutlineDeclaration, name: &str) -> bool {
    declaration.name == name
        || declaration
            .name
            .strip_suffix(name)
            .is_some_and(|before| before.ends_with('.'))
}

/// The name a caller writes for a declaration: `total` for `Cart.total`.
pub fn last_name(name: &str) -> &str {
    name.rsplit('.').next().unwrap_or(name)
}

/// The type a declaration is a body of: `Cart` for `Cart`, for the Rust blocks `Cart<T>` and
/// `fmt::Display for shop::Cart<T>`.
fn owner_named_by(name: &str) -> &str {
    let subject = name
        .rsplit_once(" for ")
        .map_or(name, |(_, subject)| subject);
    let path = subject.split(['<', ' ']).next().unwrap_or(subject);
    path.rsplit("::").next().unwrap_or(path)
}

/// The declaration a symbol names. An exact name wins (Go outlines `Node.Subscribe`); `Owner.member`
/// otherwise finds the member inside its owner (Python, TypeScript) or in any block that adds to it
/// (a Rust `impl`, a part of a C# class); a bare name also finds a Go
/// method declared on any receiver. Among several (typing overloads before the implementation),
/// the one with the longest body.
pub fn find_declaration<'a>(
    lines: Lines<'_>,
    declarations: &'a [OutlineDeclaration],
    symbol: &str,
) -> Option<&'a OutlineDeclaration> {
    let code: Vec<&OutlineDeclaration> = declarations
        .iter()
        .filter(|declaration| declaration.kind.is_code())
        .collect();
    let extent = |declaration: &OutlineDeclaration| {
        declaration_end(lines, declarations, declaration, Ends::AtAnyDeclaration)
            .saturating_sub(declaration.line)
    };
    let longest = |candidates: Vec<&'a OutlineDeclaration>| {
        candidates.into_iter().fold(
            None,
            |best: Option<&OutlineDeclaration>, candidate| match best {
                Some(held) if extent(candidate) <= extent(held) => Some(held),
                _ => Some(candidate),
            },
        )
    };
    let exact: Vec<&OutlineDeclaration> = code
        .iter()
        .copied()
        .filter(|declaration| declaration.name == symbol)
        .collect();
    if !exact.is_empty() {
        return longest(exact);
    }
    if let Some((owner, member)) = symbol.split_once('.') {
        let bodies: Vec<(usize, usize)> = code
            .iter()
            .filter(|declaration| owner_named_by(&declaration.name) == owner)
            .map(|body| {
                let end = declaration_end(lines, declarations, body, Ends::AtAnyDeclaration);
                (body.line, end)
            })
            .collect();
        return longest(
            code.iter()
                .copied()
                .filter(|declaration| {
                    declaration.name == member
                        && bodies.iter().any(|(first, last)| {
                            declaration.line > *first && declaration.line <= *last
                        })
                })
                .collect(),
        );
    }
    let methods: Vec<&OutlineDeclaration> = code
        .iter()
        .copied()
        .filter(|declaration| declares(declaration, symbol))
        .collect();
    match methods.as_slice() {
        [only] => Some(only),
        _ => None,
    }
}

/// The class a member is declared in by indentation (Python, TypeScript), or `None`.
pub fn enclosing_class<'a>(
    lines: Lines<'_>,
    declarations: &'a [OutlineDeclaration],
    declaration: &OutlineDeclaration,
) -> Option<&'a OutlineDeclaration> {
    let indent = indent_at(lines, declaration.line);
    if indent == 0 {
        return None;
    }
    let mut best: Option<&OutlineDeclaration> = None;
    for candidate in declarations {
        if candidate.line >= declaration.line
            || candidate.kind != OutlineKind::Class
            || indent_at(lines, candidate.line) >= indent
        {
            continue;
        }
        if declaration_end(lines, declarations, candidate, Ends::AtCode) < declaration.line {
            continue;
        }
        if best.is_none_or(|held| candidate.line > held.line) {
            best = Some(candidate);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::file_outline::outline_file;
    use crate::source_lines::SourceLines;

    #[test]
    fn a_symbol_finds_its_longest_declaration_and_a_member_is_found_inside_its_owner() {
        let text = "class Cart:\n    def total(self):\n        return 1\n\n    def add(self):\n        pass\n\ndef total():\n    a = 1\n    return a\n";
        let cut = SourceLines::new(text);
        let lines = cut.lines();
        let outline = outline_file(text, "cart.py");
        let top = find_declaration(lines, &outline.declarations, "total").expect("total");
        assert_eq!(top.line, 8);
        let member = find_declaration(lines, &outline.declarations, "Cart.total").expect("member");
        assert_eq!(member.line, 2);
        assert_eq!(
            declaration_end(lines, &outline.declarations, member, Ends::AtAnyDeclaration),
            3,
            "the blank line after the body is not part of it"
        );
        assert!(find_declaration(lines, &outline.declarations, "missing").is_none());
    }

    #[test]
    fn a_php_method_runs_to_the_line_before_the_next_method_at_its_indent() {
        let text = "<?php\nclass InventoryService\n{\n\tpublic function AddItem($id)\n\t{\n\t\treturn $id;\n\t}\n\n\tpublic function RemoveItem($id)\n\t{\n\t}\n}\n";
        let cut = SourceLines::new(text);
        let lines = cut.lines();
        let outline = outline_file(text, "InventoryService.php");
        let method = find_declaration(lines, &outline.declarations, "AddItem").expect("method");
        assert_eq!(method.line, 4);
        assert_eq!(
            declaration_end(lines, &outline.declarations, method, Ends::AtAnyDeclaration),
            7
        );
        let member = find_declaration(lines, &outline.declarations, "InventoryService.RemoveItem");
        assert_eq!(member.map(|found| found.line), Some(9));
    }

    #[test]
    fn a_body_holds_nothing_that_stands_between_it_and_the_next_declaration() {
        for (path, text, last) in [
            (
                "a.js",
                "function run() {\n  go();\n}\nregister(other());\nfunction next() {}\n",
                3,
            ),
            (
                "a.py",
                "def run():\n    go()\n\nif __name__ == \"__main__\":\n    other()\n",
                2,
            ),
            (
                "a.rs",
                "fn run() {\n    go();\n}\n\n/// Of the next.\n#[test]\nfn next() {}\n",
                3,
            ),
        ] {
            let cut = SourceLines::new(text);
            let outline = outline_file(text, path);
            let run = find_declaration(cut.lines(), &outline.declarations, "run").expect("run");
            let end = declaration_end(cut.lines(), &outline.declarations, run, Ends::AtCode);
            assert_eq!(end, last, "{path}");
        }
    }

    #[test]
    fn a_member_is_found_in_every_block_of_its_owner() {
        let text = "struct Cart<T>(T);\nimpl<T> Cart<T> {\n    fn add() {}\n    fn total() {}\n}\nimpl<T> fmt::Display for Cart<T> {\n    fn fmt() {}\n}\nimpl Other {\n    fn gone() {}\n}\n";
        let cut = SourceLines::new(text);
        let outline = outline_file(text, "cart.rs");
        let line_of = |symbol| {
            find_declaration(cut.lines(), &outline.declarations, symbol).map(|found| found.line)
        };
        assert_eq!(line_of("Cart.total"), Some(4));
        assert_eq!(line_of("Cart.fmt"), Some(7));
        assert_eq!(line_of("Cart.gone"), None);
    }
}
