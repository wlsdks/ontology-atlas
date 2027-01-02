/// Whether Windows refuses `name` for a file, or keeps it as another one: Microsoft, "Naming Files,
/// Paths, and Namespaces" (learn.microsoft.com/windows/win32/fileio/naming-a-file).
pub fn windows_cannot_have(name: &str) -> bool {
    name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|letter| letter < ' ' || r#"<>:"/\|?*"#.contains(letter))
        || is_a_device(name)
}

fn is_a_device(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let upper = stem.to_ascii_uppercase();
    let numbered = upper
        .strip_prefix("COM")
        .or_else(|| upper.strip_prefix("LPT"));
    let mut number = numbered.unwrap_or_default().chars();
    let digit = number.next();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (number.next().is_none()
            && digit
                .is_some_and(|digit| matches!(digit, '0'..='9' | '\u{b9}' | '\u{b2}' | '\u{b3}')))
}

#[cfg(test)]
mod tests {
    use super::windows_cannot_have;

    #[test]
    fn a_name_windows_refuses_or_changes_is_told() {
        for name in [
            "pay \"now\".md",
            ":(top)[a]*",
            "a\tb",
            "a\\b",
            "what?",
            "a|b",
            "<a>",
            "notes.",
            "notes ",
            "nul",
            "CON.md",
            "com1.txt",
            "LPT\u{b9}",
            "aux .md",
        ] {
            assert!(windows_cannot_have(name), "{name:?}");
        }
    }

    #[test]
    fn a_name_windows_takes_is_left_alone() {
        for name in [
            "pay now.md",
            ".git",
            "[a]",
            "a'b",
            "com",
            "com10",
            "console.ts",
            "nullable.rs",
            "\u{d55c}\u{ae00}.md",
            "a;b=c,d",
        ] {
            assert!(!windows_cannot_have(name), "{name:?}");
        }
    }
}
