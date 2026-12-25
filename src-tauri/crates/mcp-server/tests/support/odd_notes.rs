//! Notes as people write them, made from a seed: comments, odd front matter, CRLF, no newline at the
//! end, Hangul, very long lines. Every line of a person's holds a word no other line has, so a line
//! that disappears is seen. The test of the MCP tools and the one of the app's own saves
//! (`vault-screens/src/open_vault/edit/meanwhile_tests.rs`) share them.

#![allow(dead_code, reason = "each of the two tests uses a part of it")]

use std::collections::BTreeMap;
use std::path::Path;

/// The file names of a folder, and what each holds.
pub type Files = BTreeMap<String, Vec<u8>>;

pub struct Notes {
    state: u64,
}

impl Notes {
    pub fn seeded(seed: u64) -> Self {
        Self { state: seed }
    }

    fn below(&mut self, count: u64) -> u64 {
        // SplitMix64 (Steele, Lea and Flood, 2014): the same notes for the same seed, with no crate.
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut mixed = self.state;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        (mixed ^ (mixed >> 31)) % count
    }

    fn word(&mut self) -> String {
        format!("w{:08x}", self.below(1 << 32))
    }

    /// A note with `keys` among front matter and a body of its own.
    pub fn note(&mut self, uid: &str, keys: &[&str]) -> String {
        let mut front: Vec<String> = vec![format!("uid: {uid}")];
        front.extend(keys.iter().map(|key| (*key).to_string()));
        for _ in 0..3 {
            let word = self.word();
            let odd = match self.below(7) {
                0 => format!("# Asked in the review: {word}"),
                1 => format!("remark_{word}:   \"two   spaces, a: colon and a # sign\""),
                2 => format!("folded_{word}: >-\n  one {word}\n  two {word}"),
                3 => format!("display_ko: 검색 {word}  # 사람이 고친 이름"),
                4 => format!("empty_{word}:"),
                5 => format!(
                    "list_{word}:\n  - 'it''s {word}'\n  # between two entries {word}\n  - 둘 {word}"
                ),
                _ => format!("nested_{word}: {{ a: [1, {word}], b: ~ }}"),
            };
            // `display_ko` may stand once.
            if !(odd.starts_with("display_ko")
                && front.iter().any(|key| key.starts_with("display_ko")))
            {
                let at = usize::try_from(self.below(front.len() as u64 + 1))
                    .expect("a place in the list");
                front.insert(at, odd);
            }
        }
        let mut body = vec![String::new(), format!("# 제목 {}", self.word())];
        for _ in 0..4 {
            let word = self.word();
            body.push(match self.below(6) {
                0 => format!("{} {word}", "아주 긴 줄 ".repeat(1_200)),
                1 => format!("A line with two spaces at its end {word}  "),
                2 => format!("\t- [ ] 할 일 {word} — “따옴표”"),
                3 => format!("```\n---\nslug: not/front-matter {word}\n---\n```"),
                4 => format!("<!-- kept for later {word} -->"),
                _ => format!("한 사람이 적은 문장 {word}."),
            });
        }
        let mut text = format!("---\n{}\n---\n{}", front.join("\n"), body.join("\n"));
        if self.below(2) == 0 {
            text.push('\n');
        }
        if self.below(3) == 0 {
            text = text.replace('\n', "\r\n");
        }
        text
    }

    /// `text` as another program leaves it: a line of its own somewhere in the body, or at the end.
    pub fn changed_by_another(&mut self, text: &str) -> String {
        let end = if text.contains("\r\n") { "\r\n" } else { "\n" };
        let line = format!("Written by an agent meanwhile {}.", self.word());
        if self.below(2) == 0
            && let Some(heading) = text.find("# 제목")
        {
            let (above, below) = text.split_at(heading);
            return format!("{above}{line}{end}{below}");
        }
        format!("{text}{end}{line}")
    }
}

/// Every file below `root`.
pub fn files_in(root: &Path) -> Files {
    let mut found = Files::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder)
            .expect("the folder")
            .filter_map(Result::ok)
        {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(root).expect("below the root");
                let name = name.to_string_lossy().replace('\\', "/");
                found.insert(name, std::fs::read(&path).expect("the file"));
            }
        }
    }
    found
}

/// The lines of `held` that no file of `left` holds and `answer` does not give back, apart from those
/// `asked` says the edit was asked to change.
pub fn lost_lines(
    held: &Files,
    left: &Files,
    answer: &str,
    asked: &dyn Fn(&str) -> bool,
) -> Vec<String> {
    let left: Vec<String> = left.values().flat_map(|bytes| lines_of(bytes)).collect();
    held.iter()
        .flat_map(|(name, bytes)| lines_of(bytes).into_iter().map(move |line| (name, line)))
        .filter(|(_, line)| !line.trim().is_empty() && !asked(line))
        .filter(|(_, line)| !left.contains(line) && !answer.contains(line.trim()))
        .map(|(name, line)| format!("{name}: {}", line.chars().take(120).collect::<String>()))
        .collect()
}

fn lines_of(bytes: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(bytes);
    text.split('\n')
        .map(|line| line.trim_end_matches('\r').to_string())
        .collect()
}
