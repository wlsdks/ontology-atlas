//! Folders put together by chance, the same for the same number, so that one press can be made in one and
//! the plain Git's own act in its twin.

use std::fs::{self, File};
use std::path::Path;
use std::time::{Duration, SystemTime};

const FILES: [&str; 8] = [
    "a.md",
    "b.md",
    "c.md",
    "문서/d.md",
    "문서/e.md",
    "문서/깊은 곳/f.md",
    "g h.md",
    "i.md",
];

/// Numbers that are the same for the same start.
pub struct Dice(u64);

impl Dice {
    pub fn of(seed: u64) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0x5851_F42D)
    }

    /// Below `limit`.
    pub fn roll(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 >> 33).unwrap() % limit
    }

    pub fn one_of<T: Copy>(&mut self, all: &[T]) -> T {
        *all.get(self.roll(all.len())).unwrap()
    }
}

/// What everybody has.
pub fn shared() -> Vec<(&'static str, String)> {
    let text = |name: &str| {
        let lines = (0..9).map(|line| format!("{name} {line}\n"));
        lines.collect::<String>()
    };
    FILES.map(|name| (name, text(name))).to_vec()
}

fn write(top: &Path, name: &str, text: &str) {
    let file = top.join(name);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

/// A few changes of `side` for a commit: a line edited, a file gone, moved or new.
pub fn changes_of(side: &str, dice: &mut Dice, top: &Path) {
    write(top, &format!("{side}.md"), side);
    for at in 0..=dice.roll(2) {
        let name = dice.one_of(&FILES);
        let file = top.join(name);
        let Ok(text) = fs::read_to_string(&file) else {
            continue;
        };
        match dice.roll(6) {
            0 => fs::remove_file(&file).unwrap(),
            1 => fs::rename(&file, top.join(format!("{side} {at}.md"))).unwrap(),
            2 => write(top, &format!("새 것 {}.md", dice.roll(3)), side),
            _ => {
                let line = format!(" {}\n", dice.roll(9));
                let edited = text.replacen(&line, &format!(" by {side}\n"), 1);
                fs::write(&file, edited).unwrap();
            }
        }
    }
}

/// What a person has uncommitted, up to three things of any kind. Answers with the texts that are nowhere
/// but on the disk.
pub fn left_uncommitted(dice: &mut Dice, top: &Path, git: impl Fn(&[&str])) -> Vec<String> {
    let mut mine = Vec::new();
    for at in 0..dice.roll(4) {
        let name = dice.one_of(&FILES);
        let file = top.join(name);
        let text = format!("mine {at}\n");
        match dice.roll(9) {
            // An editor saved it as it was.
            0 | 1 if file.exists() => {
                let day_ago = SystemTime::now() - Duration::from_hours(24);
                let opened = File::options().write(true).open(&file).unwrap();
                opened.set_modified(day_ago).unwrap();
            }
            2 if file.exists() => fs::remove_file(&file).unwrap(),
            3 => {
                write(top, name, &text);
                git(&["add", "-A", "--", name]);
            }
            4 => {
                write(top, name, "staged\n");
                git(&["add", "-A", "--", name]);
                write(top, name, &text);
            }
            5 if file.exists() => {
                git(&["update-index", "--assume-unchanged", "--", name]);
                write(top, name, &text);
            }
            6 => write(top, &format!("새 것 {}.md", dice.roll(3)), &text),
            _ => write(top, name, &text),
        }
        mine.push(text);
    }
    let mut on_disk = Vec::new();
    texts_below(top, &mut on_disk);
    mine.retain(|text| on_disk.contains(text));
    mine
}

/// Every text below `top` but Git's own.
pub fn texts_below(top: &Path, texts: &mut Vec<String>) {
    for entry in fs::read_dir(top).unwrap() {
        let path = entry.unwrap().path();
        if path.file_name().is_some_and(|name| name == ".git") {
        } else if path.is_dir() {
            texts_below(&path, texts);
        } else {
            texts.push(String::from_utf8_lossy(&fs::read(&path).unwrap()).into_owned());
        }
    }
}

/// How many folders to compare: a few, or `ATLAS_FOLDERS` by hand.
pub fn seeds(usual: u64) -> std::ops::Range<u64> {
    let asked = std::env::var("ATLAS_FOLDERS").ok();
    0..asked.map_or(usual, |asked| asked.parse().unwrap())
}
