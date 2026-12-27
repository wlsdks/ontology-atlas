//! The commands that stand in a script of Codex's code mode. It is read, never run: only a call that surely runs,
//! with its command as plain text, is told.

use std::iter::Peekable;
use std::str::Chars;

/// Whatever stands behind one of them runs perhaps, or more than once.
const PERHAPS: [&str; 9] = [
    "if", "else", "for", "while", "do", "switch", "catch", "function", "class",
];
const LONGEST_SCRIPT: usize = 256 * 1024;
const MOST_COMMANDS: usize = 32;

#[derive(Debug, PartialEq, Eq)]
enum Token {
    /// A name, a keyword or a number.
    Word(String),
    Sign(char),
    Text(String),
    NotPlainText,
}

/// Ends as well where what follows cannot be told apart.
struct Tokens<'a>(Peekable<Chars<'a>>);

impl Iterator for Tokens<'_> {
    type Item = Token;

    fn next(&mut self) -> Option<Token> {
        loop {
            let sign = self.0.next()?;
            if sign.is_whitespace() {
                continue;
            }
            if sign == '/' {
                self.pass_a_comment()?;
                continue;
            }
            return match sign {
                '"' | '\'' | '`' => self.text(sign),
                _ if is_of_a_word(sign) => {
                    let mut word = String::from(sign);
                    while let Some(next) = self.0.next_if(|next| is_of_a_word(*next)) {
                        word.push(next);
                    }
                    Some(Token::Word(word))
                }
                _ => Some(Token::Sign(sign)),
            };
        }
    }
}

fn is_of_a_word(sign: char) -> bool {
    sign.is_alphanumeric() || matches!(sign, '_' | '$')
}

impl Tokens<'_> {
    /// `None` where it is none: a division looks like a pattern, which may hold any sign.
    fn pass_a_comment(&mut self) -> Option<()> {
        match self.0.next()? {
            '/' => {
                self.0.find(|sign| *sign == '\n')?;
            }
            '*' => {
                let mut last = ' ';
                self.0.find(|sign| {
                    let is_over = last == '*' && *sign == '/';
                    last = *sign;
                    is_over
                })?;
            }
            _ => return None,
        }
        Some(())
    }

    fn text(&mut self, mark: char) -> Option<Token> {
        let mut text = String::new();
        let mut is_plain = true;
        loop {
            match self.0.next()? {
                sign if sign == mark => break,
                '\\' => match unescaped(self.0.next()?) {
                    Some(sign) => text.push(sign),
                    None => is_plain = false,
                },
                '\n' if mark != '`' => return None,
                // What stands in it may hold texts of its own.
                '$' if mark == '`' && self.0.peek() == Some(&'{') => return None,
                sign => text.push(sign),
            }
        }
        Some(if is_plain {
            Token::Text(text)
        } else {
            Token::NotPlainText
        })
    }
}

fn unescaped(sign: char) -> Option<char> {
    match sign {
        'n' => Some('\n'),
        't' => Some('\t'),
        'r' => Some('\r'),
        '\\' | '"' | '\'' | '`' | '$' | '/' => Some(sign),
        _ => None,
    }
}

#[derive(Default)]
struct Place {
    braces: usize,
    parens: usize,
    is_perhaps: bool,
}

impl Place {
    fn pass(&mut self, token: &Token, before: Option<&Token>) {
        match token {
            Token::Word(word) if PERHAPS.contains(&word.as_str()) => self.is_perhaps = true,
            Token::Sign('(' | '[') => self.parens += 1,
            Token::Sign(')' | ']') => self.parens = self.parens.saturating_sub(1),
            Token::Sign('{') => self.braces += 1,
            Token::Sign('}') => {
                self.braces = self.braces.saturating_sub(1);
                self.is_perhaps &= !self.is_at_the_top();
            }
            Token::Sign(';') if self.is_at_the_top() => self.is_perhaps = false,
            Token::Sign('?' | '&' | '|') => self.is_perhaps = true,
            Token::Sign('>') if before == Some(&Token::Sign('=')) => self.is_perhaps = true,
            _ => {}
        }
    }

    fn is_at_the_top(&self) -> bool {
        self.braces == 0 && self.parens == 0
    }
}

pub(super) fn commands_of(script: &str) -> Vec<String> {
    let mut commands = Vec::new();
    if script.len() > LONGEST_SCRIPT {
        return commands;
    }
    let mut tokens = Tokens(script.chars().peekable());
    let mut place = Place::default();
    let mut last: [Option<Token>; 3] = [None, None, None];
    while commands.len() < MOST_COMMANDS
        && let Some(token) = tokens.next()
    {
        place.pass(&token, last[2].as_ref());
        let is_call = token == Token::Sign('(') && names_a_command(&last);
        last.rotate_left(1);
        last[2] = Some(token);
        if is_call {
            let Some(given) = given(&mut tokens) else {
                break;
            };
            let surely_runs = place.braces == 0 && !place.is_perhaps;
            if let Given::Command(command) = given
                && surely_runs
            {
                commands.push(command);
            }
        }
    }
    commands
}

fn names_a_command(last: &[Option<Token>; 3]) -> bool {
    matches!(last, [Some(Token::Word(tools)), Some(Token::Sign('.')), Some(Token::Word(name))]
        if tools == "tools" && name == "exec_command")
}

enum Given {
    Command(String),
    NoPlainText,
}

/// The command in `{ …, cmd: "…", … }`, read up to its last brace. `None` where that cannot be found.
fn given(tokens: &mut Tokens<'_>) -> Option<Given> {
    if tokens.next()? != Token::Sign('{') {
        return None;
    }
    let mut depth = 1_usize;
    let mut command = None;
    let mut is_certain = true;
    let mut begins_a_field = true;
    loop {
        let mut token = tokens.next()?;
        if begins_a_field && depth == 1 {
            // Another object, or a name that is worked out, may bring a command too.
            is_certain &= matches!(token, Token::Word(_) | Token::Text(_) | Token::Sign('}'));
            if matches!(&token, Token::Word(name) | Token::Text(name) if name == "cmd") {
                if tokens.next()? != Token::Sign(':') {
                    return None;
                }
                let value = tokens.next()?;
                token = tokens.next()?;
                is_certain &= command.is_none() && matches!(token, Token::Sign(',' | '}'));
                match value {
                    Token::Text(text) => command = Some(text),
                    Token::Word(_) | Token::NotPlainText => is_certain = false,
                    Token::Sign(_) => return None,
                }
            }
        }
        match token {
            Token::Sign('{' | '[' | '(') => depth += 1,
            Token::Sign('}' | ']' | ')') => depth -= 1,
            _ => {}
        }
        if depth == 0 {
            let command = command.filter(|_| is_certain);
            return Some(command.map_or(Given::NoPlainText, Given::Command));
        }
        begins_a_field = token == Token::Sign(',');
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_is_read_where_it_stands_as_plain_text_and_surely_runs() {
        for (script, commands) in [
            (
                r#"const r = await tools.exec_command({cmd:"sleep 90",workdir:"/w",yield_time_ms:3});"#,
                &["sleep 90"][..],
            ),
            (
                r#"await tools.exec_command({ "workdir": "{", 'cmd' : 'echo "a\'b\\c"' })"#,
                &[r#"echo "a'b\c""#],
            ),
            (
                "// it's\nawait tools.exec_command({cmd:`a\nb`}) /* \" */;",
                &["a\nb"],
            ),
            (
                r#"await Promise.all([tools.exec_command({cmd:"one"}),tools.exec_command({cmd:"two"})]);"#,
                &["one", "two"],
            ),
            (
                r#"if (x) { a(); } await tools.exec_command({cmd:"ls"});"#,
                &["ls"],
            ),
        ] {
            assert_eq!(commands_of(script), commands, "{script}");
        }
        for script in [
            r#"await tools.exec_command({cmd:"rm " + name});"#,
            "await tools.exec_command({cmd:`rm ${name}`});",
            "await tools.exec_command({cmd:command});",
            "await tools.exec_command({cmd});",
            r#"await tools.exec_command({cmd:"\x6c\x73"});"#,
            r#"await tools.exec_command({cmd:"ls",...more});"#,
            r#"await tools.exec_command({cmd:"ls",["cmd"]:b});"#,
            r#"await tools.exec_command({cmd:"a",cmd:"b"});"#,
            r#"await tools.exec_command({env:{cmd:"ls"}});"#,
            "await tools.exec_command(given);",
            r#"await tools.exec_command({cmd:"ls""#,
            r#"await mytools.exec_command({cmd:"ls"});"#,
            r#"text('tools.exec_command({cmd:"ls"})'); // tools.exec_command({cmd:"ls"})"#,
            r#"if (x) await tools.exec_command({cmd:"ls"});"#,
            r#"if (x) { await tools.exec_command({cmd:"ls"}); }"#,
            r#"x && await tools.exec_command({cmd:"ls"});"#,
            r#"for (const f of fs) await tools.exec_command({cmd:"ls"});"#,
            r#"const run = () => tools.exec_command({cmd:"ls"});"#,
            r#"const m = /"/; await tools.exec_command({cmd:"ls"});"#,
        ] {
            assert!(commands_of(script).is_empty(), "{script}");
        }
    }

    #[test]
    fn a_huge_script_is_bounded() {
        let one = r#"await tools.exec_command({cmd:"ls"});"#;
        assert_eq!(commands_of(&one.repeat(1_000)).len(), MOST_COMMANDS);
        assert!(commands_of(&one.repeat(LONGEST_SCRIPT / one.len() + 1)).is_empty());
        assert!(commands_of(&"tools.exec_command({a:[".repeat(10_000)).is_empty());
    }
}
