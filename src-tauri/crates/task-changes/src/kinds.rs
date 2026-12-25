use crate::answer::Kind;

const TEST_FOLDERS: [&str; 4] = ["test", "tests", "__tests__", "spec"];
const TEST_ENDS: [&str; 4] = ["Test.java", "Tests.java", "Test.kt", "_spec.rb"];
const DOC_ENDS: [&str; 5] = [".md", ".mdx", ".rst", ".adoc", ".txt"];

/// By the patterns of `docs/specs/2026-12-24-start-work.md`, "The right pane". What lies in a folder
/// of tests is one of them, a text too.
pub(crate) fn kind_of(path: &str) -> Kind {
    let (folders, name) = path.rsplit_once('/').unwrap_or(("", path));
    if folders.split('/').any(|one| TEST_FOLDERS.contains(&one)) || is_named_as_a_test(name) {
        return Kind::Tests;
    }
    let lower = name.to_ascii_lowercase();
    if DOC_ENDS.iter().any(|end| lower.ends_with(end)) {
        return Kind::Docs;
    }
    Kind::Code
}

fn is_named_as_a_test(name: &str) -> bool {
    let has_an_extension_after = |part: &str| {
        let mut found = name.match_indices(part);
        found.any(|(at, _)| at + part.len() < name.len())
    };
    [".test.", ".spec.", "_test.", "_tests."]
        .iter()
        .any(|part| has_an_extension_after(part))
        || (name.starts_with("test_") && name.ends_with(".py"))
        || TEST_ENDS.iter().any(|end| name.ends_with(end))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_pattern_of_the_spec_has_its_kind() {
        for path in [
            "test/a.ts",
            "src/tests/a.rs",
            "src/__tests__/a.ts",
            "spec/a.rb",
            "src/a.test.ts",
            "src/a.spec.tsx",
            "a_test.go",
            "src/walk_tests.rs",
            "test_a.py",
            "src/PayTest.java",
            "src/PayTests.java",
            "src/PayTest.kt",
            "pay_spec.rb",
            "tests/README.md",
        ] {
            assert_eq!(kind_of(path), Kind::Tests, "{path}");
        }
        for path in ["README.md", "a.MDX", "docs/a.rst", "a.adoc", "a.txt"] {
            assert_eq!(kind_of(path), Kind::Docs, "{path}");
        }
        for path in [
            "src/a.ts",
            "src/latest.ts",
            "src/testing/a.ts",
            "test_a.ts",
            "src/Contest.kts",
            "test",
            "a.test.",
        ] {
            assert_eq!(kind_of(path), Kind::Code, "{path}");
        }
    }
}
