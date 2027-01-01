//! The commands that a line given to a shell starts, as far as its text shows: each by itself, with the
//! folder it stands in, its words past their quotes, and the files its output goes to. What a variable, a
//! script or another command would say there is not known, and a text handed in (`<<EOF`) is no command.

use std::iter::Peekable;
use std::str::Chars;

/// Commands in one another beyond this are not read.
const MOST_LEVELS: usize = 24;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Word {
    /// `~` at its start is the home folder.
    pub(crate) text: String,
    /// Part of it is only known once the line runs.
    pub(crate) is_unknown: bool,
    /// It has a `*` or `?` that stands for names on the disk.
    pub(crate) has_pattern: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Command {
    /// From the folder the line starts in, empty for that one. `None` where nobody can tell.
    pub(crate) folder: Option<String>,
    /// The program first.
    pub(crate) words: Vec<Word>,
    pub(crate) writes_to: Vec<Word>,
}

/// `has_escapes`: whether a backslash quotes the next letter, as in every shell but PowerShell, where it
/// parts the names of a path.
pub(crate) fn commands(line: &str, has_escapes: bool) -> Vec<Command> {
    let mut reader = Reader {
        letters: line.chars().peekable(),
        has_escapes,
        found: Vec::new(),
        handed_in: Vec::new(),
        level: 0,
    };
    while reader.letters.peek().is_some() {
        reader.list(None, Some(String::new()));
    }
    reader.found
}

/// The place `word` names for a command that stands in `folder`.
pub(crate) fn joined(folder: Option<&str>, word: &Word) -> Option<String> {
    if word.is_unknown || word.text.is_empty() {
        return None;
    }
    let text = word.text.as_str();
    let has_drive = text.as_bytes().get(1) == Some(&b':');
    if text.starts_with(['/', '~']) || has_drive {
        return Some(text.to_owned());
    }
    let folder = folder?;
    Some(if folder.is_empty() {
        text.to_owned()
    } else {
        format!("{folder}/{text}")
    })
}

struct Reader<'a> {
    letters: Peekable<Chars<'a>>,
    has_escapes: bool,
    found: Vec<Command>,
    /// The word that ends each text handed in after this line, and whether tabs may stand before it.
    handed_in: Vec<(String, bool)>,
    level: usize,
}

impl Reader<'_> {
    fn next_is(&mut self, letter: char) -> bool {
        self.letters.next_if_eq(&letter).is_some()
    }

    fn skips_spaces(&mut self) {
        while self
            .letters
            .next_if(|letter| matches!(letter, ' ' | '\t'))
            .is_some()
        {}
    }

    /// The commands up to `end`, which a subshell runs in a folder of its own.
    fn list(&mut self, end: Option<char>, mut folder: Option<String>) {
        self.level += 1;
        if self.level > MOST_LEVELS {
            self.letters = "".chars().peekable();
        }
        let mut words = Vec::new();
        let mut writes_to = Vec::new();
        while let Some(&letter) = self.letters.peek() {
            if Some(letter) == end {
                self.letters.next();
                break;
            }
            match letter {
                '\n' => {
                    self.letters.next();
                    self.ends(&mut words, &mut writes_to, &mut folder);
                    self.skips_what_is_handed_in();
                }
                ';' | '|' | ')' => {
                    self.letters.next();
                    self.ends(&mut words, &mut writes_to, &mut folder);
                }
                '&' => {
                    self.letters.next();
                    if self.letters.peek() == Some(&'>') {
                        writes_to.extend(self.output(folder.as_deref()));
                    } else {
                        self.ends(&mut words, &mut writes_to, &mut folder);
                    }
                }
                '(' => {
                    self.letters.next();
                    self.list(Some(')'), folder.clone());
                }
                '<' => {
                    self.letters.next();
                    words.extend(self.input(folder.as_deref()));
                }
                '>' => writes_to.extend(self.output(folder.as_deref())),
                '#' => while self.letters.next_if(|letter| *letter != '\n').is_some() {},
                letter if letter.is_whitespace() => {
                    self.letters.next();
                }
                _ => {
                    let word = self.word(folder.as_deref());
                    let is_a_stream = word.text.chars().all(|letter| letter.is_ascii_digit())
                        && !word.text.is_empty()
                        && matches!(self.letters.peek(), Some('<' | '>'));
                    words.extend((!is_a_stream).then_some(word));
                }
            }
        }
        self.ends(&mut words, &mut writes_to, &mut folder);
        self.level -= 1;
    }

    /// After a `<`. A command that is read from counts as a word nobody knows.
    fn input(&mut self, folder: Option<&str>) -> Option<Word> {
        if self.next_is('(') {
            self.list(Some(')'), folder.map(str::to_owned));
            return Some(Word {
                is_unknown: true,
                ..Word::default()
            });
        }
        if self.next_is('<') {
            if self.next_is('<') {
                self.skips_spaces();
                self.word(folder);
                return None;
            }
            let has_tabs = self.next_is('-');
            self.skips_spaces();
            let end = self.word(folder).text;
            self.handed_in.push((end, has_tabs));
            return None;
        }
        self.next_is('&');
        self.skips_spaces();
        self.word(folder);
        None
    }

    /// From a `>` on: the file it names, or nothing where it names another stream.
    fn output(&mut self, folder: Option<&str>) -> Option<Word> {
        self.letters.next();
        if self.next_is('(') {
            self.list(Some(')'), folder.map(str::to_owned));
            return None;
        }
        let names_a_stream = self.next_is('&');
        let _ = self.next_is('>') || self.next_is('|');
        self.skips_spaces();
        let word = self.word(folder);
        let is_stream = |letter: char| letter.is_ascii_digit() || letter == '-';
        let is_a_stream = names_a_stream && word.text.chars().all(is_stream);
        (!is_a_stream).then_some(word)
    }

    fn skips_what_is_handed_in(&mut self) {
        for (end, has_tabs) in std::mem::take(&mut self.handed_in) {
            loop {
                let mut line = String::new();
                while let Some(letter) = self.letters.next_if(|letter| *letter != '\n') {
                    line.push(letter);
                }
                let is_last = self.letters.next().is_none();
                let line = if has_tabs {
                    line.trim_start_matches('\t')
                } else {
                    &line
                };
                if is_last || line.trim_end_matches('\r') == end {
                    break;
                }
            }
        }
    }

    fn word(&mut self, folder: Option<&str>) -> Word {
        let mut word = Word::default();
        let (mut has_set, mut has_brace) = (false, false);
        while let Some(letter) = self
            .letters
            .next_if(|letter| !letter.is_whitespace() && !";|&()<>".contains(*letter))
        {
            match letter {
                '\'' => {
                    while let Some(letter) = self.letters.next_if(|letter| *letter != '\'') {
                        word.text.push(letter);
                    }
                    self.letters.next();
                }
                '"' => self.in_quotes(&mut word, folder),
                '\\' if self.has_escapes => {
                    let quoted = self.letters.next().filter(|letter| *letter != '\n');
                    word.text.extend(quoted);
                }
                '\\' => word.text.push('/'),
                '`' if !self.has_escapes => word.text.extend(self.letters.next()),
                '`' => self.in_backquotes(&mut word, folder),
                '$' => self.expansion(&mut word, folder),
                _ => {
                    word.has_pattern |= matches!(letter, '*' | '?');
                    has_set |= letter == '[';
                    has_brace |= letter == '{';
                    word.text.push(letter);
                }
            }
        }
        let is_a_choice = has_brace && (word.text.contains(',') || word.text.contains(".."));
        word.is_unknown |= is_a_choice || (has_set && word.text.len() > 1);
        word
    }

    fn in_quotes(&mut self, word: &mut Word, folder: Option<&str>) {
        while let Some(letter) = self.letters.next() {
            match letter {
                '"' => return,
                '\\' if self.has_escapes => match self.letters.next() {
                    Some('\n') | None => {}
                    Some(quoted) => {
                        if !"$`\"\\".contains(quoted) {
                            word.text.push('\\');
                        }
                        word.text.push(quoted);
                    }
                },
                '\\' => word.text.push('/'),
                '`' if self.has_escapes => self.in_backquotes(word, folder),
                '$' => self.expansion(word, folder),
                _ => word.text.push(letter),
            }
        }
    }

    fn in_backquotes(&mut self, word: &mut Word, folder: Option<&str>) {
        let mut line = String::new();
        while let Some(letter) = self.letters.next_if(|letter| *letter != '`') {
            // A backquote in it stands after a backslash.
            let quoted = (letter == '\\').then(|| self.letters.next_if_eq(&'`'));
            line.push(quoted.flatten().unwrap_or(letter));
        }
        self.letters.next();
        self.another_line(&line, folder);
        word.is_unknown = true;
    }

    /// After a `$`. The home folder and the folder it stands in are the two that are known.
    fn expansion(&mut self, word: &mut Word, folder: Option<&str>) {
        let is_of_a_name = |letter: &char| letter.is_ascii_alphanumeric() || *letter == '_';
        let name: String = match self.letters.peek() {
            Some('(') => {
                self.letters.next();
                self.list(Some(')'), folder.map(str::to_owned));
                String::new()
            }
            Some('{') => {
                self.letters.next();
                let name = std::iter::from_fn(|| self.letters.next_if(|letter| *letter != '}'));
                let name = name.collect();
                self.letters.next();
                name
            }
            Some(letter) if is_of_a_name(letter) => {
                std::iter::from_fn(|| self.letters.next_if(is_of_a_name)).collect()
            }
            _ => String::new(),
        };
        let known = match name.as_str() {
            "HOME" => Some("~"),
            "PWD" => Some("."),
            _ => None,
        };
        match known.filter(|_| word.text.is_empty()) {
            Some(known) => word.text.push_str(known),
            None => word.is_unknown = true,
        }
    }

    fn ends(
        &mut self,
        words: &mut Vec<Word>,
        writes_to: &mut Vec<Word>,
        folder: &mut Option<String>,
    ) {
        let words = without_what_starts_it(&std::mem::take(words));
        let writes_to = std::mem::take(writes_to);
        if words.is_empty() && writes_to.is_empty() {
            return;
        }
        let stood_in = folder.clone();
        let program = words.first().map_or_default(program_of);
        match program {
            "cd" | "pushd" | "chdir" => {
                let to = words
                    .iter()
                    .skip(1)
                    .find(|word| !word.text.starts_with('-'));
                let is_back = words.iter().any(|word| word.text == "-");
                let to = to.filter(|to| !is_back && !to.has_pattern);
                *folder = to.and_then(|to| joined(folder.as_deref(), to));
            }
            "popd" => *folder = None,
            "bash" | "sh" | "zsh" | "dash" | "ksh" | "pwsh" | "powershell" => {
                for (flag, line) in words.iter().zip(words.iter().skip(1)) {
                    let is_told = flag.text.starts_with('-')
                        && !flag.text.starts_with("--")
                        && flag.text.to_ascii_lowercase().contains('c');
                    if is_told && !line.is_unknown {
                        self.another_line(&line.text, folder.as_deref());
                    }
                }
            }
            "eval" => {
                let line: Vec<&str> = words.iter().skip(1).map(|word| &*word.text).collect();
                self.another_line(&line.join(" "), folder.as_deref());
            }
            _ => {}
        }
        self.found.push(Command {
            folder: stood_in,
            words,
            writes_to,
        });
    }

    fn another_line(&mut self, line: &str, folder: Option<&str>) {
        if self.level > MOST_LEVELS {
            return;
        }
        let mut reader = Reader {
            letters: line.chars().peekable(),
            has_escapes: self.has_escapes,
            found: Vec::new(),
            handed_in: Vec::new(),
            level: self.level,
        };
        while reader.letters.peek().is_some() {
            reader.list(None, folder.map(str::to_owned));
        }
        self.found.append(&mut reader.found);
    }
}

/// Its file name, without the folder it lies in.
pub(crate) fn program_of(word: &Word) -> &str {
    let name = word.text.rsplit('/').next().unwrap_or_default();
    name.strip_suffix(".exe").unwrap_or(name)
}

/// Without the words of the shell, the settings and the programs that only start another one.
fn without_what_starts_it(words: &[Word]) -> Vec<Word> {
    const OF_THE_SHELL: [&str; 9] = [
        "{", "!", "if", "then", "elif", "else", "while", "until", "do",
    ];
    let mut rest = words;
    while let Some((first, after)) = rest.split_first() {
        let is_a_setting = first.text.split_once('=').is_some_and(|(name, _)| {
            !name.is_empty() && name.chars().all(|it| it.is_alphanumeric() || it == '_')
        });
        if is_a_setting || OF_THE_SHELL.contains(&&*first.text) {
            rest = after;
            continue;
        }
        let with_a_value: &[&str] = match program_of(first) {
            "sudo" | "doas" => &["-u", "-g"],
            "nice" => &["-n"],
            "timeout" | "gtimeout" => &["-k", "-s"],
            "xargs" => &["-I", "-n", "-P", "-L", "-d", "-s", "-E"],
            "env" => &["-u"],
            "command" | "builtin" | "exec" | "nohup" | "time" => &[],
            _ => break,
        };
        rest = after;
        while let Some((option, after)) = rest.split_first() {
            if !option.text.starts_with('-') {
                break;
            }
            let has_value = with_a_value.contains(&&*option.text);
            rest = after.get(usize::from(has_value)..).unwrap_or_default();
        }
        if matches!(program_of(first), "timeout" | "gtimeout") {
            rest = rest.get(1..).unwrap_or_default();
        }
    }
    rest.to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Vec<String> {
        let told = commands(line, true).into_iter().map(|command| {
            let said = |words: &[Word]| {
                let words = words.iter().map(|word| match word {
                    word if word.is_unknown => "?".to_owned(),
                    word => word.text.clone(),
                });
                words.collect::<Vec<_>>().join(",")
            };
            let folder = command.folder.unwrap_or_else(|| "?".to_owned());
            let (words, files) = (said(&command.words), said(&command.writes_to));
            format!("{folder}|{words}|{files}")
        });
        told.collect()
    }

    #[test]
    fn each_command_of_a_line_is_read_by_itself_with_its_folder_words_and_files() {
        for (line, told) in [
            (
                "cat a && rm 'b c'; ls | tee d",
                &["|cat,a|", "|rm,b c|", "|ls|", "|tee,d|"][..],
            ),
            ("cp a b 2>/dev/null 2>&1", &["|cp,a,b|/dev/null"]),
            (
                "a >| b; c &> d; e >> \"f\"; g > h\\ i",
                &["|a|b", "|c|d", "|e|f", "|g|h i"],
            ),
            (
                "cd a && (cd b; rm c) ; rm d; cd $x; rm e; rm /f",
                &[
                    "|cd,a|",
                    "a|cd,b|",
                    "a/b|rm,c|",
                    "a|rm,d|",
                    "a|cd,?|",
                    "?|rm,e|",
                    "?|rm,/f|",
                ],
            ),
            (
                "echo > 'organization'/rules/a\\ b.md",
                &["|echo|organization/rules/a b.md"],
            ),
            (
                "cat > q.md <<'EOF'\n> a\nrm b\nEOF\nrm c",
                &["|cat|q.md", "|rm,c|"],
            ),
            (
                "git commit -m \"$(cat <<'EOF'\nDo not rm a (it's kept)\nEOF\n)\" && rm b",
                &["|cat|", "|git,commit,-m,?|", "|rm,b|"],
            ),
            (
                "echo \"$(rm a)\" `rm b`",
                &["|rm,a|", "|rm,b|", "|echo,?,?|"],
            ),
            (
                "bash -lc 'cd x; rm y'",
                &["|cd,x|", "x|rm,y|", "|bash,-lc,cd x; rm y|"],
            ),
            ("X=1 sudo -u me rm a # rm b", &["|rm,a|"]),
            (
                "rm ~/a $HOME/b \"$PWD/c\" {d,e} f[g] $h",
                &["|rm,~/a,~/b,./c,?,?,?|"],
            ),
            ("sed -i '' s/a/b/ c", &["|sed,-i,,s/a/b/,c|"]),
            ("if true; then rm a; fi", &["|true|", "|rm,a|", "|fi|"]),
        ] {
            assert_eq!(read(line), told, "{line}");
        }
    }

    #[test]
    fn a_line_that_never_ends_is_read_to_its_end() {
        for line in [
            "'",
            "\"$(",
            "(((",
            "a <<EOF\nb",
            ">",
            "<",
            "$",
            "`",
            "&",
            "\\",
        ] {
            read(line);
        }
        read(&"$(".repeat(5000));
        read(&"bash -c ".repeat(5000));
    }
}
