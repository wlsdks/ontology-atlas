//! What a command would change on the disk, as far as its text shows. A script it starts is not seen, nor
//! a program that is not one of these.

use serde_json::{Map, Value};

use crate::shell_commands::{Command, Word, commands, joined, program_of};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChangedPart {
    /// What stands at the place itself.
    Itself,
    /// And all that stands below it.
    WithAllBelow,
    /// All that the repository around the place keeps.
    TheRepository,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangedPlace {
    /// From the folder the command starts in, unless it starts with `/` or `~`.
    pub place: String,
    /// `*` and `?` in it stand for names on the disk.
    pub has_pattern: bool,
    pub part: ChangedPart,
}

/// Each place that the command of a call would write, move or remove.
pub fn changed_places(tool: &str, input: &Map<String, Value>) -> Vec<ChangedPlace> {
    let line = match input.get("command") {
        Some(Value::String(line)) => line.clone(),
        // A program and its words, each of them whole.
        Some(Value::Array(words)) => {
            let words = words.iter().filter_map(Value::as_str);
            let quoted = words.map(|word| format!("'{}'", word.replace('\'', "'\\''")));
            quoted.collect::<Vec<_>>().join(" ")
        }
        _ => return Vec::new(),
    };
    let commands = commands(&line, tool != "PowerShell");
    commands.iter().flat_map(changed_by).collect()
}

/// The words of a command apart: those that start with `-`, and the others.
struct Given<'a> {
    options: Vec<&'a str>,
    /// After the option that takes one of them.
    values: Vec<(&'a str, &'a Word)>,
    names: Vec<&'a Word>,
    /// How many of the names stand before a `--`.
    before_dashes: Option<usize>,
}

impl<'a> Given<'a> {
    fn of(words: &'a [Word], with_a_value: &[&str]) -> Self {
        let mut given = Self {
            options: Vec::new(),
            values: Vec::new(),
            names: Vec::new(),
            before_dashes: None,
        };
        let mut words = words.iter();
        while let Some(word) = words.next() {
            let text = word.text.as_str();
            if given.before_dashes.is_some() || !text.starts_with('-') || text == "-" {
                given.names.push(word);
            } else if text == "--" {
                given.before_dashes = Some(given.names.len());
            } else {
                given.options.push(text);
                if with_a_value.contains(&text) {
                    given.values.extend(words.next().map(|value| (text, value)));
                }
            }
        }
        given
    }

    /// Whether `long`, or `letter` among the letters of a short one.
    fn has(&self, long: &str, letter: char) -> bool {
        self.options.iter().any(|option| {
            option.split('=').next() == Some(long)
                || (!option.starts_with("--") && option.contains(letter))
        })
    }
}

fn changed_by(command: &Command) -> Vec<ChangedPlace> {
    let mut changed = Changes {
        folder: command.folder.as_deref(),
        places: Vec::new(),
    };
    for file in &command.writes_to {
        changed.add(file, ChangedPart::Itself);
    }
    if let Some((program, words)) = command.words.split_first() {
        changed.by_program(program_of(program), words);
    }
    changed.places
}

struct Changes<'a> {
    folder: Option<&'a str>,
    places: Vec<ChangedPlace>,
}

impl Changes<'_> {
    fn add(&mut self, word: &Word, part: ChangedPart) {
        self.places
            .extend(joined(self.folder, word).map(|place| ChangedPlace {
                place,
                has_pattern: word.has_pattern,
                part,
            }));
    }

    fn add_all(&mut self, words: &[&Word], part: ChangedPart) {
        for word in words {
            self.add(word, part);
        }
    }

    fn add_the_folder(&mut self, part: ChangedPart) {
        let here = Word {
            text: ".".to_owned(),
            ..Word::default()
        };
        self.add(&here, part);
    }

    fn by_program(&mut self, program: &str, words: &[Word]) {
        use ChangedPart::{Itself, WithAllBelow};
        match program {
            "rm" => {
                let given = Given::of(words, &[]);
                let goes_below = given.has("--recursive", 'r') || given.has("--recursive", 'R');
                let part = if goes_below { WithAllBelow } else { Itself };
                self.add_all(&given.names, part);
            }
            "trash" => self.add_all(&Given::of(words, &[]).names, WithAllBelow),
            "rmdir" | "unlink" | "tee" | "shred" => {
                self.add_all(&Given::of(words, &[]).names, Itself);
            }
            "touch" => self.add_all(&Given::of(words, &["-r", "-t", "-d"]).names, Itself),
            "truncate" => self.add_all(&Given::of(words, &["-r", "-s"]).names, Itself),
            "mv" | "cp" | "ln" | "install" | "rsync" => self.copies(program, words),
            "sed" | "gsed" | "perl" | "ruby" if words.iter().any(edits_in_place) => {
                self.add_all(&Given::of(words, &["-e", "-f"]).names, Itself);
            }
            "dd" => {
                for word in words {
                    if let Some(file) = word.text.strip_prefix("of=") {
                        let text = file.to_owned();
                        self.add(
                            &Word {
                                text,
                                ..word.clone()
                            },
                            Itself,
                        );
                    }
                }
            }
            "find" | "gfind" => self.finds(words),
            "git" => self.of_git(words),
            _ => {}
        }
    }

    /// What goes from each name to the last one, or into the folder that an option names.
    fn copies(&mut self, program: &str, words: &[Word]) {
        const INTO: [&str; 2] = ["-t", "--target-directory"];
        let options = if program == "rsync" {
            &["-e", "--exclude", "--include"][..]
        } else {
            &INTO
        };
        let given = Given::of(words, options);
        let mut from = given.names;
        let named = given
            .values
            .iter()
            .find(|(option, _)| INTO.contains(option));
        let in_one = given
            .options
            .iter()
            .find_map(|option| option.strip_prefix("--target-directory="))
            .map(|text| Word {
                text: text.to_owned(),
                ..Word::default()
            });
        let to = in_one.or_else(|| named.map(|(_, to)| (*to).clone()));
        let to = match to {
            Some(to) => to,
            None if from.len() > 1 => from.pop().cloned().unwrap_or_default(),
            None => return,
        };
        let empties = given.options.iter().any(|it| it.starts_with("--del"));
        let part = if empties {
            ChangedPart::WithAllBelow
        } else {
            ChangedPart::Itself
        };
        self.add(&to, part);
        if program == "mv" {
            self.add_all(&from, ChangedPart::WithAllBelow);
        }
        for word in from {
            let what_it_holds = program == "rsync" && word.text.ends_with('/');
            if word.is_unknown || word.has_pattern || what_it_holds {
                continue;
            }
            let name = word.text.trim_end_matches('/').rsplit('/').next();
            let text = format!("{}/{}", to.text, name.unwrap_or_default());
            let in_it = Word { text, ..to.clone() };
            self.add(&in_it, ChangedPart::Itself);
        }
    }

    /// `find` that removes or edits what it finds. Where it looks for some files only, those further below
    /// than the folder it was given are not told.
    fn finds(&mut self, words: &[Word]) {
        const CHANGE: [&str; 7] = ["rm", "mv", "unlink", "rmdir", "shred", "truncate", "trash"];
        let is_a_test = |word: &Word| word.text.starts_with(['-', '(', '!']);
        let first = words.iter().position(is_a_test).unwrap_or(words.len());
        let (from, tests) = words.split_at(first);
        let mut changes = false;
        let mut finds_some_only = false;
        let mut tests = tests.iter();
        while let Some(test) = tests.next() {
            match test.text.as_str() {
                "-delete" => changes = true,
                "-exec" | "-execdir" | "-ok" | "-okdir" => {
                    let rest = tests.as_slice();
                    let program = rest.first().map_or_default(program_of);
                    changes |= CHANGE.contains(&program)
                        || (program.ends_with("sed") && rest.iter().any(edits_in_place));
                    let is_over = |word: &Word| matches!(word.text.as_str(), ";" | "+");
                    while tests.next().is_some_and(|word| !is_over(word)) {}
                }
                "-type" | "-mindepth" => {
                    tests.next();
                }
                "-depth" | "-print" | "-print0" | "-d" => {}
                _ => finds_some_only = true,
            }
        }
        if !changes {
            return;
        }
        let part = if finds_some_only {
            ChangedPart::Itself
        } else {
            ChangedPart::WithAllBelow
        };
        if from.is_empty() {
            self.add_the_folder(part);
        }
        for folder in from {
            self.add(folder, part);
        }
    }

    fn of_git(&mut self, words: &[Word]) {
        use ChangedPart::{TheRepository, WithAllBelow};
        const VALUES: [&str; 6] = ["-s", "--source", "-m", "--message", "-e", "--exclude"];
        let mut rest = words;
        let mut folder = self.folder.map(str::to_owned);
        while let Some((option, after)) = rest.split_first() {
            if !option.text.starts_with('-') {
                break;
            }
            let value = after.first();
            let has_value = ["-C", "-c", "--git-dir", "--work-tree"].contains(&&*option.text);
            if option.text == "-C" {
                folder = value.and_then(|value| joined(folder.as_deref(), value));
            }
            rest = after.get(usize::from(has_value)..).unwrap_or_default();
        }
        let Some((command, words)) = rest.split_first() else {
            return;
        };
        let mut there = Changes {
            folder: folder.as_deref(),
            places: Vec::new(),
        };
        let mut given = Given::of(words, &VALUES);
        let has = |given: &Given<'_>, names: &[&str]| {
            given.options.iter().any(|option| names.contains(option))
        };
        let names_all = |given: &Given<'_>| given.names.iter().any(|name| name.text == ":/");
        match command.text.as_str() {
            "rm" | "mv" if !has(&given, &["--cached", "-n", "--dry-run"]) => {
                there.add_all(&given.names, WithAllBelow);
            }
            "restore" => {
                let only_staged = given.has("--staged", 'S') && !given.has("--worktree", 'W');
                if names_all(&given) && !only_staged {
                    there.add_the_folder(TheRepository);
                } else if !only_staged {
                    there.add_all(&given.names, WithAllBelow);
                }
            }
            "checkout" => {
                let makes_a_branch = has(&given, &["-b", "-B", "--orphan", "-t", "--track"]);
                if let Some(at) = given.before_dashes {
                    given.names.drain(..at);
                } else if makes_a_branch {
                    given.names.clear();
                }
                let throws_all_away = given.has("--force", 'f') && given.names.is_empty();
                if names_all(&given) || throws_all_away {
                    there.add_the_folder(TheRepository);
                }
                there.add_all(&given.names, WithAllBelow);
            }
            "reset" if has(&given, &["--hard", "--merge", "--keep"]) => {
                there.add_the_folder(TheRepository);
            }
            "clean" if given.has("--force", 'f') && !given.has("--dry-run", 'n') => {
                if given.names.is_empty() {
                    there.add_the_folder(WithAllBelow);
                }
                there.add_all(&given.names, WithAllBelow);
            }
            "stash" => {
                let does = given.names.first().map(|word| word.text.as_str());
                let paths = given.names.get(1..).unwrap_or_default();
                match does {
                    Some("push") if !paths.is_empty() => there.add_all(paths, WithAllBelow),
                    None | Some("push" | "save") => there.add_the_folder(TheRepository),
                    _ => {}
                }
            }
            _ => {}
        }
        self.places.append(&mut there.places);
    }
}

/// `-i`, `-pi`, `-i.bak` or `--in-place`. After a letter that takes the rest as its value, no `i` is one.
fn edits_in_place(word: &Word) -> bool {
    let Some(letters) = word.text.strip_prefix('-') else {
        return false;
    };
    if letters.starts_with('-') {
        return letters.starts_with("-in-place");
    }
    let letters = letters.split(['e', 'f', 'M', 'I', 'C']).next();
    letters.is_some_and(|letters| letters.contains('i'))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn told(line: &str) -> Vec<String> {
        let input = json!({ "command": line });
        let places = changed_places("Bash", input.as_object().expect("an object"));
        let told = places.into_iter().map(|one| {
            let below = match one.part {
                ChangedPart::Itself => "",
                ChangedPart::WithAllBelow => "/**",
                ChangedPart::TheRepository => " of Git",
            };
            format!("{}{below}", one.place)
        });
        told.collect()
    }

    #[test]
    fn a_command_is_told_by_what_it_would_write_and_not_by_what_it_names() {
        for (line, places) in [
            ("cp a b/c 2>/dev/null", &["/dev/null", "b/c", "b/c/a"][..]),
            ("cp -t b x/a", &["b", "b/a"]),
            ("cp --target-directory=b a", &["b", "b/a"]),
            ("mv a b", &["b", "a/**", "b/a"]),
            ("rsync -a --delete a/ b/", &["b//**"]),
            ("rm a; rm -rf b", &["a", "b/**"]),
            ("cat a | tee -a b", &["b"]),
            ("gsed -i s/x/y/ a", &["s/x/y/", "a"]),
            ("sed -n 1,5p a; ls -i", &[]),
            ("sed -e 's/i/j/' a | grep -i b", &[]),
            ("perl -pi -e 's/a/b/' c", &["c"]),
            ("perl -Mstrict -ne 'print' c", &[]),
            ("dd if=a of=b", &["b"]),
            ("find a -type f -delete", &["a/**"]),
            ("find a -name '*.tmp' -exec rm {} +", &["a"]),
            ("find a -name b", &[]),
            ("git checkout HEAD~1 -- a", &["a/**"]),
            ("git checkout -b a", &[]),
            ("git -C b restore -s HEAD a", &["b/a/**"]),
            ("git restore --staged a", &[]),
            ("git reset --hard HEAD~1", &[". of Git"]),
            ("git reset a", &[]),
            ("git clean -fdx", &["./**"]),
            ("git clean -nfd", &[]),
            ("git stash -u", &[". of Git"]),
            ("git stash push -m 'a b' -- c", &["c/**"]),
            ("git stash list", &[]),
            ("git commit -m 'rm a' && ls", &[]),
            ("python3 -c \"open('a','w')\"", &[]),
        ] {
            assert_eq!(told(line), places, "{line}");
        }
    }

    #[test]
    fn words_given_one_by_one_are_read_as_the_line_they_make() {
        let input = json!({ "command": ["bash", "-lc", "rm 'a b'"] });
        let places = changed_places("Bash", input.as_object().expect("an object"));
        assert_eq!(places.first().map(|one| &*one.place), Some("a b"));
        let input = json!({ "command": "rm a\\b" });
        let places = changed_places("PowerShell", input.as_object().expect("an object"));
        assert_eq!(places.first().map(|one| &*one.place), Some("a/b"));
    }
}
