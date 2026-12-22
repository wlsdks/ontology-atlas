//! The text that replaces the source once its rules are nodes. It destroys nothing: the source's
//! frontmatter stays at the top byte for byte, since tools read a rule's scope there, every section
//! not absorbed is repeated verbatim below the notice, byte for byte from its heading line to its
//! last line holding more than white space, one blank line apart, and the original is kept in a
//! backup. The lines Atlas writes around them use the source's line break.

use answer_format::whitespace::trim;

use crate::absorption_plan::{AbsorptionPlan, Action};

pub fn slim_pointer(plan: &AbsorptionPlan) -> String {
    let absorbed: Vec<_> = plan
        .sections
        .iter()
        .filter(|s| s.action == Action::Absorb)
        .collect();
    let suggested: Vec<_> = plan
        .sections
        .iter()
        .filter(|s| s.action == Action::Suggest)
        .collect();
    let suspects: Vec<_> = plan
        .sections
        .iter()
        .filter(|s| s.injection.suspect())
        .collect();
    let kept: Vec<_> = plan
        .sections
        .iter()
        .filter(|s| s.action != Action::Absorb)
        .collect();

    let mut lines: Vec<String> = Vec::new();
    let title = plan.title.as_deref().filter(|title| !title.is_empty());
    lines.push(format!("# {}", title.unwrap_or(&plan.source_label)));
    lines.push(String::new());
    for notice in [
        "> **Absorbed into the ontology-atlas vault.** The sections below were",
        "> converted into typed vault nodes. Edit the vault, not this file, for",
        "> the sections that moved: this file is now a slim pointer.",
    ] {
        lines.push(notice.to_string());
    }
    lines.push(String::new());
    if !plan.intro.is_empty() {
        lines.push(plan.intro.clone());
        lines.push(String::new());
    }
    if !absorbed.is_empty() {
        lines.push("## Absorbed into the vault".to_string());
        lines.push(String::new());
        for section in &absorbed {
            lines.push(format!(
                "- **{}** \u{2192} `{}` (document \u{b7} role: policy)",
                section.heading,
                section.target_slug.as_deref().unwrap_or_default()
            ));
        }
        lines.push(String::new());
    }
    if !suggested.is_empty() {
        lines.push("## Suggested (not written: review before adding)".to_string());
        lines.push(String::new());
        for section in &suggested {
            lines.push(format!(
                "- **{}** \u{2192} candidate `{}` `{}`",
                section.heading,
                section.target_kind.unwrap_or_default(),
                section.target_slug.as_deref().unwrap_or_default()
            ));
        }
        lines.push(String::new());
    }
    if !suspects.is_empty() {
        lines.push(
            "## \u{26a0} Injection-suspect sections (excluded, kept below for human review)"
                .to_string(),
        );
        lines.push(String::new());
        for section in &suspects {
            lines.push(format!(
                "- **{}**: matched: {}",
                section.heading,
                section.injection.matches.join(", ")
            ));
        }
        lines.push(String::new());
    }
    if !kept.is_empty() {
        lines.push("---".to_string());
    }
    let mut copied =
        std::iter::once(&plan.frontmatter).chain(kept.iter().map(|section| &section.raw));
    let line_break = if copied.any(|text| text.contains("\r\n")) {
        "\r\n"
    } else {
        "\n"
    };
    let mut pointer = opening(&plan.frontmatter, line_break);
    pointer.push_str(&trim(&collapse_blank_runs(&lines.join("\n"))).replace('\n', line_break));
    for section in &kept {
        pointer.push_str(line_break);
        pointer.push_str(line_break);
        pointer.push_str(&section.raw);
    }
    pointer.push_str(line_break);
    pointer
}

/// The source's frontmatter and one blank line under it, or nothing.
fn opening(frontmatter: &str, line_break: &str) -> String {
    let mut opening = frontmatter.to_string();
    if !opening.is_empty() {
        if !opening.ends_with('\n') {
            opening.push_str(line_break);
        }
        opening.push_str(line_break);
    }
    opening
}

/// Three or more line breaks in a row become two, in the lines Atlas writes; a kept section is
/// appended after this, byte for byte.
fn collapse_blank_runs(text: &str) -> String {
    let mut collapsed = String::with_capacity(text.len());
    let mut run = 0usize;
    for character in text.chars() {
        if character == '\n' {
            run += 1;
            if run > 2 {
                continue;
            }
        } else {
            run = 0;
        }
        collapsed.push(character);
    }
    collapsed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan_absorption;

    #[test]
    fn the_pointer_lists_what_moved_and_repeats_what_stayed() {
        let plan = plan_absorption(
            "# T\n## Git rules\nBe kind.\n## Notes\nplain\n\n\n\nmore",
            "t",
            &|_| false,
        );
        let pointer = slim_pointer(&plan);
        assert!(pointer.starts_with("# T\n\n> **Absorbed into the ontology-atlas vault.**"));
        assert!(
            pointer
                .contains("- **Git rules** \u{2192} `t-git-rules` (document \u{b7} role: policy)")
        );
        assert!(pointer.ends_with("---\n\n## Notes\nplain\n\n\n\nmore\n"));
        assert!(
            !pointer.contains("Be kind."),
            "an absorbed body lives in its node now"
        );
    }

    /// The notice says every section not absorbed is repeated verbatim: a kept section reads byte
    /// for byte as the source wrote it, its line breaks, blank runs, fenced code and heading
    /// spacing included, and the lines around it use the source's line break.
    #[test]
    fn a_kept_section_is_repeated_byte_for_byte_in_the_sources_line_breaks() {
        let kept = "##  Notes \r\nplain\r\n\r\n\r\n\r\n```sh\r\na\r\n\r\n\r\n\r\nb\r\n```  \r\n\r\n## Ideas\r\nx";
        let source = format!("# T\r\n\r\nintro\r\n\r\n## Git rules\r\nBe kind.\r\n\r\n{kept}\r\n");
        let pointer = slim_pointer(&plan_absorption(&source, "t", &|_| false));
        assert!(
            pointer.ends_with(&format!("---\r\n\r\n{kept}\r\n")),
            "{pointer:?}"
        );
        assert!(
            !pointer.replace("\r\n", "").contains('\n'),
            "every line ends as the source's do: {pointer:?}"
        );
        assert!(!pointer.contains("Be kind."));
    }

    #[test]
    fn the_sources_frontmatter_stays_at_the_top_byte_for_byte() {
        for line_break in ["\n", "\r\n"] {
            let frontmatter =
                "\u{feff}---\n# Where it applies\npaths:\n  - \"src/**\"\n\n## not a section\n---  \n"
                    .replace('\n', line_break);
            let source = format!("{frontmatter}\n# Real title\n\n## Git rules\nBe kind.\n")
                .replace("\r\n", "\n")
                .replace('\n', line_break);
            let plan = plan_absorption(&source, "t", &|_| false);
            assert_eq!(plan.title.as_deref(), Some("Real title"));
            assert_eq!(plan.intro, "");
            let headings: Vec<&str> = plan.sections.iter().map(|s| s.heading.as_str()).collect();
            assert_eq!(headings, ["Git rules"]);
            let pointer = slim_pointer(&plan);
            let below = pointer.strip_prefix(&frontmatter);
            assert!(
                below.is_some_and(|below| {
                    below.starts_with(&format!("{line_break}# Real title{line_break}"))
                }),
                "{pointer:?}"
            );
            assert_eq!(
                pointer.matches('\n').count(),
                pointer.matches(line_break).count(),
                "{pointer:?}"
            );
        }
    }

    #[test]
    fn a_frontmatter_that_ends_the_file_is_still_closed_by_its_own_line() {
        let pointer = slim_pointer(&plan_absorption("---\npaths: x\n---", "t", &|_| false));
        assert!(
            pointer.starts_with("---\npaths: x\n---\n\n# t\n"),
            "{pointer:?}"
        );
    }
}
