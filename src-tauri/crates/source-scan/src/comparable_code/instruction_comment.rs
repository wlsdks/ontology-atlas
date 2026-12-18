//! The comments a compiler, a test runner or an interpreter reads as an instruction. Changing one
//! can change what runs, so each stays code.

use crate::source_language::SourceLanguage;

const SCRIPT_TAGS: [&str; 8] = [
    "vitest-environment",
    "jest-environment",
    "ts-nocheck",
    "ts-check",
    "jsx",
    "jsxImportSource",
    "jsxRuntime",
    "flow",
];

/// Whether `comment` instructs a tool of `language`; `opens_file` when it is the file's first text.
pub(super) fn is_instruction(language: SourceLanguage, comment: &str, opens_file: bool) -> bool {
    match language {
        SourceLanguage::TypeScript | SourceLanguage::Tsx | SourceLanguage::JavaScript => {
            instructs_script(comment)
        }
        SourceLanguage::Python => {
            (opens_file && comment.starts_with("#!")) || instructs_python(comment)
        }
        SourceLanguage::Go => comment
            .strip_prefix("//")
            .is_some_and(|rest| rest.starts_with("go:") || rest.trim_start().starts_with("+build")),
        SourceLanguage::Java | SourceLanguage::Kotlin | SourceLanguage::Rust => false,
    }
}

/// `/// <reference ...`, `// @ts-nocheck` and kin.
fn instructs_script(comment: &str) -> bool {
    let Some(rest) = comment.strip_prefix("//") else {
        return false;
    };
    if let Some(reference) = rest.strip_prefix('/') {
        return reference.trim_start().starts_with('<');
    }
    let Some(tag) = rest.trim_start().strip_prefix('@') else {
        return false;
    };
    let is_name = |ch: char| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_';
    let name = tag.split(|ch| !is_name(ch)).next().unwrap_or_default();
    SCRIPT_TAGS.contains(&name)
}

fn instructs_python(comment: &str) -> bool {
    comment
        .strip_prefix('#')
        .map(str::trim_start)
        .is_some_and(|rest| rest.starts_with("type:") || is_editor_or_coding_line(rest))
}

pub(super) fn instructs_ruby(comment: &str) -> bool {
    comment
        .strip_prefix('#')
        .map(str::trim_start)
        .is_some_and(|rest| {
            rest.starts_with("frozen_string_literal")
                || is_editor_or_coding_line(rest.strip_prefix("en").unwrap_or(rest))
        })
}

fn is_editor_or_coding_line(rest: &str) -> bool {
    ["-*-", "vi:", "vim:", "ex:", "coding:", "coding="]
        .iter()
        .any(|mark| rest.starts_with(mark))
}
