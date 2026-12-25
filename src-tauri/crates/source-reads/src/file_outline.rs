//! A file's declarations with their line numbers, whatever its language: from the syntax tree for
//! the eight languages `source-scan` parses, from headings for Markdown, and from a line scan for
//! the three languages with no grammar here (Ruby, C# and PHP). A language with none of these gets
//! no declarations and says so by its language word, `unknown`: "not outlined", never "no
//! declarations".

use std::sync::LazyLock;

use regex::Regex;
use repository_survey::{is_js_space, js_regex};

use crate::posix_path::extname;
use crate::source_lines::SourceLines;
use source_scan::{
    Declaration, DeclarationKind, OUTLINE_DECLARATION_LIMIT, SourceLanguage, outline_signature,
    outline_text,
};

const LINE_CHARACTERS: usize = 1000;

/// What a declaration is, in the words an outline row uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutlineKind {
    Class,
    Interface,
    Enum,
    Type,
    Function,
    Method,
    Struct,
    Const,
    Export,
    Section,
}

impl OutlineKind {
    pub fn word(self) -> &'static str {
        match self {
            Self::Class => "class",
            Self::Interface => "interface",
            Self::Enum => "enum",
            Self::Type => "type",
            Self::Function => "function",
            Self::Method => "method",
            Self::Struct => "struct",
            Self::Const => "const",
            Self::Export => "export",
            Self::Section => "section",
        }
    }

    /// A declaration of code: not a re-export and not a heading.
    pub fn is_code(self) -> bool {
        !matches!(self, Self::Export | Self::Section)
    }
}

impl From<DeclarationKind> for OutlineKind {
    fn from(kind: DeclarationKind) -> Self {
        match kind {
            DeclarationKind::Class => Self::Class,
            DeclarationKind::Interface => Self::Interface,
            DeclarationKind::Enum => Self::Enum,
            DeclarationKind::Type => Self::Type,
            DeclarationKind::Function => Self::Function,
            DeclarationKind::Method => Self::Method,
            DeclarationKind::Struct => Self::Struct,
            DeclarationKind::Const => Self::Const,
            DeclarationKind::Export => Self::Export,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutlineDeclaration {
    /// 1-based.
    pub line: usize,
    /// The line its text ends on; `None` from a line scanner, which does not see it.
    pub last_line: Option<usize>,
    pub kind: OutlineKind,
    pub name: String,
    pub signature: String,
}

impl From<Declaration> for OutlineDeclaration {
    fn from(declaration: Declaration) -> Self {
        Self {
            line: declaration.line,
            last_line: Some(declaration.last_line),
            kind: declaration.kind.into(),
            name: declaration.name,
            signature: declaration.signature,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileOutline {
    /// The language word an outline row names: `typescript`, `python`, `markdown`, `unknown`.
    pub language: &'static str,
    pub declarations: Vec<OutlineDeclaration>,
    /// The list stopped at its declaration ceiling, or a line too long to scan was skipped.
    pub truncated: bool,
}

enum Scanner {
    Tree(SourceLanguage),
    Markdown,
    Ruby,
    CSharp,
    Php,
}

fn language_of(path: &str) -> (&'static str, Option<Scanner>) {
    match extname(path).to_ascii_lowercase().as_str() {
        ".ts" | ".mts" | ".cts" => (
            "typescript",
            Some(Scanner::Tree(SourceLanguage::TypeScript)),
        ),
        ".tsx" => ("typescript", Some(Scanner::Tree(SourceLanguage::Tsx))),
        ".js" | ".jsx" | ".mjs" | ".cjs" => (
            "javascript",
            Some(Scanner::Tree(SourceLanguage::JavaScript)),
        ),
        ".py" | ".pyi" => ("python", Some(Scanner::Tree(SourceLanguage::Python))),
        ".go" => ("go", Some(Scanner::Tree(SourceLanguage::Go))),
        ".java" => ("java", Some(Scanner::Tree(SourceLanguage::Java))),
        ".kt" | ".kts" => ("kotlin", Some(Scanner::Tree(SourceLanguage::Kotlin))),
        ".rs" => ("rust", Some(Scanner::Tree(SourceLanguage::Rust))),
        ".md" | ".markdown" => ("markdown", Some(Scanner::Markdown)),
        ".rb" => ("ruby", Some(Scanner::Ruby)),
        ".cs" => ("csharp", Some(Scanner::CSharp)),
        ".php" => ("php", Some(Scanner::Php)),
        _ => ("unknown", None),
    }
}

/// Whether the declarations of `path` come from a line scanner and not from a syntax tree, so a
/// reader that has the survey's trees must still read the file for them.
pub fn is_line_scanned(path: &str) -> bool {
    matches!(
        language_of(path).1,
        Some(Scanner::Ruby | Scanner::CSharp | Scanner::Php)
    )
}

fn indent_of(line: &str) -> usize {
    line.chars()
        .take_while(|character| matches!(character, ' ' | '\t'))
        .count()
}

/// The declarations of `text`, read as the language of `path`.
pub fn outline_file(text: &str, path: &str) -> FileOutline {
    let (language, scanner) = language_of(path);
    let Some(scanner) = scanner else {
        return FileOutline {
            language,
            declarations: Vec::new(),
            truncated: false,
        };
    };
    match scanner {
        Scanner::Tree(tree_language) => {
            match outline_text(tree_language, text) {
                Ok(outline) => FileOutline {
                    language,
                    declarations: outline
                        .declarations
                        .into_iter()
                        .map(OutlineDeclaration::from)
                        .collect(),
                    truncated: outline.truncated,
                },
                // A file the parser could not finish in budget has no outline, and the row says it
                // stopped early.
                Err(_) => FileOutline {
                    language,
                    declarations: Vec::new(),
                    truncated: true,
                },
            }
        }
        Scanner::Markdown => scan_lines(text, language, markdown_sections),
        Scanner::Ruby => scan_lines(text, language, ruby_declarations),
        Scanner::CSharp => scan_lines(text, language, csharp_declarations),
        Scanner::Php => scan_lines(text, language, php_declarations),
    }
}

/// Lines split at `\r\n`, `\n` or `\r`, a line over [`LINE_CHARACTERS`] blanked.
fn scan_lines(
    text: &str,
    language: &'static str,
    scan: fn(&[&str], &mut Collector),
) -> FileOutline {
    let mut skipped = false;
    let cut = SourceLines::new(text);
    let lines: Vec<&str> = cut
        .lines()
        .iter()
        .map(|line| {
            let line = line.trim_end_matches(['\r', '\n']);
            if answer_format::utf16::len(line) > LINE_CHARACTERS {
                skipped = true;
                ""
            } else {
                line
            }
        })
        .collect();
    let mut collector = Collector::default();
    scan(&lines, &mut collector);
    FileOutline {
        language,
        declarations: collector.declarations,
        truncated: collector.truncated || skipped,
    }
}

#[derive(Default)]
struct Collector {
    declarations: Vec<OutlineDeclaration>,
    truncated: bool,
}

impl Collector {
    fn add(&mut self, index: usize, kind: OutlineKind, name: &str, line: &str) {
        if name.is_empty() {
            return;
        }
        if self.declarations.len() >= OUTLINE_DECLARATION_LIMIT {
            self.truncated = true;
            return;
        }
        self.declarations.push(OutlineDeclaration {
            line: index + 1,
            last_line: None,
            kind,
            name: name.to_string(),
            signature: outline_signature(line),
        });
    }
}

fn trim_js(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

static MARKDOWN_HEADING: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^(#{1,6})\s+(.*\S)\s*$"));

fn markdown_sections(lines: &[&str], out: &mut Collector) {
    let mut fenced = false;
    for (index, line) in lines.iter().enumerate() {
        let trimmed = trim_js(line);
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        if let Some(found) = MARKDOWN_HEADING.captures(trimmed)
            && let Some(title) = found.get(2)
        {
            out.add(index, OutlineKind::Section, title.as_str(), line);
        }
    }
}

static RUBY_DEF: LazyLock<Regex> =
    LazyLock::new(|| js_regex(r"^def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)"));
static RUBY_CLASS: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^class\s+([A-Za-z_][\w:]*)"));
static RUBY_MODULE: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^module\s+([A-Za-z_][\w:]*)"));

fn ruby_declarations(lines: &[&str], out: &mut Collector) {
    for (index, line) in lines.iter().enumerate() {
        let trimmed = trim_js(line);
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = indent_of(line);
        let class = RUBY_CLASS
            .captures(trimmed)
            .or_else(|| RUBY_MODULE.captures(trimmed));
        if let Some(name) = class.and_then(|found| found.get(1)) {
            out.add(index, OutlineKind::Class, name.as_str(), line);
            continue;
        }
        if let Some(name) = RUBY_DEF.captures(trimmed).and_then(|found| found.get(1)) {
            let kind = if indent == 0 {
                OutlineKind::Function
            } else {
                OutlineKind::Method
            };
            out.add(index, kind, name.as_str(), line);
        }
    }
}

static PHP_TYPE: LazyLock<Regex> = LazyLock::new(|| {
    js_regex(r"^(?:(?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+([A-Za-z_]\w*)")
});
/// A named `function`; a closure (`function (`) names nothing a read could ask for.
static PHP_FUNCTION: LazyLock<Regex> = LazyLock::new(|| {
    js_regex(
        r"^(?:(?:public|protected|private|static|abstract|final|readonly)\s+)*function\s+&?\s*([A-Za-z_]\w*)\s*\(",
    )
});

fn php_declarations(lines: &[&str], out: &mut Collector) {
    for (index, line) in lines.iter().enumerate() {
        let trimmed = trim_js(line);
        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with('#')
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
        {
            continue;
        }
        if let Some(found) = PHP_TYPE.captures(trimmed) {
            let kind = match found.get(1).map_or("", |word| word.as_str()) {
                "interface" => OutlineKind::Interface,
                "enum" => OutlineKind::Enum,
                _ => OutlineKind::Class,
            };
            if let Some(name) = found.get(2) {
                out.add(index, kind, name.as_str(), line);
            }
            continue;
        }
        if let Some(name) = PHP_FUNCTION
            .captures(trimmed)
            .and_then(|found| found.get(1))
        {
            let kind = if indent_of(line) == 0 {
                OutlineKind::Function
            } else {
                OutlineKind::Method
            };
            out.add(index, kind, name.as_str(), line);
        }
    }
}

/// Call-shaped words (`name(`) that are not declarations; without them `if (ready) {` is a method.
const NOT_A_DECLARATION: [&str; 20] = [
    "case",
    "catch",
    "do",
    "else",
    "fixed",
    "for",
    "foreach",
    "function",
    "if",
    "lock",
    "new",
    "return",
    "switch",
    "synchronized",
    "try",
    "unsafe",
    "using",
    "when",
    "while",
    "with",
];

static CSHARP_TYPE: LazyLock<Regex> = LazyLock::new(|| {
    js_regex(
        r"^(?:(?:public|private|protected|internal|static|sealed|abstract|partial|readonly|ref|file|unsafe|new)\s+)*(class|interface|enum|struct|record(?:\s+(?:class|struct))?)\s+([A-Za-z_]\w*)",
    )
});
static CSHARP_ATTRIBUTES: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^(?:\[[^\[\]]*\]\s*)+"));
static CSHARP_MEMBER_NAME: LazyLock<Regex> =
    LazyLock::new(|| js_regex(r"\b([A-Za-z_]\w*)\s*(?:<[^<>]*>\s*)?\("));
/// A name after at least one modifier or type, which no call has.
static CSHARP_TYPED_MEMBER: LazyLock<Regex> = LazyLock::new(|| {
    js_regex(
        r"^((?:[\w.?]+(?:<[^()]*>)?(?:\[[\s,]*\])*\??\s+)+)(?:[\w.]+\.)?([A-Za-z_]\w*)\s*(?:<[^<>()]*>\s*)?\(",
    )
});
static CSHARP_MEMBER_TAIL: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^[\w\s,.<>\[\]:?()]*$"));
/// Words that open a statement and stand before a call in it.
const CSHARP_STATEMENT_WORDS: [&str; 8] = [
    "await", "case", "else", "goto", "new", "return", "throw", "yield",
];
/// The most lines the parameters of one member are followed over.
const CSHARP_HEADER_LINES: usize = 40;

/// The member a line declares. Its header may run over several lines, and its body open on the
/// header's last line, on the next one, or be one expression.
fn csharp_member_name(lines: &[&str], index: usize) -> Option<String> {
    let first = trim_js(lines.get(index)?);
    let mut header = CSHARP_ATTRIBUTES.replace(first, "").into_owned();
    if !header.contains('(') {
        return None;
    }
    let mut last = index;
    while header.matches('(').count() > header.matches(')').count() {
        last += 1;
        if last - index >= CSHARP_HEADER_LINES {
            return None;
        }
        header.push(' ');
        header.push_str(trim_js(lines.get(last)?));
    }
    let typed_member = CSHARP_TYPED_MEMBER.captures(&header).and_then(|found| {
        let before = found.get(1)?.as_str().split_whitespace().next()?;
        let is_statement = CSHARP_STATEMENT_WORDS.contains(&before);
        (!is_statement).then(|| found.get(2).map(|name| name.as_str().to_string()))?
    });
    if typed_member.is_some() {
        return typed_member;
    }
    let opened = if let Some(opened) = header.strip_suffix('{') {
        opened
    } else {
        let next = lines.get(last + 1..)?.iter().map(|line| trim_js(line));
        next.into_iter()
            .find(|line| !line.is_empty())
            .filter(|line| *line == "{")?;
        &header
    };
    // Without a type before it only a constructor or a member after `;` on the line is left.
    let close = opened.rfind(')')?;
    if !CSHARP_MEMBER_TAIL.is_match(opened.get(close + 1..)?) {
        return None;
    }
    let from = opened
        .get(..close)
        .and_then(|before| before.rfind(';'))
        .map_or(0, |at| at + 1);
    CSHARP_MEMBER_NAME
        .captures(opened.get(from..close)?)
        .and_then(|found| found.get(1))
        .map(|name| name.as_str().to_string())
}

fn csharp_declarations(lines: &[&str], out: &mut Collector) {
    for (index, line) in lines.iter().enumerate() {
        let trimmed = trim_js(line);
        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
        {
            continue;
        }
        let declared = CSHARP_ATTRIBUTES.replace(trimmed, "");
        if let Some(found) = CSHARP_TYPE.captures(&declared) {
            let word = found.get(1).map_or("", |word| word.as_str());
            let kind = match word.split_whitespace().last() {
                Some("enum") => OutlineKind::Enum,
                Some("interface") => OutlineKind::Interface,
                Some("struct") => OutlineKind::Struct,
                _ => OutlineKind::Class,
            };
            if let Some(name) = found.get(2) {
                out.add(index, kind, name.as_str(), line);
            }
            continue;
        }
        if let Some(member) = csharp_member_name(lines, index)
            && !NOT_A_DECLARATION.contains(&member.as_str())
        {
            out.add(index, OutlineKind::Method, &member, line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_language_is_read_the_way_its_extension_says_and_an_unknown_one_lists_nothing() {
        let python = outline_file("class A:\n    def run(self):\n        pass\n", "a.py");
        assert_eq!(python.language, "python");
        assert_eq!(
            python
                .declarations
                .iter()
                .map(|d| (d.line, d.kind.word(), d.name.as_str()))
                .collect::<Vec<_>>(),
            [(1, "class", "A"), (2, "method", "run")]
        );
        let markdown = outline_file("# Title\n```\n# not\n```\n## Next\n", "README.md");
        assert_eq!(
            markdown
                .declarations
                .iter()
                .map(|d| d.name.as_str())
                .collect::<Vec<_>>(),
            ["Title", "Next"]
        );
        let ruby = outline_file("class Box\n  def open\n  end\nend\n", "box.rb");
        assert_eq!(ruby.declarations.len(), 2);
        let csharp = outline_file(
            "public class Cart {\n  public void Add(int x) {\n  }\n}\n",
            "Cart.cs",
        );
        assert_eq!(csharp.declarations.len(), 2);
        let unknown = outline_file("int main() {}", "main.c");
        assert_eq!(
            (unknown.language, unknown.declarations.len()),
            ("unknown", 0)
        );
    }

    #[test]
    fn a_php_file_lists_its_types_functions_and_methods_and_never_a_closure_or_a_comment() {
        let text = "<?php\n\nnamespace Shop\\Services;\n\n// function commented()\nfinal class InventoryService extends BaseService\n{\n\tpublic function AddItem(int $id, float $amount)\n\t{\n\t\t$log = function ($row) { return $row; };\n\t}\n\n\tprivate static function &locate($id)\n\t{\n\t}\n}\n\ninterface Printer {}\ntrait Audited {}\nenum Unit: string {}\nfunction helper() {}\n";
        let outline = outline_file(text, "services/InventoryService.php");
        assert_eq!(outline.language, "php");
        assert_eq!(
            outline
                .declarations
                .iter()
                .map(|d| (d.line, d.kind.word(), d.name.as_str()))
                .collect::<Vec<_>>(),
            [
                (6, "class", "InventoryService"),
                (8, "method", "AddItem"),
                (13, "method", "locate"),
                (18, "interface", "Printer"),
                (19, "class", "Audited"),
                (20, "enum", "Unit"),
                (21, "function", "helper"),
            ]
        );
        assert!(is_line_scanned("services/InventoryService.php"));
    }

    #[test]
    fn a_csharp_member_is_listed_however_its_body_is_written_and_a_statement_never_is() {
        let text = "\
[ApiController]
public partial class Cart : ICart
{
    private readonly List<int> rows = new();
    public Cart(
        ILogger<Cart> logger,
        object sender)
    {
        logger.Log(\"class Fake \");
    }
    [HttpGet(\"/total\")] public async Task<int> Total(int a, object sender)
    {
        foreach (Record record in rows)
        {
            Use(record);
        }
        var sum = Sum(rows);
        if (sum > 0)
        {
            return Sum(rows);
        }
        await Save(sum);
        return rows.Select(row => Twice(row)).Sum();
    }
    int Twice(int a) => a * 2;
    public bool IsOpen() {
        return true;
    }
}
public record struct Money(int Cents);
public interface ICart
{
    Task<int> Total(int a, object sender);
}
";
        let listed: Vec<(usize, String)> = outline_file(text, "Cart.cs")
            .declarations
            .into_iter()
            .map(|declaration| (declaration.line, declaration.name))
            .collect();
        let expected = [
            (2, "Cart"),
            (5, "Cart"),
            (11, "Total"),
            (25, "Twice"),
            (26, "IsOpen"),
            (30, "Money"),
            (31, "ICart"),
            (33, "Total"),
        ];
        let expected: Vec<(usize, String)> = expected
            .iter()
            .map(|(line, name)| (*line, (*name).to_string()))
            .collect();
        assert_eq!(listed, expected);
    }
}
